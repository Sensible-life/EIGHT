package com.systemdesign.choreolayer

import android.content.Context
import android.view.Gravity
import android.widget.Button
import android.widget.LinearLayout
import android.widget.TextView
import org.json.JSONObject

/** Playback uses explicit intents, not toggles, so a delayed poll cannot invert a newer state. */
internal class TransportPanel(context: Context, private val commands: MixerCommandQueue) {
    private val theme = WatchTheme(context)
    val view = LinearLayout(context).apply { orientation = LinearLayout.VERTICAL; gravity = Gravity.CENTER }
    private val status = TextView(context).apply { textSize = 12f; setTextColor(theme.ink); gravity = Gravity.CENTER }
    private var session = ""
    private var playing = false
    private val buttons = linkedMapOf<String, Button>()
    init {
        view.addView(status)
        for (row in listOf(listOf("back" to "−5s", "play" to "Play", "forward" to "+5s"), listOf("loopA" to "Set A", "loopB" to "Set B"), listOf("clearLoop" to "Clear loop"))) {
            val line = LinearLayout(context).apply { gravity = Gravity.CENTER }
            for ((action, label) in row) {
                val button = Button(context).apply {
                    text = label; theme.styleButton(this, action == "play"); setPadding(0, 0, 0, 0)
                    setOnClickListener {
                        commands.enqueueTransport(session, if (action == "play" && playing) "pause" else action)
                        isEnabled = false
                    }
                }
                buttons[action] = button
                line.addView(button, LinearLayout.LayoutParams(0, theme.dp(48), 1f).apply { setMargins(theme.dp(2), theme.dp(2), theme.dp(2), theme.dp(2)) })
            }
            view.addView(line)
        }
    }
    private fun time(value: Double): String = "%d:%02d".format(value.toInt() / 60, value.toInt() % 60)
    fun render(input: JSONObject) {
        session = input.getString("session")
        val state = input.optJSONObject("transport")
        val position = state?.optDouble("position", 0.0) ?: 0.0
        playing = state?.optBoolean("playing", false) == true
        val a = state?.optDouble("loopA", Double.NaN) ?: Double.NaN
        val loop = state?.optJSONObject("loop")
        status.text = if (state == null) "Update the phone app" else "${time(position)} / ${time(state.optDouble("duration", 0.0))}\n" +
            (if (loop != null) "Loop ${time(loop.optDouble("start"))}–${time(loop.optDouble("end"))}" else if (a.isFinite()) "A ${time(a)} · set B after A" else "No loop")
        buttons.forEach { (action, button) ->
            button.isEnabled = state != null && !state.optBoolean("busy", true) &&
                (action == "play" || !input.optBoolean("recording", false)) &&
                (action != "loopB" || (a.isFinite() && position > a + .2))
            button.alpha = if (button.isEnabled) 1f else .4f
        }
        buttons["play"]?.text = if (playing) "Pause" else "Play"
    }
}
