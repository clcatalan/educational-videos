package ai.asleep.asleep_sdk_android_sampleapp.sleep

import android.content.ContentValues
import android.content.Context
import android.database.sqlite.SQLiteDatabase
import android.database.sqlite.SQLiteOpenHelper
import org.json.JSONArray
import org.json.JSONObject
import java.util.UUID

/** App-private, durable research journal. Identity fields are context, not authentication. */
class SleepJournal(context: Context, databaseName: String = "sleep-research.db") : SQLiteOpenHelper(context.applicationContext ?: context, databaseName, null, 2) {
    override fun onCreate(db: SQLiteDatabase) {
        db.execSQL("CREATE TABLE sessions (id TEXT PRIMARY KEY, started_at TEXT NOT NULL, ended_at TEXT, status TEXT NOT NULL, sdk_user_id TEXT, sdk_session_id TEXT, study_group TEXT, identity_verified INTEGER NOT NULL DEFAULT 0, initial_player_volume REAL, server_session_id TEXT)")
        db.execSQL("CREATE TABLE stage_snapshots (id TEXT PRIMARY KEY, session_id TEXT NOT NULL REFERENCES sessions(id), received_at TEXT NOT NULL, sdk_session_id TEXT, sdk_start_time TEXT, stages TEXT NOT NULL, synced INTEGER NOT NULL DEFAULT 0, UNIQUE(session_id,sdk_session_id,stages))")
        db.execSQL("CREATE TABLE events (id TEXT PRIMARY KEY, session_id TEXT NOT NULL REFERENCES sessions(id), kind TEXT NOT NULL, observed_at TEXT NOT NULL, payload TEXT NOT NULL, synced INTEGER NOT NULL DEFAULT 0)")
        db.execSQL("CREATE INDEX pending_events ON events(session_id,synced,observed_at)")
        db.execSQL("CREATE TABLE summaries (session_id TEXT PRIMARY KEY REFERENCES sessions(id), status TEXT NOT NULL, retrieved_at TEXT, data TEXT, synced INTEGER NOT NULL DEFAULT 0)")
    }
    override fun onConfigure(db: SQLiteDatabase) { super.onConfigure(db); db.setForeignKeyConstraintsEnabled(true) }
    override fun onUpgrade(db: SQLiteDatabase, oldVersion: Int, newVersion: Int) {
        if (oldVersion < 2) {
            db.execSQL("ALTER TABLE sessions ADD COLUMN server_session_id TEXT")
            db.execSQL("ALTER TABLE stage_snapshots ADD COLUMN synced INTEGER NOT NULL DEFAULT 0")
            db.execSQL("ALTER TABLE summaries ADD COLUMN synced INTEGER NOT NULL DEFAULT 0")
        }
        check(newVersion <= 2) { "Explicit journal migration required" }
    }
    fun start(at: String, sdkUserId: String?, group: String?, volume: Float, sdkSessionId: String? = null): String {
        val id = UUID.randomUUID().toString()
        writableDatabase.insertOrThrow("sessions", null, ContentValues().apply {
            put("id", id); put("started_at", at); put("status", "active"); put("sdk_user_id", sdkUserId)
            put("study_group", group); put("identity_verified", 0); put("initial_player_volume", volume); put("sdk_session_id", sdkSessionId?.takeIf { it.isNotBlank() })
        })
        return id
    }
    /** Resume only one unambiguously matched interrupted SDK session; never merge users. */
    fun resumeInterrupted(sdkUserId: String?, sdkSessionId: String?): String? {
        if (sdkUserId.isNullOrBlank() || sdkSessionId.isNullOrBlank()) return null
        val db = writableDatabase
        db.beginTransaction()
        try {
            val ids = mutableListOf<String>()
            db.rawQuery("SELECT id,sdk_user_id,status,ended_at FROM sessions WHERE sdk_session_id=?", arrayOf(sdkSessionId)).use { c ->
                while (c.moveToNext()) {
                    if (c.getString(1) != sdkUserId || c.getString(2) != "incomplete" || !c.isNull(3)) return null
                    ids.add(c.getString(0))
                }
            }
            if (ids.size != 1) return null
            val changed = db.update("sessions", ContentValues().apply { put("status", "active") },
                "id=? AND status='incomplete' AND ended_at IS NULL", arrayOf(ids.single()))
            if (changed != 1) return null
            db.setTransactionSuccessful()
            return ids.single()
        } finally { db.endTransaction() }
    }

