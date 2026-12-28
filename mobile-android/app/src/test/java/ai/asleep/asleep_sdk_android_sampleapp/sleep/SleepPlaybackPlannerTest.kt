package ai.asleep.asleep_sdk_android_sampleapp.sleep

import org.junit.Assert.*
import org.junit.Test

class SleepPlaybackPlannerTest {
    private fun policy(
        blocks: List<SleepPlaybackPlanner.Block> = listOf(block("a", 1000), block("b", 1000)),
        threshold: Int = 1,
        age: Long = 10000,
        limit: Long = 5000,
        basis: SleepPlaybackPlanner.LimitBasis = SleepPlaybackPlanner.LimitBasis.CONFIRMED_PLAYBACK
    ) = SleepPlaybackPlanner.Policy(blocks, threshold, age, limit, basis)

    companion object {
        private fun block(id: String, ms: Long, kind: SleepPlaybackPlanner.AudioKind = SleepPlaybackPlanner.AudioKind.MUSIC) =
            SleepPlaybackPlanner.Block(id, kind, ms)
    }

    @Test fun sequencesBlocksAndCountsOnlyConfirmedPlaybackAcrossPauseAndResume() {
        val p = SleepPlaybackPlanner(policy())
        assertEquals(listOf(SleepPlaybackPlanner.Command.Start(0, block("a", 1000))), p.observe(0, SleepPlaybackPlanner.Stage.DEEP))
        assertTrue(p.onPlayerPlaying(100, 0, true).isEmpty())
        assertEquals(listOf(SleepPlaybackPlanner.Command.Pause(0)), p.observe(400, SleepPlaybackPlanner.Stage.WAKE))
        assertTrue(p.onPlayerPlaying(450, 0, false).isEmpty())
        assertEquals(350, p.confirmedPlaybackMs)
        assertEquals(listOf(SleepPlaybackPlanner.Command.Resume(0)), p.observe(900, SleepPlaybackPlanner.Stage.DEEP))
        assertTrue(p.onPlayerPlaying(950, 0, true).isEmpty())
        assertEquals(listOf(SleepPlaybackPlanner.Command.Stop(0, SleepPlaybackPlanner.StopReason.BLOCK_LIMIT)), p.tick(1600))
        assertEquals(listOf(SleepPlaybackPlanner.Command.Start(1, block("b", 1000))), p.onPlayerPlaying(1600, 0, false))
        assertEquals(1000, p.confirmedPlaybackMs)
        // Late callbacks for the old item cannot stop or advance the next block.
        assertTrue(p.onPlayerPlaying(1601, 0, false).isEmpty())
        assertEquals(1, p.blockIndex)
        assertTrue(p.onPlayerPlaying(1602, 1, true).isEmpty())
        assertEquals(emptyList<SleepPlaybackPlanner.Command>(), p.onPlayerCompleted(1702, 1))
        assertTrue(p.finished)
        assertEquals(1100, p.confirmedPlaybackMs)
    }

    @Test fun duplicateObservationsDoNotSatisfyThresholdAndStaleReadingPauses() {
        val p = SleepPlaybackPlanner(policy(threshold = 2, age = 100))
        assertTrue(p.observe(0, SleepPlaybackPlanner.Stage.DEEP).isEmpty())
        assertTrue(p.observe(0, SleepPlaybackPlanner.Stage.DEEP).isEmpty())
        assertEquals(100L, p.nextDeadline(0))
        assertEquals(listOf(SleepPlaybackPlanner.Command.Start(0, block("a", 1000))), p.observe(50, SleepPlaybackPlanner.Stage.DEEP))
        p.onPlayerPlaying(60, 0, true)
        assertEquals(150L, p.nextDeadline(60))
        assertEquals(listOf(SleepPlaybackPlanner.Command.Pause(0)), p.tick(150))
        assertTrue(p.onPlayerPlaying(160, 0, false).isEmpty())
        assertEquals(150, p.observedDeepSleepMs)
        assertEquals(100, p.confirmedPlaybackMs)
        assertTrue(p.observe(200, SleepPlaybackPlanner.Stage.DEEP).isEmpty())
        assertEquals(listOf(SleepPlaybackPlanner.Command.Resume(0)), p.observe(250, SleepPlaybackPlanner.Stage.DEEP))
    }

