package ai.asleep.asleep_sdk_android_sampleapp.sleep

/**
 * Pure decision engine for simulated sessions. It does not connect to a player or authorize playback.
 * The caller must provide an approved, already ordered list of blocks and schedule [nextDeadline].
 * Times are monotonic elapsed milliseconds, not wall-clock sleep-stage timestamps.
 */
class SleepPlaybackPlanner(private val policy: Policy) {
    enum class Stage { WAKE, LIGHT, DEEP, REM, UNKNOWN }
    enum class AudioKind { MUSIC, WHITE_NOISE }
    enum class LimitBasis { CONFIRMED_PLAYBACK, OBSERVED_DEEP_SLEEP }

    data class Block(val audioId: String, val kind: AudioKind, val maximumMs: Long) {
        init {
            require(audioId.isNotBlank())
            require(maximumMs in 1..MAX_BLOCK_MS)
        }
    }

    /** All parameters must come from an approved protocol, not client defaults. */
    data class Policy(
        val blocks: List<Block>,
        val requiredDeepObservations: Int,
        val observationMaxAgeMs: Long,
        val nightlyLimitMs: Long,
        val limitBasis: LimitBasis
    ) {
        init {
            require(blocks.isNotEmpty())
            require(requiredDeepObservations > 0)
            require(observationMaxAgeMs > 0 && observationMaxAgeMs <= Long.MAX_VALUE / 2)
            require(nightlyLimitMs in 1..MAX_NIGHTLY_MS)
        }
    }

    sealed class Command {
        data class Start(val blockIndex: Int, val block: Block) : Command()
        data class Pause(val blockIndex: Int) : Command()
        data class Resume(val blockIndex: Int) : Command()
        data class Stop(val blockIndex: Int, val reason: StopReason) : Command()
    }
    enum class StopReason { BLOCK_LIMIT, NIGHTLY_LIMIT, PLAYER_ERROR, CANCELLED }
    private enum class Phase { IDLE, STARTING, PLAYING, PAUSING, PAUSED, STOPPING, FINISHED }

    var observedDeepSleepMs: Long = 0; private set
    var confirmedPlaybackMs: Long = 0; private set
    var finished: Boolean = false; private set
    var blockIndex: Int = 0; private set
    var blockPlaybackMs: Long = 0; private set

    private var phase = Phase.IDLE
    private var lastAccountedMs: Long? = null
    private var lastStage: Stage? = null
    private var lastStageMs: Long? = null
    private var consecutiveDeep = 0
    private var playerIsPlaying = false
    private var stopReason: StopReason? = null

    /** Repeated observations at the same time are not counted twice. */
    fun observe(atMs: Long, stage: Stage): List<Command> {
        advance(atMs)
        val previousAt = lastStageMs
        if (previousAt == atMs) {
            require(stage == lastStage) { "Conflicting observations at the same time" }
            return reconcile(atMs)
        }
        val previousWasFreshDeep = lastStage == Stage.DEEP && previousAt != null &&
            atMs - previousAt < policy.observationMaxAgeMs
        consecutiveDeep = if (stage == Stage.DEEP) {
            if (previousWasFreshDeep) (consecutiveDeep + 1).coerceAtMost(policy.requiredDeepObservations) else 1
        } else 0
        lastStage = stage
        lastStageMs = atMs
        return reconcile(atMs)
    }

    fun tick(atMs: Long): List<Command> { advance(atMs); return reconcile(atMs) }

    /** Player state callbacks must include the block index from the issued command. */
    fun onPlayerPlaying(atMs: Long, callbackBlockIndex: Int, playing: Boolean): List<Command> {
        advance(atMs)
        if (callbackBlockIndex != blockIndex || phase == Phase.IDLE || phase == Phase.FINISHED) return emptyList()
        playerIsPlaying = playing
        if (playing) {
            if (phase == Phase.STARTING) phase = Phase.PLAYING
        } else {
            when (phase) {
                Phase.STOPPING -> completeStop()
                Phase.STARTING, Phase.PLAYING, Phase.PAUSING -> phase = Phase.PAUSED
                else -> Unit
            }
        }
        return reconcile(atMs)
    }

    /** Completion advances exactly one block; short files are never counted as a full block. */
    fun onPlayerCompleted(atMs: Long, callbackBlockIndex: Int): List<Command> {
        advance(atMs)
        if (callbackBlockIndex != blockIndex || phase == Phase.IDLE || phase == Phase.FINISHED) return emptyList()
        playerIsPlaying = false
        if (phase == Phase.STOPPING && stopReason != StopReason.BLOCK_LIMIT) finish()
        else advanceBlock()
        return reconcile(atMs)
    }

    fun onPlayerError(atMs: Long, callbackBlockIndex: Int): List<Command> {
        advance(atMs)
        if (callbackBlockIndex != blockIndex || phase == Phase.IDLE || phase == Phase.FINISHED) return emptyList()
        if (phase == Phase.STOPPING) { stopReason = StopReason.PLAYER_ERROR; return emptyList() }
        phase = Phase.STOPPING
        stopReason = StopReason.PLAYER_ERROR
        return listOf(Command.Stop(blockIndex, StopReason.PLAYER_ERROR))
    }

