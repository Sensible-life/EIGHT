package expo.modules.stemmixer

import kotlin.concurrent.thread

/** One output and one time-stretcher AFTER mixing, independent of the JS/UI thread. */
internal class AudioTrackPlayer(
  private val mixer: SharedPcmMixer,
  private val track: MixerOutput,
  startWorker: Boolean = true,
  workerSetup: () -> Unit = {},
) : AutoCloseable {
  private val lock = Any()
  private var playing = false
  private var ended = false
  private var error: String? = null
  @Volatile private var closed = false
  private var origin = 0L
  private var written = 0L
  private var previousHead = 0L
  private var headWrap = 0L
  val duration get() = mixer.duration
  private val worker: Thread?

  init {
    worker = if (startWorker) thread(name = "EightStemMixer", isDaemon = true) {
      workerSetup()
      while (!closed) {
        tick()
        Thread.sleep(3)
      }
    } else null
  }
  internal fun tick() = synchronized(lock) {
    if (!closed && playing) pumpSafely()
  }
  private fun pumpSafely() {
    try { pump() }
    catch (e: Exception) { error = e.message ?: "Audio output failed."; playing = false; track.pause() }
  }
  private fun head(): Long {
    val raw = track.playbackHeadPosition.toLong() and 0xffffffffL
    if (raw < previousHead) headWrap += 1L shl 32
    previousHead = raw
    return headWrap + raw
  }
  private fun positionFrame() = mixer.position(origin, head())
  private fun pump() {
    // Nonblocking writes leave controls responsive even when the audio queue is full.
    // Keep a partially accepted block; advancing just one layer is impossible.
    repeat(12) {
      val buffer = if (mixer.output.hasRemaining()) mixer.output else mixer.render()
      if (!buffer.hasRemaining()) {
        if (head() >= written) { playing = false; ended = true; track.pause() }
        return
      }
      val accepted = track.write(buffer)
      check(accepted >= 0) { "Audio output error $accepted." }
      check(accepted % 4 == 0) { "Audio output split a PCM frame." }
      written += accepted / 4
      if (accepted == 0 || buffer.hasRemaining()) return
    }
  }
  private fun reset(position: Long) {
    track.pause(); track.flush()
    mixer.seek(position)
    origin = mixer.cursor; written = 0; previousHead = 0; headWrap = 0
    ended = false; error = null
  }
  fun play(from: Double?) = synchronized(lock) {
    check(!closed)
    if (from != null) { require(from.isFinite()); reset((from * SharedPcmMixer.RATE).toLong()) }
    else if (ended) reset(mixer.loopStart ?: 0)
    else if (error != null) reset(positionFrame())
    if (!playing) { playing = true; pumpSafely(); if (playing) track.play() }
    else if (from != null) { pumpSafely(); if (playing) track.play() }
  }
  fun pause() = synchronized(lock) { if (!closed) { track.pause(); playing = false } }
  fun seek(position: Double) = synchronized(lock) {
    check(!closed); require(position.isFinite())
    reset((position * SharedPcmMixer.RATE).toLong())
    if (playing) { pumpSafely(); if (playing) track.play() }
  }
  fun rate(rate: Double) = synchronized(lock) {
    check(!closed); require(rate.isFinite() && rate in .5..1.5)
    // Rate and pitch apply to the combined stream, including already queued frames.
    // No per-layer time-stretch history, seeks, flushes or restart on speed changes.
    // A nonzero speed can implicitly start Android's paused output. Empty its
    // queue first so no old audio can escape before the following pause call.
    if (!playing) reset(if (ended) 0 else positionFrame())
    try { track.rate(rate.toFloat()) }
    finally {
      // Also restore pause if a platform implementation rejects the new parameters.
      if (!playing) track.pause()
    }
  }
  fun loop(start: Double?, end: Double?) = synchronized(lock) {
    check(!closed)
    val position = positionFrame()
    mixer.setLoop(start, end)
    reset(position)
    if (playing) { pumpSafely(); if (playing) track.play() }
  }
  fun gain(stem: String, value: Double) = synchronized(lock) {
    if (!closed) {
      mixer.gain(stem, value.toFloat(), immediate = !playing)
      if (!playing) reset(if (ended) 0 else positionFrame())
    }
  }
  fun master(value: Double) = synchronized(lock) { require(value.isFinite()); if (!closed) track.volume(value.toFloat().coerceIn(0f, 1f)); Unit }
  fun snapshot(): Map<String, Any?> = synchronized(lock) {
    mapOf("position" to (if (ended) 0.0 else positionFrame().toDouble() / SharedPcmMixer.RATE), "playing" to playing, "ended" to ended, "error" to error, "underruns" to track.underrunCount)
  }
  override fun close() {
    synchronized(lock) {
      if (closed) return
      closed = true; playing = false
      track.pause(); track.flush(); track.close(); mixer.close()
    }
    worker?.join(1000)
  }
}