    @Test fun nonDeepAndUnknownReadingsPauseAndRequireNewDeepEvidence() {
        for (stage in listOf(SleepPlaybackPlanner.Stage.WAKE, SleepPlaybackPlanner.Stage.LIGHT, SleepPlaybackPlanner.Stage.REM, SleepPlaybackPlanner.Stage.UNKNOWN)) {
            val p = SleepPlaybackPlanner(policy(threshold = 2))
            p.observe(0, SleepPlaybackPlanner.Stage.DEEP)
            p.observe(1, SleepPlaybackPlanner.Stage.DEEP)
            p.onPlayerPlaying(2, 0, true)
            assertEquals(listOf(SleepPlaybackPlanner.Command.Pause(0)), p.observe(3, stage))
            p.onPlayerPlaying(4, 0, false)
            assertTrue(p.observe(5, SleepPlaybackPlanner.Stage.DEEP).isEmpty())
            assertEquals(listOf(SleepPlaybackPlanner.Command.Resume(0)), p.observe(6, SleepPlaybackPlanner.Stage.DEEP))
        }
    }

    @Test fun nightlyLimitCountsUntilPlayerConfirmsPauseAndNeverResumes() {
        val p = SleepPlaybackPlanner(policy(blocks = listOf(block("a", 1000)), limit = 200))
        p.observe(0, SleepPlaybackPlanner.Stage.DEEP)
        p.onPlayerPlaying(10, 0, true)
        assertEquals(listOf(SleepPlaybackPlanner.Command.Pause(0)), p.observe(160, SleepPlaybackPlanner.Stage.WAKE))
        assertEquals(listOf(SleepPlaybackPlanner.Command.Stop(0, SleepPlaybackPlanner.StopReason.NIGHTLY_LIMIT)), p.tick(210))
        assertTrue(p.onPlayerPlaying(225, 0, false).isEmpty())
        assertEquals(215, p.confirmedPlaybackMs) // Actual confirmation is late, so report the overshoot.
        assertTrue(p.finished)
        assertTrue(p.observe(226, SleepPlaybackPlanner.Stage.DEEP).isEmpty())
    }

    @Test fun deepSleepLimitIsExplicitAndExcludesGapsAndWake() {
        val p = SleepPlaybackPlanner(policy(age = 100, limit = 150, basis = SleepPlaybackPlanner.LimitBasis.OBSERVED_DEEP_SLEEP))
        p.observe(0, SleepPlaybackPlanner.Stage.DEEP)
        p.onPlayerPlaying(1, 0, true)
        assertEquals(listOf(SleepPlaybackPlanner.Command.Pause(0)), p.tick(100))
        p.onPlayerPlaying(101, 0, false)
        assertTrue(p.tick(200).isEmpty())
        assertEquals(100, p.observedDeepSleepMs)
        assertEquals(listOf(SleepPlaybackPlanner.Command.Resume(0)), p.observe(200, SleepPlaybackPlanner.Stage.DEEP))
        p.onPlayerPlaying(201, 0, true)
        assertEquals(listOf(SleepPlaybackPlanner.Command.Stop(0, SleepPlaybackPlanner.StopReason.NIGHTLY_LIMIT)), p.tick(250))
        assertEquals(150, p.observedDeepSleepMs)
    }

    @Test fun whiteNoiseCanBeExplicitlyScheduledAndErrorsFailClosed() {
        val noise = block("synthetic-noise", 200, SleepPlaybackPlanner.AudioKind.WHITE_NOISE)
        val p = SleepPlaybackPlanner(policy(blocks = listOf(noise)))
        assertEquals(listOf(SleepPlaybackPlanner.Command.Start(0, noise)), p.observe(0, SleepPlaybackPlanner.Stage.DEEP))
        p.onPlayerPlaying(5, 0, true)
        assertEquals(listOf(SleepPlaybackPlanner.Command.Stop(0, SleepPlaybackPlanner.StopReason.PLAYER_ERROR)), p.onPlayerError(10, 0))
        p.onPlayerPlaying(11, 0, false)
        assertTrue(p.finished)
    }

    @Test fun policyRequiresExplicitSafeBoundsAndEventsMustBeMonotonic() {
        assertThrows(IllegalArgumentException::class.java) { policy(blocks = emptyList()) }
        assertThrows(IllegalArgumentException::class.java) { policy(limit = SleepPlaybackPlanner.MAX_NIGHTLY_MS + 1) }
        assertThrows(IllegalArgumentException::class.java) { block("a", SleepPlaybackPlanner.MAX_BLOCK_MS + 1) }
        val p = SleepPlaybackPlanner(policy())
        p.observe(10, SleepPlaybackPlanner.Stage.DEEP)
        assertThrows(IllegalArgumentException::class.java) { p.tick(9) }
        assertThrows(IllegalArgumentException::class.java) { p.observe(10, SleepPlaybackPlanner.Stage.WAKE) }
    }
}