    /** Resolve a reconnect that started before the SDK supplied its session ID. */
    fun attachObservedSession(localId: String, sdkUserId: String?, sdkSessionId: String): String? {
        if (sdkUserId.isNullOrBlank() || sdkSessionId.isBlank()) return null
        val db = writableDatabase
        db.beginTransaction()
        try {
            val provisional = db.rawQuery("SELECT 1 FROM sessions WHERE id=? AND sdk_user_id=? AND status='active' AND sdk_session_id IS NULL AND identity_verified=0 AND server_session_id IS NULL AND NOT EXISTS(SELECT 1 FROM stage_snapshots WHERE session_id=sessions.id) AND NOT EXISTS(SELECT 1 FROM summaries WHERE session_id=sessions.id) AND NOT EXISTS(SELECT 1 FROM events WHERE session_id=sessions.id AND synced<>0)", arrayOf(localId, sdkUserId)).use { it.moveToFirst() }
            if (!provisional) return null
            val candidates = mutableListOf<String>()
            var invalid = false
            db.rawQuery("SELECT id,sdk_user_id,status,ended_at FROM sessions WHERE sdk_session_id=?", arrayOf(sdkSessionId)).use { c ->
                while (c.moveToNext()) {
                    if (c.getString(1) != sdkUserId || c.getString(2) != "incomplete" || !c.isNull(3)) invalid = true
                    candidates.add(c.getString(0))
                }
            }
            if (invalid || candidates.size > 1) return null
            val resolved = if (candidates.isEmpty()) {
                val changed = db.update("sessions", ContentValues().apply { put("sdk_session_id", sdkSessionId) }, "id=? AND sdk_session_id IS NULL", arrayOf(localId))
                if (changed != 1) return null
                localId
            } else {
                val previous = candidates.single()
                val changed = db.update("sessions", ContentValues().apply { put("status", "active") }, "id=? AND status='incomplete' AND ended_at IS NULL", arrayOf(previous))
                if (changed != 1) return null
                db.update("events", ContentValues().apply { put("session_id", previous) }, "session_id=? AND synced=0", arrayOf(localId))
                val merged = db.update("sessions", ContentValues().apply { put("status", "merged") }, "id=? AND status='active'", arrayOf(localId))
                if (merged != 1) return null
                previous
            }
            db.setTransactionSuccessful()
            return resolved
        } finally { db.endTransaction() }
    }

    fun snapshot(id: String, receivedAt: String, sdkSessionId: String?, sdkStart: String?, stages: List<Int>) {
        writableDatabase.insertWithOnConflict("stage_snapshots", null, ContentValues().apply {
            put("id", UUID.randomUUID().toString()); put("session_id", id); put("received_at", receivedAt)
            // A non-null sentinel lets SQLite deduplicate snapshots without an SDK ID.
            put("sdk_session_id", sdkSessionId ?: ""); put("sdk_start_time", sdkStart); put("stages", JSONArray(stages).toString())
        }, SQLiteDatabase.CONFLICT_IGNORE)
        if (!sdkSessionId.isNullOrBlank()) {
            // Do not silently relabel an existing local session when the SDK changes sessions.
            writableDatabase.update("sessions", ContentValues().apply { put("sdk_session_id", sdkSessionId) },
                "id=? AND (sdk_session_id IS NULL OR sdk_session_id=?)", arrayOf(id, sdkSessionId))
        }
    }
    /** Accept only a matching authenticated-server response, never a caller assertion of identity. */
    internal fun bindVerified(localId: String, binding: SleepResearchTransport.VerifiedBinding): Boolean {
        if (binding.sessionId != localId) return false
        val db = writableDatabase
        db.beginTransaction()
        try {
            val changed = db.update("sessions", ContentValues().apply {
                put("server_session_id", binding.sessionId); put("identity_verified", 1); put("study_group", binding.studyGroup)
            }, "id=? AND identity_verified=0 AND server_session_id IS NULL AND sdk_user_id=? AND sdk_session_id=? " +
                "AND NOT EXISTS (SELECT 1 FROM stage_snapshots t WHERE t.session_id=sessions.id AND t.sdk_session_id<>'' AND t.sdk_session_id<>sessions.sdk_session_id)",
                arrayOf(localId, binding.sdkUserId, binding.sdkSessionId))
            val same = changed == 1 || db.rawQuery("SELECT 1 FROM sessions WHERE id=? AND identity_verified=1 AND server_session_id=? AND sdk_user_id=? AND sdk_session_id=? AND study_group=?",
                arrayOf(localId, binding.sessionId, binding.sdkUserId, binding.sdkSessionId, binding.studyGroup)).use { it.moveToFirst() }
            db.setTransactionSuccessful()
            return same
        } finally { db.endTransaction() }
    }
    fun event(sessionId: String, kind: String, at: String, payload: JSONObject) {
        writableDatabase.insertOrThrow("events", null, ContentValues().apply {
            put("id", UUID.randomUUID().toString()); put("session_id", sessionId); put("kind", kind)
            put("observed_at", at); put("payload", payload.toString())
        })
    }
    fun finish(id: String, at: String, status: String) {
        require(status == "completed" || status == "incomplete")
        writableDatabase.update("sessions", ContentValues().apply { put("ended_at", at); put("status", status) }, "id=? AND status='active'", arrayOf(id))
    }
    internal fun acknowledgeSummary(id: String, at: String, data: String): Boolean =
        writableDatabase.update("summaries", ContentValues().apply { put("synced", 1) },
            "session_id=? AND status='available' AND retrieved_at=? AND data=?", arrayOf(id, at, data)) == 1

