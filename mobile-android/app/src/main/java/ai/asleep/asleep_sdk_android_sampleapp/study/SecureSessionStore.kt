package ai.asleep.asleep_sdk_android_sampleapp.study

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/** App-private ciphertext, protected by a non-exportable Android Keystore key. */
class SecureSessionStore(context: Context, storageName: String = "verified_study_session", private val keyAlias: String = "ureca_verified_session_v1") {
    private val prefs = (context.applicationContext ?: context).getSharedPreferences(storageName, Context.MODE_PRIVATE)
    private val keyStore = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
    private fun key(): SecretKey {
        (keyStore.getKey(keyAlias, null) as? SecretKey)?.let { return it }
        val generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore")
        generator.init(KeyGenParameterSpec.Builder(keyAlias, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).setKeySize(256).build())
        return generator.generateKey()
    }
    @Synchronized fun save(token: String, expiresInSeconds: Long) {
        require(token.matches(Regex("^[A-Za-z0-9_-]{43}$")) && expiresInSeconds in 1..2592000)
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.ENCRYPT_MODE, key())
        val encrypted = cipher.doFinal(token.toByteArray(Charsets.UTF_8))
        val deadline = System.currentTimeMillis() + expiresInSeconds * 1000
        check(prefs.edit().putString("ciphertext", Base64.encodeToString(encrypted, Base64.NO_WRAP))
            .putString("nonce", Base64.encodeToString(cipher.iv, Base64.NO_WRAP)).putLong("expires_at", deadline).commit())
    }
    @Synchronized fun token(): String? {
        if (prefs.getLong("expires_at", 0) <= System.currentTimeMillis()) { clear(); return null }
        return try {
            val data = Base64.decode(prefs.getString("ciphertext", null) ?: return null, Base64.NO_WRAP)
            val iv = Base64.decode(prefs.getString("nonce", null) ?: return null, Base64.NO_WRAP)
            val cipher = Cipher.getInstance("AES/GCM/NoPadding")
            cipher.init(Cipher.DECRYPT_MODE, key(), GCMParameterSpec(128, iv))
            cipher.doFinal(data).toString(Charsets.UTF_8).takeIf { it.matches(Regex("^[A-Za-z0-9_-]{43}$")) }
        } catch (_: Exception) { clear(); null }
    }
    @Synchronized fun clear() { prefs.edit().clear().commit() }

}

