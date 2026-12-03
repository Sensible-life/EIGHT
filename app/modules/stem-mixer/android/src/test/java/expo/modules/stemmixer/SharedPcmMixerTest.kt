package expo.modules.stemmixer

import org.junit.Assert.*
import org.junit.Test
import java.io.File
import java.io.RandomAccessFile
import java.nio.ByteBuffer
import java.nio.ByteOrder

class SharedPcmMixerTest {
  private fun stem(rate: Int = 48000, frames: Int = rate * 2, sample: (Int) -> Int): PcmStem {
    val file = File.createTempFile("stem-test", ".pcm").apply { deleteOnExit() }
    RandomAccessFile(file, "rw").use { out ->
      PcmStem.writeHeader(out, rate, frames.toLong())
      val bytes = ByteBuffer.allocate(frames * 4).order(ByteOrder.LITTLE_ENDIAN)
      repeat(frames) { frame -> val value = sample(frame).toShort(); bytes.putShort(value); bytes.putShort(value) }
      out.write(bytes.array())
    }
    return PcmStem(file)
  }
  private fun values(buffer: ByteBuffer): List<Int> {
    val result = mutableListOf<Int>()
    while (buffer.hasRemaining()) { result.add(buffer.short.toInt()); buffer.short }
    return result
  }

  @Test fun tenLayersCancelAtEveryFrameAfterManySeeks() {
    // Opposite pairs must null exactly. A one-sample layer drift makes this fail.
    val sources = (0 until 10).associate { layer -> "$layer" to stem { frame -> (if (layer % 2 == 0) 1 else -1) * ((frame * 31) % 2000 - 1000) } }
    SharedPcmMixer(sources).use { mixer ->
      repeat(120) { pass ->
        mixer.seek(((pass * 719) % 80000).toLong())
        repeat(3) { assertTrue(values(mixer.render()).all { it == 0 }) }
      }
    }
  }
  @Test fun loopEdgesDoNotInsertOrDropFrames() {
    SharedPcmMixer(mapOf("a" to stem { it % 20000 })).use { mixer ->
      val a = 1000L; val b = 2123L
      mixer.setLoop(a / 48000.0, b / 48000.0); mixer.seek(a)
      var played = 0L
      repeat(200) {
        val block = values(mixer.render())
        block.forEach { sample -> assertEquals((a + played % (b - a)).toInt(), sample); played++ }
        assertEquals(a + played % (b - a), mixer.position(a, played))
      }
    }
  }
  @Test fun sourceRatesUseAbsoluteSongTimeWithoutBlockDrift() {
    // Same ramp sampled at 48k and 24k. Absolute linear resampling cancels it.
    SharedPcmMixer(mapOf("a" to stem(48000) { it / 8 }, "b" to stem(24000) { -it / 4 })).use { mixer ->
      repeat(50) { pass ->
        mixer.seek((pass * 1139L) % 80000)
        assertTrue(values(mixer.render()).all { kotlin.math.abs(it) <= 1 })
      }
    }
  }
  @Test fun gainChangesDoNotChangeTimelineOrOtherLayers() {
    SharedPcmMixer(mapOf("a" to stem { 1000 }, "b" to stem { -1000 })).use { mixer ->
      mixer.seek(12345)
      mixer.gain("b", 0f)
      repeat(20) { mixer.render().position(mixer.output.limit()) }
      assertEquals(12345 + 20 * 512L, mixer.cursor)
      assertTrue(values(mixer.render()).all { it in 999..1000 })
      mixer.gain("b", 1f)
      repeat(20) { mixer.render().position(mixer.output.limit()) }
      assertTrue(values(mixer.render()).all { kotlin.math.abs(it) <= 1 })
    }
  }
  @Test fun endPauseSeekAndLoopChangesHaveOneSharedCursor() {
    SharedPcmMixer(mapOf("a" to stem { it % 1000 })).use { mixer ->
      mixer.seek(mixer.durationFrames - 123)
      assertEquals(123, values(mixer.render()).size)
      assertFalse(mixer.render().hasRemaining())
      mixer.setLoop(.5, .75); mixer.seek(90000)
      assertEquals(24000L, mixer.cursor)
      assertEquals(24000L, mixer.position(24000, 12000))
      mixer.setLoop(null, null); mixer.seek(12345)
      assertEquals(345, values(mixer.render()).first())
    }
  }
  @Test fun cacheRejectsTruncation() {
    val source = stem { 0 }; val file = source.file; source.close()
    RandomAccessFile(file, "rw").use { it.setLength(file.length() - 1) }
    assertThrows(IllegalArgumentException::class.java) { PcmStem(file) }
  }
}
