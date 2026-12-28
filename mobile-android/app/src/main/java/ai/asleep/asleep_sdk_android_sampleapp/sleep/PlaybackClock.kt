package ai.asleep.asleep_sdk_android_sampleapp.sleep

/** Counts only intervals confirmed by ExoPlayer's isPlaying callback. */
class PlaybackClock(private val now: () -> Long) {
    private var startedAt: Long? = null
    fun start() { if (startedAt == null) startedAt = now() }
    fun stop(): Long {
        val started = startedAt ?: return 0
        startedAt = null
        return (now() - started).coerceAtLeast(0)
    }
}
