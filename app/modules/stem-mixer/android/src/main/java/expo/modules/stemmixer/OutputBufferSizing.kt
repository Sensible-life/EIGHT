package expo.modules.stemmixer

/** AudioTrack requires capacity > minimum buffer * highest playback speed. */
internal fun outputBufferBytes(minimumBytes: Int): Int {
  require(minimumBytes > 0) { "Audio output did not report a valid minimum buffer." }
  // 2× the minimum leaves headroom for our maximum 1.5× speed, including Bluetooth routes.
  val bytes = maxOf(SharedPcmMixer.RATE.toLong() / 10 * 4, minimumBytes.toLong() * 2)
  require(bytes <= Int.MAX_VALUE - 3) { "Audio output buffer is too large." }
  return ((bytes + 3) / 4 * 4).toInt()
}
