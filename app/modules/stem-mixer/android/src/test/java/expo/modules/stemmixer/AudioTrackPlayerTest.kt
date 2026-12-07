package expo.modules.stemmixer

import java.io.File
import java.io.RandomAccessFile
import java.nio.ByteBuffer
import java.nio.ByteOrder
import org.junit.Assert.*
import org.junit.Test

class AudioTrackPlayerTest {
  private class Output : MixerOutput {
    override var playbackHeadPosition = 0
    override val underrunCount = 0
    var playing = false
    var flushes = 0
    var failed = false
    var speed = 1f
    var rejectRate = false
    val queued = ArrayDeque<Int>()
    val heard = mutableListOf<Int>()
    override fun write(buffer: ByteBuffer): Int {
      if (failed) return -6
      val frames = minOf(777 - queued.size, buffer.remaining() / 4)
      repeat(frames) { queued.addLast(buffer.short.toInt()); buffer.short }
      return frames * 4
    }
    fun consume(frames: Int) {
      if (!playing) return
      repeat(minOf(frames, queued.size)) { heard.add(queued.removeFirst()); playbackHeadPosition++ }
    }
    override fun play() { playing = true }
    override fun pause() { playing = false }
    override fun flush() { queued.clear(); playbackHeadPosition = 0; flushes++ }
    override fun rate(speed: Float) {
      playing = true // Model a platform that changes state before rejecting parameters.
      if (rejectRate) throw IllegalArgumentException("arguments out of range")
      this.speed = speed
    }
    override fun volume(gain: Float) {}
    override fun close() {}
  }
  private fun mixer(): SharedPcmMixer {
    val file = File.createTempFile("player-test", ".pcm").apply { deleteOnExit() }
    RandomAccessFile(file, "rw").use { out ->
      PcmStem.writeHeader(out, 48000, 96000)
      val pcm = ByteBuffer.allocate(96000 * 4).order(ByteOrder.LITTLE_ENDIAN)
      repeat(96000) { pcm.putShort((it % 1000).toShort()); pcm.putShort((it % 1000).toShort()) }
      out.write(pcm.array())
    }
    return SharedPcmMixer(mapOf("a" to PcmStem(file)))
  }
  @Test fun seekAndRateHaveOneOutputClockAndNoRateRestarts() {
    val output = Output()
    AudioTrackPlayer(mixer(), output, startWorker = false).use { player ->
      player.play(null)
      repeat(60) { pass ->
        val target = (pass * 719L) % 80000
        player.seek(target / 48000.0)
        val flushes = output.flushes
        player.rate(if (pass % 2 == 0) .75 else 1.0)
        assertEquals(flushes, output.flushes)
        output.heard.clear(); output.consume(123)
        val actualTarget = (target / 48000.0 * 48000).toLong()
        assertEquals((actualTarget % 1000).toInt(), output.heard.first())
        assertEquals((actualTarget + 123) / 48000.0, player.snapshot()["position"] as Double, 1e-9)
      }
    }
  }
  @Test fun loopAndPartialOutputWritesKeepEverySampleInOrder() {
    val output = Output()
    AudioTrackPlayer(mixer(), output, startWorker = false).use { player ->
      player.loop(.01, .037)
      player.play(null)
      val flushes = output.flushes
      repeat(200) { output.consume(333); player.tick() }
      output.heard.forEachIndexed { index, sample ->
        val expected = (480 + index % (1776 - 480)) % 1000
        assertEquals(expected, sample)
      }
      assertEquals(flushes, output.flushes) // Loop edges never restart the output.
    }
  }
  @Test fun pauseRateSeekMuteAndResumeDoNotResurrectOldAudio() {
    val output = Output()
    AudioTrackPlayer(mixer(), output, startWorker = false).use { player ->
      player.play(null); output.consume(100); player.pause()
      player.rate(.5)
      assertTrue(output.queued.isEmpty())
      assertEquals(100 / 48000.0, player.snapshot()["position"] as Double, 1e-9)
      player.seek(.5)
      assertFalse(output.playing)
      assertEquals(false, player.snapshot()["playing"])
      player.gain("a", 0.0)
      player.play(null); output.heard.clear(); output.consume(333)
      assertTrue(output.heard.all { it == 0 })
      assertEquals(.5 + 333 / 48000.0, player.snapshot()["position"] as Double, 1e-9)
    }
  }
  @Test fun eofWaitsForQueuedAudioAndErrorsStopTheEntireOutput() {
    val output = Output()
    AudioTrackPlayer(mixer(), output, startWorker = false).use { player ->
      player.play(1.99)
      assertEquals(false, player.snapshot()["ended"])
      output.consume(1000); player.tick()
      assertEquals(true, player.snapshot()["ended"])
      assertEquals(false, player.snapshot()["playing"])
      player.play(null)
      output.failed = true; output.consume(777); player.tick()
      assertEquals(false, player.snapshot()["playing"])
      assertNotNull(player.snapshot()["error"])
    }
  }
  @Test fun rejectedRateKeepsPausedAudioPausedAndRemainsRecoverable() {
    val output = Output()
    AudioTrackPlayer(mixer(), output, startWorker = false).use { player ->
      player.play(null); output.consume(100); player.pause()
      output.rejectRate = true
      assertThrows(IllegalArgumentException::class.java) { player.rate(1.25) }
      assertFalse(output.playing)
      assertEquals(false, player.snapshot()["playing"])
      assertEquals(100 / 48000.0, player.snapshot()["position"] as Double, 1e-9)
      output.rejectRate = false
      player.rate(1.25); player.play(null); output.consume(20)
      assertEquals(1.25f, output.speed)
      assertEquals(120 / 48000.0, player.snapshot()["position"] as Double, 1e-9)
    }
  }
}
