// Copyright (C) 2026 MyStream contributors — GPL-2.0

// Acerto automático da legenda pela "régua".
//
// Quase nunca existe legenda do Brasil feita para a versão do vídeo que está tocando (um Blu-ray,
// por exemplo): as que existem foram sincronizadas com a HDTV ou a WEB-DL, que começam em outro
// ponto, e entram adiantadas ou atrasadas o episódio inteiro. Mas quase sempre existe, em OUTRA
// língua, uma legenda feita para a mesma versão do vídeo. Ela vira a régua: as falas começam nos
// mesmos instantes em qualquer língua, então dá para medir quanto cada legenda do Brasil tem de
// andar e entregá-la ao player já acertada.
//
// O deslocamento nem sempre é um só: versões diferentes costumam ter intervalos comerciais (tela
// preta entre os atos) de durações diferentes, então ele muda em degraus ao longo do episódio.
// Por isso a medida é feita por trechos, e os degraus caem nas pausas entre as falas.
//
// Aqui só há tempos (nada de rede): quem baixa e escolhe a régua é subtitleMatch.js.
// Testado em tests/subtitleSync.spec.js só com tempos (nenhum texto de legenda).

// caixa do histograma de diferenças entre falas
const BIN_MS = 20;
// duas falas "casam" quando começam a até isto uma da outra
const TOLERANCE_MS = 150;
// o quanto uma legenda pode estar adiantada ou atrasada em relação à régua
const MAX_SHIFT_MS = 15000;
// falas empilhadas (duas linhas no mesmo instante) contam uma vez
const MIN_GAP_MS = 40;
// pico vizinho a menos disto é o mesmo pico
const PEAK_EXCLUSION_MS = 1000;

const RANGE_BINS = Math.round(MAX_SHIFT_MS / BIN_MS);
const HALF_BINS = Math.floor(TOLERANCE_MS / BIN_MS);
const EXCLUSION_BINS = Math.round(PEAK_EXCLUSION_MS / BIN_MS);

// Velocidades testadas. 1 = mesma; os passos de 0,05% pegam a legenda que escorrega aos poucos;
// as frações, legenda feita para outro quadro por segundo (PAL 25 × cinema 23,976/24).
const DRIFT_STEP = 0.0005;
const DRIFT_STEPS = 5;
const FRAME_RATES = [25 / 23.976, 23.976 / 25, 25 / 24, 24 / 25];
const SCALES = [1]
    .concat(Array.from({ length: DRIFT_STEPS }, (_, index) => [1 + (index + 1) * DRIFT_STEP, 1 - (index + 1) * DRIFT_STEP]).flat())
    .concat(FRAME_RATES);
// outra velocidade só vence a normal com folga (senão é ruído)
const SCALE_MARGIN = 1.04;

// Por trechos: janelas de 2 min, a cada 1 min, procurando até 2,5 s em volta da medida geral.
const WINDOW_MS = 120000;
const WINDOW_STEP_MS = 60000;
const LOCAL_RANGE_MS = 2500;
const MIN_LOCAL_MATCHES = 8;
const MIN_LOCAL_RATIO = 0.3;
const MIN_LOCAL_SEPARATION = 1.3;
// os trechos só substituem a medida geral se casarem claramente mais falas
const PIECEWISE_GAIN = 1.04;
// e se a maior parte dos trechos tiver medida própria
const MIN_COVERAGE = 0.5;

// Confiança: falas casadas (proporção da legenda menor) bem acima do acaso, e o resultado bem
// melhor que ele mesmo deslocado alguns segundos (legenda de outro episódio casa por acaso, e
// casa igual em qualquer posição). O pico geral sozinho não serve de medida: com um degrau no
// meio, as duas metades fazem dois picos do mesmo tamanho.
const MIN_MATCHES = 20;
const MIN_RATIO = 0.3;
const MIN_SEPARATION = 2;
const NULL_SHIFTS_MS = [-6000, -4500, -3000, 3000, 4500, 6000];

