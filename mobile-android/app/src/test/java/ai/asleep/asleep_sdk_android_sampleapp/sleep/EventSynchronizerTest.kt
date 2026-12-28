package ai.asleep.asleep_sdk_android_sampleapp.sleep

import org.junit.Assert.*
import org.junit.Test

class EventSynchronizerTest {
    @Test fun failuresRetainSameIdsUntilServerAcknowledges() {
        val pending = mutableListOf(PendingEvent("event-1", "volume", "2026-01-01T00:00:00Z", mapOf("reason" to "manual")))
        val sent = mutableListOf<String>()
        var online = false
        val queue = object : EventQueue {
            override fun pending(sessionId: String, limit: Int) = pending.toList()
            override fun acknowledge(sessionId: String, ids: List<String>) { pending.removeAll { it.id in ids } }
        }
        val sync = EventSynchronizer(queue) { _, events -> sent.add(events.single().id); online }
        assertFalse(sync.syncBatch("session", false)); assertTrue(sent.isEmpty())
        assertFalse(sync.syncBatch("session", true)); assertEquals(1, pending.size)
        online = true; assertTrue(sync.syncBatch("session", true)); assertTrue(pending.isEmpty())
        assertEquals(listOf("event-1", "event-1"), sent)
    }
    @Test fun routesToBackendIdAndRetriesAfterLostAcknowledgement() {
        val pending = mutableListOf(PendingEvent("event-1", "stage", "2026-01-01T00:00:00Z", emptyMap()))
        val received = mutableSetOf<String>()
        var lostResponse = true
        var remoteId = ""
        val queue = object : EventQueue {
            override fun pending(sessionId: String, limit: Int): List<PendingEvent> {
                assertEquals("local", sessionId); return pending.toList()
            }
            override fun acknowledge(sessionId: String, ids: List<String>) {
                assertEquals("local", sessionId); pending.removeAll { it.id in ids }
            }
        }
        val sync = EventSynchronizer(queue) { id, events ->
            remoteId = id; received.addAll(events.map { it.id })
            if (lostResponse) { lostResponse = false; false } else true
        }
        assertFalse(sync.syncBatch("local", true, "server"))
        assertEquals(1, pending.size)
        assertTrue(sync.syncBatch("local", true, "server"))
        assertEquals("server", remoteId); assertTrue(pending.isEmpty()); assertEquals(setOf("event-1"), received)
    }
}

