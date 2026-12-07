package com.systemdesign.choreolayer

import android.content.Context
import android.content.res.ColorStateList
import android.os.SystemClock
import android.view.Gravity
import android.view.MotionEvent
import android.view.View
import android.widget.*
import kotlin.math.abs
import org.json.JSONObject

/** Figma's round-watch flow: Start → Player / Layers; swipe Player → Loop → Record. */
internal class MixerPanel(
    private val context: Context,
    private val commands: MixerCommandQueue,
    private val testHaptic: () -> Unit,
) {
    private val theme = WatchTheme(context)
    private val content =
        LinearLayout(context).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER
            setPadding(theme.dp(4), 0, theme.dp(4), theme.dp(8))
        }
    val view =
        object : ScrollView(context) {
                var downX = 0f
                var downY = 0f
                var swipe = false

                override fun onInterceptTouchEvent(e: MotionEvent): Boolean {
                    if (e.actionMasked == MotionEvent.ACTION_DOWN) {
                        downX = e.x
                        downY = e.y
                        swipe = false
                    }
                    if (
                        e.actionMasked == MotionEvent.ACTION_MOVE &&
                            abs(e.x - downX) > theme.dp(28) &&
                            abs(e.x - downX) > abs(e.y - downY) * 1.5
                    ) {
                        swipe = true
                        return true
                    }
                    return super.onInterceptTouchEvent(e)
                }

                override fun onTouchEvent(e: MotionEvent): Boolean {
                    if (swipe) {
                        if (e.actionMasked == MotionEvent.ACTION_UP) {
                            move(if (e.x < downX) 1 else -1)
                            swipe = false
                        }
                        return true
                    }
                    return super.onTouchEvent(e)
                }
            }
            .apply {
                isFillViewport = true
                isVerticalScrollBarEnabled = false
                addView(content)
            }
    private var state = JSONObject()
    private var session = ""
    private var page = "home"
    private var layerIndex = 0
    private var shownReview = ""
    private var shownSuggestion = ""
    private var previousPage = "home"
    private var renderedKey = ""
    private var title: TextView? = null
    private var status: TextView? = null
    private var percent: TextView? = null
    private var slider: SeekBar? = null
    private var progress: ProgressBar? = null
    private var loopRail: LoopTimelineView? = null
    private var wasRecording = false
    private val buttons = mutableMapOf<String, Button>()
    private var dragging = false
    private var pendingVolume: Int? = null
    private var pendingAt = 0L
    private var recordPendingAt = 0L
    private var recordPendingState = false

    private fun text(value: String, size: Float = 16f) =
        TextView(context).apply {
            text = value
            textSize = size * theme.scale
            typeface = theme.regular
            setTextColor(theme.ink)
            gravity = Gravity.CENTER
            maxLines = 2
        }

    private fun button(
        label: String,
        key: String,
        primary: Boolean = false,
        action: () -> Unit,
    ): Button =
        (if (key in listOf("play", "back", "forward", "reviewPlay")) WatchMediaButton(context, key)
            else Button(context))
            .apply {
                text = label
                theme.styleButton(this, primary)
                if (this is WatchMediaButton) background = theme.rounded(theme.background)
                if (key == "rate") textSize = 11f * theme.scale
                setPadding(theme.dp(4), 0, theme.dp(4), 0)
                setOnClickListener { action() }
                buttons[key] = this
            }

    private fun addButton(
        label: String,
        key: String,
        primary: Boolean = false,
        action: () -> Unit,
    ) {
        content.addView(
            button(label, key, primary, action),
            LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, theme.dp(40)).apply {
                setMargins(theme.dp(14), theme.dp(4), theme.dp(14), theme.dp(4))
            },
        )
    }

    private fun row(vararg children: View): LinearLayout =
        LinearLayout(context).apply {
            gravity = Gravity.CENTER
            children.forEach {
                addView(
                    it,
                    LinearLayout.LayoutParams(0, theme.dp(40), 1f).apply {
                        setMargins(theme.dp(2), theme.dp(2), theme.dp(2), theme.dp(2))
                    },
                )
            }
        }

    private fun go(next: String) {
        page = next
        renderedKey = ""
        pendingVolume = null
        render(state)
        view.post { view.scrollTo(0, 0) }
    }

    private fun move(delta: Int) {
        if (page == "layers") {
            val count = state.optJSONArray("layers")?.length() ?: 0
            layerIndex = (layerIndex + delta + count + 1) % (count + 1)
            renderedKey = ""
            pendingVolume = null
            render(state)
            return
        }
        val pages = listOf("player", "loop", "record")
        val index = pages.indexOf(page)
        if (index >= 0) go(pages[(index + delta + pages.size) % pages.size])
    }

    private fun send(action: String) {
        commands.enqueueTransport(session, action)
        buttons[action]?.isEnabled = false
    }

    private fun transport() = state.optJSONObject("transport") ?: JSONObject()

    private fun capture() = state.optJSONObject("capture") ?: JSONObject()

    private fun review() = capture().optJSONObject("review")

    private fun time(value: Double): String {
        val seconds = value.takeIf { it.isFinite() }?.toInt()?.coerceAtLeast(0) ?: 0
        return "%d:%02d".format(seconds / 60, seconds % 60)
    }

    private fun rail() {
        progress =
            ProgressBar(context, null, android.R.attr.progressBarStyleHorizontal).apply {
                max = 1000
                progressTintList = ColorStateList.valueOf(theme.accent)
                progressBackgroundTintList = ColorStateList.valueOf(0xFF606060.toInt())
            }
        content.addView(
            progress,
            LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, theme.dp(12)).apply {
                setMargins(theme.dp(2), theme.dp(10), theme.dp(2), theme.dp(6))
            },
        )
    }

    private fun header(label: String) {
        val back =
            button("‹", "home") { go("home") }
                .apply {
                    contentDescription = "Back to start"
                    background = theme.rounded(theme.background)
                    textSize = 22f * theme.scale
                }
        title = text(label, 16f)
        val h =
            LinearLayout(context).apply {
                gravity = Gravity.CENTER
                addView(back, LinearLayout.LayoutParams(theme.dp(32), theme.dp(32)))
                addView(title, LinearLayout.LayoutParams(0, theme.dp(32), 1f))
                addView(View(context), LinearLayout.LayoutParams(theme.dp(32), 1))
            }
        content.addView(h)
    }

    private fun pager() {
        val dot =
            text(
                listOf("player", "loop", "record").joinToString("  ") {
                    if (it == page) "●" else "·"
                },
                10f,
            )
        content.addView(
            row(
                button("‹", "previous") { move(-1) }
                    .apply {
                        background = theme.rounded(theme.background)
                        contentDescription = "Previous page"
                    },
                dot,
                button("›", "next") { move(1) }
                    .apply {
                        background = theme.rounded(theme.background)
                        contentDescription = "Next page"
                    },
            )
        )
    }

    private fun volume(value: Int) {
        val layers = state.optJSONArray("layers")
        val layer =
            if (layerIndex < (layers?.length() ?: 0)) layers?.optJSONObject(layerIndex) else null
        pendingVolume = value
        pendingAt = SystemClock.elapsedRealtime()
        percent?.text = "$value%"
        commands.enqueueControl(
            session,
            layer?.optString("stem"),
            if (layer == null) "masterPercent" else "percent",
            value,
        )
    }

    private fun build() {
        content.removeAllViews()
        buttons.clear()
        title = null
        status = null
        slider = null
        progress = null
        percent = null
        when (page) {
            "home" -> {
                title = text(transport().optString("title", "EIGHT 8"), 20f)
                content.addView(title)
                addButton("Player", "player", true) { go("player") }
                addButton("Layers", "layers") { go("layers") }
            }
            "player" -> {
                header(transport().optString("title", "Player"))
                status = text("", 12f)
                content.addView(status)
                rail()
                content.addView(
                    row(
                        button("≪", "back") { send("back") }
                            .apply { contentDescription = "Back five seconds" },
                        button("▶", "play", true) {
                            send(if (transport().optBoolean("playing")) "pause" else "play")
                        },
                        button("≫", "forward") { send("forward") }
                            .apply { contentDescription = "Forward five seconds" },
                        button("1×", "rate") { send("rate") }
                            .apply { contentDescription = "Change playback speed" },
                    )
                )
                pager()
            }
            "loop" -> {
                header("Loop")
                loopRail = LoopTimelineView(context)
                content.addView(
                    loopRail,
                    LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, theme.dp(28)),
                )
                content.addView(
                    row(
                        button("A", "loopA", true) { send("loopA") },
                        button("B", "loopB", true) { send("loopB") },
                    )
                )
                content.addView(
                    button("Clear loop", "clearLoop") { send("clearLoop") }
                        .apply { background = theme.rounded(theme.background) },
                    LinearLayout.LayoutParams(LinearLayout.LayoutParams.WRAP_CONTENT, theme.dp(32)),
                )
                pager()
            }
            "record" -> {
                header("Record")
                status = text("Camera Ready", 11f)
                content.addView(status)
                percent = text("00:00", 26f)
                content.addView(percent)
                addButton("Start Rec", "record", true) {
                    commands.enqueueRecord(session)
                    recordPendingAt = SystemClock.elapsedRealtime()
                    recordPendingState = state.optBoolean("recording")
                    buttons["record"]?.isEnabled = false
                }
                pager()
            }
            "review" -> {
                header("Review")
                status = text("", 12f)
                content.addView(status)
                addButton("▶", "reviewPlay", true) {
                    review()?.let {
                        commands.enqueueReview(
                            session,
                            it.getString("id"),
                            if (it.optBoolean("playing")) "pause" else "play",
                        )
                    }
                }
                content.addView(
                    row(
                        button("Retake", "retake") {
                            review()?.let {
                                commands.enqueueReview(session, it.getString("id"), "retake")
                                buttons["retake"]?.isEnabled = false
                            }
                        },
                        button("Save", "save", true) {
                            review()?.let {
                                commands.enqueueReview(session, it.getString("id"), "save")
                                buttons["save"]?.isEnabled = false
                            }
                        },
                    )
                )
            }
            "layers" -> {
                header("Layers")
                val layers = state.optJSONArray("layers")
                val layer = layers?.optJSONObject(layerIndex)
                val name = layer?.optString("label") ?: "Master"
                content.addView(
                    row(
                        button("‹", "previousLayer") { move(-1) }
                            .apply { contentDescription = "Previous layer" },
                        text(name, 12f),
                        button("›", "nextLayer") { move(1) }
                            .apply { contentDescription = "Next layer" },
                    )
                )
                percent = text("", 24f)
                content.addView(percent)
                slider =
                    SeekBar(context).apply {
                        max = if (layer == null) 100 else 150
                        contentDescription = "$name volume"
                        progressTintList = ColorStateList.valueOf(theme.accent)
                        thumbTintList = ColorStateList.valueOf(theme.accent)
                        setOnSeekBarChangeListener(
                            object : SeekBar.OnSeekBarChangeListener {
                                override fun onStartTrackingTouch(s: SeekBar) {
                                    dragging = true
                                    s.parent.requestDisallowInterceptTouchEvent(true)
                                }

                                override fun onProgressChanged(
                                    s: SeekBar,
                                    value: Int,
                                    fromUser: Boolean,
                                ) {
                                    if (fromUser) volume(value)
                                }

                                override fun onStopTrackingTouch(s: SeekBar) {
                                    dragging = false
                                    s.parent.requestDisallowInterceptTouchEvent(false)
                                    volume(s.progress)
                                }
                            }
                        )
                    }
                content.addView(
                    slider,
                    LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, theme.dp(32)),
                )
                content.addView(
                    row(
                        button("−", "minus") {
                            volume(((slider?.progress ?: 0) - 10).coerceAtLeast(0))
                            slider?.progress = pendingVolume ?: 0
                        },
                        button("+", "plus", true) {
                            volume(((slider?.progress ?: 0) + 10).coerceAtMost(slider?.max ?: 100))
                            slider?.progress = pendingVolume ?: 0
                        },
                    )
                )
                if (layer != null)
                    content.addView(
                        row(
                            button("Mute", "mute") {
                                commands.enqueueControl(
                                    session,
                                    layer.getString("stem"),
                                    "muted",
                                    !state
                                        .getJSONArray("layers")
                                        .getJSONObject(layerIndex)
                                        .optBoolean("muted"),
                                )
                            },
                            button("Solo", "solo") {
                                commands.enqueueControl(
                                    session,
                                    layer.getString("stem"),
                                    "solo",
                                    !state
                                        .getJSONArray("layers")
                                        .getJSONObject(layerIndex)
                                        .optBoolean("solo"),
                                )
                            },
                        )
                    )
                else addButton("Test haptics", "haptics") { testHaptic() }
            }
            "suggestion" -> {
                header("Suggestion")
                val suggestion = state.optJSONObject("suggestion")
                content.addView(text(suggestion?.optString("title").orEmpty(), 13f))
                val reason = suggestion?.optString("reason").orEmpty()
                if (reason.isNotBlank()) {
                    val why = text(reason, 11f).apply { visibility = View.GONE }
                    addButton("Why?", "why") {
                        why.visibility =
                            if (why.visibility == View.GONE) View.VISIBLE else View.GONE
                    }
                    content.addView(why)
                }
                content.addView(
                    row(
                        button("Later", "dismiss") {
                            commands.enqueueChoice(session, shownSuggestion, "dismiss")
                            go(previousPage)
                        },
                        button("Try", "accept", true) {
                            commands.enqueueChoice(session, shownSuggestion, "accept")
                            go(previousPage)
                        },
                    )
                )
            }
        }
    }

    fun render(input: JSONObject) {
        val incoming = input.optString("session")
        if (incoming.isEmpty() || !commands.isCurrent(incoming)) return
        state = input
        if (session != incoming) {
            session = incoming
            page = "home"
            renderedKey = ""
            layerIndex = 0
            shownReview = ""
            shownSuggestion = ""
            recordPendingAt = 0
            pendingVolume = null
        }
        val capture = capture()
        val review = review()
        val recording = input.optBoolean("recording")
        if (recording && !wasRecording) page = "record"
        wasRecording = recording
        if (review != null && review.optString("id") != shownReview) {
            shownReview = review.optString("id")
            page = "review"
        }
        if (review == null && page == "review") page = "record"
        val suggestion = input.optJSONObject("suggestion")
        if (suggestion != null && suggestion.optString("id") != shownSuggestion) {
            shownSuggestion = suggestion.optString("id")
            previousPage = page
            page = "suggestion"
        }
        if (suggestion == null && page == "suggestion") page = previousPage
        val layers = input.optJSONArray("layers")
        layerIndex = layerIndex.coerceIn(0, layers?.length() ?: 0)
        val key =
            "$session:$page:$layerIndex:${layers?.toString()?.let { (0 until (layers.length())).joinToString { index -> layers.getJSONObject(index).optString("stem") } }}"
        if (key != renderedKey) {
            renderedKey = key
            build()
        }
        val t = transport()
        val position = t.optDouble("position", 0.0)
        val duration = t.optDouble("duration", 0.0)
        progress?.progress =
            if (duration > 0) (position / duration * 1000).toInt().coerceIn(0, 1000) else 0
        when (page) {
            "home" -> title?.text = t.optString("title", "EIGHT 8")
            "player" -> {
                title?.text = t.optString("title", "Player")
                status?.text = "${time(position)} / ${time(duration)}"
                buttons["play"]?.text = if (t.optBoolean("playing")) "Ⅱ" else "▶"
                buttons["play"]?.contentDescription =
                    if (t.optBoolean("playing")) "Pause" else "Play"
                buttons["rate"]?.text = "${t.optDouble("rate",1.0)}×"
                for (action in listOf("play", "back", "forward", "rate")) buttons[action]
                    ?.isEnabled = !t.optBoolean("busy", true) && (action == "play" || !recording)
            }
            "loop" -> {
                val loop = t.optJSONObject("loop")
                val a = t.optDouble("loopA", Double.NaN)
                val start = loop?.optDouble("start") ?: a
                loopRail?.let {
                    it.position = position
                    it.duration = duration
                    it.start = start
                    it.end = loop?.optDouble("end") ?: Double.NaN
                    it.invalidate()
                }
                buttons["loopA"]?.text = if (start.isFinite()) "A ${time(start)}" else "A"
                buttons["loopB"]?.text =
                    if (loop != null) "B ${time(loop.optDouble("end"))}" else "B"
                for (action in listOf("loopA", "loopB", "clearLoop")) buttons[action]?.isEnabled =
                    !recording &&
                        !t.optBoolean("busy", true) &&
                        (action != "loopB" || a.isFinite() && position > a + .2)
            }
            "record" -> {
                if (
                    recordPendingAt != 0L &&
                        (recordPendingState != recording ||
                            SystemClock.elapsedRealtime() - recordPendingAt > 5000)
                )
                    recordPendingAt = 0
                val phase = capture.optString("phase", "idle")
                status?.text =
                    when {
                        phase == "starting" || recordPendingAt != 0L && !recordPendingState ->
                            "Starting…"
                        phase == "stopping" || recordPendingAt != 0L -> "Stopping…"
                        recording -> "● Recording"
                        input.optBoolean("recordAvailable") -> "● Camera Ready"
                        else -> "Camera unavailable"
                    }
                status?.setTextColor(if (recording) theme.danger else theme.ink)
                percent?.text = time(capture.optDouble("elapsed", 0.0))
                buttons["record"]?.text = if (recording) "■ Stop Rec" else "Start Rec"
                buttons["record"]?.isEnabled =
                    input.optBoolean("recordAvailable") && recordPendingAt == 0L
            }
            "review" -> {
                val ready = review?.optString("status") == "saved"
                val failed = review?.optString("status") == "failed"
                status?.text =
                    if (ready)
                        "${time(review!!.optDouble("position"))} / ${time(review.optDouble("duration"))}"
                    else if (failed) "Save failed · retry" else "Saving clip…"
                buttons["reviewPlay"]?.isEnabled = ready
                buttons["reviewPlay"]?.text =
                    if (review?.optBoolean("playing") == true) "Ⅱ" else "▶"
                buttons["save"]?.isEnabled = ready || failed
                buttons["save"]?.text = if (failed) "Retry" else "Save"
            }
            "layers" -> {
                val layer = layers?.optJSONObject(layerIndex)
                val value = layer?.optInt("percent") ?: input.optInt("masterPercent")
                if (
                    !dragging &&
                        (pendingVolume == null ||
                            pendingVolume == value ||
                            SystemClock.elapsedRealtime() - pendingAt > 3000)
                ) {
                    pendingVolume = null
                    slider?.progress = value
                }
                percent?.text = "${slider?.progress ?: value}%"
                buttons["mute"]?.let { theme.styleButton(it, layer?.optBoolean("muted") == true) }
                buttons["solo"]?.let { theme.styleButton(it, layer?.optBoolean("solo") == true) }
            }
        }
        buttons.values.forEach { it.alpha = if (it.isEnabled) 1f else .35f }
    }

    fun back(): Boolean {
        if (page == "home") return false
        go("home")
        return true
    }

    fun clear() {
        wasRecording = false
        session = ""
        state = JSONObject()
        page = "home"
        renderedKey = ""
        content.removeAllViews()
    }
}
