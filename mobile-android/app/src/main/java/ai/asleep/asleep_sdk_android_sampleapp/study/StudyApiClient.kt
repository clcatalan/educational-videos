package ai.asleep.asleep_sdk_android_sampleapp.study

import android.content.Context
import com.google.gson.Gson
import com.google.gson.JsonObject
import okhttp3.Call
import okhttp3.Callback
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.Response
import java.io.IOException

data class LatestStudy(val lectureId:Int,val title:String,val quizUrl:String?,val watchedAt:String,val studyGroup:String?,val cueId:String?,val cueUrl:String?)

/** Returns null for unmet prerequisites and rejects malformed or playback-authorizing replies. */
internal fun parseRecordingReadiness(data: JsonObject): String? {
    val ready=data.getAsJsonPrimitive("ready") ?: throw IllegalArgumentException()
    val audio=data.getAsJsonPrimitive("playbackAuthorized") ?: throw IllegalArgumentException()
    if(!ready.isBoolean || !audio.isBoolean || audio.asBoolean) throw IllegalArgumentException()
    if(!ready.asBoolean) return null
    val id=data.get("sdkUserId")?.takeIf { it.isJsonPrimitive && it.asJsonPrimitive.isString }?.asString ?: throw IllegalArgumentException()
    if(id.isBlank() || id.length>255 || id!=id.trim()) throw IllegalArgumentException()
    return id
}

class StudyApiClient(context: Context, private val baseUrl: String,
    private val client: OkHttpClient = OkHttpClient.Builder().followRedirects(false).followSslRedirects(false).build(),
    private val gson: Gson = Gson()) {
    private val store = SecureSessionStore(context)
    fun loginAndLoadLatestStudy(username: String, onSuccess:(LatestStudy)->Unit, onError:(String)->Unit) {
        if (!baseUrl.startsWith("https://")) { onError("A secure HTTPS study server is required."); return }
        val existing=store.token()
        if(existing!=null) { loadIdentity(existing,onSuccess,onError); return }
        if(username.isBlank()) { onError("Enter your one-time invitation code."); return }
        val body=gson.toJson(mapOf("invitation" to username)).toRequestBody(JSON_MEDIA_TYPE)
        val request=Request.Builder().url("$baseUrl/api/auth/redeem").post(body).build()
        client.newCall(request).enqueue(object:Callback {
            override fun onFailure(call:Call,e:IOException)=onError("Unable to reach the study server.")
            override fun onResponse(call:Call,response:Response) { response.use {
                if(!it.isSuccessful) {onError("Unable to redeem the invitation.");return}
                try {val json=gson.fromJson(it.body?.string(),JsonObject::class.java);val token=json.get("token").asString
                    store.save(token,json.get("expiresInSeconds").asLong);loadIdentity(token,onSuccess,onError)
                } catch(_:Exception){store.clear();onError("Unable to securely establish the session.")}
            } }
        })
    }
    /** Only the authenticated server may select the SDK identity. */
    fun loadProvisionedSdkIdentity(onSuccess: (String) -> Unit, onError: (String) -> Unit) {
        if (!baseUrl.startsWith("https://")) { onError("A secure HTTPS study server is required."); return }
        val token = store.token() ?: run { onError("Your session has expired."); return }
        fun send(create: Boolean) {
            val builder = Request.Builder().url("$baseUrl/api/asleep-identity").header("Authorization", "Bearer $token")
            val request = if (create) builder.post("{}".toRequestBody(JSON_MEDIA_TYPE)).build() else builder.get().build()
            client.newCall(request).enqueue(object : Callback {
                override fun onFailure(call: Call, e: IOException) = onError("Unable to verify the sleep identity.")
                override fun onResponse(call: Call, response: Response) { response.use {
                    if (it.code == 401) { store.clear(); onError("Your session has expired."); return }
                    if (!create && it.code == 404) { send(true); return }
                    if (!it.isSuccessful) { onError("Sleep identity provisioning is unavailable."); return }
                    try {
                        val id = gson.fromJson(it.body?.string(), JsonObject::class.java).get("sdkUserId").asString
                        if (id.isBlank() || id.length > 255 || id != id.trim()) throw IllegalArgumentException()
                        onSuccess(id)
                    } catch (_: Exception) { onError("Invalid sleep identity response.") }
                } }
            })
        }
        send(false)
    }
    /** Readiness is server-derived; this endpoint cannot authorize audio. */
    fun verifyRecordingReadiness(onSuccess:(String)->Unit,onError:(String)->Unit) {
        if (!baseUrl.startsWith("https://")) { onError("A secure HTTPS study server is required."); return }
        val token=store.token() ?: run { onError("Your session has expired."); return }
        val request=Request.Builder().url("$baseUrl/api/research/recording-readiness").header("Authorization","Bearer $token").get().build()
        client.newCall(request).enqueue(object:Callback {
            override fun onFailure(call:Call,e:IOException)=onError("Unable to verify recording readiness.")
            override fun onResponse(call:Call,response:Response){response.use {
                if(it.code==401){store.clear();onError("Your session has expired.");return}
                if(!it.isSuccessful){onError("Recording readiness is unavailable.");return}
                try{
                    val data=gson.fromJson(it.body?.string(),JsonObject::class.java)
                    val id=parseRecordingReadiness(data)
                    if(id==null){onError("Complete today's scheduled quizzes before continuing.");return}
                    onSuccess(id)
                }catch(_:Exception){onError("Invalid recording readiness response.")}
            }}
        })
    }

    private fun loadIdentity(token:String,onSuccess:(LatestStudy)->Unit,onError:(String)->Unit) {
        val request=Request.Builder().url("$baseUrl/api/auth/me").header("Authorization","Bearer $token").get().build()
        client.newCall(request).enqueue(object:Callback {
            override fun onFailure(call:Call,e:IOException)=onError("Unable to verify your session. Try again when online.")
            override fun onResponse(call:Call,response:Response){response.use {
                if(it.code==401){store.clear();onError("Your session has expired. Request a new invitation.");return}
                if(!it.isSuccessful){onError("Unable to verify your session.");return}
                try{val id=gson.fromJson(it.body?.string(),JsonObject::class.java).getAsJsonObject("user").get("id").asInt;loadLatestStudy(id,token,onSuccess,onError)}
                catch(_:Exception){onError("Invalid session response.")}
            }}
        })
    }
    private fun loadLatestStudy(id:Int,token:String,onSuccess:(LatestStudy)->Unit,onError:(String)->Unit) {
        val request=Request.Builder().url("$baseUrl/api/users/$id/latest-study").header("Authorization","Bearer $token").get().build()
        client.newCall(request).enqueue(object:Callback {
            override fun onFailure(call:Call,e:IOException)=onError("Unable to load your study information.")
            override fun onResponse(call:Call,response:Response){response.use {
                if(it.code==401){store.clear();onError("Your session has expired. Request a new invitation.");return}
                if(!it.isSuccessful){onError("Unable to load your study information.");return}
                try{onSuccess(gson.fromJson(it.body?.string(),LatestStudy::class.java))}catch(_:Exception){onError("Invalid study response.")}
            }}
        })
    }
    private companion object {val JSON_MEDIA_TYPE="application/json; charset=utf-8".toMediaType()}
}
