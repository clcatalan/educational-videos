package ai.asleep.asleep_sdk_android_sampleapp.sleep

import android.content.ContentValues
import android.content.Context
import ai.asleep.asleep_sdk_android_sampleapp.study.SecureSessionStore
import com.google.gson.Gson
import com.google.gson.reflect.TypeToken
import java.util.concurrent.Executor
import java.util.concurrent.Executors

/** Sends only sessions that already have a verified identity and a backend binding. */
class JournalSyncRunner(private val context: Context, private val executor: Executor = Executors.newSingleThreadExecutor()) {
    fun sync(sessionId: String, baseUrl: String, onResult: (Boolean) -> Unit) {
        executor.execute { onResult(syncNow(baseUrl, sessionId)) }
    }

    fun syncNow(baseUrl: String, onlySessionId: String? = null): Boolean {
        return try {
            val store = SecureSessionStore(context)
            SleepJournal(context).use { journal ->
                val sessions = mutableListOf<Pair<String, String>>()
                val sql = "SELECT id,server_session_id FROM sessions WHERE identity_verified=1 AND server_session_id IS NOT NULL" +
                    if (onlySessionId != null) " AND id=?" else ""
                journal.readableDatabase.rawQuery(sql, onlySessionId?.let { arrayOf(it) }).use { c ->
                    while (c.moveToNext()) sessions.add(c.getString(0) to c.getString(1))
                }
                data class Candidate(val localId: String, val sdkUserId: String, val sdkSessionId: String, val volume: Float)
                val candidates = mutableListOf<Candidate>()
                val unboundSql = "SELECT id,sdk_user_id,sdk_session_id,initial_player_volume FROM sessions WHERE identity_verified=0 " +
                    "AND server_session_id IS NULL AND sdk_user_id IS NOT NULL AND sdk_user_id<>'' " +
                    "AND sdk_session_id IS NOT NULL AND sdk_session_id<>'' AND initial_player_volume IS NOT NULL" +
                    if (onlySessionId != null) " AND id=?" else ""
                journal.readableDatabase.rawQuery(unboundSql, onlySessionId?.let { arrayOf(it) }).use { c ->
                    while (c.moveToNext() && candidates.size < 100) candidates.add(Candidate(c.getString(0),c.getString(1),c.getString(2),c.getFloat(3)))
                }
                if (onlySessionId != null && sessions.isEmpty() && candidates.isEmpty()) return false
                if (sessions.isEmpty() && candidates.isEmpty()) return true
                val token = store.token() ?: return false
                val queue = JournalEventQueue(journal)
                val transport = SleepResearchTransport(baseUrl, token, onUnauthorized = { store.clear() })
                val sync = EventSynchronizer(queue, transport)
                var success = true
                for (candidate in candidates) {
                    if (Thread.currentThread().isInterrupted) { success = false; break }
                    val binding = transport.bindSession(candidate.localId,candidate.sdkUserId,candidate.sdkSessionId,candidate.volume)
                    if (binding == null || !journal.bindVerified(candidate.localId,binding)) { success = false; continue }
                    sessions.add(candidate.localId to binding.sessionId)
                }
                for ((localId, serverId) in sessions) {
                    var batches = 0
                    while (queue.pending(localId, 1).isNotEmpty() && batches++ < 100 && !Thread.currentThread().isInterrupted) {
                        if (!sync.syncBatch(localId, true, serverId)) { success = false; break }
                    }
                    if (queue.pending(localId, 1).isNotEmpty() || Thread.currentThread().isInterrupted) { success = false; continue }
                    if (!syncSummary(journal, transport, localId, serverId)) success = false
                    journal.readableDatabase.rawQuery("SELECT status,ended_at FROM sessions WHERE id=?", arrayOf(localId)).use { c ->
                        if (c.moveToFirst()) when (c.getString(0)) {
                            "incomplete" -> {
                                if (!c.isNull(1) && !transport.finalizeIncomplete(serverId, c.getString(1))) success = false
                                if (!transport.refreshReport(serverId)) success = false
                            }
                            "completed" -> {
                                if (!transport.refreshReport(serverId)) success = false
                                else if (!transport.completeSession(serverId)) success = false
                            }
                        }
                    }
                }
                success
            }
        } catch (_: Exception) { false }
    }

    private fun syncSummary(journal: SleepJournal, transport: SleepResearchTransport, localId: String, serverId: String): Boolean {
        journal.readableDatabase.rawQuery(
            "SELECT x.retrieved_at,x.data,s.sdk_session_id FROM summaries x JOIN sessions s ON s.id=x.session_id " +
                "WHERE x.session_id=? AND s.identity_verified=1 AND s.server_session_id=? AND x.status='available' AND x.synced=0",
            arrayOf(localId, serverId)
        ).use { c ->
            if (!c.moveToFirst()) return true
            val at = c.getString(0) ?: return false
            val data = c.getString(1) ?: return false
            val sdkId = c.getString(2)?.takeIf { it.isNotBlank() } ?: return false
            val type = object : TypeToken<Map<String, Any?>>() {}.type
            val fields: Map<String, Any?> = Gson().fromJson(data, type) ?: return false
            if (fields["sessionId"] != sdkId || !transport.sendSummary(serverId, sdkId, at, fields["sdkVersion"] as? String, fields)) return false
            // Never acknowledge a report replaced while the request was in flight.
            journal.writableDatabase.update("summaries", ContentValues().apply { put("synced", 1) },
                "session_id=? AND status='available' AND retrieved_at=? AND data=?", arrayOf(localId, at, data))
            return true
        }
    }
}

