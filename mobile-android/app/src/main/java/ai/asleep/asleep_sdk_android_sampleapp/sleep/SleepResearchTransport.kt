package ai.asleep.asleep_sdk_android_sampleapp.sleep

import com.google.gson.Gson
import com.google.gson.JsonObject
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import java.io.IOException

/** Synchronous transport: invoke off the main thread and only with a verified credential. */
class SleepResearchTransport(private val baseUrl: String, private val token: String,
    private val client: OkHttpClient = OkHttpClient.Builder().followRedirects(false).followSslRedirects(false).build(),
    private val onUnauthorized: () -> Unit = {}) : EventTransport {
    private val gson = Gson()
    private fun post(sessionId: String, suffix: String, payload: Any): Boolean {
        if (!baseUrl.startsWith("https://") || token.isBlank() ||
            !sessionId.matches(Regex("^[0-9a-fA-F-]{36}$"))) return false
        val body = gson.toJson(payload).toRequestBody("application/json; charset=utf-8".toMediaType())
        val request = try { Request.Builder().url("${baseUrl.trimEnd('/')}/sessions/$sessionId/$suffix")
            .header("Authorization", "Bearer $token").post(body).build() } catch (_: IllegalArgumentException) { return false }
        return try { client.newCall(request).execute().use { response ->
            if (response.code == 401) { onUnauthorized(); false } else if (!response.isSuccessful) false else {
                val result = gson.fromJson(response.body?.string(), JsonObject::class.java)
                when (suffix) {
                    "summary" -> result?.get("accepted")?.asBoolean == true
                    "finalize" -> result?.get("status")?.asString == "incomplete"
                    "refresh-report" -> result?.get("status")?.asString == "available"
                    "complete" -> result?.get("status")?.asString == "completed"
                    else -> false
                }
            }
        } } catch (_: IOException) { false } catch (_: RuntimeException) { false }
    }
    data class VerifiedBinding(val sessionId: String, val sdkUserId: String, val sdkSessionId: String, val studyGroup: String)
    /** The server verifies ownership through Asleep; IDs from local storage alone never authenticate. */
    fun bindSession(localId: String, sdkUserId: String, sdkSessionId: String, volume: Float): VerifiedBinding? {
        if (!baseUrl.startsWith("https://") || token.isBlank() || !localId.matches(Regex("^[0-9a-fA-F-]{36}$")) ||
            sdkUserId.isBlank() || sdkSessionId.isBlank() || volume !in 0f..1f) return null
        val body = gson.toJson(mapOf("id" to localId, "sdkSessionId" to sdkSessionId,
            "initialPlayerVolume" to volume, "platform" to "android"))
            .toRequestBody("application/json; charset=utf-8".toMediaType())
        val request = try { Request.Builder().url("${baseUrl.trimEnd('/')}/sessions/bind")
            .header("Authorization", "Bearer $token").post(body).build() } catch (_: IllegalArgumentException) { return null }
        return try { client.newCall(request).execute().use { response ->
            if (response.code == 401) { onUnauthorized(); return null }
            if (!response.isSuccessful) return null
            val json = gson.fromJson(response.body?.string(), JsonObject::class.java) ?: return null
            val returnedId = json.get("sessionId")?.asString ?: return null
            val returnedUser = json.get("sdkUserId")?.asString ?: return null
            val returnedSdk = json.get("sdkSessionId")?.asString ?: return null
            val group = json.get("studyGroup")?.asString ?: return null
            if (returnedId != localId || returnedUser != sdkUserId || returnedSdk != sdkSessionId ||
                group !in listOf("CONTROL", "STANDARD_TMR", "ADAPTIVE_TMR") ||
                json.get("playbackAuthorized")?.asBoolean != false) return null
            VerifiedBinding(returnedId, returnedUser, returnedSdk, group)
        } } catch (_: IOException) { null } catch (_: RuntimeException) { null }
    }
    fun sendSummary(sessionId: String, sdkId: String, retrievedAt: String, sdkVersion: String?, fields: Map<String, Any?>): Boolean =
        post(sessionId, "summary", mapOf("sdkSessionId" to sdkId, "retrievedAt" to retrievedAt, "sdkVersion" to sdkVersion, "availableFields" to fields))
    fun refreshReport(sessionId: String): Boolean = post(sessionId, "refresh-report", emptyMap<String, String>())
    fun completeSession(sessionId: String): Boolean = post(sessionId, "complete", emptyMap<String, String>())
    fun finalizeIncomplete(sessionId: String, endedAt: String): Boolean =
        post(sessionId, "finalize", mapOf("status" to "incomplete", "endedAt" to endedAt))
    override fun send(sessionId: String, events: List<PendingEvent>): Boolean {
        if (!baseUrl.startsWith("https://") || token.isBlank() ||
            !sessionId.matches(Regex("^[0-9a-fA-F-]{36}$"))) return false
        val body = gson.toJson(mapOf("events" to events)).toRequestBody("application/json; charset=utf-8".toMediaType())
        val request = try { Request.Builder().url("${baseUrl.trimEnd('/')}/sessions/$sessionId/events")
            .header("Authorization", "Bearer $token").post(body).build() } catch (_: IllegalArgumentException) { return false }
        return try {
            client.newCall(request).execute().use { response ->
                if (response.code == 401) { onUnauthorized(); false } else if (!response.isSuccessful) false else {
                    val result = gson.fromJson(response.body?.string(), JsonObject::class.java)
                    result?.get("accepted")?.asInt == events.size
                }
            }
        } catch (_: IOException) { false } catch (_: RuntimeException) { false }
    }
}




