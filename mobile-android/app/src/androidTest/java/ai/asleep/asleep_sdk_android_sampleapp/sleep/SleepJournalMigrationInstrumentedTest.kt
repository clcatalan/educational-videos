package ai.asleep.asleep_sdk_android_sampleapp.sleep

import android.database.sqlite.SQLiteDatabase
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import java.util.UUID

@RunWith(AndroidJUnit4::class)
class SleepJournalMigrationInstrumentedTest {
    @Test fun upgradePreservesExistingJournalRecords() {
        val context = InstrumentationRegistry.getInstrumentation().targetContext.applicationContext
        val name = "sleep-migration-${UUID.randomUUID()}.db"
        try {
            val file = context.getDatabasePath(name)
            val directory = requireNotNull(file.parentFile)
            check(directory.isDirectory || directory.mkdirs()) { "Cannot create isolated test database directory" }
            SQLiteDatabase.openOrCreateDatabase(file, null).use { db ->
                db.execSQL("CREATE TABLE sessions (id TEXT PRIMARY KEY, started_at TEXT NOT NULL, ended_at TEXT, status TEXT NOT NULL, sdk_user_id TEXT, sdk_session_id TEXT, study_group TEXT, identity_verified INTEGER NOT NULL DEFAULT 0, initial_player_volume REAL)")
                db.execSQL("CREATE TABLE stage_snapshots (id TEXT PRIMARY KEY, session_id TEXT NOT NULL, received_at TEXT NOT NULL, sdk_session_id TEXT, sdk_start_time TEXT, stages TEXT NOT NULL, UNIQUE(session_id,sdk_session_id,stages))")
                db.execSQL("CREATE TABLE events (id TEXT PRIMARY KEY, session_id TEXT NOT NULL, kind TEXT NOT NULL, observed_at TEXT NOT NULL, payload TEXT NOT NULL, synced INTEGER NOT NULL DEFAULT 0)")
                db.execSQL("CREATE TABLE summaries (session_id TEXT PRIMARY KEY, status TEXT NOT NULL, retrieved_at TEXT, data TEXT)")
                db.execSQL("INSERT INTO sessions(id,started_at,status) VALUES('local','2026-01-01T00:00:00Z','incomplete')")
                db.execSQL("INSERT INTO stage_snapshots(id,session_id,received_at,sdk_session_id,stages) VALUES('snapshot','local','2026-01-01T00:01:00Z','sdk','[0,1,2,3,-1]')")
                db.execSQL("INSERT INTO summaries(session_id,status) VALUES('local','pending')")
                db.version = 1
            }
            SleepJournal(context, name).use { journal ->
                journal.readableDatabase.rawQuery("SELECT s.identity_verified,s.server_session_id,t.stages,t.synced,r.synced FROM sessions s JOIN stage_snapshots t ON t.session_id=s.id JOIN summaries r ON r.session_id=s.id WHERE s.id='local'", null).use { c ->
                    assertTrue(c.moveToFirst()); assertEquals(0,c.getInt(0)); assertTrue(c.isNull(1))
                    assertEquals("[0,1,2,3,-1]",c.getString(2)); assertEquals(0,c.getInt(3)); assertEquals(0,c.getInt(4))
                }
            }
        } finally { context.deleteDatabase(name) }
    }