const ARROW = /(?:(\d{1,2}):)?(\d{1,2}):(\d{2})[,.](\d{1,3})[ \t]*-->/g;
const DIALOGUE = /^Dialogue:[^,\n]*,\s*(\d{1,2}):(\d{2}):(\d{2})[.,](\d{1,3})\s*,/gm;

const toMs = (hours, minutes, seconds, fraction) => (
    ((Number(hours) || 0) * 3600 + Number(minutes) * 60 + Number(seconds)) * 1000 +
    Number(String(fraction).padEnd(3, '0').slice(0, 3))
);

/** Instantes (ms) em que as falas começam, em ordem. SRT, WebVTT e SSA/ASS. */
const parseCueStarts = (text) => {
    const body = String(text || '');
    const starts = [];
    let match;
    ARROW.lastIndex = 0;
    while ((match = ARROW.exec(body)) !== null) starts.push(toMs(match[1], match[2], match[3], match[4]));
    if (starts.length === 0) {
        DIALOGUE.lastIndex = 0;
        while ((match = DIALOGUE.exec(body)) !== null) starts.push(toMs(match[1], match[2], match[3], match[4]));
    }
    starts.sort((a, b) => a - b);
    return starts.filter((value, index) => index === 0 || value - starts[index - 1] >= MIN_GAP_MS);
};

/** Quanto somar a um instante da legenda (ms), pelo mapa [[instante, deslocamento], ...]. */
const shiftAt = (shift, time) => {
    if (!Array.isArray(shift) || shift.length === 0) return 0;
    if (time <= shift[0][0]) return shift[0][1];
    for (let index = 1; index < shift.length; index++) {
        const [at, delta] = shift[index];
        if (time <= at) {
            const [prevAt, prevDelta] = shift[index - 1];
            return at === prevAt ? delta : prevDelta + (delta - prevDelta) * (time - prevAt) / (at - prevAt);
        }
    }
    return shift[shift.length - 1][1];
};

const applyShift = (shift, times) => times.map((time) => time + shiftAt(shift, time));

// diferença até a fala da régua mais próxima (régua em ordem)
const nearestDiff = (reference, time) => {
    let low = 0;
    let high = reference.length;
    while (low < high) {
        const middle = (low + high) >> 1;
        if (reference[middle] < time) low = middle + 1;
        else high = middle;
    }
    let best = Infinity;
    if (low < reference.length) best = reference[low] - time;
    if (low > 0 && time - reference[low - 1] < Math.abs(best)) best = reference[low - 1] - time;
    return best;
};

const residualsOf = (reference, mapped) => mapped
    .map((time) => nearestDiff(reference, time))
    .filter((diff) => Math.abs(diff) <= TOLERANCE_MS);

const countMatches = (reference, mapped) => residualsOf(reference, mapped).length;

const median = (values) => {
    if (values.length === 0) return 0;
    const sorted = values.slice().sort((a, b) => a - b);
    const middle = Math.floor(sorted.length / 2);
    return sorted.length % 2 === 1 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
};

// soma móvel de ±HALF_BINS caixas: "quantas falas casariam com este deslocamento"
const smooth = (counts) => {
    const out = new Int32Array(counts.length);
    let sum = 0;
    for (let index = 0; index < counts.length + HALF_BINS; index++) {
        if (index < counts.length) sum += counts[index];
        if (index - 2 * HALF_BINS - 1 >= 0) sum -= counts[index - 2 * HALF_BINS - 1];
        const center = index - HALF_BINS;
        if (center >= 0) out[center] = sum;
    }
    return out;
};

