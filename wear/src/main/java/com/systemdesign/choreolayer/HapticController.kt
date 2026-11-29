package com.systemdesign.choreolayer

import android.content.Context
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.os.VibrationEffect
import android.os.Vibrator
import kotlin.math.max
import kotlin.math.roundToLong
import org.json.JSONObject

/** Owns the pulse timeline, transport sequence, motor and no-contact watchdog. */
internal class HapticController(
    private val context: Context,
    private val showStatus: (String) -> Unit,
) {
    private val handler = Handler(Looper.getMainLooper())
    private val vibrator by lazy { context.getSystemService(Context.VIBRATOR_SERVICE) as Vibrator }
    private var timeline: PulseTimeline? = null
    private var session = ""
    private var sequence = -1L
    private var playing = false
    private var anchorMs = 0.0
    private var positionMs = 0.0
    private var offsetMs = 0.0
    private var loop: Loop? = null
    private var lastContact = 0L
    private var lastPulse = -1000L
    private var accepting = false
    private val pulseRunner = Runnable {
        vibrate(nextAmplitude)
        scheduleNext()
    }
    private var nextAmplitude = 128
    private val watchdog =
        object : Runnable {
            override fun run() {
                if (playing && SystemClock.elapsedRealtime() - lastContact > 3500)
                    stop("Disconnected · vibration stopped")
                handler.postDelayed(this, 500)
            }
        }

    fun resume() {
        accepting = true
        handler.post(watchdog)
    }

    fun pause() {
        accepting = false
        stop("Reconnect from your phone")
        handler.removeCallbacks(watchdog)
    }

    fun disconnect() {
        accepting = false
        stop("Disconnected · reopen the app")
    }

    fun test() = vibrate(180)

    fun setPattern(input: JSONObject) {
        require(input.getInt("version") == 1)
        val values = input.getJSONArray("pulses")
        val candidate =
            PulseTimeline(
                input.getDouble("durationMs"),
                (0 until values.length()).map {
                    val item = values.getJSONArray(it)
                    Pulse(item.getDouble(0), item.getInt(1))
                },
            )
        val newSession = input.getString("session")
        stop("Pattern ready · ${candidate.pulses.size} beats")
        if (session != newSession) sequence = -1
        session = newSession
        timeline = candidate
    }

    fun updateTransport(input: JSONObject, stopRequested: Boolean) {
        require(input.getString("session") == session)
        val seq = input.getLong("sequence")
        if (seq > sequence) {
            sequence = seq
            if (stopRequested) stop("Vibration off")
            else {
                val nextAnchor = input.getDouble("watchAnchorMs")
                val nextPosition = input.getDouble("positionMs")
                val nextOffset = input.getDouble("offsetMs")
                require(nextAnchor.isFinite() && nextPosition.isFinite() && nextOffset.isFinite())
                require(nextPosition >= 0 && nextPosition <= requireNotNull(timeline).durationMs)
                val range =
                    input.optJSONObject("loop")?.let {
                        Loop(it.getDouble("startMs"), it.getDouble("endMs"))
                    }
                if (range != null)
                    require(
                        range.startMs >= 0 &&
                            range.endMs <= requireNotNull(timeline).durationMs &&
                            range.endMs > range.startMs
                    )
                anchorMs = nextAnchor
                positionMs = nextPosition
                offsetMs = nextOffset
                loop = range
                playing = input.getBoolean("playing")
                lastContact = SystemClock.elapsedRealtime()
                handler.removeCallbacks(pulseRunner)
                if (playing) {
                    showStatus("Playing beat vibrations")
                    scheduleNext()
                } else stop("Paused · connected")
            }
        }
    }

    private fun scheduleNext() {
        if (!playing || !accepting) return
        val now = SystemClock.elapsedRealtime()
        val earliest = max(now, lastPulse + 140)
        val futureStart = max(0.0, anchorMs - earliest)
        val mediaPosition = positionMs + max(0.0, earliest - anchorMs)
        val next = timeline?.next(mediaPosition, loop, offsetMs) ?: return
        nextAmplitude = next.amplitude
        handler.postDelayed(
            pulseRunner,
            max(1, earliest - now + futureStart.roundToLong() + next.delayMs.roundToLong()),
        )
    }

    private fun vibrate(amplitude: Int) {
        if (!vibrator.hasVibrator()) {
            showStatus("Vibration is unavailable on this device")
            return
        }
        val now = SystemClock.elapsedRealtime()
        if (now - lastPulse < 140) return
        lastPulse = now
        vibrator.vibrate(
            VibrationEffect.createOneShot(
                35,
                if (vibrator.hasAmplitudeControl()) amplitude.coerceIn(1, 255)
                else VibrationEffect.DEFAULT_AMPLITUDE,
            )
        )
    }

    fun stop(message: String) {
        playing = false
        handler.removeCallbacks(pulseRunner)
        vibrator.cancel()
        showStatus(message)
    }
}
