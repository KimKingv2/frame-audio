package top.kimkingv2.frameaudio;

import android.content.Context;
import android.content.SharedPreferences;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;

import org.json.JSONObject;

import java.nio.charset.StandardCharsets;
import java.security.KeyStore;

import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/**
 * Stores only the Audio Local OpenList base URL and API token.
 * The AES key is non-exportable and managed by Android Keystore; preferences
 * contain AES-GCM ciphertext and IV, never plaintext credentials.
 */
final class EncryptedLocalOpenListStore {
    private static final String KEYSTORE = "AndroidKeyStore";
    private static final String KEY_ALIAS = "top.kimkingv2.frameaudio.local-openlist.v1";
    private static final String PREFS = "frame_audio_local_openlist_secure";
    private static final String PREF_CIPHERTEXT = "credentials_v1";
    private static final String CIPHER = "AES/GCM/NoPadding";
    private static final int GCM_TAG_BITS = 128;

    private EncryptedLocalOpenListStore() {}

    static synchronized void save(Context context, String baseUrl, String token) throws Exception {
        JSONObject payload = new JSONObject();
        payload.put("baseUrl", baseUrl);
        payload.put("token", token);

        Cipher cipher = Cipher.getInstance(CIPHER);
        cipher.init(Cipher.ENCRYPT_MODE, getOrCreateKey(true));
        byte[] iv = cipher.getIV();
        byte[] ciphertext = cipher.doFinal(payload.toString().getBytes(StandardCharsets.UTF_8));

        String stored = "v1:"
                + Base64.encodeToString(iv, Base64.NO_WRAP)
                + ":"
                + Base64.encodeToString(ciphertext, Base64.NO_WRAP);
        boolean committed = preferences(context).edit()
                .putString(PREF_CIPHERTEXT, stored)
                .commit();
        if (!committed) throw new IllegalStateException("無法保存 Audio Local OpenList 加密憑證。");
    }

    static synchronized JSONObject read(Context context) {
        String stored = preferences(context).getString(PREF_CIPHERTEXT, null);
        if (stored == null || stored.isEmpty()) return null;
        try {
            String[] parts = stored.split(":", 3);
            if (parts.length != 3 || !"v1".equals(parts[0])) {
                throw new IllegalArgumentException("Unsupported encrypted credential format.");
            }
            byte[] iv = Base64.decode(parts[1], Base64.NO_WRAP);
            byte[] ciphertext = Base64.decode(parts[2], Base64.NO_WRAP);
            Cipher cipher = Cipher.getInstance(CIPHER);
            cipher.init(Cipher.DECRYPT_MODE, getOrCreateKey(false),
                    new GCMParameterSpec(GCM_TAG_BITS, iv));
            JSONObject payload = new JSONObject(
                    new String(cipher.doFinal(ciphertext), StandardCharsets.UTF_8));
            if (payload.optString("baseUrl", "").trim().isEmpty()
                    || payload.optString("token", "").trim().isEmpty()) {
                throw new IllegalArgumentException("Stored credential payload is incomplete.");
            }
            return payload;
        } catch (Exception error) {
            clear(context);
            return null;
        }
    }

    static synchronized void clear(Context context) {
        preferences(context).edit().remove(PREF_CIPHERTEXT).commit();
        try {
            KeyStore keyStore = KeyStore.getInstance(KEYSTORE);
            keyStore.load(null);
            if (keyStore.containsAlias(KEY_ALIAS)) keyStore.deleteEntry(KEY_ALIAS);
        } catch (Exception ignored) {
            // The encrypted preference is already removed; a stale alias is harmless.
        }
    }

    private static SharedPreferences preferences(Context context) {
        return context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    private static SecretKey getOrCreateKey(boolean createIfMissing) throws Exception {
        KeyStore keyStore = KeyStore.getInstance(KEYSTORE);
        keyStore.load(null);
        if (keyStore.containsAlias(KEY_ALIAS)) {
            return (SecretKey) keyStore.getKey(KEY_ALIAS, null);
        }
        if (!createIfMissing) throw new IllegalStateException("Audio Local OpenList Keystore key is missing.");
        KeyGenerator generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, KEYSTORE);
        KeyGenParameterSpec spec = new KeyGenParameterSpec.Builder(
                KEY_ALIAS,
                KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setRandomizedEncryptionRequired(true)
                .setKeySize(256)
                .build();
        generator.init(spec);
        return generator.generateKey();
    }
}