// melhor deslocamento (e o segundo melhor, longe dele) de t·velocidade + base
const peakFor = (reference, candidate, scale, rangeBins = RANGE_BINS, base = 0) => {
    const counts = new Int32Array(rangeBins * 2 + 1);
    const range = rangeBins * BIN_MS;
    let first = 0;
    for (const raw of candidate) {
        const time = raw * scale + base;
        while (first < reference.length && reference[first] < time - range) first++;
        for (let index = first; index < reference.length && reference[index] <= time + range; index++) {
            counts[Math.round((reference[index] - time) / BIN_MS) + rangeBins]++;
        }
    }
    const smoothed = smooth(counts);
    let best = 0;
    for (let index = 1; index < smoothed.length; index++) if (smoothed[index] > smoothed[best]) best = index;
    let second = 0;
    for (let index = 0; index < smoothed.length; index++) {
        if (Math.abs(index - best) > EXCLUSION_BINS && smoothed[index] > second) second = smoothed[index];
    }
    return { delta: base + (best - rangeBins) * BIN_MS, score: smoothed[best], second };
};

// a melhor reta t·velocidade + deslocamento, afinada pela mediana das diferenças que casaram
const bestLinear = (reference, candidate) => {
    const peaks = SCALES.map((scale) => ({ scale, ...peakFor(reference, candidate, scale) }));
    const settle = (peak) => {
        const delta = peak.delta + median(residualsOf(reference, candidate.map((time) => time * peak.scale + peak.delta)));
        return {
            scale: peak.scale,
            delta,
            matches: countMatches(reference, candidate.map((time) => time * peak.scale + delta)),
            separation: peak.score / Math.max(1, peak.second),
        };
    };
    const normal = settle(peaks[0]);
    const top = peaks.reduce((best, peak) => (peak.score > best.score ? peak : best), peaks[0]);
    if (top === peaks[0]) return normal;
    const scaled = settle(top);
    return scaled.matches >= normal.matches * SCALE_MARGIN + 2 ? scaled : normal;
};

const linearShift = (candidate, linear) => {
    const first = candidate[0];
    const last = candidate[candidate.length - 1];
    const at = (time) => Math.round(time * linear.scale + linear.delta - time);
    return linear.scale === 1 || first === last ? [[first, Math.round(linear.delta)]] : [[first, at(first)], [last, at(last)]];
};

// Deslocamento de cada trecho em volta da medida geral. Trecho sem falas suficientes que casam
// fica sem medida própria; a mediana de 3 vizinhos tira o trecho fora da curva.
const localShift = (reference, candidate, linear) => {
    const rangeBins = Math.round(LOCAL_RANGE_MS / BIN_MS);
    const points = [];
    let windows = 0;
    const last = candidate[candidate.length - 1];
    for (let start = candidate[0]; start <= last; start += WINDOW_STEP_MS) {
        const part = candidate.filter((time) => time >= start && time < start + WINDOW_MS);
        if (part.length < MIN_LOCAL_MATCHES) continue;
        windows++;
        const peak = peakFor(reference, part, linear.scale, rangeBins, linear.delta);
        if (peak.score < MIN_LOCAL_MATCHES || peak.score < part.length * MIN_LOCAL_RATIO || peak.score < peak.second * MIN_LOCAL_SEPARATION) continue;
        const residuals = residualsOf(reference, part.map((time) => time * linear.scale + peak.delta));
        if (residuals.length < MIN_LOCAL_MATCHES) continue;
        const center = median(part);
        points.push([Math.round(center), Math.round(center * linear.scale + peak.delta + median(residuals) - center)]);
    }
    const coverage = windows > 0 ? points.length / windows : 0;
    if (points.length < 3) return { points: null, coverage };
    return {
        points: points.map(([at], index) => [at, Math.round(median(points.slice(Math.max(0, index - 1), index + 2).map(([, delta]) => delta)))]),
        coverage,
    };
};

