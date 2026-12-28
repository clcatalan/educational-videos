package ai.asleep.asleep_sdk_android_sampleapp.study

import com.google.gson.JsonParser
import org.junit.Assert.*
import org.junit.Test

class RecordingReadinessTest {
    private fun parse(json:String) = parseRecordingReadiness(JsonParser.parseString(json).asJsonObject)
    @Test fun acceptsOnlyAReadyRecordingOnlyIdentity() {
        assertEquals("sdk-1",parse("""{"ready":true,"playbackAuthorized":false,"sdkUserId":"sdk-1"}"""))
        assertNull(parse("""{"ready":false,"playbackAuthorized":false}"""))
    }
    @Test fun rejectsAudioAuthorizationAndMalformedIdentity() {
        val invalid=listOf("""{"ready":true,"playbackAuthorized":true,"sdkUserId":"sdk"}""",
            """{"ready":"true","playbackAuthorized":false,"sdkUserId":"sdk"}""",
            """{"ready":true,"playbackAuthorized":false,"sdkUserId":" sdk "}""",
            """{"ready":true,"playbackAuthorized":false,"sdkUserId":12}""",
            """{"ready":true,"sdkUserId":"sdk"}""")
        invalid.forEach { json -> try { parse(json); fail("Expected invalid response rejection") } catch (_:IllegalArgumentException) {} }
    }
}
