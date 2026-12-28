package ai.asleep.asleep_sdk_android_sampleapp.sleep

import android.content.ContentValues
import com.google.gson.Gson
import com.google.gson.reflect.TypeToken

/** Local snapshots use receipt time, not fabricated per-stage timestamps. */
class JournalEventQueue(private val journal: SleepJournal) : EventQueue {
    private val gson = Gson()
    private val payloadType = object : TypeToken<Map<String, Any?>>() {}.type
    private val stagesType = object : TypeToken<List<Int>>() {}.type

    private fun fits(event: PendingEvent) = gson.toJson(event).toByteArray(Charsets.UTF_8).size + 1 <= 96000 - 20

    override fun pending(sessionId: String, limit: Int): List<PendingEvent> {
        require(limit in 1..500)
        val result = mutableListOf<PendingEvent>()
        journal.readableDatabase.rawQuery(
            "SELECT e.id,e.kind,e.observed_at,e.payload,s.sdk_session_id FROM events e JOIN sessions s ON s.id=e.session_id " +
                "WHERE e.session_id=? AND s.identity_verified=1 AND s.server_session_id IS NOT NULL AND e.synced=0 " +
                "AND (e.kind IN ('stage','playback','volume') OR (e.kind='observation_status' AND s.sdk_session_id IS NOT NULL AND s.sdk_session_id<>'' AND NOT EXISTS (SELECT 1 FROM stage_snapshots t WHERE t.session_id=s.id AND t.sdk_session_id<>'' AND t.sdk_session_id<>s.sdk_session_id))) ORDER BY e.observed_at,e.id",
            arrayOf(sessionId)
        ).use { cursor ->
            while (cursor.moveToNext()) {
                val payload: Map<String, Any?> = gson.fromJson(cursor.getString(3), payloadType)
                if (cursor.getString(1) == "observation_status") {
                    val sdkId = cursor.getString(4)
                    val status = payload["status"] as? String
                    if (sdkId != null && sdkId.length in 1..255 && status in listOf("missing", "sdk_error")) {
                        val mapped = mutableMapOf<String, Any?>("observationType" to "status", "source" to "asleep-sdk",
                            "sdkSessionId" to sdkId, "status" to status)
                        val code = payload["code"] as? Number
                        if (code != null && code.toDouble() == code.toInt().toDouble()) mapped["code"] = code.toInt()
                        val event = PendingEvent(cursor.getString(0), "stage", cursor.getString(2), mapped)
                        if (fits(event)) result.add(event)
                    }
                } else {
                    val event = PendingEvent(cursor.getString(0), cursor.getString(1), cursor.getString(2), payload)
                    if (fits(event)) result.add(event)
                }
                if (result.size >= limit) break
            }
        }
        var acceptedSnapshots = 0
        journal.readableDatabase.rawQuery(
            "SELECT t.id,t.received_at,t.sdk_session_id,t.sdk_start_time,t.stages FROM stage_snapshots t " +
                "JOIN sessions s ON s.id=t.session_id WHERE t.session_id=? AND s.identity_verified=1 " +
                "AND s.server_session_id IS NOT NULL AND t.synced=0 AND t.sdk_session_id<>'' " +
                "AND t.sdk_session_id=s.sdk_session_id ORDER BY t.received_at,t.id",
            arrayOf(sessionId)
        ).use { cursor ->
            while (cursor.moveToNext()) {
                val stages: List<Int> = gson.fromJson(cursor.getString(4), stagesType)
                val sdkId = cursor.getString(2)
                val sdkStart = cursor.getString(3)
                if (stages.size <= 8192 && sdkId.length <= 255 && (sdkStart == null || sdkStart.length <= 100)) {
                    val event = PendingEvent(cursor.getString(0), "stage", cursor.getString(1), mapOf(
                        "observationType" to "snapshot", "source" to "asleep-sdk", "sdkSessionId" to sdkId,
                        "sdkStartTime" to sdkStart, "stages" to stages))
                    if (fits(event)) { result.add(event); acceptedSnapshots++ }
                    if (acceptedSnapshots >= limit) break
                }
            }
        }
        val bounded = mutableListOf<PendingEvent>()
        var bytes = 20 // JSON wrapper and separators
        for (event in result.sortedWith(compareBy<PendingEvent> { it.observedAt }.thenBy { it.id })) {
            val size = gson.toJson(event).toByteArray(Charsets.UTF_8).size + 1
            // Keep oversize records local. Never submit a partial snapshot.
            if (size > 96000 - 20) continue
            if (bounded.size == limit || bytes + size > 96000) break
            bounded.add(event); bytes += size
        }
        return bounded
    }

    /** Unsendable or oversized rows must prevent a false complete-sync acknowledgement. */
    fun hasUnsynced(sessionId: String): Boolean = journal.readableDatabase.rawQuery(
        "SELECT EXISTS(SELECT 1 FROM events WHERE session_id=? AND synced=0) OR " +
            "EXISTS(SELECT 1 FROM stage_snapshots WHERE session_id=? AND synced=0)",
        arrayOf(sessionId, sessionId)
    ).use { it.moveToFirst() && it.getInt(0) != 0 }

    override fun acknowledge(sessionId: String, ids: List<String>) {
        if (ids.isEmpty()) return
        val db = journal.writableDatabase
        db.beginTransaction()
        try {
            for (id in ids) {
                for (table in listOf("events", "stage_snapshots")) {
                    db.update(table, ContentValues().apply { put("synced", 1) },
                        "session_id=? AND id=? AND EXISTS (SELECT 1 FROM sessions s WHERE s.id=$table.session_id AND s.identity_verified=1 AND s.server_session_id IS NOT NULL)",
                        arrayOf(sessionId, id))
                }
            }
            db.setTransactionSuccessful()
        } finally { db.endTransaction() }
    }
}



