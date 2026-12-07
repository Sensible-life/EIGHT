package com.systemdesign.choreolayer

import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.view.View

/** Original-song coordinates: the shaded range stays stable when playback speed changes. */
internal class LoopTimelineView(context: Context) : View(context) {
    private val paint = Paint(Paint.ANTI_ALIAS_FLAG)
    var position = 0.0
    var duration = 0.0
    var start = Double.NaN
    var end = Double.NaN

    override fun onDraw(canvas: Canvas) {
        val cy = height / 2f
        val radius = height * .16f
        fun x(seconds: Double) =
            if (duration > 0) (seconds / duration).coerceIn(0.0, 1.0).toFloat() * width else 0f
        paint.color = Color.rgb(96, 96, 96)
        canvas.drawRoundRect(0f, cy - radius, width.toFloat(), cy + radius, radius, radius, paint)
        paint.color = Color.rgb(145, 119, 255)
        canvas.drawRoundRect(0f, cy - radius, x(position), cy + radius, radius, radius, paint)
        if (start.isFinite()) {
            val a = x(start)
            paint.color = Color.argb(140, 205, 197, 247)
            if (end.isFinite())
                canvas.drawRect(a, cy - radius * 1.5f, x(end), cy + radius * 1.5f, paint)
            paint.color = Color.rgb(205, 197, 247)
            paint.strokeWidth = resources.displayMetrics.density * 2
            canvas.drawLine(a, cy - radius * 2, a, cy + radius * 2, paint)
            if (end.isFinite())
                canvas.drawLine(x(end), cy - radius * 2, x(end), cy + radius * 2, paint)
        }
    }
}
