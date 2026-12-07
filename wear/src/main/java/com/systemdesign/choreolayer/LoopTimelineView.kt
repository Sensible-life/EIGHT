package com.systemdesign.choreolayer

import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.os.Bundle
import android.view.MotionEvent
import android.view.View
import android.view.accessibility.AccessibilityNodeInfo

/** One original-song seek rail shared by Player and Loop. Commit only on release. */
internal class LoopTimelineView(context: Context) : View(context) {
    private val paint = Paint(Paint.ANTI_ALIAS_FLAG)
    private val inset get() = resources.displayMetrics.density * 6
    var position = 0.0
    var duration = 0.0
    var start = Double.NaN
    var end = Double.NaN
    var onPreview: (Double) -> Unit = {}
    var onSeek: (Double) -> Unit = {}
    private var dragging = false
    val isSeeking get() = dragging
    private var preview = 0.0

    init {
        isFocusable = true
        isClickable = true
        contentDescription = "Song position. Drag or tap to seek"
        importantForAccessibility = IMPORTANT_FOR_ACCESSIBILITY_YES
    }

    override fun onTouchEvent(event: MotionEvent): Boolean {
        if (!isEnabled || duration <= 0) return false
        fun update() {
            preview = ((event.x - inset) / (width - 2 * inset).coerceAtLeast(1f)).coerceIn(0f, 1f) * duration
            onPreview(preview)
            invalidate()
        }
        when (event.actionMasked) {
            MotionEvent.ACTION_DOWN -> {
                parent.requestDisallowInterceptTouchEvent(true)
                dragging = true
                update()
            }
            MotionEvent.ACTION_MOVE -> update()
            MotionEvent.ACTION_UP -> {
                update()
                dragging = false
                position = preview
                parent.requestDisallowInterceptTouchEvent(false)
                performClick()
                onSeek(preview)
            }
            MotionEvent.ACTION_CANCEL -> {
                dragging = false
                parent.requestDisallowInterceptTouchEvent(false)
                onPreview(position)
                invalidate()
            }
        }
        return true
    }

    override fun performClick(): Boolean { super.performClick(); return true }

    override fun onInitializeAccessibilityNodeInfo(info: AccessibilityNodeInfo) {
        super.onInitializeAccessibilityNodeInfo(info)
        info.className = "android.widget.SeekBar"
        info.rangeInfo = AccessibilityNodeInfo.RangeInfo.obtain(
            AccessibilityNodeInfo.RangeInfo.RANGE_TYPE_FLOAT, 0f, duration.toFloat(), position.toFloat())
        if (isEnabled && duration > 0) info.addAction(AccessibilityNodeInfo.AccessibilityAction.ACTION_SET_PROGRESS)
    }

    override fun performAccessibilityAction(action: Int, arguments: Bundle?): Boolean {
        if (action == AccessibilityNodeInfo.AccessibilityAction.ACTION_SET_PROGRESS.id && isEnabled && duration > 0) {
            val value = arguments?.getFloat(AccessibilityNodeInfo.ACTION_ARGUMENT_PROGRESS_VALUE)?.toDouble() ?: return false
            if (!value.isFinite()) return false
            position = value.coerceIn(0.0, duration)
            onPreview(position)
            onSeek(position)
            invalidate()
            return true
        }
        return super.performAccessibilityAction(action, arguments)
    }

    override fun onDraw(canvas: Canvas) {
        val cy = height / 2f
        val radius = resources.displayMetrics.density * 2
        fun x(seconds: Double) = inset +
            (if (duration > 0) (seconds / duration).coerceIn(0.0, 1.0).toFloat() else 0f) * (width - 2 * inset)
        paint.color = Color.rgb(96, 96, 96)
        canvas.drawRoundRect(inset, cy - radius, width - inset, cy + radius, radius, radius, paint)
        paint.color = Color.rgb(145, 119, 255)
        canvas.drawRoundRect(inset, cy - radius, x(if (dragging) preview else position), cy + radius, radius, radius, paint)
        if (start.isFinite()) {
            val a = x(start)
            paint.color = Color.argb(140, 205, 197, 247)
            if (end.isFinite()) canvas.drawRect(a, cy - radius * 2, x(end), cy + radius * 2, paint)
            paint.color = Color.rgb(205, 197, 247)
            paint.strokeWidth = resources.displayMetrics.density * 2
            canvas.drawLine(a, cy - radius * 3, a, cy + radius * 3, paint)
            if (end.isFinite()) canvas.drawLine(x(end), cy - radius * 3, x(end), cy + radius * 3, paint)
        }
        paint.color = Color.rgb(231, 223, 255)
        canvas.drawCircle(x(if (dragging) preview else position), cy, radius * (if (dragging) 3 else 2), paint)
    }
}
