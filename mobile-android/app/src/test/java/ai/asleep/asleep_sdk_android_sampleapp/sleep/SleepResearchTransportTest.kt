package ai.asleep.asleep_sdk_android_sampleapp.sleep

import okhttp3.OkHttpClient
import okhttp3.Protocol
import okhttp3.Response
import okhttp3.ResponseBody.Companion.toResponseBody
import okio.Buffer
import org.junit.Assert.*
import org.junit.Test
import java.io.IOException

class SleepResearchTransportTest {
    private val id = "f4513814-55d5-49e4-a17e-9095e2e27d04"
    private val event = PendingEvent("68e4be61-34f7-45f3-90ea-8626586c219a", "volume", "2026-01-01T00:00:00Z", mapOf("reason" to "manual"))

    @Test fun authenticatedRequestUsesBoundServerSessionAndRequiresFullAcknowledgement() {
        var path = ""; var auth = ""; var body = ""
        val client = OkHttpClient.Builder().addInterceptor { chain ->
            val req = chain.request(); path = req.url.encodedPath; auth = req.header("Authorization") ?: ""
            body = Buffer().also { req.body!!.writeTo(it) }.readUtf8()
            Response.Builder().request(req).protocol(Protocol.HTTP_1_1).code(200).message("OK")
                .body("{\"accepted\":1,\"inserted\":0}".toResponseBody()).build()
        }.build()
        val transport = SleepResearchTransport("https://example.test/api/research", "token", client)
        assertTrue(transport.send(id, listOf(event)))
        assertEquals("/api/research/sessions/$id/events", path); assertEquals("Bearer token", auth)
        assertTrue(body.contains(event.id))
        assertFalse(SleepResearchTransport("http://example.test", "token", client).send(id, listOf(event)))
    }
    @Test fun transportFailureAndUnauthorizedRetainEvents() {
        val offline = OkHttpClient.Builder().addInterceptor { throw IOException("offline") }.build()
        assertFalse(SleepResearchTransport("https://example.test", "token", offline).send(id, listOf(event)))
        var expired = false
        val denied = OkHttpClient.Builder().addInterceptor { chain ->
            Response.Builder().request(chain.request()).protocol(Protocol.HTTP_1_1).code(401).message("Unauthorized")
                .body("{}".toResponseBody()).build()
        }.build()
        assertFalse(SleepResearchTransport("https://example.test", "token", denied) { expired = true }.send(id, listOf(event)))
        assertTrue(expired)
    }
    @Test fun summaryRequiresExplicitAcknowledgement() {
        var accepted = false
        val client = OkHttpClient.Builder().addInterceptor { chain ->
            Response.Builder().request(chain.request()).protocol(Protocol.HTTP_1_1).code(200).message("OK")
                .body((if (accepted) "{\"accepted\":true}" else "{}").toResponseBody()).build()
        }.build()
        val transport = SleepResearchTransport("https://example.test", "token", client)
        assertFalse(transport.sendSummary(id, "sdk", "2026-01-01T00:00:00Z", "3.2.1", mapOf("sessionId" to "sdk")))
        accepted = true
        assertTrue(transport.sendSummary(id, "sdk", "2026-01-01T00:00:00Z", "3.2.1", mapOf("sessionId" to "sdk")))
    }
    @Test fun reportRefreshRetriesPendingAndAcknowledgesAvailable() {
        var ready = false
        val client = OkHttpClient.Builder().addInterceptor { chain ->
            val body = if (ready) "{\"status\":\"available\"}" else "{\"status\":\"pending\"}"
            Response.Builder().request(chain.request()).protocol(Protocol.HTTP_1_1)
                .code(if (ready) 200 else 202).message("OK").body(body.toResponseBody()).build()
        }.build()
        val transport = SleepResearchTransport("https://example.test/api/research", "token", client)
        assertFalse(transport.refreshReport(id))
        ready = true
        assertTrue(transport.refreshReport(id))
    }
    @Test fun bindingRequiresMatchingServerIdentityAndDisabledPlayback() {
        var user = "sdk-user"; var playback = false
        val client = OkHttpClient.Builder().addInterceptor { chain ->
            val body = "{\"sessionId\":\"$id\",\"sdkUserId\":\"$user\",\"sdkSessionId\":\"sdk-session\",\"studyGroup\":\"CONTROL\",\"playbackAuthorized\":$playback}"
            Response.Builder().request(chain.request()).protocol(Protocol.HTTP_1_1).code(201).message("OK").body(body.toResponseBody()).build()
        }.build()
        val transport = SleepResearchTransport("https://example.test/api/research", "token", client)
        assertEquals("CONTROL", transport.bindSession(id,"sdk-user","sdk-session",0.5f)?.studyGroup)
        user = "other-user"; assertNull(transport.bindSession(id,"sdk-user","sdk-session",0.5f))
        user = "sdk-user"; playback = true; assertNull(transport.bindSession(id,"sdk-user","sdk-session",0.5f))
    }
}

