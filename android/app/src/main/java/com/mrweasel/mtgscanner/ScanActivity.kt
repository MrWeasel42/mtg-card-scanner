package com.mrweasel.mtgscanner

import android.Manifest
import android.annotation.SuppressLint
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.graphics.Typeface
import android.media.AudioManager
import android.media.ToneGenerator
import android.os.Bundle
import android.view.Gravity
import android.view.ViewGroup.LayoutParams.MATCH_PARENT
import android.view.ViewGroup.LayoutParams.WRAP_CONTENT
import android.view.WindowManager
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.TextView
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.camera.core.Camera
import androidx.camera.core.CameraSelector
import androidx.camera.core.ImageAnalysis
import androidx.camera.core.ImageProxy
import androidx.camera.core.Preview
import androidx.camera.core.resolutionselector.ResolutionSelector
import androidx.camera.core.resolutionselector.ResolutionStrategy
import androidx.camera.lifecycle.ProcessCameraProvider
import androidx.camera.view.PreviewView
import androidx.core.content.ContextCompat
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import com.google.android.material.button.MaterialButton
import com.google.mlkit.vision.common.InputImage
import com.google.mlkit.vision.text.TextRecognition
import com.google.mlkit.vision.text.latin.TextRecognizerOptions
import org.json.JSONArray
import org.json.JSONObject
import java.util.concurrent.Executors

/**
 * The phone scanner: point the camera at a card, it reads the name and the collector line (on the phone, offline),
 * beeps, and you put the next card down. Done hands the list back to the app to check and file.
 * A card is taken when the same card is read twice in a row; the same card again only after it has left the frame
 * (so one card isn't counted twice, but a second copy is).
 */
class ScanActivity : AppCompatActivity() {
    companion object { const val RESULT = "cards" }

