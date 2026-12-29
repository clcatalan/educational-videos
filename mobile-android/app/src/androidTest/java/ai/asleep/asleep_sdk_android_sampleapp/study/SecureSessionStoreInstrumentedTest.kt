package ai.asleep.asleep_sdk_android_sampleapp.study

import android.content.Context
import android.content.ContextWrapper
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import java.security.KeyStore
import java.util.UUID

@RunWith(AndroidJUnit4::class)
class SecureSessionStoreInstrumentedTest {
    @Test fun storeAcceptsContextWithoutApplicationContext() {
        val context = InstrumentationRegistry.getInstrumentation().targetContext.applicationContext
        val wrapper = object : ContextWrapper(context) { override fun getApplicationContext(): Context? = null }
        val suffix = UUID.randomUUID().toString()
        val name = "test-session-$suffix"; val alias = "test-key-$suffix"
        val token = "B".repeat(43)
        try {
            SecureSessionStore(wrapper, name, alias).save(token, 60)
            assertEquals(token, SecureSessionStore(context, name, alias).token())
        } finally {
            context.getSharedPreferences(name, 0).edit().clear().commit()
            KeyStore.getInstance("AndroidKeyStore").apply { load(null); deleteEntry(alias) }
        }
    }
    @Test fun encryptsAndRestoresOnlyTheTestSession() {
        val context=InstrumentationRegistry.getInstrumentation().targetContext.applicationContext
        val suffix=UUID.randomUUID().toString()
        val name="test-session-$suffix";val alias="test-key-$suffix"
        val token="A".repeat(43)
        try {
            SecureSessionStore(context,name,alias).apply { save(token,60);assertEquals(token,token()) }
            assertNotEquals(token,context.getSharedPreferences(name,0).getString("ciphertext",null))
            SecureSessionStore(context,name,alias).apply { assertEquals(token,token());clear();assertNull(token()) }
        } finally {
            context.getSharedPreferences(name,0).edit().clear().commit()
            KeyStore.getInstance("AndroidKeyStore").apply { load(null);deleteEntry(alias) }
        }
    }
}
