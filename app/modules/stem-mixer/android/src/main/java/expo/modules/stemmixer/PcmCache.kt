package expo.modules.stemmixer

import android.media.AudioFormat
import android.media.MediaCodec
import android.media.MediaExtractor
import android.media.MediaFormat
import android.net.Uri
import android.os.SystemClock
import java.io.File
import java.io.RandomAccessFile
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.security.MessageDigest

/** Decode once, sequentially to disk; never hold a complete song in RAM. */
internal class PcmCache(private val directory: File, private val cancelled: () -> Boolean) {
  fun open(uri: String): PcmStem {
    val source = File(requireNotNull(Uri.parse(uri).path))
    require(source.isFile && source.length() > 0) { "Layer file is missing." }
    directory.mkdirs()
    val identity = "pcm-v${PcmStem.VERSION}:${source.canonicalPath}:${source.length()}:${source.lastModified()}"
    val key = MessageDigest.getInstance("SHA-256").digest(identity.toByteArray()).joinToString("") { "%02x".format(it) }
    val target = File(directory, "$key.pcm")
    if (target.exists()) {
      try { return PcmStem(target) } catch (_: Exception) { target.delete() }
    }
    val temporary = File.createTempFile(key, ".part", directory)
    try {
      decode(source, temporary)
      check(!cancelled()) { "Player closed during preparation." }
      check(temporary.renameTo(target)) { "Could not save the audio cache." }
      return PcmStem(target)
    } finally { temporary.delete() }
  }

  private fun decode(source: File, target: File) {
    val extractor = MediaExtractor()
    var codec: MediaCodec? = null
    var started = false
    try {
      extractor.setDataSource(source.absolutePath)
      val track = (0 until extractor.trackCount).firstOrNull { extractor.getTrackFormat(it).getString(MediaFormat.KEY_MIME)?.startsWith("audio/") == true }
        ?: error("No audio track in ${source.name}.")
      extractor.selectTrack(track)
      val format = extractor.getTrackFormat(track)
      val durationUs = if (format.containsKey(MediaFormat.KEY_DURATION)) format.getLong(MediaFormat.KEY_DURATION) else 0L
      val expectedBytes = durationUs / 1000000.0 * format.getInteger(MediaFormat.KEY_SAMPLE_RATE) * 4
      check(directory.usableSpace > expectedBytes + 32 * 1024 * 1024) { "Not enough storage for the layer cache." }
      // Imported WAV is already PCM; many devices have no audio/raw MediaCodec.
      if (format.getString(MediaFormat.KEY_MIME) == "audio/raw") {
        copyRaw(extractor, format, target)
        return
      }
      format.setInteger(MediaFormat.KEY_PCM_ENCODING, AudioFormat.ENCODING_PCM_16BIT)
      val decoder = MediaCodec.createDecoderByType(requireNotNull(format.getString(MediaFormat.KEY_MIME)))
      codec = decoder
      decoder.configure(format, null, null, 0); decoder.start(); started = true
      RandomAccessFile(target, "rw").use { output ->
        PcmStem.writeHeader(output, 0, 0)
        var rate = 0
        var channels = 0
        var encoding = AudioFormat.ENCODING_PCM_16BIT
        var frames = 0L
        var inputEnded = false
        var outputEnded = false
        var lastOutput = SystemClock.elapsedRealtime()
        val info = MediaCodec.BufferInfo()
        var bytes = ByteArray(0)
        while (!outputEnded) {
          check(!cancelled()) { "Player closed during preparation." }
          check(SystemClock.elapsedRealtime() - lastOutput < 30000) { "Audio decoder timed out." }
          if (!inputEnded) {
            val index = decoder.dequeueInputBuffer(10000)
            if (index >= 0) {
              val buffer = requireNotNull(decoder.getInputBuffer(index)); buffer.clear()
              val size = extractor.readSampleData(buffer, 0)
              if (size < 0) {
                decoder.queueInputBuffer(index, 0, 0, 0, MediaCodec.BUFFER_FLAG_END_OF_STREAM); inputEnded = true
              } else {
                decoder.queueInputBuffer(index, 0, size, extractor.sampleTime, 0); extractor.advance()
              }
            }
          }
          val index = decoder.dequeueOutputBuffer(info, 10000)
          if (index == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED) {
            val decoded = decoder.outputFormat
            val nextRate = decoded.getInteger(MediaFormat.KEY_SAMPLE_RATE)
            require(rate == 0 || rate == nextRate) { "Changing sample rate inside a layer is unsupported." }
            rate = nextRate; channels = decoded.getInteger(MediaFormat.KEY_CHANNEL_COUNT)
            require(channels in 1..2) { "Use mono or stereo layer files." }
            encoding = if (decoded.containsKey(MediaFormat.KEY_PCM_ENCODING)) decoded.getInteger(MediaFormat.KEY_PCM_ENCODING) else AudioFormat.ENCODING_PCM_16BIT
            require(encoding == AudioFormat.ENCODING_PCM_16BIT || encoding == AudioFormat.ENCODING_PCM_FLOAT) { "Unsupported PCM encoding." }
          } else if (index >= 0) {
            try {
              if (info.size > 0 && info.flags and MediaCodec.BUFFER_FLAG_CODEC_CONFIG == 0) {
                check(rate > 0 && channels > 0)
                val buffer = requireNotNull(decoder.getOutputBuffer(index)).order(ByteOrder.LITTLE_ENDIAN)
                buffer.position(info.offset); buffer.limit(info.offset + info.size)
                val sampleBytes = if (encoding == AudioFormat.ENCODING_PCM_FLOAT) 4 else 2
                val count = info.size / (sampleBytes * channels)
                if (bytes.size < count * 4) bytes = ByteArray(count * 4)
                fun readSample(): Short = if (sampleBytes == 2) buffer.short else (buffer.float.coerceIn(-1f, 1f) * 32767).toInt().toShort()
                for (frame in 0 until count) {
                  val left = readSample(); val right = if (channels == 1) left else readSample()
                  val at = frame * 4
                  bytes[at] = left.toByte(); bytes[at + 1] = (left.toInt() shr 8).toByte()
                  bytes[at + 2] = right.toByte(); bytes[at + 3] = (right.toInt() shr 8).toByte()
                }
                output.write(bytes, 0, count * 4); frames += count; lastOutput = SystemClock.elapsedRealtime()
              }
              outputEnded = info.flags and MediaCodec.BUFFER_FLAG_END_OF_STREAM != 0
            } finally { decoder.releaseOutputBuffer(index, false) }
          }
        }
        require(rate > 0 && frames > 0) { "The decoded layer is empty." }
        PcmStem.writeHeader(output, rate, frames)
      }
    } finally {
      if (started) try { codec?.stop() } catch (_: Exception) {}
      codec?.release(); extractor.release()
    }
  }

