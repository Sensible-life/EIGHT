package expo.modules.stemmixer

import org.junit.Assert.*
import org.junit.Test

class OutputBufferSizingTest {
  @Test fun highSpeedCapacityExceedsPlatformMinimumEvenOnLargeRoutes() {
    for (minimum in listOf(4096, 16384, 19200, 32768, 65537)) {
      val size = outputBufferBytes(minimum)
      assertTrue(size > minimum * 1.5)
      assertEquals(0, size % 4)
      assertTrue(size >= SharedPcmMixer.RATE / 10 * 4)
    }
  }
  @Test fun invalidMinimumDoesNotBuildAnUnusableAudioTrack() {
    for (minimum in listOf(-2, 0, Int.MAX_VALUE))
      assertThrows(IllegalArgumentException::class.java) { outputBufferBytes(minimum) }
  }
}
