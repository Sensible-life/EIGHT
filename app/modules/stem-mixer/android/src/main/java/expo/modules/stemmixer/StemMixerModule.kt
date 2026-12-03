package expo.modules.stemmixer

import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap

class StemMixerModule : Module() {
  private val players = ConcurrentHashMap<String, AudioTrackPlayer>()
  private val lifecycle = Any()
  @Volatile private var destroyed = false
  private fun player(id: String) = requireNotNull(players[id]) { "Audio player has closed." }
  override fun definition() = ModuleDefinition {
    Name("StemMixer")
    AsyncFunction("open") { files: Map<String, String> ->
      require(files.isNotEmpty() && files.size <= 32)
      val cache = PcmCache(File(requireNotNull(appContext.reactContext).filesDir, "stem-pcm")) { destroyed }
      val stems = linkedMapOf<String, PcmStem>()
      var output: AudioTrackPlayer? = null
      try {
        for ((name, uri) in files) { require(uri.startsWith("file://")); stems[name] = cache.open(uri) }
        output = AudioTrackPlayer(SharedPcmMixer(stems), AndroidMixerOutput()) {
          android.os.Process.setThreadPriority(android.os.Process.THREAD_PRIORITY_AUDIO)
        }
        synchronized(lifecycle) {
          check(!destroyed) { "Player closed during preparation." }
          val id = UUID.randomUUID().toString(); players[id] = output
          mapOf("id" to id, "duration" to output.duration)
        }
      } catch (e: Exception) {
        if (output != null) output.close() else stems.values.forEach { it.close() }
        throw e
      }
    }
    Function("play") { id: String, from: Double? -> player(id).play(from) }
    Function("pause") { id: String -> player(id).pause() }
    Function("seek") { id: String, position: Double -> player(id).seek(position) }
    Function("rate") { id: String, rate: Double -> player(id).rate(rate) }
    Function("loop") { id: String, start: Double?, end: Double? -> player(id).loop(start, end) }
    Function("gain") { id: String, stem: String, gain: Double -> player(id).gain(stem, gain) }
    Function("master") { id: String, gain: Double -> player(id).master(gain) }
    Function("snapshot") { id: String -> player(id).snapshot() }
    Function("close") { id: String -> players.remove(id)?.close(); Unit }
    OnDestroy {
      synchronized(lifecycle) { destroyed = true; players.values.forEach { it.close() }; players.clear() }
    }
  }
}
