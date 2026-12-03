package expo.modules.stemmixer

import java.io.File
import java.io.RandomAccessFile
import kotlin.math.ceil
import kotlin.math.floor

/** Disk-backed stereo s16le. All layers are addressed by the SAME output frame. */
internal class PcmStem(val file: File) : AutoCloseable {
  companion object {
    const val MAGIC = 0x45385043
    const val VERSION = 1
    const val HEADER_BYTES = 20L
    fun writeHeader(out: RandomAccessFile, rate: Int, frames: Long) {
      out.seek(0); out.writeInt(MAGIC); out.writeInt(VERSION); out.writeInt(rate); out.writeLong(frames)
    }
  }
  private val input = RandomAccessFile(file, "r")
  val sampleRate: Int
  val frames: Long
  val duration: Double get() = frames.toDouble() / sampleRate
  private var bytes = ByteArray(0)
  init {
    try {
      require(input.readInt() == MAGIC && input.readInt() == VERSION) { "Invalid PCM cache." }
      sampleRate = input.readInt(); frames = input.readLong()
      require(sampleRate in 8000..192000 && frames > 0 && file.length() == HEADER_BYTES + frames * 4) { "Incomplete PCM cache." }
    } catch (e: Exception) { input.close(); throw e }
  }

  fun addTo(mix: FloatArray, outputFrame: Long, count: Int, outputRate: Int, gainFrom: Float, gainTo: Float) {
    val ratio = sampleRate.toDouble() / outputRate
    val first = floor(outputFrame * ratio).toLong()
    val last = ceil((outputFrame + count - 1) * ratio).toLong() + 1
    val available = (minOf(last + 1, frames) - first).coerceAtLeast(0).toInt()
    if (available == 0) return
    val size = available * 4
    if (bytes.size < size) bytes = ByteArray(size)
    input.seek(HEADER_BYTES + first * 4); input.readFully(bytes, 0, size)
    fun sample(frame: Int, channel: Int): Int {
      val i = frame.coerceIn(0, available - 1) * 4 + channel * 2
      return ((bytes[i].toInt() and 255) or (bytes[i + 1].toInt() shl 8)).toShort().toInt()
    }
    for (frame in 0 until count) {
      // Absolute addressing avoids accumulating resampling error between blocks.
      val position = (outputFrame + frame) * ratio - first
      val left = floor(position).toInt()
      val fraction = (position - left).toFloat()
      val gain = gainFrom + (gainTo - gainFrom) * (frame + 1) / count
      for (channel in 0..1) {
        val a = sample(left, channel)
        mix[frame * 2 + channel] += (a + (sample(left + 1, channel) - a) * fraction) * gain
      }
    }
  }
  override fun close() = input.close()
}