// Entre dois trechos com deslocamentos diferentes, o degrau vai para a pausa entre falas que
// casa mais falas (em vez de uma rampa de 1 min no meio das falas).
const sharpenSteps = (reference, candidate, points) => {
    const out = [points[0]];
    for (let index = 1; index < points.length; index++) {
        const [leftAt, leftDelta] = points[index - 1];
        const [rightAt, rightDelta] = points[index];
        if (Math.abs(rightDelta - leftDelta) > TOLERANCE_MS) {
            const between = candidate.filter((time) => time > leftAt && time < rightAt);
            const fits = (time, delta) => (Math.abs(nearestDiff(reference, time + delta)) <= TOLERANCE_MS ? 1 : 0);
            const left = between.map((time) => fits(time, leftDelta));
            const right = between.map((time) => fits(time, rightDelta));
            let total = right.reduce((sum, value) => sum + value, 0);
            let best = { total, split: 0, gap: between.length > 0 ? between[0] - leftAt : 0 };
            for (let split = 1; split <= between.length; split++) {
                total += left[split - 1] - right[split - 1];
                const gap = (split < between.length ? between[split] : rightAt) - between[split - 1];
                if (total > best.total || (total === best.total && gap > best.gap)) best = { total, split, gap };
            }
            const before = best.split > 0 ? between[best.split - 1] : leftAt;
            const after = best.split < between.length ? between[best.split] : rightAt;
            if (before > leftAt) out.push([before, leftDelta]);
            if (after < rightAt) out.push([after, rightDelta]);
        }
        out.push(points[index]);
    }
    // patamar: só a primeira e a última marca
    return out.filter(([, delta], index) => (
        index === 0 || index === out.length - 1 || delta !== out[index - 1][1] || delta !== out[index + 1][1]
    ));
};

/**
 * Quanto a legenda precisa andar para casar com a régua.
 * @param {number[]} reference instantes das falas da régua (ms, em ordem)
 * @param {number[]} candidate instantes das falas da legenda (ms, em ordem)
 * @returns {{ confident: boolean, shift: Array<[number, number]>, matches: number, ratio: number, separation: number }}
 *   shift: [[instante da legenda, ms a somar], ...] (positivo = atrasa a legenda); entre as
 *   marcas, interpolação linear; antes da primeira e depois da última, o valor da ponta.
 */
const alignCues = (reference, candidate) => {
    const none = { confident: false, shift: [], matches: 0, ratio: 0, separation: 0 };
    if (!Array.isArray(reference) || !Array.isArray(candidate) || reference.length < MIN_MATCHES || candidate.length < MIN_MATCHES) return none;
    const linear = bestLinear(reference, candidate);
    let shift = linearShift(candidate, linear);
    let matches = linear.matches;
    let coverage = 1;
    const local = localShift(reference, candidate, linear);
    if (local.points !== null) {
        const pieces = sharpenSteps(reference, candidate, local.points);
        const piecesMatches = countMatches(reference, applyShift(pieces, candidate));
        if (piecesMatches >= matches * PIECEWISE_GAIN + 2) {
            shift = pieces;
            matches = piecesMatches;
            coverage = local.coverage;
        }
    }
    const mapped = applyShift(shift, candidate);
    const worst = Math.max(...NULL_SHIFTS_MS.map((offset) => countMatches(reference, mapped.map((time) => time + offset))));
    const ratio = matches / Math.min(reference.length, candidate.length);
    const separation = matches / Math.max(1, worst);
    return {
        confident: matches >= MIN_MATCHES && ratio >= MIN_RATIO && separation >= MIN_SEPARATION && coverage >= MIN_COVERAGE,
        shift,
        matches,
        ratio,
        separation,
        peakSeparation: linear.separation,
        coverage,
    };
};

/** As duas legendas têm o mesmo tempo (no máximo `maxMs` de diferença em qualquer ponto)? */
const sameTiming = (first, second, maxMs) => {
    const result = alignCues(first, second);
    return result.confident && result.shift.every(([, delta]) => Math.abs(delta) <= maxMs);
};

module.exports = { parseCueStarts, alignCues, sameTiming, shiftAt, applyShift, TOLERANCE_MS };
