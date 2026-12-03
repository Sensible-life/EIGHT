package expo.modules.stemmixer

import java.nio.ByteBuffer
import java.nio.ByteOrder

/** No independent layer clocks, seeks, rates or correction timers exist here. */
internal class SharedPcmMixer(private val stems: Map<String, PcmStem>) : AutoCloseable {
  companion object { const val RATE = 48000; const val BLOCK = 512 }
  val durationFrames = stems.values.minOf { (it.duration * RATE).toLong() }
  val duration = durationFrames.toDouble() / RATE
  var cursor = 0L; private set
  var loopStart: Long? = null; private set
  var loopEnd: Long? = null; private set
  private val targets = stems.keys.associateWith { 1f }.toMutableMap()
  private val gains = targets.toMutableMap()
  private val mixed = FloatArray(BLOCK * 2)
  val output: ByteBuffer = ByteBuffer.allocateDirect(BLOCK * 4).order(ByteOrder.LITTLE_ENDIAN).apply { limit(0) }

  init { require(stems.isNotEmpty() && stems.values.maxOf { it.duration } - duration <= .15) { "Layer lengths differ. Use layers from the same separation." } }

  fun gain(stem: String, value: Float, immediate: Boolean = false) {
    require(value.isFinite())
    if (stem in targets) {
      targets[stem] = value.coerceIn(0f, 1.5f)
      if (immediate) gains[stem] = targets.getValue(stem)
    }
  }
  fun setLoop(start: Double?, end: Double?) {
    require((start == null && end == null) || (start != null && end != null && start.isFinite() && end.isFinite() && start >= 0 && end <= duration && start < end))
    val first = start?.let { (it * RATE).toLong() }
    val last = end?.let { (it * RATE).toLong() }
    require(first == null || last!! > first)
    loopStart = first; loopEnd = last
  }
  fun position(startFrame: Long, playedFrames: Long): Long {
    val frame = startFrame + playedFrames
    val end = loopEnd ?: return frame.coerceAtMost(durationFrames)
    val start = loopStart!!
    return if (frame >= end) start + (frame - start) % (end - start) else frame
  }
  fun seek(frame: Long) {
    cursor = frame.coerceIn(0, durationFrames)
    if (loopStart != null && (cursor < loopStart!! || cursor >= loopEnd!!)) cursor = loopStart!!
    output.clear(); output.limit(0)
  }
  /** Returns a short block at a loop edge; the following block starts at A. */
  fun render(): ByteBuffer {
    if (loopEnd != null && cursor >= loopEnd!!) cursor = loopStart!!
    val end = loopEnd ?: durationFrames
    val count = minOf(BLOCK.toLong(), end - cursor).coerceAtLeast(0).toInt()
    output.clear()
    if (count == 0) { output.limit(0); return output }
    mixed.fill(0f)
    for ((name, source) in stems) {
      val from = gains.getValue(name)
      // 20ms smoothing, including short blocks at a loop boundary.
      val to = from + (targets.getValue(name) - from) * minOf(1f, count / (RATE * .02f))
      source.addTo(mixed, cursor, count, RATE, from, to)
      gains[name] = to
    }
    for (i in 0 until count * 2) output.putShort(mixed[i].toInt().coerceIn(-32768, 32767).toShort())
    cursor += count
    output.flip()
    return output
  }
  override fun close() { stems.values.forEach { it.close() } }
}
