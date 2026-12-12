// Copyright (C) 2026 MyStream contributors — GPL-2.0

package app.mystream.tv;

import java.util.Locale;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Desloca os tempos da legenda pelo acerto que a página mediu contra a régua
 * (src/routes/Player/subtitleSync.js). O mapa é [instante, ms, instante, ms, ...], em ms da
 * legenda original: entre as marcas, interpolação linear; antes da primeira e depois da última, o
 * valor da ponta. Cada fala anda o deslocamento do seu começo, e o fim vai junto (a duração não
 * muda). Java puro, sem Android, para dar para conferir fora da TV.
 */
final class SubtitleShift {
    private static final int MAX_POINTS = 400;
    private static final long MAX_DELTA_MS = 120000;

    // SRT e WebVTT (no WebVTT a hora é opcional): "00:01:02,345 --> 00:01:04,000"
    private static final Pattern CUE = Pattern.compile(
            "(?:(\\d{1,2}):)?(\\d{1,2}):(\\d{2})([,.])(\\d{1,3})([ \\t]*-->[ \\t]*)(?:(\\d{1,2}):)?(\\d{1,2}):(\\d{2})[,.](\\d{1,3})");
    // SSA/ASS: "Dialogue: 0,0:01:02.34,0:01:04.00,..."
    private static final Pattern DIALOGUE = Pattern.compile(
            "^(Dialogue:[^,\\n]*,\\s*)(\\d{1,2}):(\\d{2}):(\\d{2})[.,](\\d{1,3})(\\s*,\\s*)(\\d{1,2}):(\\d{2}):(\\d{2})[.,](\\d{1,3})",
            Pattern.MULTILINE);

    private SubtitleShift() {
    }

    /** O mapa, se servir: pares em ordem de instante, deslocamentos razoáveis. Senão null. */
    static long[] of(long[] pairs) {
        if (pairs == null || pairs.length < 2 || pairs.length % 2 != 0 || pairs.length > MAX_POINTS * 2) return null;
        for (int i = 0; i < pairs.length; i += 2) {
            if (pairs[i] < 0 || Math.abs(pairs[i + 1]) > MAX_DELTA_MS) return null;
            if (i > 0 && pairs[i] < pairs[i - 2]) return null;
        }
        return pairs;
    }

    /** Quanto somar ao instante (ms). */
    static long at(long[] shift, long time) {
        int points = shift.length / 2;
        if (time <= shift[0]) return shift[1];
        for (int i = 1; i < points; i++) {
            long at = shift[2 * i];
            if (time <= at) {
                long prevAt = shift[2 * i - 2];
                long prevDelta = shift[2 * i - 1];
                long delta = shift[2 * i + 1];
                if (at == prevAt) return delta;
                return prevDelta + Math.round((delta - prevDelta) * (double) (time - prevAt) / (at - prevAt));
            }
        }
        return shift[2 * points - 1];
    }

    /** SRT ou WebVTT com os tempos deslocados. */
    static String cues(String text, long[] shift) {
        Matcher matcher = CUE.matcher(text);
        StringBuilder out = new StringBuilder(text.length() + 64);
        int last = 0;
        while (matcher.find()) {
            long start = toMs(matcher.group(1), matcher.group(2), matcher.group(3), matcher.group(5));
            long end = toMs(matcher.group(7), matcher.group(8), matcher.group(9), matcher.group(10));
            long delta = at(shift, start);
            long newStart = Math.max(0, start + delta);
            long newEnd = Math.max(newStart, end + delta);
            String separator = matcher.group(4);
            out.append(text, last, matcher.start())
                    .append(clock(newStart, separator))
                    .append(matcher.group(6))
                    .append(clock(newEnd, separator));
            last = matcher.end();
        }
        return out.append(text, last, text.length()).toString();
    }

    /** SSA/ASS com os tempos das falas deslocados. */
    static String dialogues(String text, long[] shift) {
        Matcher matcher = DIALOGUE.matcher(text);
        StringBuilder out = new StringBuilder(text.length() + 64);
        int last = 0;
        while (matcher.find()) {
            long start = toMs(matcher.group(2), matcher.group(3), matcher.group(4), matcher.group(5));
            long end = toMs(matcher.group(7), matcher.group(8), matcher.group(9), matcher.group(10));
            long delta = at(shift, start);
            long newStart = Math.max(0, start + delta);
            long newEnd = Math.max(newStart, end + delta);
            out.append(text, last, matcher.start())
                    .append(matcher.group(1))
                    .append(ssaClock(newStart))
                    .append(matcher.group(6))
                    .append(ssaClock(newEnd));
            last = matcher.end();
        }
        return out.append(text, last, text.length()).toString();
    }

    /** Resumo para o log: "+1029 a +2921 ms, 26 marcas". */
    static String describe(long[] shift) {
        long min = Long.MAX_VALUE;
        long max = Long.MIN_VALUE;
        for (int i = 1; i < shift.length; i += 2) {
            min = Math.min(min, shift[i]);
            max = Math.max(max, shift[i]);
        }
        String range = min == max ? String.format(Locale.ROOT, "%+d ms", min) : String.format(Locale.ROOT, "%+d a %+d ms", min, max);
        return range + ", " + (shift.length / 2) + (shift.length == 2 ? " marca" : " marcas");
    }

    private static long toMs(String hours, String minutes, String seconds, String fraction) {
        StringBuilder millis = new StringBuilder(fraction);
        while (millis.length() < 3) millis.append('0');
        long h = hours == null ? 0 : Long.parseLong(hours);
        return ((h * 60 + Long.parseLong(minutes)) * 60 + Long.parseLong(seconds)) * 1000 + Long.parseLong(millis.substring(0, 3));
    }

    private static String clock(long ms, String separator) {
        return String.format(Locale.ROOT, "%02d:%02d:%02d%s%03d", ms / 3600000, ms / 60000 % 60, ms / 1000 % 60, separator, ms % 1000);
    }

    private static String ssaClock(long ms) {
        return String.format(Locale.ROOT, "%d:%02d:%02d.%02d", ms / 3600000, ms / 60000 % 60, ms / 1000 % 60, ms % 1000 / 10);
    }
}
