package com.systemdesign.choreolayer

import android.content.Context
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.Path
import android.widget.Button

/** Vector controls remain crisp and do not depend on platform emoji/font glyphs. */
internal class WatchMediaButton(context: Context, private val kind: String) : Button(context) {
    private val paint = Paint(Paint.ANTI_ALIAS_FLAG)
    private val theme = WatchTheme(context)

    override fun onDraw(canvas: Canvas) {
        val size = minOf(width, height) * .5f
        val cx = width / 2f
        val cy = height / 2f
        val playback = kind == "play" || kind == "reviewPlay"
        paint.color = if (playback) theme.accent else theme.ink
        if (playback && text.toString() == "Ⅱ") {
            canvas.drawRoundRect(
                cx - size * .4f,
                cy - size * .5f,
                cx - size * .1f,
                cy + size * .5f,
                2f,
                2f,
                paint,
            )
            canvas.drawRoundRect(
                cx + size * .1f,
                cy - size * .5f,
                cx + size * .4f,
                cy + size * .5f,
                2f,
                2f,
                paint,
            )
        } else {
            fun triangle(x: Float, span: Float, backwards: Boolean) {
                val direction = if (backwards) -1 else 1
                val path =
                    Path().apply {
                        moveTo(x + direction * span / 2, cy)
                        lineTo(x - direction * span / 2, cy - size * .5f)
                        lineTo(x - direction * span / 2, cy + size * .5f)
                        close()
                    }
                canvas.drawPath(path, paint)
            }
            if (playback) triangle(cx, size * .85f, false)
            else {
                triangle(cx - size * .23f, size * .55f, kind == "back")
                triangle(cx + size * .23f, size * .55f, kind == "back")
            }
        }
    }
}