    private lateinit var preview: PreviewView
    private lateinit var last: TextView
    private lateinit var count: TextView
    private lateinit var hint: TextView
    private lateinit var foilBtn: MaterialButton
    private var camera: Camera? = null
    private val exec = Executors.newSingleThreadExecutor()
    private val ocr = TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS)
    private val matcher by lazy { CardMatcher.get(this) }
    private val beeper by lazy { ToneGenerator(AudioManager.STREAM_NOTIFICATION, 90) }

    private val found = mutableListOf<Pair<CardMatcher.Match, Boolean>>()     // card, foil
    @Volatile private var busy = false
    private var candidate: String? = null
    private var held: String? = null          // the card just taken: not taken again until it's gone
    private var goneFrames = 0
    private var foil = false
    private var total = 0.0

    private val askCamera = registerForActivityResult(ActivityResultContracts.RequestPermission()) { ok ->
        if (ok) startCamera() else { hint.text = "The camera permission is needed to scan."; }
    }

    @SuppressLint("SetTextI18n")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        val root = FrameLayout(this).apply { setBackgroundColor(Color.BLACK) }
        preview = PreviewView(this)
        root.addView(preview, FrameLayout.LayoutParams(MATCH_PARENT, MATCH_PARENT))
        root.addView(GuideView(this), FrameLayout.LayoutParams(MATCH_PARENT, MATCH_PARENT))

        val top = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL; setPadding(24, 24, 24, 24); setBackgroundColor(0x99000000.toInt()); gravity = Gravity.CENTER_VERTICAL }
        count = TextView(this).apply { setTextColor(Color.WHITE); textSize = 18f; typeface = Typeface.DEFAULT_BOLD; text = "0 cards" }
        top.addView(count, LinearLayout.LayoutParams(0, WRAP_CONTENT, 1f))
        foilBtn = MaterialButton(this).apply { text = "Foil: off"; setOnClickListener { foil = !foil; text = if (foil) "Foil: ON" else "Foil: off" } }
        top.addView(foilBtn)
        top.addView(MaterialButton(this).apply { text = "💡"; setOnClickListener { camera?.let { c -> c.cameraControl.enableTorch(c.cameraInfo.torchState.value != 1) } } })
        root.addView(top, FrameLayout.LayoutParams(MATCH_PARENT, WRAP_CONTENT, Gravity.TOP))

        val bottom = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; setPadding(28, 24, 28, 28); setBackgroundColor(0xCC0B1220.toInt()) }
        last = TextView(this).apply { setTextColor(Color.WHITE); textSize = 20f; typeface = Typeface.DEFAULT_BOLD; text = "Put a card in the frame" }
        hint = TextView(this).apply { setTextColor(0xFF8B98B3.toInt()); textSize = 13f; text = if (Catalog.get(this@ScanActivity).ready()) "Reading on the phone (offline)" else "No offline card data: needs signal (Settings → download)" }
        bottom.addView(last); bottom.addView(hint)
        val row = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL; setPadding(0, 18, 0, 0) }
        row.addView(MaterialButton(this).apply { text = "Undo"; setOnClickListener { undo() } }, LinearLayout.LayoutParams(0, WRAP_CONTENT, 1f))
        row.addView(MaterialButton(this).apply { text = "Done"; setOnClickListener { finishWithResult() } }, LinearLayout.LayoutParams(0, WRAP_CONTENT, 1.4f).apply { marginStart = 16 })
        bottom.addView(row)
        root.addView(bottom, FrameLayout.LayoutParams(MATCH_PARENT, WRAP_CONTENT, Gravity.BOTTOM))
        setContentView(root)
        ViewCompat.setOnApplyWindowInsetsListener(root) { v, insets ->
            val b = insets.getInsets(WindowInsetsCompat.Type.systemBars()); v.setPadding(b.left, b.top, b.right, b.bottom); insets
        }
        onBackPressedDispatcher.addCallback(this, object : androidx.activity.OnBackPressedCallback(true) { override fun handleOnBackPressed() = finishWithResult() })
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) startCamera()
        else askCamera.launch(Manifest.permission.CAMERA)
    }

    private fun startCamera() {
        val f = ProcessCameraProvider.getInstance(this)
        f.addListener({
            val provider = f.get()
            val pv = Preview.Builder().build().also { it.surfaceProvider = preview.surfaceProvider }
            val sel = ResolutionSelector.Builder().setResolutionStrategy(ResolutionStrategy(android.util.Size(1920, 1080), ResolutionStrategy.FALLBACK_RULE_CLOSEST_HIGHER_THEN_LOWER)).build()
            val an = ImageAnalysis.Builder().setResolutionSelector(sel).setBackpressureStrategy(ImageAnalysis.STRATEGY_KEEP_ONLY_LATEST).build()
            an.setAnalyzer(exec) { img -> analyze(img) }
            provider.unbindAll()
            camera = provider.bindToLifecycle(this, CameraSelector.DEFAULT_BACK_CAMERA, pv, an)
        }, ContextCompat.getMainExecutor(this))
    }

    @androidx.annotation.OptIn(androidx.camera.core.ExperimentalGetImage::class)
    private fun analyze(img: ImageProxy) {
        val media = img.image
        if (busy || media == null) { img.close(); return }
        busy = true
        val input = InputImage.fromMediaImage(media, img.imageInfo.rotationDegrees)
        ocr.process(input).addOnSuccessListener { text ->
            // lines top to bottom (in the upright image)
            val lines = text.textBlocks.flatMap { it.lines }.sortedBy { it.boundingBox?.top ?: 0 }.map { it.text }
            exec.execute {
                val m = try { matcher.match(lines) } catch (_: Exception) { null }
                runOnUiThread { onRead(m) }
                busy = false
            }
        }.addOnFailureListener { busy = false }.addOnCompleteListener { img.close() }
    }

    @SuppressLint("SetTextI18n")
    private fun onRead(m: CardMatcher.Match?) {
        val key = m?.let { "${it.name}|${it.id}" }
        if (held != null) {                          // waiting for the last card to leave
            if (m == null || m.name != held) { if (++goneFrames >= 2) { held = null; goneFrames = 0 } } else goneFrames = 0
            if (held != null) return
        }
        if (m == null) { candidate = null; return }
        if (candidate != key) { candidate = key; return }   // seen once: wait for a second read
        candidate = null; held = m.name; goneFrames = 0
        found.add(m to foil)
        total += m.price ?: 0.0
        beeper.startTone(ToneGenerator.TONE_PROP_BEEP, 120)
        last.text = "${m.name}  ${m.price?.let { "$%.2f".format(it) } ?: ""}"
        hint.text = "${m.set} #${m.number}${if (m.sure) "" else "  · check the printing afterwards"}${if (foil) "  · foil" else ""}"
        count.text = "${found.size} card${if (found.size == 1) "" else "s"} · $%.2f".format(total)
    }

    @SuppressLint("SetTextI18n")
    private fun undo() {
        val x = found.removeLastOrNull() ?: return
        total -= x.first.price ?: 0.0
        last.text = "Removed ${x.first.name}"; held = null
        count.text = "${found.size} cards · $%.2f".format(total)
    }

    private fun finishWithResult() {
        val arr = JSONArray()
        for ((m, f) in found) arr.put(JSONObject().put("id", m.id).put("sure", m.sure).put("foil", f))
        setResult(RESULT_OK, Intent().putExtra(RESULT, arr.toString()))
        finish()
    }

    override fun onDestroy() { super.onDestroy(); ocr.close(); exec.shutdown() }

    /** The card-shaped frame to aim at. */
    private class GuideView(ctx: android.content.Context) : android.view.View(ctx) {
        private val p = android.graphics.Paint().apply { color = 0xFF2EC4C6.toInt(); style = android.graphics.Paint.Style.STROKE; strokeWidth = 8f; isAntiAlias = true }
        override fun onDraw(c: android.graphics.Canvas) {
            val w = width * 0.78f; val h = w * 88f / 63f
            val l = (width - w) / 2; val t = (height - h) / 2.2f
            c.drawRoundRect(l, t, l + w, t + h, 36f, 36f, p)
        }
    }
}