  private fun copyRaw(extractor: MediaExtractor, format: MediaFormat, target: File) {
    val rate = format.getInteger(MediaFormat.KEY_SAMPLE_RATE)
    val channels = format.getInteger(MediaFormat.KEY_CHANNEL_COUNT)
    val encoding = if (format.containsKey(MediaFormat.KEY_PCM_ENCODING)) format.getInteger(MediaFormat.KEY_PCM_ENCODING) else AudioFormat.ENCODING_PCM_16BIT
    require(channels in 1..2 && (encoding == AudioFormat.ENCODING_PCM_16BIT || encoding == AudioFormat.ENCODING_PCM_FLOAT)) { "Use 16-bit or float mono/stereo WAV layers." }
    val capacity = maxOf(512 * 1024, if (format.containsKey(MediaFormat.KEY_MAX_INPUT_SIZE)) format.getInteger(MediaFormat.KEY_MAX_INPUT_SIZE) else 0)
    val input = ByteBuffer.allocateDirect(capacity).order(ByteOrder.LITTLE_ENDIAN)
    val bytes = ByteArray(capacity * 2)
    RandomAccessFile(target, "rw").use { output ->
      PcmStem.writeHeader(output, rate, 0)
      var frames = 0L
      while (true) {
        check(!cancelled()) { "Player closed during preparation." }
        input.clear()
        val size = extractor.readSampleData(input, 0)
        if (size < 0) break
        input.position(0); input.limit(size)
        val count = size / (channels * if (encoding == AudioFormat.ENCODING_PCM_FLOAT) 4 else 2)
        fun sample(): Short = if (encoding == AudioFormat.ENCODING_PCM_16BIT) input.short else (input.float.coerceIn(-1f, 1f) * 32767).toInt().toShort()
        repeat(count) { frame ->
          val left = sample(); val right = if (channels == 1) left else sample()
          val at = frame * 4
          bytes[at] = left.toByte(); bytes[at + 1] = (left.toInt() shr 8).toByte()
          bytes[at + 2] = right.toByte(); bytes[at + 3] = (right.toInt() shr 8).toByte()
        }
        output.write(bytes, 0, count * 4); frames += count
        if (!extractor.advance()) break
      }
      require(frames > 0) { "The WAV layer is empty." }
      PcmStem.writeHeader(output, rate, frames)
    }
  }
}
