package ai.asleep.asleep_sdk_android_sampleapp.sleep

import org.junit.Assert.assertEquals
import org.junit.Test

class PlaybackClockTest {
    @Test fun countsOnlyConfirmedIntervalsAcrossPauseAndResume() {
        var time = 100L
        val clock = PlaybackClock { time }
        assertEquals(0L, clock.stop())
        clock.start(); time = 250L
        assertEquals(150L, clock.stop())
        time = 500L; assertEquals(0L, clock.stop())
        clock.start(); time = 700L
        assertEquals(200L, clock.stop())
    }
    @Test fun repeatedStartsDoNotResetAndBackwardsClockDoesNotProduceNegativeDuration() {
        var time = 100L
        val clock = PlaybackClock { time }
        clock.start(); time = 120L; clock.start(); time = 130L
        assertEquals(30L, clock.stop())
        clock.start(); time = 1L; assertEquals(0L, clock.stop())
    }
}