    fun cancel(atMs: Long): List<Command> {
        advance(atMs)
        if (finished) return emptyList()
        if (phase == Phase.IDLE) { finish(); return emptyList() }
        if (phase == Phase.STOPPING) { stopReason = StopReason.CANCELLED; return emptyList() }
        phase = Phase.STOPPING
        stopReason = StopReason.CANCELLED
        return listOf(Command.Stop(blockIndex, StopReason.CANCELLED))
    }

    /**
     * Next monotonic time at which a caller must re-evaluate. Callbacks or scheduler delays may
     * cause overshoot; the planner cannot itself enforce a physical or real-time playback limit.
     */
    fun nextDeadline(atMs: Long): Long? {
        require(lastAccountedMs == null || atMs == lastAccountedMs) { "Call tick first" }
        if (finished) return null
        val deadlines = mutableListOf<Long>()
        val stageAt = lastStageMs
        if (lastStage == Stage.DEEP && stageAt != null && atMs < safeAdd(stageAt, policy.observationMaxAgeMs)) {
            deadlines.add(safeAdd(stageAt, policy.observationMaxAgeMs))
            if (policy.limitBasis == LimitBasis.OBSERVED_DEEP_SLEEP)
                deadlines.add(safeAdd(atMs, (policy.nightlyLimitMs - observedDeepSleepMs).coerceAtLeast(0)))
        }
        if (playerIsPlaying) {
            deadlines.add(safeAdd(atMs, (policy.blocks[blockIndex].maximumMs - blockPlaybackMs).coerceAtLeast(0)))
            if (policy.limitBasis == LimitBasis.CONFIRMED_PLAYBACK)
                deadlines.add(safeAdd(atMs, (policy.nightlyLimitMs - confirmedPlaybackMs).coerceAtLeast(0)))
        }
        return deadlines.minOrNull()
    }

    private fun advance(atMs: Long) {
        require(atMs >= 0)
        val previous = lastAccountedMs
        require(previous == null || atMs >= previous) { "Non-monotonic event time" }
        if (previous != null) {
            val elapsed = atMs - previous
            if (playerIsPlaying) {
                confirmedPlaybackMs = safeAdd(confirmedPlaybackMs, elapsed)
                blockPlaybackMs = safeAdd(blockPlaybackMs, elapsed)
            }
            val stageAt = lastStageMs
            if (lastStage == Stage.DEEP && stageAt != null) {
                val validUntil = safeAdd(stageAt, policy.observationMaxAgeMs)
                val deepEnd = minOf(atMs, validUntil)
                if (deepEnd > previous) observedDeepSleepMs = safeAdd(observedDeepSleepMs, deepEnd - previous)
            }
        }
        lastAccountedMs = atMs
    }

    private fun reconcile(atMs: Long): List<Command> {
        if (finished || phase == Phase.STOPPING) return emptyList()
        val limit = when (policy.limitBasis) {
            LimitBasis.CONFIRMED_PLAYBACK -> confirmedPlaybackMs
            LimitBasis.OBSERVED_DEEP_SLEEP -> observedDeepSleepMs
        }
        if (limit >= policy.nightlyLimitMs) {
            if (phase == Phase.IDLE) { finish(); return emptyList() }
            phase = Phase.STOPPING; stopReason = StopReason.NIGHTLY_LIMIT
            return listOf(Command.Stop(blockIndex, StopReason.NIGHTLY_LIMIT))
        }
        if (phase != Phase.IDLE && blockPlaybackMs >= policy.blocks[blockIndex].maximumMs) {
            phase = Phase.STOPPING; stopReason = StopReason.BLOCK_LIMIT
            return listOf(Command.Stop(blockIndex, StopReason.BLOCK_LIMIT))
        }
        val stageAt = lastStageMs
        val eligible = lastStage == Stage.DEEP && stageAt != null &&
            atMs - stageAt < policy.observationMaxAgeMs && consecutiveDeep >= policy.requiredDeepObservations
        if (!eligible) {
            if (phase == Phase.STARTING || phase == Phase.PLAYING) {
                phase = Phase.PAUSING
                return listOf(Command.Pause(blockIndex))
            }
            return emptyList()
        }
        return when (phase) {
            Phase.IDLE -> {
                phase = Phase.STARTING
                listOf(Command.Start(blockIndex, policy.blocks[blockIndex]))
            }
            Phase.PAUSED -> { phase = Phase.STARTING; listOf(Command.Resume(blockIndex)) }
            else -> emptyList()
        }
    }

    private fun completeStop() {
        playerIsPlaying = false
        if (stopReason == StopReason.BLOCK_LIMIT) advanceBlock() else finish()
    }
    private fun advanceBlock() {
        blockIndex++
        blockPlaybackMs = 0
        stopReason = null
        if (blockIndex >= policy.blocks.size) finish() else phase = Phase.IDLE
    }
    private fun finish() { phase = Phase.FINISHED; finished = true; playerIsPlaying = false }
    private fun safeAdd(a: Long, b: Long): Long = if (a > Long.MAX_VALUE - b) Long.MAX_VALUE else a + b

    companion object {
        const val MAX_BLOCK_MS = 3 * 60 * 1000L
        const val MAX_NIGHTLY_MS = 30 * 60 * 1000L
    }
}
