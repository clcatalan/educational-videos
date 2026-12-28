package ai.asleep.asleep_sdk_android_sampleapp.sleep

import ai.asleep.asleepsdk.data.Report
import ai.asleep.asleepsdk.tracking.Reports
import android.content.Context
import android.os.Handler
import android.os.Looper
import org.json.JSONObject
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone

/** Uses the SDK's existing reports API. SDK identifiers here are context, not identity proof. */
class SdkReportCollector(context: Context) {
    private val appContext = context.applicationContext
    private fun now(): String = SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US).apply {
        timeZone = TimeZone.getTimeZone("UTC")
    }.format(Date())
    private fun status(id: String, status: String, code: Int? = null) {
        SleepJournal(appContext).use { it.recordReportStatusIfUnique(id, status, now(), code) }
    }
    fun request(reports: Reports?, sdkSessionId: String) = attempt(reports, sdkSessionId, 0)
    private fun attempt(reports: Reports?, sdkSessionId: String, attemptNumber: Int) {
        if (sdkSessionId.isBlank()) return
        status(sdkSessionId, "pending")
        if (reports == null) { status(sdkSessionId, "failed"); return }
        try {
            reports.getReport(sdkSessionId, object : Reports.ReportListener {
                override fun onFail(errorCode: Int, detail: String) {
                    status(sdkSessionId, "failed", errorCode)
                    retry(reports, sdkSessionId, attemptNumber)
                }
                override fun onSuccess(report: Report?) {
                    val session = report?.session
                    if (report == null || session == null || session.id != sdkSessionId || session.endTime == null || session.state != "COMPLETE") {
                        status(sdkSessionId, "unavailable")
                        retry(reports, sdkSessionId, attemptNumber)
                        return
                    }
                    val data = JSONObject().put("sdkVersion", "3.2.1")
                        .put("missingDataRatio", report.missingDataRatio.toDouble())
                        .put("sessionId", sdkSessionId).put("startTime", session.startTime)
                        .put("endTime", session.endTime).put("state", session.state).put("timezone", report.timezone)
                    report.stat?.let { stat ->
                        data.put("stat", JSONObject().put("timeInSleep", stat.timeInSleep).put("timeInWake", stat.timeInWake)
                            .put("timeInLight", stat.timeInLight).put("timeInDeep", stat.timeInDeep)
                            .put("timeInRem", stat.timeInRem).put("sleepEfficiency", stat.sleepEfficiency))
                    }
                    SleepJournal(appContext).use { it.storeReportIfUnique(sdkSessionId, now(), data, session.startTime, session.sleepStages) }
                }
            })
        } catch (_: Exception) { status(sdkSessionId, "failed"); retry(reports, sdkSessionId, attemptNumber) }
    }
    // Bounded in-process retries only; a killed process still requires persistent report recovery.
    private fun retry(reports: Reports, sdkSessionId: String, attemptNumber: Int) {
        val delays = longArrayOf(30_000L, 120_000L, 300_000L, 900_000L)
        if (attemptNumber >= delays.size) return
        Handler(Looper.getMainLooper()).postDelayed({ attempt(reports, sdkSessionId, attemptNumber + 1) }, delays[attemptNumber])
    }
}