package com.systemdesign.choreolayer

import android.app.Activity
import android.graphics.Color
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.view.View
import android.view.Gravity
import android.view.WindowManager
import android.widget.LinearLayout
import android.widget.TextView
import com.google.android.gms.tasks.Task
import com.google.android.gms.tasks.Tasks
import com.google.android.gms.wearable.MessageClient
import com.google.android.gms.wearable.Wearable

/** Connects the screen, RPC endpoint and haptic lifecycle. */
class MainActivity : Activity(), MessageClient.RpcService {
    private lateinit var status: TextView
    private var titleView: TextView? = null
    private lateinit var mixerPanel: MixerPanel
    private val mixerCommands = MixerCommandQueue { notifyPhone(it) }
    private val uiHandler = Handler(Looper.getMainLooper())
    @Volatile private var phoneNode: String? = null
    private var supportsWake = false
    private var wakeSession = ""
    private var wakeScheduled = false
    private val wakePhone = Runnable {
        wakeScheduled = false
        val target = phoneNode
        if (accepting && supportsWake && target != null)
            Wearable.getMessageClient(this).sendMessage(target, "/layerlab/commands-ready", wakeSession.toByteArray(Charsets.UTF_8))
    }
    private fun notifyPhone(session: String) {
        wakeSession = session
        if (!wakeScheduled && accepting && supportsWake) {
            wakeScheduled = true
            uiHandler.postDelayed(wakePhone, 30)
        }
    }
    private val connectionTimeout = Runnable {
        mixerCommands.clear()
        mixerPanel.clear()
        status.visibility = View.VISIBLE
        titleView?.visibility = View.VISIBLE
        status.text = "Phone disconnected · reopen practice"
    }
    private val theme by lazy { WatchTheme(this) }
    private val haptics by lazy {
        HapticController(this) { message -> runOnUiThread { status.text = message } }
    }
    private val rpc by lazy {
        WatchRpcHandler(haptics, mixerCommands) { input ->
            runOnUiThread {
                if (accepting) {
                    supportsWake = input.optInt("controlsVersion") >= 6
                    status.visibility = View.GONE
                    titleView?.visibility = View.GONE
                    mixerPanel.render(input)
                    uiHandler.removeCallbacks(connectionTimeout)
                    uiHandler.postDelayed(connectionTimeout, 5000)
                }
            }
        }
    }
    private var accepting = false

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val layout =
            LinearLayout(this).apply {
                orientation = LinearLayout.VERTICAL
                gravity = Gravity.CENTER
                val metrics = resources.displayMetrics
                setPadding((metrics.widthPixels * .07f).toInt(), (metrics.heightPixels * .07f).toInt(), (metrics.widthPixels * .07f).toInt(), (metrics.heightPixels * .07f).toInt())
                setBackgroundColor(theme.background)
            }
        val title = TextView(this).apply {
                text = "EIGHT 8"
                textSize = 13f
                typeface = theme.semibold
                setTextColor(theme.ink)
                gravity = Gravity.CENTER
            }
        titleView = title
        layout.addView(title)
        status =
            TextView(this).apply {
                text = "Open a track on your phone,\nthen connect your watch"
                textSize = 10f
                setTextColor(Color.rgb(198, 184, 205))
                gravity = Gravity.CENTER
                setPadding(0, theme.dp(2), 0, theme.dp(2))
            }
        layout.addView(status)
        mixerPanel = MixerPanel(this, mixerCommands) { haptics.test() }
        layout.addView(mixerPanel.view, LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT, 0, 1f))
        setContentView(layout)

    }

    @Deprecated("Uses the Activity back callback for the existing native watch shell")
    override fun onBackPressed() {
        if (!mixerPanel.back()) super.onBackPressed()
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
        uiHandler.removeCallbacks(wakePhone)
        wakeScheduled = false
        supportsWake = false
        phoneNode = null
        uiHandler.removeCallbacks(connectionTimeout)
        mixerCommands.clear()
        mixerPanel.clear()
        status.visibility = View.VISIBLE
        titleView?.visibility = View.VISIBLE
        haptics.pause()
        Wearable.getMessageClient(this).removeRpcService(this)
        window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        super.onPause()
    }

    override fun onRequest(nodeId: String, path: String, data: ByteArray): Task<ByteArray> {
        if (accepting && path == "/layerlab/mixer") phoneNode = nodeId
        return Tasks.forResult(rpc.handle(path, data, accepting))
    }
}
