package com.mrweasel.mtgscanner

import android.annotation.SuppressLint
import android.content.Intent
import android.graphics.Color
import android.os.Bundle
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.webkit.WebViewAssetLoader
import androidx.webkit.WebViewClientCompat
import org.json.JSONObject

/**
 * Schmidt TCG: the phone app. Its screens are the shared web app (the /app folder, bundled in the APK and served
 * from https://appassets.androidplatform.net so storage and sign-in work like on a web site). The native side
 * (NativeBridge) adds what a web page can't do: the offline card catalog, the camera scanner, the rules download
 * and Gemini Nano answers on the phone.
 */
class AppActivity : AppCompatActivity() {
    lateinit var web: WebView
    lateinit var bridge: NativeBridge

    val scanLauncher = registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { r ->
        val json = r.data?.getStringExtra(ScanActivity.RESULT) ?: return@registerForActivityResult
        send("scan", json)
    }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        web = WebView(this)
        web.setBackgroundColor(Color.parseColor("#0b1220"))
        setContentView(web)
        ViewCompat.setOnApplyWindowInsetsListener(web) { v, insets ->
            val b = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout() or WindowInsetsCompat.Type.ime())
            v.setPadding(b.left, b.top, b.right, b.bottom)
            insets
        }
        val loader = WebViewAssetLoader.Builder().addPathHandler("/assets/", WebViewAssetLoader.AssetsPathHandler(this)).build()
        web.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            databaseEnabled = true
            mediaPlaybackRequiresUserGesture = false
            allowFileAccess = false
        }
        web.webViewClient = object : WebViewClientCompat() {
            override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? =
                loader.shouldInterceptRequest(request.url)
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                val u = request.url
                if (u.host == "appassets.androidplatform.net") return false
                startActivity(Intent(Intent.ACTION_VIEW, u))      // TCGplayer etc. open in the browser
                return true
            }
        }
        bridge = NativeBridge(this)
        web.addJavascriptInterface(bridge, "NativeBridge")
        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() { send("back", "{}") }
        })
        if (savedInstanceState == null) web.loadUrl("https://appassets.androidplatform.net/assets/app/index.html")
        else web.restoreState(savedInstanceState)
        bridge.startup()
    }

    override fun onSaveInstanceState(outState: Bundle) { super.onSaveInstanceState(outState); web.saveState(outState) }

    /** Calls window.onNative(event, data) in the page. */
    fun send(event: String, json: String) {
        runOnUiThread { web.evaluateJavascript("window.onNative && window.onNative(${JSONObject.quote(event)}, ${JSONObject.quote(json)})", null) }
    }
}