    fun summary(id: String, status: String, at: String?, data: JSONObject?) {
        val db = writableDatabase
        db.beginTransaction()
        try {
            // A server-accepted summary is immutable; preserve the first available report on retry.
            val available = db.rawQuery("SELECT status FROM summaries WHERE session_id=?", arrayOf(id)).use {
                it.moveToFirst() && it.getString(0) == "available"
            }
            if (!available) db.insertWithOnConflict("summaries", null, ContentValues().apply {
                put("session_id", id); put("status", status); put("retrieved_at", at); put("data", data?.toString())
            }, if (status == "pending") SQLiteDatabase.CONFLICT_IGNORE else SQLiteDatabase.CONFLICT_REPLACE)
            db.setTransactionSuccessful()
        } finally { db.endTransaction() }
    }
    fun recordReportStatusIfUnique(sdkId: String, status: String, at: String, code: Int? = null): Boolean {
        require(status == "failed" || status == "unavailable" || status == "pending")
        val matches = mutableListOf<String>()
        readableDatabase.rawQuery("SELECT id FROM sessions WHERE sdk_session_id=?", arrayOf(sdkId)).use { cursor ->
            while (cursor.moveToNext()) matches.add(cursor.getString(0))
        }
        if (matches.size != 1) return false
        summary(matches.single(), status, at, code?.let { JSONObject().put("errorCode", it) })
        return true
    }
    /** Refuse ambiguous SDK IDs rather than attaching a report to the wrong person. */
    fun storeReportIfUnique(sdkId: String, at: String, data: JSONObject, sdkStart: String?, stages: List<Int>?): Boolean {
        val matches = mutableListOf<String>()
        readableDatabase.rawQuery("SELECT id FROM sessions WHERE sdk_session_id=?", arrayOf(sdkId)).use { cursor ->
            while (cursor.moveToNext()) matches.add(cursor.getString(0))
        }
        if (matches.size != 1) return false
        val localId = matches.single()
        summary(localId, "available", at, data)
        if (stages != null) snapshot(localId, at, sdkId, sdkStart, stages)
        return true
    }
    /** Retry only sessions belonging to the SDK user confirmed by the authenticated server. */
    fun pendingReportSdkIds(sdkUserId: String): List<String> {
        val ids = mutableListOf<String>()
        readableDatabase.rawQuery(
            "SELECT s.sdk_session_id FROM sessions s LEFT JOIN summaries r ON r.session_id=s.id " +
                "WHERE s.sdk_user_id=? AND s.status IN ('incomplete','completed') AND s.sdk_session_id IS NOT NULL " +
                "AND s.sdk_session_id<>'' AND (r.status IS NULL OR r.status IN ('pending','failed','unavailable')) " +
                "AND (SELECT count(*) FROM sessions x WHERE x.sdk_session_id=s.sdk_session_id)=1 ORDER BY s.started_at LIMIT 50",
            arrayOf(sdkUserId)
        ).use { c -> while (c.moveToNext()) ids.add(c.getString(0)) }
        return ids
    }
    fun markInterrupted() {
        writableDatabase.execSQL("UPDATE sessions SET status='incomplete' WHERE status='active'")
    }
}



