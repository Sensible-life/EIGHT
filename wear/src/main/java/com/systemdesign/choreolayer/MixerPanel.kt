package com.systemdesign.choreolayer

import android.content.Context
import android.content.res.ColorStateList
import android.graphics.Typeface
import android.os.SystemClock
import android.view.Gravity
import android.view.View
import android.widget.Button
import android.widget.HorizontalScrollView
import android.widget.LinearLayout
import android.widget.SeekBar
import android.widget.TextView
import org.json.JSONObject

/** Native mixer rows, recording actions and suggestion choices; no RPC or haptic scheduling. */
internal class MixerPanel(private val context: Context, private val commands: MixerCommandQueue) {
    private val theme = WatchTheme(context)
    val view =
        LinearLayout(context).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER
            layoutParams =
                LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT,
                    LinearLayout.LayoutParams.WRAP_CONTENT,
                )
        }

    private class LayerRow(
        val root: LinearLayout,
        val label: TextView,
        val slider: SeekBar,
        var name: String,
    ) {
        var dragging = false
        var pendingPercent: Int? = null
        var pendingAt = 0L
        var muted = false
        var solo = false
        var pendingMuted: Boolean? = null
        var pendingSolo: Boolean? = null
        var mutedAt = 0L
        var soloAt = 0L
        var muteButton: Button? = null
        var soloButton: Button? = null
    }

    private val mixerRows = linkedMapOf<String, LayerRow>()
    private var masterRow: LayerRow? = null
    private var mixerUiSession = ""
    private var suggestionView: LinearLayout? = null
    private var recordButton: Button? = null
    private var shownSuggestion = ""
    private var answeredSuggestion = ""

    private fun updateToggleButtons(row: LayerRow) {
        row.muteButton?.apply {
            theme.styleButton(this, row.muted)
            text = "M"
            alpha = 1f
            contentDescription = "${row.name} mute ${if (row.muted) "on" else "off"}"
        }
        row.soloButton?.apply {
            theme.styleButton(this, row.solo)
            text = "S"
            alpha = 1f
            contentDescription = "${row.name} solo ${if (row.solo) "on" else "off"}"
        }
    }

    private fun createMixerRow(expectedSession: String, stem: String?, name: String): LayerRow {
        val container =
            LinearLayout(context).apply {
                orientation = LinearLayout.VERTICAL
                gravity = Gravity.CENTER
                background = theme.rounded(theme.surface)
                setPadding(theme.dp(10), theme.dp(12), theme.dp(10), theme.dp(10))
                layoutParams =
                    LinearLayout.LayoutParams(
                            LinearLayout.LayoutParams.MATCH_PARENT,
                            LinearLayout.LayoutParams.WRAP_CONTENT,
                        )
                        .apply { setMargins(0, theme.dp(5), 0, theme.dp(5)) }
            }
        val label =
            TextView(context).apply {
                setTextColor(theme.ink)
                textSize = 13f
                typeface = Typeface.create("sans-serif-medium", Typeface.NORMAL)
                gravity = Gravity.CENTER
            }
        val slider =
            SeekBar(context).apply {
                max = if (stem == null) 100 else 150
                progressTintList = ColorStateList.valueOf(theme.accent)
                thumbTintList = ColorStateList.valueOf(theme.accent)
                layoutParams =
                    LinearLayout.LayoutParams(
                        LinearLayout.LayoutParams.MATCH_PARENT,
                        (44 * context.resources.displayMetrics.density).toInt(),
                    )
                contentDescription = "$name volume"
            }
        val row = LayerRow(container, label, slider, name)
        fun sendPercent(progress: Int) {
            row.pendingPercent = progress
            row.pendingAt = SystemClock.elapsedRealtime()
            row.label.text = "${row.name}  $progress%"
            commands.enqueueControl(
                expectedSession,
                stem,
                if (stem == null) "masterPercent" else "percent",
                progress,
            )
        }
        slider.setOnSeekBarChangeListener(
            object : SeekBar.OnSeekBarChangeListener {
                override fun onStartTrackingTouch(view: SeekBar) {
                    row.dragging = true
                    view.parent?.requestDisallowInterceptTouchEvent(true)
                }

                override fun onProgressChanged(view: SeekBar, progress: Int, fromUser: Boolean) {
                    if (fromUser) sendPercent(progress)
                }

                override fun onStopTrackingTouch(view: SeekBar) {
                    row.dragging = false
                    view.parent?.requestDisallowInterceptTouchEvent(false)
                    sendPercent(view.progress)
                }
            }
        )
        container.addView(label)
        container.addView(slider)
        val buttons =
            LinearLayout(context).apply {
                orientation = LinearLayout.HORIZONTAL
                gravity = Gravity.CENTER
            }
        for (delta in listOf(-10, 10)) buttons.addView(
            Button(context).apply {
                text = if (delta < 0) "−" else "+"
                theme.styleButton(this)
                textSize = 17f
                contentDescription = "${if (delta < 0) "Decrease" else "Increase"} $name volume"
                setOnClickListener {
                    val next = (row.slider.progress + delta).coerceIn(0, row.slider.max)
                    if (next != row.slider.progress) {
                        row.slider.progress = next
                        sendPercent(next)
                    }
                }
            },
            theme.buttonSpacing(),
        )
        if (stem != null) {
            row.muteButton =
                Button(context).apply {
                    theme.styleButton(this)
                    setOnClickListener {
                        row.muted = !row.muted
                        row.pendingMuted = row.muted
                        row.mutedAt = SystemClock.elapsedRealtime()
                        updateToggleButtons(row)
                        commands.enqueueControl(expectedSession, stem, "muted", row.muted)
                    }
                }
            row.soloButton =
                Button(context).apply {
                    theme.styleButton(this)
                    setOnClickListener {
                        row.solo = !row.solo
                        row.pendingSolo = row.solo
                        row.soloAt = SystemClock.elapsedRealtime()
                        updateToggleButtons(row)
                        commands.enqueueControl(expectedSession, stem, "solo", row.solo)
                    }
                }
            buttons.addView(row.muteButton, theme.buttonSpacing())
            buttons.addView(row.soloButton, theme.buttonSpacing())
        }
        // Keep touch targets usable on round watches; narrow screens can scroll the controls
        // horizontally.
        val controls =
            HorizontalScrollView(context).apply {
                isHorizontalScrollBarEnabled = true
                isFillViewport = true
                addView(buttons)
            }
        container.addView(controls)
        return row
    }

    private fun updateVolume(row: LayerRow, percent: Int) {
        val pending = row.pendingPercent
        if (
            !row.dragging &&
                (pending == null ||
                    percent == pending ||
                    SystemClock.elapsedRealtime() - row.pendingAt > 3000)
        ) {
            row.pendingPercent = null
            row.slider.progress = percent
        }
        row.label.text = "${row.name}  ${row.slider.progress}%"
    }

    fun render(input: JSONObject) {
        val incomingSession = input.getString("session")
        if (!commands.isCurrent(incomingSession)) return
        val layers = input.getJSONArray("layers")
        val advanced = input.optInt("controlsVersion", 1) >= 2
        if (mixerUiSession != incomingSession) {
            view.removeAllViews()
            mixerRows.clear()
            masterRow = null
            suggestionView = null
            recordButton = null
            shownSuggestion = ""
            answeredSuggestion = ""
            mixerUiSession = incomingSession
            view.addView(
                TextView(context).apply {
                    text = "Mixer"
                    setTextColor(theme.ink)
                    textSize = 17f
                    typeface = Typeface.create("sans-serif-medium", Typeface.NORMAL)
                    gravity = Gravity.CENTER
                    setPadding(0, theme.dp(8), 0, theme.dp(4))
                }
            )
        }
        val suggestion = input.optJSONObject("suggestion")
        val suggestionId = suggestion?.optString("id") ?: ""
        if (suggestionId != shownSuggestion) {
            suggestionView?.let { view.removeView(it) }
            suggestionView = null
            shownSuggestion = suggestionId
            if (suggestionId.isNotEmpty() && suggestionId != answeredSuggestion) {
                val box =
                    LinearLayout(context).apply {
                        orientation = LinearLayout.VERTICAL
                        gravity = Gravity.CENTER
                    }
                box.addView(
                    TextView(context).apply {
                        text = suggestion?.optString("title")?.take(100)
                        setTextColor(theme.ink)
                        gravity = Gravity.CENTER
                    }
                )
                val reason = suggestion?.optString("reason")?.take(400).orEmpty()
                if (suggestion?.optString("kind") == "suggestion" && reason.isNotBlank()) {
                    val explanation =
                        TextView(context).apply {
                            text = reason
                            setTextColor(theme.ink)
                            gravity = Gravity.CENTER
                            visibility = View.GONE
                        }
                    box.addView(
                        Button(context).apply {
                            text = "Why?"
                            theme.styleButton(this, false)
                            setOnClickListener {
                                val show = explanation.visibility == View.GONE
                                explanation.visibility = if (show) View.VISIBLE else View.GONE
                                text = if (show) "Hide" else "Why?"
                            }
                        },
                        theme.buttonSpacing(),
                    )
                    box.addView(explanation)
                }
                val buttons =
                    LinearLayout(context).apply {
                        orientation = LinearLayout.HORIZONTAL
                        gravity = Gravity.CENTER
                    }
                for (choice in listOf("accept", "dismiss")) buttons.addView(
                    Button(context).apply {
                        text =
                            if (suggestion?.optString("kind") == "help") {
                                if (choice == "accept") "Yes" else "No"
                            } else {
                                if (choice == "accept") "Try" else "Later"
                            }
                        theme.styleButton(this, choice == "accept")
                        setOnClickListener {
                            commands.enqueueChoice(incomingSession, suggestionId, choice)
                            answeredSuggestion = suggestionId
                            view.removeView(box)
                            suggestionView = null
                        }
                    },
                    theme.buttonSpacing(),
                )
                box.addView(buttons)
                view.addView(box, 1)
                suggestionView = box
            }
        }
        val available = input.optBoolean("recordAvailable", false)
        if (available) {
            val button =
                recordButton
                    ?: Button(context).also { created ->
                        theme.styleButton(created)
                        created.setOnClickListener { commands.enqueueRecord(incomingSession) }
                        view.addView(
                            created,
                            if (suggestionView == null) 1 else 2,
                            theme.buttonSpacing(),
                        )
                        recordButton = created
                    }
            button.text = if (input.optBoolean("recording", false)) "Stop recording" else "Record"
        } else
            recordButton?.let {
                view.removeView(it)
                recordButton = null
            }
        if (advanced) {
            val row =
                masterRow
                    ?: createMixerRow(incomingSession, null, "Master").also {
                        masterRow = it
                        view.addView(it.root, if (suggestionView == null) 1 else 2)
                    }
            updateVolume(row, input.getInt("masterPercent"))
        } else
            masterRow?.let {
                view.removeView(it.root)
                masterRow = null
            }
        val activeStems =
            (0 until layers.length()).map { layers.getJSONObject(it).getString("stem") }.toSet()
        for (stem in mixerRows.keys.toList()) if (stem !in activeStems)
            mixerRows.remove(stem)?.let { view.removeView(it.root) }
        for (i in 0 until layers.length()) {
            val layer = layers.getJSONObject(i)
            val stem = layer.getString("stem")
            val name = layer.getString("label")
            val row =
                mixerRows[stem]
                    ?: createMixerRow(incomingSession, stem, name).also {
                        mixerRows[stem] = it
                        view.addView(it.root)
                    }
            row.name = name
            row.slider.contentDescription = "$name volume"
            updateVolume(row, layer.getInt("percent"))
            row.muteButton?.visibility =
                if (advanced) android.view.View.VISIBLE else android.view.View.GONE
            row.soloButton?.visibility =
                if (advanced) android.view.View.VISIBLE else android.view.View.GONE
            if (advanced) {
                val now = SystemClock.elapsedRealtime()
                val muted = layer.getBoolean("muted")
                val solo = layer.getBoolean("solo")
                if (
                    row.pendingMuted == null ||
                        row.pendingMuted == muted ||
                        now - row.mutedAt > 3000
                ) {
                    row.pendingMuted = null
                    row.muted = muted
                }
                if (row.pendingSolo == null || row.pendingSolo == solo || now - row.soloAt > 3000) {
                    row.pendingSolo = null
                    row.solo = solo
                }
                updateToggleButtons(row)
            }
        }
    }

    fun clear() {
        mixerUiSession = ""
        mixerRows.clear()
        masterRow = null
        suggestionView = null
        recordButton = null
        shownSuggestion = ""
        answeredSuggestion = ""
        view.removeAllViews()
    }
}
