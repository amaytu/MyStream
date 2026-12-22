// Copyright (C) 2026 MyStream contributors — GPL-2.0

package app.mystream.tv;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.Context;
import android.content.SharedPreferences;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.text.InputType;
import android.util.Base64;
import android.util.Log;
import android.widget.CheckBox;
import android.widget.EditText;
import android.widget.LinearLayout;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.DataInputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.KeyStore;
import java.util.Calendar;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;

import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/**
 * Contas de legenda desta TV (Ajustes > Legendas em português). A senha e a chave são digitadas
 * numa janela do Android, ficam cifradas com uma chave do Android Keystore e nunca passam pela
 * página, pelo APK nem pela sincronização com o Google.
 */
final class SubtitleAccounts {
    private static final String TAG = "MyStreamSubtitles";
    private static final String KEY_ALIAS = "mystream.subtitles";
    // a página espera um pouco mais que isto; um site lento não segura o outro
    private static final long SEARCH_MS = 4200;
    private static final long PAUSE_MS = 60 * 1000;

    static final String LEGENDAS = "legendas";
    static final String SUBSOURCE = "subsource";

    private static SubtitleAccounts instance;

    private final Context context;
    private final SharedPreferences prefs;
    private final SubtitleProviders providers = new SubtitleProviders();
    private final ExecutorService workers = Executors.newCachedThreadPool();
    private final Site legendas;
    private final Site subSource;

    /** Estado de um site: off | checking | on | error (error: conta recusada, espera a pessoa). */
    private static final class Site {
        volatile String state;
        volatile String error = "";
        volatile long pausedUntil;
        volatile int attempt;

        Site(boolean saved) {
            state = saved ? "on" : "off";
        }

        boolean ready() {
            return "on".equals(state) && System.currentTimeMillis() >= pausedUntil;
        }
    }

    private interface Search {
        JSONArray run() throws IOException;
    }

    private SubtitleAccounts(Context context) {
        this.context = context.getApplicationContext();
        this.prefs = this.context.getSharedPreferences("mystream.subtitles", Context.MODE_PRIVATE);
        this.legendas = new Site(prefs.contains("legendasPassword"));
        this.subSource = new Site(prefs.contains("subSourceKey"));
    }

    static synchronized SubtitleAccounts get(Context context) {
        if (instance == null) instance = new SubtitleAccounts(context);
        return instance;
    }

    // ---------------------------------------------------------------- Ajustes

    /** { legendas: { state, account, error, limited }, subsource: { … } } */
    String statusJson() {
        try {
            return new JSONObject()
                    .put(LEGENDAS, status(legendas).put("account", prefs.getString("legendasEmail", "")))
                    .put(SUBSOURCE, status(subSource))
                    .toString();
        } catch (JSONException error) {
            return "{}";
        }
    }

    private static JSONObject status(Site site) throws JSONException {
        // pausa curta (muitos pedidos no minuto) não interessa a quem lê; o limite do dia, sim
        boolean limited = site.pausedUntil - System.currentTimeMillis() > PAUSE_MS;
        return new JSONObject().put("state", site.state).put("error", site.error).put("limited", limited);
    }

    void openDialog(Activity activity, String name) {
        if (activity.isFinishing()) return;
        boolean isLegendas = LEGENDAS.equals(name);
        if (!isLegendas && !SUBSOURCE.equals(name)) return;
        float density = activity.getResources().getDisplayMetrics().density;
        LinearLayout form = new LinearLayout(activity);
        form.setOrientation(LinearLayout.VERTICAL);
        form.setPadding(Math.round(24 * density), Math.round(8 * density), Math.round(24 * density), 0);

        EditText email = new EditText(activity);
        email.setHint("E-mail");
        email.setSingleLine(true);
        email.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_EMAIL_ADDRESS);
        email.setText(prefs.getString("legendasEmail", ""));
        if (isLegendas) form.addView(email);

        int hidden = InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_PASSWORD;
        int visible = InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_VISIBLE_PASSWORD;
        EditText secret = new EditText(activity);
        secret.setHint(isLegendas ? "Senha" : "Chave da API");
        secret.setSingleLine(true);
        secret.setInputType(hidden);
        form.addView(secret);

        CheckBox show = new CheckBox(activity);
        show.setText(isLegendas ? "Mostrar a senha" : "Mostrar a chave");
        show.setOnCheckedChangeListener((view, checked) -> {
            secret.setInputType(checked ? visible : hidden);
            secret.setSelection(secret.length());
        });
        form.addView(show);

