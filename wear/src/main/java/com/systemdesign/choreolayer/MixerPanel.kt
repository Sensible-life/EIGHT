package com.systemdesign.choreolayer

import android.content.Context
import android.content.res.ColorStateList
import android.os.SystemClock
import android.view.Gravity
import android.view.View
import android.widget.Button
import android.widget.HorizontalScrollView
import android.widget.LinearLayout
import android.widget.SeekBar
import android.widget.ScrollView
import android.widget.TextView
import org.json.JSONObject

/** Native mixer rows, recording actions and suggestion choices; no RPC or haptic scheduling. */
internal class MixerPanel(private val context: Context, private val commands: MixerCommandQueue, private val testHaptic: () -> Unit) {
    private val theme = WatchTheme(context)
    val view = LinearLayout(context).apply {
        orientation = LinearLayout.VERTICAL
        gravity = Gravity.CENTER_HORIZONTAL
    }
    private val content = LinearLayout(context).apply {
        orientation = LinearLayout.VERTICAL
        gravity = Gravity.CENTER_HORIZONTAL
    }
    private val scroll = ScrollView(context).apply {
        isFillViewport = false
        isVerticalScrollBarEnabled = true
        scrollBarStyle = View.SCROLLBARS_INSIDE_OVERLAY
        addView(content)
    }
    private val recordStatus = TextView(context).apply {
        gravity = Gravity.CENTER
        textSize = 10f
        setTextColor(theme.ink)
        text = "Open a practice on your phone"
    }
    private val recordAction = Button(context).apply {
        text = "Record"
        theme.styleButton(this, true)
        isEnabled = false
        alpha = .5f
    }
    private val navigator = LinearLayout(context).apply {
        orientation = LinearLayout.HORIZONTAL
        gravity = Gravity.CENTER
    }
    private val pageLabel = TextView(context).apply {
        textSize = 11f
        setTextColor(theme.ink)
        gravity = Gravity.CENTER
    }
    private val transport = TransportPanel(context, commands)
    private val settings = LinearLayout(context).apply {
        orientation = LinearLayout.VERTICAL
        gravity = Gravity.CENTER
        addView(TextView(context).apply { text = "Haptics"; textSize = 13f; setTextColor(theme.ink); gravity = Gravity.CENTER })
        addView(Button(context).apply {
            text = "Test vibration"
            theme.styleButton(this)
            setOnClickListener { testHaptic() }
        }, theme.buttonSpacing())
    }
    private val tabs = LinearLayout(context).apply { orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER }
    private val practice = LinearLayout(context).apply { orientation = LinearLayout.VERTICAL; gravity = Gravity.CENTER }
    private val mixer = LinearLayout(context).apply { orientation = LinearLayout.VERTICAL; gravity = Gravity.CENTER_HORIZONTAL }
    private val recordTab = Button(context)
    private val mixerTab = Button(context)
    private var showingMixer = false
    private var connected = false
    private var recordingNow = false
    private fun updateTab() {
        tabs.visibility = if (connected) View.VISIBLE else View.GONE
        practice.visibility = if (!showingMixer) View.VISIBLE else View.GONE
        mixer.visibility = if (showingMixer && connected) View.VISIBLE else View.GONE
        theme.styleButton(recordTab, !showingMixer)
        theme.styleButton(mixerTab, showingMixer)
        recordTab.text = if (recordingNow) "● REC" else "Record"
        recordTab.contentDescription = if (recordingNow) "Recording active, open recording controls" else "Open recording controls"
        mixerTab.text = "Mixer"
    }
    private var page = 0
    private var pageKeys = listOf<String>()
    init {
        for ((button, isMixer) in listOf(recordTab to false, mixerTab to true)) {
            theme.styleButton(button)
            button.setPadding(0, 0, 0, 0)
            button.setOnClickListener { showingMixer = isMixer; updateTab() }
            tabs.addView(button, LinearLayout.LayoutParams(0, theme.dp(48), 1f).apply { setMargins(theme.dp(2), 0, theme.dp(2), 0) })
        }
        view.addView(tabs)
        practice.addView(recordStatus)
        practice.addView(recordAction, LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, theme.dp(52)).apply { topMargin = theme.dp(6) })
        view.addView(practice, LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, 0, 1f))
        for (delta in listOf(-1, 1)) {
            if (delta == 1) navigator.addView(pageLabel, LinearLayout.LayoutParams(0, theme.dp(40), 1f))
            navigator.addView(Button(context).apply {
                text = if (delta < 0) "‹" else "›"
                theme.styleButton(this)
                textSize = 18f
                contentDescription = if (delta < 0) "Previous layer" else "Next layer"
                setOnClickListener {
                    if (pageKeys.isNotEmpty()) { page = (page + delta + pageKeys.size) % pageKeys.size; updatePage(); scroll.scrollTo(0, 0) }
                }
            }, LinearLayout.LayoutParams(theme.dp(48), theme.dp(48)))
        }
        mixer.addView(navigator)
        mixer.addView(scroll, LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, 0, 1f))
        view.addView(mixer, LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, 0, 1f))
        updateTab()
    }
    private fun updatePage() {
        page = page.coerceIn(0, (pageKeys.size - 1).coerceAtLeast(0))
        val selected = pageKeys.getOrNull(page)
        masterRow?.root?.visibility = if (selected == "__master") View.VISIBLE else View.GONE
        mixerRows.forEach { (key, row) -> row.root.visibility = if (selected == key) View.VISIBLE else View.GONE }
        transport.view.visibility = if (selected == "__playback") View.VISIBLE else View.GONE
        settings.visibility = if (selected == "__settings") View.VISIBLE else View.GONE
        navigator.visibility = if (pageKeys.isEmpty()) View.GONE else View.VISIBLE
        pageLabel.text = if (pageKeys.isEmpty()) "" else "${if (selected == "__playback") "Playback" else if (selected == "__master") "Master" else if (selected == "__settings") "Haptics" else mixerRows[selected]?.name.orEmpty()}\n${page + 1} / ${pageKeys.size}"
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
    private var recordPendingAt = 0L
    private var recordPendingState = false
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
                typeface = theme.semibold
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
                        (48 * context.resources.displayMetrics.density).toInt(),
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
            content.removeAllViews()
            mixerRows.clear()
            masterRow = null
            suggestionView = null
            shownSuggestion = ""
            answeredSuggestion = ""
            mixerUiSession = incomingSession
            showingMixer = false
            page = 0
            recordPendingAt = 0L
            (settings.parent as? LinearLayout)?.removeView(settings)
            (transport.view.parent as? LinearLayout)?.removeView(transport.view)
            content.addView(transport.view)
            content.addView(settings)
        }
        val suggestion = input.optJSONObject("suggestion")
        val suggestionId = suggestion?.optString("id") ?: ""
        if (suggestionId != shownSuggestion) {
            suggestionView?.let { content.removeView(it) }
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
                            content.removeView(box)
                            suggestionView = null
                        }
                    },
                    theme.buttonSpacing(),
                )
                box.addView(buttons)
                content.addView(box, 0)
                suggestionView = box
                showingMixer = true
                scroll.post { scroll.scrollTo(0, 0) }
            }
        }
        transport.render(input)
        val available = input.optBoolean("recordAvailable", false)
        val recording = input.optBoolean("recording", false)
        connected = true
        recordingNow = recording
        updateTab()
        recordStatus.text = when { recording -> "●  RECORDING"; available -> "READY TO RECORD"; else -> "RECORDING UNAVAILABLE" }
        recordStatus.setTextColor(if (recording) theme.danger else theme.ink)
        recordAction.text = if (recording) "Stop recording" else "Record"
        if (recordPendingAt != 0L && (recording != recordPendingState || SystemClock.elapsedRealtime() - recordPendingAt > 4000)) recordPendingAt = 0L
        val ready = available && recordPendingAt == 0L
        recordAction.isEnabled = ready
        recordAction.alpha = if (ready) 1f else .45f
        if (recordPendingAt != 0L) recordStatus.text = if (recordPendingState) "STOPPING…" else "STARTING…"
        theme.styleButton(recordAction, true)
        if (recording) recordAction.background = theme.rounded(theme.danger, 18)
        recordAction.setOnClickListener {
            if (commands.isCurrent(incomingSession)) {
                commands.enqueueRecord(incomingSession)
                recordPendingAt = SystemClock.elapsedRealtime()
                recordPendingState = recording
                recordAction.isEnabled = false
                recordStatus.text = if (recording) "STOPPING…" else "STARTING…"
            }
        }
        if (advanced) {
            val row =
                masterRow
                    ?: createMixerRow(incomingSession, null, "Master").also {
                        masterRow = it
                        content.addView(it.root)
                    }
            updateVolume(row, input.getInt("masterPercent"))
        } else
            masterRow?.let {
                content.removeView(it.root)
                masterRow = null
            }
        val activeStems =
            (0 until layers.length()).map { layers.getJSONObject(it).getString("stem") }.toSet()
        for (stem in mixerRows.keys.toList()) if (stem !in activeStems)
            mixerRows.remove(stem)?.let { content.removeView(it.root) }
        for (i in 0 until layers.length()) {
            val layer = layers.getJSONObject(i)
            val stem = layer.getString("stem")
            val name = layer.getString("label")
            val row =
                mixerRows[stem]
                    ?: createMixerRow(incomingSession, stem, name).also {
                        mixerRows[stem] = it
                        content.addView(it.root)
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
        val selected = pageKeys.getOrNull(page)
        pageKeys = listOf("__playback") + (if (advanced) listOf("__master") else emptyList()) + (0 until layers.length()).map { layers.getJSONObject(it).getString("stem") } + "__settings"
        if (selected != null && selected in pageKeys) page = pageKeys.indexOf(selected)
        updatePage()
    }

    fun clear() {
        mixerUiSession = ""
        connected = false
        recordingNow = false
        showingMixer = false
        updateTab()
        mixerRows.clear()
        masterRow = null
        suggestionView = null
        shownSuggestion = ""
        answeredSuggestion = ""
        content.removeAllViews()
        pageKeys = emptyList()
        recordPendingAt = 0L
        page = 0
        navigator.visibility = View.GONE
        recordAction.isEnabled = false
        recordAction.alpha = .45f
        recordAction.text = "Record"
        recordStatus.text = "Open a practice on your phone"
    }
}
