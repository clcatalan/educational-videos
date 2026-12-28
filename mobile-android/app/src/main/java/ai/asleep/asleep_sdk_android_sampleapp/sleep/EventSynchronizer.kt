package ai.asleep.asleep_sdk_android_sampleapp.sleep

/** Batch protocol independent of Android storage and HTTP, so failures can be tested. */
data class PendingEvent(val id: String, val kind: String, val observedAt: String, val payload: Map<String, Any?>)
interface EventQueue {
    fun pending(sessionId: String, limit: Int): List<PendingEvent>
    fun acknowledge(sessionId: String, ids: List<String>)
}
fun interface EventTransport { fun send(sessionId: String, events: List<PendingEvent>): Boolean }
class EventSynchronizer(private val queue: EventQueue, private val transport: EventTransport) {
    /** Caller must establish verified identity and server-side session before invoking. */
    fun syncBatch(sessionId: String, verifiedSession: Boolean, serverSessionId: String = sessionId): Boolean {
        if (!verifiedSession) return false
        val events = queue.pending(sessionId, 500)
        if (events.isEmpty()) return true
        if (!transport.send(serverSessionId, events)) return false
        queue.acknowledge(sessionId, events.map { it.id })
        return true
    }
}

