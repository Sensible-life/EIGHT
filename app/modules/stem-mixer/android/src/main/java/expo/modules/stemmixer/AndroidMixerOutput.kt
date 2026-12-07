package expo.modules.stemmixer

import android.media.AudioAttributes
import android.media.AudioFormat
import android.media.AudioTrack
import android.media.PlaybackParams
import java.nio.ByteBuffer

internal class AndroidMixerOutput : MixerOutput {
  private val track = AudioTrack.Builder()
    .setAudioAttributes(AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA).setContentType(AudioAttributes.CONTENT_TYPE_MUSIC).build())
    .setAudioFormat(AudioFormat.Builder().setSampleRate(SharedPcmMixer.RATE).setEncoding(AudioFormat.ENCODING_PCM_16BIT).setChannelMask(AudioFormat.CHANNEL_OUT_STEREO).build())
    .setTransferMode(AudioTrack.MODE_STREAM)
    .setBufferSizeInBytes(outputBufferBytes(AudioTrack.getMinBufferSize(SharedPcmMixer.RATE, AudioFormat.CHANNEL_OUT_STEREO, AudioFormat.ENCODING_PCM_16BIT)))
    .build()
  init {
    if (track.state != AudioTrack.STATE_INITIALIZED) { track.release(); error("Could not initialize audio output.") }
  }
  override val playbackHeadPosition get() = track.playbackHeadPosition
  override val underrunCount get() = track.underrunCount
  override fun write(buffer: ByteBuffer) = track.write(buffer, buffer.remaining(), AudioTrack.WRITE_NON_BLOCKING)
  override fun play() = track.play()
  override fun pause() = track.pause()
  override fun flush() = track.flush()
  override fun rate(speed: Float) {
    require(speed.isFinite() && speed in .5f..1.5f) { "Unsupported playback speed: $speed" }
    try {
      track.playbackParams = PlaybackParams().allowDefaults().setPitch(1f).setSpeed(speed).setAudioFallbackMode(PlaybackParams.AUDIO_FALLBACK_MODE_FAIL)
    } catch (e: IllegalArgumentException) {
      // Keep pitch correction mandatory; never silently fall back to pitch-changing resampling.
      throw IllegalArgumentException("Audio output rejected ${speed}x with pitch 1.0 (buffer ${track.bufferSizeInFrames} frames). ${e.message}", e)
    }
  }
  override fun volume(gain: Float) { track.setVolume(gain) }
  override fun close() = track.release()
}
