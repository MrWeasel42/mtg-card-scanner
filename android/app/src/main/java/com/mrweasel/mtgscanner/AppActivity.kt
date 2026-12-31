package com.mrweasel.mtgscanner

import android.annotation.SuppressLint
import android.content.Intent
import android.graphics.Color
import android.net.Uri
import android.os.Bundle
import android.provider.MediaStore
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.widget.FrameLayout
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import androidx.core.content.FileProvider
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.webkit.WebViewAssetLoader
import androidx.webkit.WebViewClientCompat
import org.json.JSONObject
import java.io.File

/**
 * Schmidt TCG: the phone app. Its screens are the shared web app, loaded live from https://schmidt-tcg.vercel.app so
 * every web deploy reaches the phone without a new APK (a service worker keeps a copy for offline use). A copy bundled
 * in the APK (served from https://appassets.androidplatform.net) is the fallback when the phone has never been online
 * with this version, and it hands the old sign-in and settings over to the live site once. The native side
 * (NativeBridge) adds what a web page can't do: the offline card catalog, the camera scanner, the rules download
 * and Gemini Nano answers on the phone.
 */
class AppActivity : AppCompatActivity() {
    lateinit var web: WebView
    lateinit var bridge: NativeBridge

    val scanLauncher = registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { r ->
        val json = r.data?.getStringExtra(ScanActivity.RESULT) ?: return@registerForActivityResult
        r.data?.getStringExtra(ScanActivity.OPTIONS)?.let { deliver("scanSettings", it) }
        deliver("scan", json)
    }

