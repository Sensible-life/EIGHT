package com.systemdesign.choreolayer

import android.os.SystemClock
import org.json.JSONArray
import org.json.JSONObject

/** Wire contract shared with app/modules/watch-haptics. Paths and JSON fields are stable. */
internal class WatchRpcHandler(
    private val haptics: HapticController,
    private val mixerCommands: MixerCommandQueue,
    private val onMixer: (JSONObject) -> Unit,
) {
    fun handle(path: String, data: ByteArray, accepting: Boolean): ByteArray {
        val result =
            try {
                check(accepting) { "Reopen the watch app." }
                require(data.size <= 81000)
                val input = JSONObject(String(data, Charsets.UTF_8))
                when (path) {
                    "/layerlab/clock" ->
                        JSONObject().put("watchTimeMs", SystemClock.elapsedRealtime())
                    "/layerlab/pattern" -> {
                        haptics.setPattern(input)
                        JSONObject()
                    }
                    "/layerlab/transport",
                    "/layerlab/stop" -> {
                        haptics.updateTransport(input, path.endsWith("stop"))
                        JSONObject()
                    }
                    "/layerlab/mixer" -> {
                        val nextSession = input.getString("session")
                        val layers = input.getJSONArray("layers")
                        require(nextSession.length in 1..100 && layers.length() <= 20)
                        val advanced = input.optInt("controlsVersion", 1) >= 2
                        if (advanced) require(input.getInt("masterPercent") in 0..100)
                        for (i in 0 until layers.length()) {
                            val layer = layers.getJSONObject(i)
                            require(
                                layer.getString("stem").length in 1..100 &&
                                    layer.getString("label").length <= 100 &&
                                    layer.getInt("percent") in 0..150
                            )
                            if (advanced) {
                                layer.getBoolean("muted")
                                layer.getBoolean("solo")
                            }
                        }

                        val commands = mixerCommands.drainFor(nextSession)
                        onMixer(input)
                        JSONObject().put("commands", JSONArray(commands.map { JSONObject(it) }))
                    }
                    "/layerlab/test" -> {
                        haptics.test()
                        JSONObject()
                    }
                    else -> error("Unsupported request")
                }.put("ok", true)
            } catch (error: Exception) {
                JSONObject().put("ok", false).put("error", error.message ?: "Watch error")
            }
        return result.toString().toByteArray(Charsets.UTF_8)
    }
}
