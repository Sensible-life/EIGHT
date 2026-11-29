package com.systemdesign.choreolayer

import android.app.Activity
import android.graphics.Color
import android.graphics.Typeface
import android.os.Bundle
import android.view.Gravity
import android.view.WindowManager
import android.widget.Button
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import com.google.android.gms.tasks.Task
import com.google.android.gms.tasks.Tasks
import com.google.android.gms.wearable.MessageClient
import com.google.android.gms.wearable.Wearable

/** Connects the screen, RPC endpoint and haptic lifecycle. */
class MainActivity : Activity(), MessageClient.RpcService {
    private lateinit var status: TextView
    private lateinit var mixerPanel: MixerPanel
    private val mixerCommands = MixerCommandQueue()
    private val theme by lazy { WatchTheme(this) }
    private val haptics by lazy {
        HapticController(this) { message -> runOnUiThread { status.text = message } }
    }
    private val rpc by lazy {
        WatchRpcHandler(haptics, mixerCommands) { input ->
            runOnUiThread { mixerPanel.render(input) }
        }
    }
    private var accepting = false

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val layout =
            LinearLayout(this).apply {
                orientation = LinearLayout.VERTICAL
                gravity = Gravity.CENTER
                setPadding(theme.dp(22), theme.dp(30), theme.dp(22), theme.dp(30))
                setBackgroundColor(Color.rgb(18, 15, 22))
            }
        layout.addView(
            TextView(this).apply {
                text = "EIGHT 8"
                textSize = 17f
                typeface = Typeface.create("sans-serif-medium", Typeface.NORMAL)
                setTextColor(theme.ink)
                gravity = Gravity.CENTER
            }
        )
        status =
            TextView(this).apply {
                text = "Open a track on your phone,\nthen connect your watch"
                textSize = 11f
                setTextColor(Color.rgb(198, 184, 205))
                gravity = Gravity.CENTER
                setPadding(0, theme.dp(8), 0, theme.dp(8))
            }
        layout.addView(status)
        mixerPanel = MixerPanel(this, mixerCommands)
        layout.addView(mixerPanel.view)
        layout.addView(
            Button(this).apply {
                text = "Test vibration"
                theme.styleButton(this)
                setOnClickListener { haptics.test() }
            },
            theme.buttonSpacing(),
        )
        layout.addView(
            Button(this).apply {
                text = "Disconnect"
                theme.styleButton(this)
                setOnClickListener {
                    accepting = false
                    haptics.disconnect()
                }
            },
            theme.buttonSpacing(),
        )
        layout.addView(
            TextView(this).apply {
                text = "Keep this screen open during use"
                textSize = 10f
                setTextColor(Color.GRAY)
                gravity = Gravity.CENTER
            }
        )
        setContentView(ScrollView(this).apply { addView(layout) })
    }

    override fun onResume() {
        super.onResume()
        accepting = true
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        Wearable.getMessageClient(this).addRpcService(this, "/layerlab/").addOnFailureListener {
            haptics.stop("Connection error · reopen the app")
        }
        haptics.resume()
    }

    override fun onPause() {
        accepting = false
        mixerCommands.clear()
        mixerPanel.clear()
        haptics.pause()
        Wearable.getMessageClient(this).removeRpcService(this)
        window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        super.onPause()
    }

    override fun onRequest(nodeId: String, path: String, data: ByteArray): Task<ByteArray> =
        Tasks.forResult(rpc.handle(path, data, accepting))
}
