package ai.asleep.asleep_sdk_android_sampleapp.sleep

import android.content.ContentValues
import android.content.Context
import android.content.ContextWrapper
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import java.util.UUID

@RunWith(AndroidJUnit4::class)
class SleepJournalInstrumentedTest {
    @Test fun journalAcceptsContextWithoutApplicationContext() {
        val context = InstrumentationRegistry.getInstrumentation().targetContext.applicationContext
        val wrapper = object : ContextWrapper(context) { override fun getApplicationContext(): Context? = null }
        val name = "sleep-context-${UUID.randomUUID()}.db"
        try {
            SleepJournal(wrapper, name).use { journal ->
                val id = journal.start("2026-01-01T00:00:00Z", "sdk-test", "CONTROL", 0.5f)
                assertTrue(id.isNotBlank())
            }
            SleepJournal(context, name).use { journal ->
                journal.readableDatabase.rawQuery("SELECT count(*) FROM sessions", null).use { c ->
                    assertTrue(c.moveToFirst()); assertEquals(1, c.getInt(0))
                }
            }
        } finally { context.deleteDatabase(name) }
    }
    @Test fun snapshotsPersistAndQueueRetainsEventsUntilAcknowledged() {
        val context = InstrumentationRegistry.getInstrumentation().targetContext.applicationContext
        val name = "sleep-test-${UUID.randomUUID()}.db"
        try {
            val id: String
            SleepJournal(context, name).use { journal ->
                id = journal.start("2026-01-01T00:00:00Z", "sdk-test", "CONTROL", 0.5f)
                journal.snapshot(id, "2026-01-01T00:01:00Z", "session-test", null, listOf(0, 1, 2, 3, -1))
                journal.snapshot(id, "2026-01-01T00:02:00Z", "session-test", null, listOf(0, 1, 2, 3, -1))
                journal.event(id, "observation_status", "2026-01-01T00:01:30Z", JSONObject().put("status", "missing"))
                journal.event(id, "volume", "2026-01-01T00:02:00Z", JSONObject().put("newPlayerVolume", 0.5).put("reason", "calibration"))
                assertTrue(JournalEventQueue(journal).pending(id, 500).isEmpty())
            }
            SleepJournal(context, name).use { journal ->
                journal.readableDatabase.rawQuery("SELECT count(*) FROM stage_snapshots WHERE session_id=?", arrayOf(id)).use { c ->
                    assertTrue(c.moveToFirst()); assertEquals(1, c.getInt(0))
                }
                // This is a disposable test database, not an authentication mechanism.
                journal.writableDatabase.update("sessions", ContentValues().apply { put("identity_verified", 1); put("server_session_id", UUID.randomUUID().toString()) }, "id=?", arrayOf(id))
                val queue = JournalEventQueue(journal)
                val events = queue.pending(id, 500)
                assertEquals(3, events.size)
                assertTrue(events.any { it.kind == "stage" && it.payload["observationType"] == "status" && it.payload["status"] == "missing" })
                assertTrue(events.any { it.kind == "stage" && it.payload["observationType"] == "snapshot" })
                assertEquals(events.map { it.id }, queue.pending(id, 500).map { it.id })
                queue.acknowledge(id, events.map { it.id })
            }
            SleepJournal(context, name).use { assertTrue(JournalEventQueue(it).pending(id, 500).isEmpty()); assertFalse(JournalEventQueue(it).hasUnsynced(id)) }
        } finally { context.deleteDatabase(name) }
    }
    @Test fun staleSummaryAcknowledgementDoesNotHideReplacement() {
        val context = InstrumentationRegistry.getInstrumentation().targetContext.applicationContext
        val name = "sleep-summary-${UUID.randomUUID()}.db"
        try {
            SleepJournal(context, name).use { journal ->
                val id = journal.start("2026-01-01T00:00:00Z", "sdk-test", "CONTROL", 0.5f)
                val oldAt = "2026-01-01T01:00:00Z"
                val newAt = "2026-01-01T01:01:00Z"
                val oldData = JSONObject().put("version", 1).toString()
                val newData = JSONObject().put("version", 2).toString()
                journal.summary(id, "available", oldAt, JSONObject(oldData))
                assertEquals(1, journal.writableDatabase.update("summaries", ContentValues().apply {
                    put("retrieved_at", newAt); put("data", newData); put("synced", 0)
                }, "session_id=?", arrayOf(id)))
                assertFalse(journal.acknowledgeSummary(id, oldAt, oldData))
                journal.readableDatabase.rawQuery("SELECT synced FROM summaries WHERE session_id=?", arrayOf(id)).use {
                    assertTrue(it.moveToFirst()); assertEquals(0, it.getInt(0))
                }
                assertTrue(journal.acknowledgeSummary(id, newAt, newData))
            }
        } finally { context.deleteDatabase(name) }
    }
    @Test fun unuploadableRecordsDoNotStarveValidEvents() {
        val context = InstrumentationRegistry.getInstrumentation().targetContext.applicationContext
        val name = "sleep-starvation-${UUID.randomUUID()}.db"
        try {
            SleepJournal(context, name).use { journal ->
                val id = journal.start("2026-01-01T00:00:00Z", "sdk-test", "CONTROL", 0.5f)
                journal.snapshot(id, "2026-01-01T00:01:00Z", "session-test", null, List(8193) { 2 })
                journal.snapshot(id, "2026-01-01T00:03:00Z", "session-test", null, listOf(1, 2, 3))
                journal.event(id, "observation_status", "2026-01-01T00:01:00Z", JSONObject().put("status", "sdk_session_mismatch"))
                journal.event(id, "volume", "2026-01-01T00:02:00Z", JSONObject().put("newPlayerVolume", 0.5).put("reason", "manual"))
                journal.writableDatabase.update("sessions", ContentValues().apply {
                    put("identity_verified", 1); put("server_session_id", UUID.randomUUID().toString())
                }, "id=?", arrayOf(id))
                val queue = JournalEventQueue(journal)
                val first = queue.pending(id, 1).single()
                assertEquals("volume", first.kind)
                queue.acknowledge(id, listOf(first.id))
                val second = queue.pending(id, 1).single()
                assertEquals("snapshot", second.payload["observationType"])
                assertEquals(listOf(1, 2, 3), second.payload["stages"])
                queue.acknowledge(id, listOf(second.id))
                assertTrue(queue.pending(id, 1).isEmpty())
                // Oversized and unsupported observations remain durable and block completion.
                assertTrue(queue.hasUnsynced(id))
            }
        } finally { context.deleteDatabase(name) }
    }
}



