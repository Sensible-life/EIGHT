package com.systemdesign.choreolayer

import android.content.Context
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.widget.Button
import android.widget.LinearLayout

internal class WatchTheme(private val context: Context) {
    val regular: Typeface = Typeface.createFromAsset(context.assets, "fonts/Manrope-Regular.ttf")
    val semibold: Typeface = Typeface.createFromAsset(context.assets, "fonts/Manrope-SemiBold.ttf")
    val background = Color.rgb(18, 16, 30)
    val accent = Color.rgb(112, 93, 249)
    val danger = Color.rgb(225, 70, 105)
    val ink = Color.rgb(249, 244, 251)
    val soft = Color.rgb(49, 44, 69)
    val surface = Color.rgb(31, 27, 47)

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
        button.typeface = semibold
        button.minWidth = 0
        button.minimumWidth = 0
        button.minHeight = dp(48)
        button.minimumHeight = dp(48)
        button.minimumWidth = dp(48)
        button.setPadding(dp(12), 0, dp(12), 0)
    }

    fun buttonSpacing() =
        LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT,
                LinearLayout.LayoutParams.WRAP_CONTENT,
            )
            .apply { setMargins(dp(4), dp(4), dp(4), dp(4)) }
}
