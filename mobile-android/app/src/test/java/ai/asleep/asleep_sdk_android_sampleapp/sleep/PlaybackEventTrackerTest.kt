package ai.asleep.asleep_sdk_android_sampleapp.sleep

import org.junit.Assert.*
import org.junit.Test

class PlaybackEventTrackerTest {
    private data class Event(val type: String, val duration: Long, val reason: String?)

    @Test fun recordsRequestsSeparatelyAndOnlyConfirmsStopFromPlayerIdle() {
        var time = 0L
        val events = mutableListOf<Event>()
        val tracker = PlaybackEventTracker({ time }) { type, duration, reason -> events.add(Event(type, duration, reason)) }
        tracker.requestStart()
        tracker.observe(PlaybackEventTracker.State.READY, false, true)
        assertEquals(listOf(Event("requested", 0, "start_requested")), events)
        time = 10; tracker.observe(PlaybackEventTracker.State.READY, true, true)
        time = 130; assertTrue(tracker.requestPause())
        tracker.observe(PlaybackEventTracker.State.READY, false, false)
        time = 200; assertTrue(tracker.requestResume())
        time = 220; tracker.observe(PlaybackEventTracker.State.READY, true, true)
        time = 300; assertTrue(tracker.requestStop())
        assertFalse(tracker.requestStop())
        assertFalse(tracker.terminal)
        // Still playing: do not confuse the request with a confirmed stop.
        tracker.observe(PlaybackEventTracker.State.READY, true, true)
        time = 330; tracker.observe(PlaybackEventTracker.State.IDLE, false, false)
        assertTrue(tracker.terminal)
        assertEquals(listOf(
            Event("requested", 0, "start_requested"), Event("started", 0, null),
            Event("requested", 0, "pause_requested"), Event("paused", 120, "paused_by_player"),
            Event("requested", 0, "resume_requested"), Event("resumed", 0, null),
            Event("requested", 0, "stop_requested"), Event("stopped", 110, null)
        ), events)
    }

    @Test fun bufferingInterruptionAndErrorCountSeparateActualSegments() {
        var time = 10L
        val events = mutableListOf<Event>()
        val tracker = PlaybackEventTracker({ time }) { type, duration, reason -> events.add(Event(type, duration, reason)) }
        tracker.observe(PlaybackEventTracker.State.READY, true, true)
        time = 40; tracker.observe(PlaybackEventTracker.State.BUFFERING, false, true)
        time = 100; tracker.observe(PlaybackEventTracker.State.READY, true, true)
        time = 150; tracker.error("ERROR_CODE_IO_NETWORK_CONNECTION_FAILED")
        tracker.observe(PlaybackEventTracker.State.IDLE, false, false)
        assertEquals(listOf(Event("started", 0, null), Event("paused", 30, "buffering"),
            Event("resumed", 0, null), Event("error", 50, "ERROR_CODE_IO_NETWORK_CONNECTION_FAILED")), events)
        assertTrue(tracker.terminal)
    }

    @Test fun completedAndStoppedEventsAreNotDuplicated() {
        var time = 0L
        val events = mutableListOf<Event>()
        val tracker = PlaybackEventTracker({ time }) { type, duration, reason -> events.add(Event(type, duration, reason)) }
        tracker.observe(PlaybackEventTracker.State.READY, true, true)
        tracker.observe(PlaybackEventTracker.State.READY, true, true)
        time = 40; tracker.observe(PlaybackEventTracker.State.ENDED, false, true)
        tracker.observe(PlaybackEventTracker.State.IDLE, false, false)
        assertFalse(tracker.requestStop())
        assertEquals(listOf(Event("started", 0, null), Event("completed", 40, null)), events)
    }

    @Test fun stopBeforePlaybackProducesZeroDurationWithoutInventingStart() {
        val events = mutableListOf<Event>()
        val tracker = PlaybackEventTracker({ 0 }) { type, duration, reason -> events.add(Event(type, duration, reason)) }
        tracker.requestStart()
        tracker.requestStop()
        tracker.observe(PlaybackEventTracker.State.IDLE, false, false)
        assertEquals(listOf(Event("requested", 0, "start_requested"), Event("requested", 0, "stop_requested"),
            Event("stopped", 0, null)), events)
    }

    @Test fun separateTrackerInstancesCannotReattributeDelayedOldCallbacks() {
        var time = 0L
        val old = mutableListOf<Event>()
        val next = mutableListOf<Event>()
        val first = PlaybackEventTracker({ time }) { type, duration, reason -> old.add(Event(type, duration, reason)) }
        val second = PlaybackEventTracker({ time }) { type, duration, reason -> next.add(Event(type, duration, reason)) }
        first.observe(PlaybackEventTracker.State.READY, true, true)
        time = 10; first.observe(PlaybackEventTracker.State.ENDED, false, true)
        second.observe(PlaybackEventTracker.State.READY, true, true)
        time = 20; first.observe(PlaybackEventTracker.State.READY, true, true)
        assertEquals(listOf(Event("started", 0, null), Event("completed", 10, null)), old)
        assertEquals(listOf(Event("started", 0, null)), next)
    }
}