    // A page asks for a picture (a photo of a graded card: the camera or one from the phone) or a file. The page always gets an
    // answer, also when nothing was picked, or it could never ask again.
    private var pictureAsk: ValueCallback<Array<Uri>>? = null
    private var photo: File? = null
    private val pictureLauncher = registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { r ->
        val taken = photo?.takeIf { it.length() > 0 }
        val uri = if (r.resultCode != RESULT_OK) null else r.data?.data ?: taken?.let { fileUri(it) }
        pictureAsk?.onReceiveValue(if (uri != null) arrayOf(uri) else null)
        pictureAsk = null
    }
    private val cameraAllowed = registerForActivityResult(ActivityResultContracts.RequestPermission()) { openPictures(it) }
    private fun fileUri(f: File): Uri = FileProvider.getUriForFile(this, "$packageName.files", f)
    private fun openFiles() {
        photo = null
        try { pictureLauncher.launch(Intent(Intent.ACTION_GET_CONTENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*")) }
        catch (_: Exception) { pictureAsk?.onReceiveValue(null); pictureAsk = null }
    }
    private fun openPictures(camera: Boolean) {
        try {
            val dir = File(cacheDir, "exports").apply { mkdirs() }
            dir.listFiles { f -> f.name.startsWith("photo-") }?.forEach { it.delete() }          // the ones from before
            photo = if (camera) File(dir, "photo-${System.currentTimeMillis()}.jpg") else null
            val pick = Intent(Intent.ACTION_GET_CONTENT).addCategory(Intent.CATEGORY_OPENABLE).setType("image/*")
            val chooser = Intent.createChooser(pick, "Photo of the card")
            photo?.let {
                val take = Intent(MediaStore.ACTION_IMAGE_CAPTURE).putExtra(MediaStore.EXTRA_OUTPUT, fileUri(it))
                    .addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION or Intent.FLAG_GRANT_READ_URI_PERMISSION)
                take.clipData = android.content.ClipData.newRawUri("", fileUri(it))
                chooser.putExtra(Intent.EXTRA_INITIAL_INTENTS, arrayOf(take))
            }
            pictureLauncher.launch(chooser)
        } catch (_: Exception) { pictureAsk?.onReceiveValue(null); pictureAsk = null }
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
            /** Android stopped the page's process to free memory, or it crashed: open the page again instead of closing the app. */
            override fun onRenderProcessGone(view: WebView, detail: android.webkit.RenderProcessGoneDetail): Boolean {
                pictureAsk?.onReceiveValue(null); pictureAsk = null
                (view.parent as? android.view.ViewGroup)?.removeView(view); view.destroy()
                val now = android.os.SystemClock.elapsedRealtime(); val again = pageGone != 0L && now - pageGone < 10_000; pageGone = now
                if (again) return false                   // it crashes every time: don't go round in circles
                recreate(); return true
            }
            override fun onPageStarted(view: WebView, url: String, favicon: android.graphics.Bitmap?) { trusted = trustedHost(Uri.parse(url).host) }
            override fun onPageFinished(view: WebView, url: String) { trusted = trustedHost(Uri.parse(url).host); pushInsets() }
            override fun onReceivedError(view: WebView, request: WebResourceRequest, error: androidx.webkit.WebResourceErrorCompat) {
                // offline with nothing cached yet: use the copy bundled in the APK
                if (request.isForMainFrame && request.url.host == LIVE_HOST) view.loadUrl(BUNDLED + linkHash(intent))
            }
            override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? =
                loader.shouldInterceptRequest(request.url)
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                val u = request.url
                if (trustedHost(u.host)) return false
                startActivity(Intent(Intent.ACTION_VIEW, u))      // TCGplayer etc. open in the browser; only our own pages
                return true                                       // stay in the app, so only they can use NativeBridge
            }
        }
        web.webChromeClient = object : WebChromeClient() {
            override fun onShowFileChooser(view: WebView, answer: ValueCallback<Array<Uri>>, params: FileChooserParams): Boolean {
                if (!trusted) return false
                pictureAsk?.onReceiveValue(null)
                pictureAsk = answer
                if (params.acceptTypes.none { it.startsWith("image/") }) openFiles()      // a CSV to import
                else if (ContextCompat.checkSelfPermission(this@AppActivity, android.Manifest.permission.CAMERA) == android.content.pm.PackageManager.PERMISSION_GRANTED) openPictures(true)
                else cameraAllowed.launch(android.Manifest.permission.CAMERA)
                return true
            }
        }
        bridge = NativeBridge(this)
        web.addJavascriptInterface(bridge, "NativeBridge")
        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() { send("back", "{}") }
        })
        if (savedInstanceState != null && web.restoreState(savedInstanceState) != null) { }
        else if (!prefs.getBoolean("movedToLive", false)) web.loadUrl("$BUNDLED?moveToLive=1")   // once: hand sign-in over
        else web.loadUrl(LIVE + linkHash(intent))
        bridge.startup()
    }

    val prefs by lazy { getSharedPreferences("app", MODE_PRIVATE) }
    @Volatile var trusted = false
    fun trustedHost(h: String?) = h == LIVE_HOST || h == "appassets.androidplatform.net"
    /** The bundled page saved the old sign-in and settings (NativeBridge.moveOut): open the live site. */
    fun openLive() = runOnUiThread { prefs.edit().putBoolean("movedToLive", true).apply(); web.loadUrl(LIVE + linkHash(intent)) }

    companion object {
        private var pageGone = 0L
        const val LIVE_HOST = "schmidt-tcg.vercel.app"
        const val LIVE = "https://$LIVE_HOST/"
        const val BUNDLED = "https://appassets.androidplatform.net/assets/app/index.html"
    }

    /** A label QR (https://schmidt-tcg.vercel.app/#folder/<id>) opened with the app: go to that place. */
    private fun linkHash(i: Intent?): String { val f = i?.data?.fragment ?: return ""; return if (Regex("^[a-z]+(/[A-Za-z0-9%_-]+)?$").matches(f)) "#$f" else "" }
    override fun onNewIntent(intent: Intent) { super.onNewIntent(intent); setIntent(intent); val h = linkHash(intent); if (h.isNotEmpty()) web.evaluateJavascript("location.hash=${JSONObject.quote(h)}", null) }

    @Volatile var cssInsets = "{\"top\":24,\"bottom\":16,\"left\":0,\"right\":0}"
    fun pushInsets() { send("insets", cssInsets) }

    override fun onSaveInstanceState(outState: Bundle) { super.onSaveInstanceState(outState); web.saveState(outState) }

    /** Like [send], for what mustn't get lost: waits for a page that's still loading (Android may have thrown it out while the camera was on). */
    private fun deliver(event: String, json: String, tries: Int = 60) {
        web.evaluateJavascript("window.onNative ? (window.onNative(${JSONObject.quote(event)}, ${JSONObject.quote(json)}), 1) : 0") { r ->
            if (r == "0" && tries > 0) web.postDelayed({ if (!isDestroyed) deliver(event, json, tries - 1) }, 500)
        }
    }
    /** Calls window.onNative(event, data) in the page. */
    fun send(event: String, json: String) {
        runOnUiThread { web.evaluateJavascript("window.onNative && window.onNative(${JSONObject.quote(event)}, ${JSONObject.quote(json)})", null) }
    }
}