    @Test fun reportFailuresAndAmbiguousIdsDoNotOverwriteAvailableReport() {
        val context = InstrumentationRegistry.getInstrumentation().targetContext.applicationContext
        val name = "sleep-report-${UUID.randomUUID()}.db"
        try {
            SleepJournal(context, name).use { journal ->
                val id = journal.start("2026-01-01T00:00:00Z", "user", "CONTROL", 0.5f, "sdk-1")
                assertTrue(journal.recordReportStatusIfUnique("sdk-1", "failed", "2026-01-01T00:01:00Z", 7))
                assertTrue(journal.storeReportIfUnique("sdk-1", "2026-01-01T00:02:00Z", JSONObject().put("field", 1), null, listOf(0,1,2,3,-1)))
                assertTrue(journal.recordReportStatusIfUnique("sdk-1", "failed", "2026-01-01T00:03:00Z", 8))
                journal.snapshot(id, "2026-01-01T00:04:00Z", "sdk-other", null, listOf(1))
                journal.readableDatabase.rawQuery("SELECT s.sdk_session_id,r.status,r.retrieved_at,r.data FROM sessions s JOIN summaries r ON r.session_id=s.id WHERE s.id=?", arrayOf(id)).use { c ->
                    assertTrue(c.moveToFirst()); assertEquals("sdk-1",c.getString(0)); assertEquals("available",c.getString(1))
                    assertEquals("2026-01-01T00:02:00Z",c.getString(2)); assertEquals(1,JSONObject(c.getString(3)).getInt("field"))
                }
                journal.start("2026-01-02T00:00:00Z", "user", "CONTROL", 0.5f, "sdk-1")
                assertFalse(journal.recordReportStatusIfUnique("sdk-1", "failed", "2026-01-02T00:01:00Z"))
            }
        } finally { context.deleteDatabase(name) }
    }
    @Test fun reportRecoveryUsesOnlyMatchingUnambiguousUserSessions() {
        val context = InstrumentationRegistry.getInstrumentation().targetContext.applicationContext
        val name = "sleep-retry-${UUID.randomUUID()}.db"
        try {
            SleepJournal(context, name).use { journal ->
                val eligible = journal.start("2026-01-01T00:00:00Z", "owner", "CONTROL", 0.5f, "sdk-1")
                journal.finish(eligible, "2026-01-01T01:00:00Z", "incomplete")
                val other = journal.start("2026-01-01T00:00:00Z", "other", "CONTROL", 0.5f, "sdk-2")
                journal.finish(other, "2026-01-01T01:00:00Z", "incomplete")
                val completed = journal.start("2026-01-01T00:00:00Z", "owner", "CONTROL", 0.5f, "sdk-completed")
                journal.finish(completed, "2026-01-01T01:00:00Z", "completed")
                journal.start("2026-01-01T00:00:00Z", "owner", "CONTROL", 0.5f, "sdk-active")
                assertEquals(setOf("sdk-1", "sdk-completed"), journal.pendingReportSdkIds("owner").toSet())
                journal.start("2026-01-02T00:00:00Z", "other", "CONTROL", 0.5f, "sdk-1")
                assertEquals(listOf("sdk-completed"), journal.pendingReportSdkIds("owner"))
            }
        } finally { context.deleteDatabase(name) }
    }
    @Test fun interruptedSessionResumesOnlyForUniqueMatchingSdkIdentity() {
        val context = InstrumentationRegistry.getInstrumentation().targetContext.applicationContext
        val name = "sleep-resume-${UUID.randomUUID()}.db"
        try {
            val id: String
            SleepJournal(context, name).use { journal ->
                id = journal.start("2026-01-01T00:00:00Z", "owner", "CONTROL", 0.5f, "sdk")
                journal.markInterrupted()
                assertNull(journal.resumeInterrupted("other", "sdk"))
            }
            SleepJournal(context, name).use { journal ->
                assertEquals(id, journal.resumeInterrupted("owner", "sdk"))
                journal.markInterrupted()
                journal.start("20220202", "other", "CONTROL", 0.5f, "sdk")
                assertNull(journal.resumeInterrupted("owner", "sdk"))
            }
        } finally { context.deleteDatabase(name) }
    }
    @Test fun reconnectWithoutInitialSdkIdMovesOnlyUnsentProvisionalEvents() {
        val context = InstrumentationRegistry.getInstrumentation().targetContext.applicationContext
        val name = "sleep-late-id-${UUID.randomUUID()}.db"
        try {
            SleepJournal(context, name).use { journal ->
                val original = journal.start("2026-01-01T00:00:00Z", "owner", "CONTROL", 0.5f, "sdk-session")
                journal.markInterrupted()
                val provisional = journal.start("2026-01-01T00:10:00Z", "owner", "CONTROL", 0.5f)
                journal.event(provisional, "observation_status", "2026-01-01T00:11:00Z", JSONObject().put("status", "missing"))
                assertNull(journal.attachObservedSession(provisional, "other", "sdk-session"))
                assertEquals(original, journal.attachObservedSession(provisional, "owner", "sdk-session"))
                journal.readableDatabase.rawQuery("SELECT status FROM sessions WHERE id=?", arrayOf(provisional)).use { c -> assertTrue(c.moveToFirst()); assertEquals("merged", c.getString(0)) }
                journal.readableDatabase.rawQuery("SELECT count(*) FROM events WHERE session_id=?", arrayOf(original)).use { c -> assertTrue(c.moveToFirst()); assertEquals(1, c.getInt(0)) }
            }
        } finally { context.deleteDatabase(name) }
    }
    @Test fun serverBindingRequiresMatchingSdkContextAndSurvivesRestart() {
        val context = InstrumentationRegistry.getInstrumentation().targetContext.applicationContext
        val name = "sleep-bind-${UUID.randomUUID()}.db"
        try {
            val id: String
            SleepJournal(context,name).use { journal ->
                id = journal.start("2026-01-01T00:00:00Z","sdk-user","CONTROL",0.5f,"sdk-session")
                assertFalse(journal.bindVerified(id,SleepResearchTransport.VerifiedBinding(id,"wrong","sdk-session","CONTROL")))
                assertTrue(journal.bindVerified(id,SleepResearchTransport.VerifiedBinding(id,"sdk-user","sdk-session","STANDARD_TMR")))
            }
            SleepJournal(context,name).use { journal ->
                journal.readableDatabase.rawQuery("SELECT identity_verified,server_session_id,study_group FROM sessions WHERE id=?",arrayOf(id)).use { c ->
                    assertTrue(c.moveToFirst());assertEquals(1,c.getInt(0));assertEquals(id,c.getString(1));assertEquals("STANDARD_TMR",c.getString(2))
                }
            }
        } finally { context.deleteDatabase(name) }
    }
}