        new AlertDialog.Builder(activity, android.R.style.Theme_DeviceDefault_Dialog_Alert)
                .setTitle(isLegendas ? "Entrar no Legendas.net" : "Chave do SubSource")
                .setView(form)
                .setPositiveButton(isLegendas ? "Entrar" : "Salvar", (dialog, which) -> {
                    String typed = secret.getText().toString();
                    if (isLegendas) loginLegendas(email.getText().toString().trim(), typed);
                    else saveSubSource(typed.trim());
                })
                .setNegativeButton("Cancelar", null)
                .show();
    }

    private void loginLegendas(String email, String password) {
        if (email.isEmpty() || password.isEmpty()) return;
        connect(legendas, () -> providers.legendasLogin(email, password),
                () -> prefs.edit().putString("legendasEmail", email).putString("legendasPassword", encrypt(password)).apply());
    }

    private void saveSubSource(String key) {
        if (!key.matches("[\\x21-\\x7E]+")) {
            if (!key.isEmpty()) {
                subSource.error = "A chave tem um caractere inválido.";
                subSource.state = "error";
            }
            return;
        }
        connect(subSource, () -> providers.subSourceCheck(key),
                () -> prefs.edit().putString("subSourceKey", encrypt(key)).apply());
    }

    private interface Step {
        void run() throws IOException, GeneralSecurityException;
    }

    // só guarda depois que o site aceitou
    private void connect(Site site, Step check, Step save) {
        int attempt = ++site.attempt;
        site.error = "";
        site.state = "checking";
        workers.execute(() -> {
            String error = null;
            try {
                check.run();
                if (attempt != site.attempt) return; // saiu ou tentou de novo enquanto conferia
                save.run();
            } catch (SubtitleProviders.RefusedException refused) {
                error = refused.getMessage();
            } catch (SubtitleProviders.LimitException limit) {
                error = "Muitas tentativas. Espere um minuto e tente de novo.";
            } catch (IOException network) {
                Log.w(TAG, "conta de legenda", network);
                error = "Não deu para falar com o site. Confira a internet e tente de novo.";
            } catch (GeneralSecurityException keystore) {
                Log.e(TAG, "Android Keystore", keystore);
                error = "Esta TV não conseguiu guardar a senha com segurança.";
            }
            if (attempt != site.attempt) return;
            site.pausedUntil = 0;
            site.error = error == null ? "" : error;
            site.state = error == null ? "on" : "error";
        });
    }

    void remove(String name) {
        if (LEGENDAS.equals(name)) {
            clear(legendas);
            providers.legendasForget();
            prefs.edit().remove("legendasEmail").remove("legendasPassword").apply();
        } else if (SUBSOURCE.equals(name)) {
            clear(subSource);
            prefs.edit().remove("subSourceKey").apply();
        }
    }

    private static void clear(Site site) {
        site.attempt++;
        site.pausedUntil = 0;
        site.error = "";
        site.state = "off";
    }

    // ---------------------------------------------------------------- busca e download

    /** Responde com o evento mystream-account-subtitles { requestId, subtitles: [{ url, release, hi }] }. */
    void search(int requestId, String videoId) {
        SubtitleProviders.Title title = SubtitleProviders.Title.of(videoId);
        workers.execute(() -> {
            JSONArray found = new JSONArray();
            if (title != null) {
                CountDownLatch pending = new CountDownLatch(2);
                start(legendas, pending, found, () -> providers.legendasSearch(title, prefs.getString("legendasEmail", ""), secret("legendasPassword")));
                start(subSource, pending, found, () -> providers.subSourceSearch(title, secret("subSourceKey")));
                try {
                    pending.await(SEARCH_MS, TimeUnit.MILLISECONDS);
                } catch (InterruptedException interrupted) {
                    Thread.currentThread().interrupt();
                }
            }
            synchronized (found) {
                Log.i(TAG, "contas de legenda: " + found.length() + " do Brasil para " + videoId);
                MainActivity.dispatchEvent("mystream-account-subtitles", "{\"requestId\":" + requestId + ",\"subtitles\":" + found + "}");
            }
        });
    }

    private void start(Site site, CountDownLatch pending, JSONArray found, Search search) {
        if (!site.ready()) {
            pending.countDown();
            return;
        }
        workers.execute(() -> {
            try {
                JSONArray list = search.run();
                synchronized (found) {
                    for (int i = 0; i < list.length(); i++) found.put(list.opt(i));
                }
            } catch (IOException | RuntimeException error) {
                failed(site, error);
            } finally {
                pending.countDown();
            }
        });
    }

    /** Baixa uma legenda mystream-sub://. A mesma não gasta o limite do dia duas vezes. */
    byte[] download(String url) throws IOException {
        File dir = new File(context.getCacheDir(), "account-subtitles");
        File saved = new File(dir, Base64.encodeToString(sha256(url), Base64.URL_SAFE | Base64.NO_WRAP | Base64.NO_PADDING));
        if (saved.length() > 0) return read(saved);
        Site site = SubtitleProviders.isLegendas(url) ? legendas : subSource;
        if (!site.ready()) throw new IOException("conta de legenda indisponível agora");
        byte[] bytes;
        try {
            bytes = providers.download(url, prefs.getString("legendasEmail", null), secret("legendasPassword"), secret("subSourceKey"));
        } catch (IOException error) {
            failed(site, error);
            throw error;
        }
        dir.mkdirs();
        File part = new File(dir, saved.getName() + "." + Thread.currentThread().getId());
        try (FileOutputStream out = new FileOutputStream(part)) {
            out.write(bytes);
        } catch (IOException full) {
            Log.w(TAG, "sem espaço para guardar a legenda", full);
        }
        if (part.length() != bytes.length || !part.renameTo(saved)) part.delete();
        return bytes;
    }

    private static byte[] read(File file) throws IOException {
        byte[] bytes = new byte[(int) file.length()];
        try (DataInputStream input = new DataInputStream(new FileInputStream(file))) {
            input.readFully(bytes);
        }
        return bytes;
    }

    private static void failed(Site site, Exception error) {
        Log.w(TAG, "conta de legenda", error);
        if (error instanceof SubtitleProviders.RefusedException) {
            // senha trocada ou chave apagada: para de tentar e mostra nos Ajustes
            site.error = error.getMessage();
            site.state = "error";
        } else if (error instanceof SubtitleProviders.LimitException) {
            site.pausedUntil = ((SubtitleProviders.LimitException) error).daily ? midnight() : System.currentTimeMillis() + PAUSE_MS;
        }
    }

    private static long midnight() {
        Calendar day = Calendar.getInstance();
        day.add(Calendar.DAY_OF_MONTH, 1);
        day.set(Calendar.HOUR_OF_DAY, 0);
        day.set(Calendar.MINUTE, 0);
        day.set(Calendar.SECOND, 0);
        day.set(Calendar.MILLISECOND, 0);
        return day.getTimeInMillis();
    }

    private static byte[] sha256(String text) {
        try {
            return java.security.MessageDigest.getInstance("SHA-256").digest(text.getBytes(StandardCharsets.UTF_8));
        } catch (GeneralSecurityException impossible) {
            throw new IllegalStateException(impossible);
        }
    }

    // ---------------------------------------------------------------- cifra

    private static SecretKey key() throws GeneralSecurityException, IOException {
        KeyStore store = KeyStore.getInstance("AndroidKeyStore");
        store.load(null);
        SecretKey existing = (SecretKey) store.getKey(KEY_ALIAS, null);
        if (existing != null) return existing;
        KeyGenerator generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
        generator.init(new KeyGenParameterSpec.Builder(KEY_ALIAS, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .build());
        return generator.generateKey();
    }

    private static synchronized String encrypt(String text) throws GeneralSecurityException, IOException {
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.ENCRYPT_MODE, key());
        byte[] body = cipher.doFinal(text.getBytes(StandardCharsets.UTF_8));
        return Base64.encodeToString(cipher.getIV(), Base64.NO_WRAP) + ":" + Base64.encodeToString(body, Base64.NO_WRAP);
    }

    /** Senha ou chave guardada; null se não há. */
    private String secret(String name) throws IOException {
        String saved = prefs.getString(name, null);
        if (saved == null) return null;
        try {
            String[] parts = saved.split(":");
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.DECRYPT_MODE, key(), new GCMParameterSpec(128, Base64.decode(parts[0], Base64.NO_WRAP)));
            return new String(cipher.doFinal(Base64.decode(parts[1], Base64.NO_WRAP)), StandardCharsets.UTF_8);
        } catch (GeneralSecurityException | RuntimeException error) {
            Log.e(TAG, "não deu para ler a conta guardada", error);
            throw new SubtitleProviders.RefusedException("Entre de novo nesta TV.");
        }
    }
}
