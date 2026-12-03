package expo.modules.stemmixer

import java.nio.ByteBuffer

/** Output consumes mixed source frames. Speed changes must preserve this frame clock. */
internal interface MixerOutput : AutoCloseable {
  val playbackHeadPosition: Int
  val underrunCount: Int
  fun write(buffer: ByteBuffer): Int
  fun play()
  fun pause()
  fun flush()
  fun rate(speed: Float)
  fun volume(gain: Float)
}
