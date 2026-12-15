package com.mrweasel.mtgscanner

import android.annotation.SuppressLint
import android.content.Intent
import android.graphics.Color
import android.os.Bundle
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.widget.FrameLayout
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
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
        web.setBackgroundColor(Color.parseColor("#121212"))
        // Edge to edge like ManaBox: the page draws behind the status bar and the gesture bar itself and gets their
        // sizes as CSS variables (--sat / --sab), so its own top bar and bottom bar sit clear of them. Only the
        // keyboard shrinks the WebView.
        WindowCompat.setDecorFitsSystemWindows(window, false)
        window.statusBarColor = Color.TRANSPARENT
        window.navigationBarColor = Color.TRANSPARENT
        WindowCompat.getInsetsController(window, window.decorView).apply { isAppearanceLightStatusBars = false; isAppearanceLightNavigationBars = false }
        val root = FrameLayout(this).apply { setBackgroundColor(Color.parseColor("#121212")) }
        root.addView(web, FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT))
        setContentView(root)
        ViewCompat.setOnApplyWindowInsetsListener(root) { _, insets ->
            val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout())
            val ime = insets.getInsets(WindowInsetsCompat.Type.ime())
            val d = resources.displayMetrics.density
            val imeOpen = ime.bottom > bars.bottom
            (web.layoutParams as FrameLayout.LayoutParams).apply { bottomMargin = if (imeOpen) ime.bottom else 0; web.layoutParams = this }
            cssInsets = "{\"top\":${(bars.top / d).toInt()},\"bottom\":${if (imeOpen) 0 else (bars.bottom / d).toInt()},\"left\":${(bars.left / d).toInt()},\"right\":${(bars.right / d).toInt()}}"
            pushInsets()
            insets
        }
        val loader = WebViewAssetLoader.Builder().addPathHandler("/assets/", WebViewAssetLoader.AssetsPathHandler(this)).build()
        web.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            databaseEnabled = true
            mediaPlaybackRequiresUserGesture = false
            allowFileAccess = false
            useWideViewPort = true          // honor the page's viewport width (the app lays out wider and is fitted to the screen)
            loadWithOverviewMode = true
            textZoom = 100                  // the layout is sized as a whole (Settings > Display size), not just its text
            setSupportZoom(false)
        }
        web.webViewClient = object : WebViewClientCompat() {
            override fun onPageFinished(view: WebView, url: String) { pushInsets() }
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
        if (savedInstanceState == null) web.loadUrl("https://appassets.androidplatform.net/assets/app/index.html" + linkHash(intent))
        else web.restoreState(savedInstanceState)
        bridge.startup()
    }

    /** A label QR (https://schmidt-tcg.vercel.app/#folder/<id>) opened with the app: go to that place. */
    private fun linkHash(i: Intent?): String { val f = i?.data?.fragment ?: return ""; return if (Regex("^[a-z]+(/[A-Za-z0-9%_-]+)?$").matches(f)) "#$f" else "" }
    override fun onNewIntent(intent: Intent) { super.onNewIntent(intent); val h = linkHash(intent); if (h.isNotEmpty()) web.evaluateJavascript("location.hash=${JSONObject.quote(h)}", null) }

    @Volatile var cssInsets = "{\"top\":24,\"bottom\":16,\"left\":0,\"right\":0}"
    fun pushInsets() { send("insets", cssInsets) }

    override fun onSaveInstanceState(outState: Bundle) { super.onSaveInstanceState(outState); web.saveState(outState) }

    /** Calls window.onNative(event, data) in the page. */
    fun send(event: String, json: String) {
        runOnUiThread { web.evaluateJavascript("window.onNative && window.onNative(${JSONObject.quote(event)}, ${JSONObject.quote(json)})", null) }
    }
}
