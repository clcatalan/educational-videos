package ai.asleep.asleep_sdk_android_sampleapp.sleep

import android.content.Context
import android.os.SystemClock
import androidx.media3.common.MediaItem
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.exoplayer.ExoPlayer
import java.util.UUID

/** Player-reported events describe digital playback, not measured acoustic sound. */
class TmrAudioPlayer(context: Context, private val listener: (String, String?, Long, Float, String?) -> Unit = { _, _, _, _, _ -> }) {
    private val applicationContext = context.applicationContext
    private var volume = 1f
    private data class Run(val audioId: String, val player: ExoPlayer, val tracker: PlaybackEventTracker)
    private var active: Run? = null

    private fun start(uri: String, audioId: String, looping: Boolean) {
        require(audioId.isNotBlank())
        check(active == null) { "Previous player has not confirmed its end" }
        val player = ExoPlayer.Builder(applicationContext).build()
        player.volume = volume
        val tracker = PlaybackEventTracker({ SystemClock.elapsedRealtime() }) { type, duration, reason ->
            listener(type, audioId, duration, player.volume, reason)
        }
        val run = Run(audioId, player, tracker)
        active = run
        player.addListener(object : Player.Listener {
            override fun onEvents(player: Player, events: Player.Events) {
                if (active === run) observe(run)
            }
            override fun onPlayerError(error: PlaybackException) {
                if (active !== run) return
                tracker.error(error.errorCodeName)
                releaseIfTerminal(run)
            }
        })
        tracker.requestStart()
        try {
            player.repeatMode = if (looping) Player.REPEAT_MODE_ONE else Player.REPEAT_MODE_OFF
            player.setMediaItem(MediaItem.Builder().setUri(uri).setMediaId(UUID.randomUUID().toString()).build())
            player.prepare()
            player.play()
            if (active === run) observe(run)
        } catch (e: RuntimeException) {
            tracker.error("player_setup_failed:${e.javaClass.simpleName}")
            releaseIfTerminal(run)
        }
    }

    private fun observe(run: Run) {
        if (active !== run) return
        val state = when (run.player.playbackState) {
            Player.STATE_BUFFERING -> PlaybackEventTracker.State.BUFFERING
            Player.STATE_READY -> PlaybackEventTracker.State.READY
            Player.STATE_ENDED -> PlaybackEventTracker.State.ENDED
            else -> PlaybackEventTracker.State.IDLE
        }
        run.tracker.observe(state, run.player.isPlaying, run.player.playWhenReady)
        releaseIfTerminal(run)
    }

    private fun releaseIfTerminal(run: Run) {
        if (active !== run || !run.tracker.terminal) return
        active = null
        run.player.release()
    }

    fun setVolume(volume: Float, reason: String = "manual") {
        val before = this.volume
        this.volume = volume.coerceIn(0f, 1f)
        active?.player?.volume = this.volume
        if (before != this.volume) listener("volume", active?.audioId, 0, this.volume, "$reason|$before")
    }
    fun setVolumePercent(volumePercent: Int, reason: String = "manual") = setVolume(volumePercent.coerceIn(0, 100) / 100f, reason)
    fun playCue(cueUrl: String, cueId: String = cueUrl) = start(cueUrl, cueId, false)
    fun playLoopingWhiteNoise() = start(CONTROL_WHITE_NOISE_URI, "white_noise", true)
    fun pausePlayback() {
        val run = active ?: return
        observe(run)
        if (active !== run || !run.tracker.requestPause()) return
        run.player.pause()
        if (active === run) observe(run)
    }
    fun resumePlayback() {
        val run = active ?: return
        if (!run.tracker.requestResume()) return
        run.player.play()
        if (active === run) observe(run)
    }
    fun stopCue() = stopPlayback()
    fun stopWhiteNoise() = stopPlayback()
    fun stopPreview() = stopPlayback()
    private fun stopPlayback() {
        val run = active ?: return
        observe(run)
        if (active !== run || !run.tracker.requestStop()) return
        run.player.stop()
        // Stop can already be idle before an onEvents callback (for example, before preparation).
        // A getter snapshot is player-reported; the request event alone is never called a stop.
        if (active === run) observe(run)
    }
    fun release() {
        stopPlayback()
        active?.let { run ->
            // Do not claim a confirmed stop if the player has not reported idle.
            run.tracker.error("release_before_stop_confirmation")
            releaseIfTerminal(run)
        }
    }
    private companion object { const val CONTROL_WHITE_NOISE_URI = "asset:///white_noise.mp3" }
}



