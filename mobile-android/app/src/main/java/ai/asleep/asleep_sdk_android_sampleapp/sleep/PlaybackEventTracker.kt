package ai.asleep.asleep_sdk_android_sampleapp.sleep

/** Converts player-observed state into segmented, monotonic playback events for one audio item. */
class PlaybackEventTracker(private val now: () -> Long, private val emit: (String, Long, String?) -> Unit) {
    enum class State { IDLE, BUFFERING, READY, ENDED }
    private val clock = PlaybackClock(now)
    private var playing = false
    private var hasPlayed = false
    private var stopping = false
    var terminal = false; private set

    fun requestStart() { if (!terminal) emit("requested", 0, "start_requested") }
    fun requestPause(): Boolean { if (terminal || stopping) return false; emit("requested", 0, "pause_requested"); return true }
    fun requestResume(): Boolean { if (terminal || stopping) return false; emit("requested", 0, "resume_requested"); return true }
    fun requestStop(): Boolean {
        if (terminal || stopping) return false
        stopping = true
        emit("requested", 0, "stop_requested")
        return true
    }

    /** Called with an actual player state snapshot; READY alone does not prove audio is playing. */
    fun observe(state: State, isPlaying: Boolean, playWhenReady: Boolean) {
        if (terminal) return
        if (state == State.ENDED) { finish("completed", null); return }
        if (stopping && state == State.IDLE && !isPlaying) { finish("stopped", null); return }
        if (isPlaying && !playing) {
            clock.start()
            playing = true
            emit(if (hasPlayed) "resumed" else "started", 0, null)
            hasPlayed = true
        } else if (!isPlaying && playing) {
            playing = false
            val reason = when {
                stopping -> "stop_pending"
                state == State.BUFFERING -> "buffering"
                !playWhenReady -> "paused_by_player"
                else -> "player_not_playing"
            }
            emit("paused", clock.stop(), reason)
        }
    }

    /** Error callbacks carry the actual player error; no successful stop is inferred. */
    fun error(reason: String) { if (!terminal) finish("error", reason) }

    private fun finish(type: String, reason: String?) {
        val duration = if (playing) clock.stop() else 0
        playing = false
        terminal = true
        emit(type, duration, reason)
    }
}

