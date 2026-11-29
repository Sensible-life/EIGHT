package com.systemdesign.choreolayer

import android.content.Context
import android.graphics.Color
import android.graphics.drawable.GradientDrawable
import android.widget.Button
import android.widget.LinearLayout

internal class WatchTheme(private val context: Context) {
    val accent = Color.rgb(196, 76, 223)
    val ink = Color.rgb(249, 244, 251)
    val soft = Color.rgb(55, 43, 65)
    val surface = Color.rgb(35, 28, 43)

    fun dp(value: Int) = (value * context.resources.displayMetrics.density).toInt()

    fun rounded(color: Int, radius: Int = 14) =
        GradientDrawable().apply {
            setColor(color)
            cornerRadius = dp(radius).toFloat()
        }

    fun styleButton(button: Button, selected: Boolean = false) {
        button.background = rounded(if (selected) accent else soft, 18)
        button.setTextColor(if (selected) Color.WHITE else ink)
        button.isAllCaps = false
        button.textSize = 11f
        button.minWidth = 0
        button.minimumWidth = 0
        button.minHeight = dp(44)
        button.minimumHeight = dp(44)
        button.minimumWidth = dp(44)
        button.setPadding(dp(12), 0, dp(12), 0)
    }

    fun buttonSpacing() =
        LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT,
                LinearLayout.LayoutParams.WRAP_CONTENT,
            )
            .apply { setMargins(dp(4), dp(4), dp(4), dp(4)) }
}
