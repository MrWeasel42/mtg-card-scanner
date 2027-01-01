package com.mrweasel.mtgscanner

import android.Manifest
import android.annotation.SuppressLint
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.Color
import android.graphics.Typeface
import android.media.AudioManager
import android.media.ToneGenerator
import android.os.Bundle
import android.view.Gravity
import android.view.ViewGroup.LayoutParams.MATCH_PARENT
import android.view.ViewGroup.LayoutParams.WRAP_CONTENT
import android.view.WindowManager
import android.widget.EditText
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.TextView
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AlertDialog
import androidx.appcompat.app.AppCompatActivity
import androidx.camera.core.Camera
import androidx.camera.core.CameraSelector
import androidx.camera.core.ImageAnalysis
import androidx.camera.core.ImageProxy
import androidx.camera.core.Preview
import androidx.camera.core.UseCaseGroup
import androidx.camera.core.resolutionselector.ResolutionSelector
import androidx.camera.core.resolutionselector.ResolutionStrategy
import androidx.camera.lifecycle.ProcessCameraProvider
import androidx.camera.view.PreviewView
import androidx.core.content.ContextCompat
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.lifecycle.lifecycleScope
import com.google.android.gms.tasks.Tasks
import com.google.android.material.button.MaterialButton
import com.google.mlkit.vision.common.InputImage
import com.google.mlkit.vision.text.TextRecognition
import com.google.mlkit.vision.text.latin.TextRecognizerOptions
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import org.json.JSONArray
import org.json.JSONObject
import java.util.concurrent.Executors

/**
 * The phone scanner: point the camera at a card, the outline finds its edges, it reads the name and the collector line
 * from the straightened card (on the phone, offline), beeps, and you put the next card down. Done hands the list back to
 * the app to check and file.
 * A card is taken when the same printing is read twice; if the small print can't be read, after a few tries, and it's
 * corrected if it becomes readable while the card is still there. The same card again counts only after it has left the
 * frame, and only when the person says so: a tap on the picture or "Another copy".
 * The scan page's settings stay on the screen (OptionStrip) and can be changed between cards.
 * "On my PC" (PcSender): the phone is only the camera. It takes a picture as soon as a card lies still, sends it, and the
 * Windows app does the reading while the next card is put down. PictureTaker tells a new card from the last one by its looks.
 */
class ScanActivity : AppCompatActivity(), PcSender.Listener {
    companion object { const val RESULT = "cards"; const val OPTIONS = "options"; private const val PC_HINT = "Put a card in view. The PC reads it." }

    private lateinit var preview: PreviewView
    private lateinit var last: TextView
    private lateinit var count: TextView
    private lateinit var hint: TextView
    private lateinit var moreBtn: MaterialButton
    private lateinit var options: ScanOptions
    private var camera: Camera? = null
    private lateinit var outline: OutlineView
    private val exec = Executors.newSingleThreadExecutor()          // finds the edges in every picture
    private val reader = Executors.newSingleThreadExecutor()        // reads the text, a few times a second
    private val tracker = CardTracker()
    private var flip = false                                        // the card lies upside down
    private val ocrReader = lazy { TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS) }
    private val matcher by lazy { CardMatcher.get(this) }
    /** Null when the phone has no sound to spare: then it scans without beeps. */
    private val beeper = lazy { try { ToneGenerator(AudioManager.STREAM_NOTIFICATION, 90) } catch (_: RuntimeException) { null } }
    private fun beep(tone: Int, ms: Int) { beeper.value?.startTone(tone, ms) }

    /** A camera picture and the card's corners in it (upright pixels, the card's own top first; null: no outline found). Its buffers are reused: only good during accept(). */
    class Shot(val frame: CameraFrame, val corners: Quad?)
    /** A card taken, with the settings of that moment. */
    class Taken(val card: CardMatcher.Match, val finish: String, val condition: String, val lang: String, val picked: Boolean, val look: PrintingLook? = null)
    private val found = mutableListOf<Taken>()
    private val sender by lazy { PcSender(this, lifecycleScope, this) }
    private val toPc get() = options.to == "pc"
    /** A picture for the PC, and whether the person asked for it as another copy. */
    private class Sent(val card: PictureTaker.Card?, val copy: Boolean, val number: Int, val again: Boolean = false)
    private val taker = PictureTaker()
    private val sent = mutableListOf<Sent>()
    private var pictures = 0
    @Volatile private var best: Shot? = null            // the sharpest picture of the card lying there now
    private var bestSharp = 0f
    @Volatile private var pcReady = false     // it's connected and not behind
    @Volatile private var whole = 0L          // no edges were found for another copy: until then a tap sends the whole picture
    @Volatile private var wholeNow = false
    private var closing = false
    private lateinit var strip: OptionStrip
    private val where = mutableMapOf<String, MaterialButton>()
    private var again: CardMatcher.Match? = null      // the same printing as the last one, seen again: waiting for a yes
    @Volatile private var busy = false
    private var candidate: String? = null     // a card's name, read [tries] times so far
    private var tries = 0
    private var sureId: String? = null        // the printing the last certain read said
    private var held: String? = null          // the card just taken: not taken again until it's gone
    private var heldAt: Quad? = null
    private var goneFrames = 0

    private val askCamera = registerForActivityResult(ActivityResultContracts.RequestPermission()) { ok ->
        if (ok) startCamera() else { hint.text = "The camera permission is needed to scan."; }
    }

    @SuppressLint("SetTextI18n")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        options = ScanOptions(intent.getStringExtra(OPTIONS))
        val root = FrameLayout(this).apply { setBackgroundColor(Color.BLACK) }
        preview = PreviewView(this)
        root.addView(preview, FrameLayout.LayoutParams(MATCH_PARENT, MATCH_PARENT))
        outline = OutlineView(this)
        root.addView(outline, FrameLayout.LayoutParams(MATCH_PARENT, MATCH_PARENT))
        outline.setOnClickListener { if (toPc || again != null || held != null) addAnother() }

        val top = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL; setPadding(24, 24, 24, 24); setBackgroundColor(0x99000000.toInt()); gravity = Gravity.CENTER_VERTICAL }
        count = TextView(this).apply { setTextColor(Color.WHITE); textSize = 18f; typeface = Typeface.DEFAULT_BOLD; text = "0 cards" }
        top.addView(count, LinearLayout.LayoutParams(0, WRAP_CONTENT, 1f))
        if (options.to.isNotEmpty()) for ((k, label) in listOf("phone" to "Phone", "pc" to "PC"))
            top.addView(MaterialButton(this).apply {
                text = label; contentDescription = if (k == "pc") "Read and review the cards on my PC" else "Read the cards on this phone"
                minWidth = 0; minimumWidth = 0; setPadding(30, 0, 30, 0); setOnClickListener { switchTo(k) }; where[k] = this
            }, LinearLayout.LayoutParams(WRAP_CONTENT, WRAP_CONTENT).apply { marginEnd = 12 })
        count.setOnClickListener { if (toPc) pcTapped() }
        top.addView(MaterialButton(this).apply { text = "💡"; contentDescription = "Light on or off"; setOnClickListener { camera?.let { c -> c.cameraControl.enableTorch(c.cameraInfo.torchState.value != 1) } } })
        root.addView(top, FrameLayout.LayoutParams(MATCH_PARENT, WRAP_CONTENT, Gravity.TOP))

        val bottom = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; setPadding(28, 24, 28, 28); setBackgroundColor(0xCC0B1220.toInt()); isClickable = true }
        last = TextView(this).apply { setTextColor(Color.WHITE); textSize = 20f; typeface = Typeface.DEFAULT_BOLD; text = "Point the camera at a card" }
        hint = TextView(this).apply { setTextColor(0xFF8B98B3.toInt()); textSize = 13f; text = if (Catalog.get(this@ScanActivity).ready()) "Reading on the phone (offline)" else "No offline card data: needs signal (Settings → download)" }
        bottom.addView(last); bottom.addView(hint)
        val row = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL; setPadding(0, 18, 0, 0) }
        row.addView(MaterialButton(this).apply { text = "Undo"; setOnClickListener { undo() } }, LinearLayout.LayoutParams(0, WRAP_CONTENT, 1f))
        moreBtn = MaterialButton(this).apply { text = "+ Another copy"; isEnabled = false; setOnClickListener { addAnother() } }
        row.addView(moreBtn, LinearLayout.LayoutParams(0, WRAP_CONTENT, 1.7f).apply { marginStart = 16 })
        row.addView(MaterialButton(this).apply { text = "Done"; setOnClickListener { finishWithResult() } }, LinearLayout.LayoutParams(0, WRAP_CONTENT, 1f).apply { marginStart = 16 })
        bottom.addView(row)
        val low = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        var finish = options.finish + options.preferFoil
        strip = OptionStrip(this, options) {
            showCount()
            // foil after non-foil is another copy, also with the same art
            if (toPc && options.finish + options.preferFoil != finish) taker.last?.let(taker::forget)
            finish = options.finish + options.preferFoil
        }
        low.addView(strip, LinearLayout.LayoutParams(MATCH_PARENT, WRAP_CONTENT))
        low.addView(bottom, LinearLayout.LayoutParams(MATCH_PARENT, WRAP_CONTENT))
        root.addView(low, FrameLayout.LayoutParams(MATCH_PARENT, WRAP_CONTENT, Gravity.BOTTOM))
        showCount()
        setContentView(root)
        showWhere()
        if (toPc) { hint.text = PC_HINT; sender.start() }
        ViewCompat.setOnApplyWindowInsetsListener(root) { v, insets ->
            val b = insets.getInsets(WindowInsetsCompat.Type.systemBars()); v.setPadding(b.left, b.top, b.right, b.bottom); insets
        }
        onBackPressedDispatcher.addCallback(this, object : androidx.activity.OnBackPressedCallback(true) { override fun handleOnBackPressed() = finishWithResult() })
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) startCamera()
        else askCamera.launch(Manifest.permission.CAMERA)
    }

    private fun startCamera() {
        val f = ProcessCameraProvider.getInstance(this)
        // once the picture is laid out, so the camera knows which part of it is on the screen
        f.addListener({ preview.post { if (!isDestroyed) bind(f.get()) } }, ContextCompat.getMainExecutor(this))
    }

    private fun bind(provider: ProcessCameraProvider) {
        val pv = Preview.Builder().build().also { it.surfaceProvider = preview.surfaceProvider }
        // Sharper than the screen needs: the small print is only about 1 mm tall. Not the full 12 megapixels, that's slow.
        val sel = ResolutionSelector.Builder()
            .setResolutionStrategy(ResolutionStrategy(android.util.Size(2560, 1920), ResolutionStrategy.FALLBACK_RULE_CLOSEST_HIGHER_THEN_LOWER))
            .setResolutionFilter { sizes, _ -> sizes.filter { it.width.toLong() * it.height <= 8_300_000L }.ifEmpty { sizes } }.build()
        val an = ImageAnalysis.Builder().setResolutionSelector(sel).setBackpressureStrategy(ImageAnalysis.STRATEGY_KEEP_ONLY_LATEST).build()
        an.setAnalyzer(exec) { img -> img.use { analyze(it) } }
        val group = UseCaseGroup.Builder().addUseCase(pv).addUseCase(an)
        preview.viewPort?.let { group.setViewPort(it) }             // the pictures' cropRect is then what's on the screen
        provider.unbindAll()
        camera = provider.bindToLifecycle(this, CameraSelector.DEFAULT_BACK_CAMERA, group.build())
    }

    /** Room for one picture, reused: a picture is several MB. */
    private class Buffers { var y = ByteArray(0); var u = ByteArray(0); var v = ByteArray(0) }
    private var spare = Buffers()
    private var reading = Buffers()         // the one the text reader may be using

    private fun frame(img: ImageProxy, b: Buffers): CameraFrame {
        fun copy(p: ImageProxy.PlaneProxy, rows: Int, old: ByteArray): ByteArray {
            val buf = p.buffer.duplicate().apply { rewind() }; val size = maxOf(p.rowStride * rows, buf.remaining())
            val to = if (old.size == size) old else ByteArray(size)
            buf.get(to, 0, buf.remaining()); return to
        }
        val (y, u, v) = img.planes
        b.y = copy(y, img.height, b.y); b.u = copy(u, (img.height + 1) / 2, b.u); b.v = copy(v, (img.height + 1) / 2, b.v)
        val r = img.cropRect
        return CameraFrame(b.y, y.rowStride, y.pixelStride, b.u, b.v, u.rowStride, u.pixelStride, r.left, r.top, r.width(), r.height(), img.imageInfo.rotationDegrees)
    }

    private fun analyze(img: ImageProxy) {
        val fr = frame(img, spare)
        val pic = fr.small(CardEdges.LONG)
        val found = CardEdges.find(pic, tracker.quad)?.quad
        val q = tracker.update(found)
        val place = q?.map { x, y -> (x + 0.5f) / pic.w to (y + 0.5f) / pic.h }
        runOnUiThread { outline.show(place) }
        if (toPc) { forPc(fr, found?.let(pic::full), android.os.SystemClock.elapsedRealtime()); return }
        if (busy) return
        val at = if (q == null) null else {
            // read from this picture's own edges, not the steadied outline; skip it if they disagree (one is wrong)
            val f = found?.let { if (it.farthest(q) > it.turned().farthest(q)) it.turned() else it } ?: return
            if (f.farthest(q) > 0.12f * q.width) return
            pic.full(f)
        }
        busy = true
        val b = spare; spare = reading; reading = b
        try { reader.execute { try { read(fr, at, place) } catch (_: Exception) { busy = false } } }
        catch (_: java.util.concurrent.RejectedExecutionException) { }      // closing
    }

    /** Reads the card inside the outline, laid flat, with its bottom left corner once more at double size underneath. No outline: the whole picture. */
    private fun read(fr: CameraFrame, at: Quad?, place: Quad?) {
        val lines: List<String>; val small: List<String>; var titles = 3
        if (at == null) {
            val w = 1080; val h = w * fr.height / fr.width; val x = fr.width - 1f; val y = fr.height - 1f
            lines = ocr(bitmap(fr.flatten(Quad(floatArrayOf(0f, x, x, 0f), floatArrayOf(0f, 0f, y, y)), w, h), w, h)).map { it.first }
            small = emptyList()
        } else {
            val q = if (flip) at.turned() else at
            val w = 756; val h = 1056; val sw = 940; val sh = 280
            val both = Bitmap.createBitmap(sw, h + sh, Bitmap.Config.ARGB_8888)
            both.setPixels(fr.flatten(q, w, h), 0, w, 0, 0, w, h)
            both.setPixels(fr.flatten(q, sw, sh, 0f, 0.875f, 0.62f, 1f), 0, sw, 0, h, sw, sh)
            val (a, b) = ocr(both).partition { it.second < h - 4 }
            titles = a.count { it.second < h * 0.17f }
            lines = a.map { it.first }; small = b.map { it.first }
        }
        val m = try { matcher.match(lines, small, titles) } catch (_: Exception) { null }
        if (m == null && at != null) flip = !flip          // maybe it's upside down: try the other way next time
        val look = if (m == null || at == null) null else PrintingLook.of(fr.flatten(if (flip) at.turned() else at, 288, 402), 288, 402)
        if (m != null && !m.sure) canLook = matcher.canLook()
        runOnUiThread { try { if (!isDestroyed) onRead(m, place, look) } finally { busy = false } }
    }

    private fun bitmap(px: IntArray, w: Int, h: Int) = Bitmap.createBitmap(px, w, h, Bitmap.Config.ARGB_8888)
    /** The text lines and where each starts, top to bottom. */
    private fun ocr(b: Bitmap): List<Pair<String, Int>> =
        Tasks.await(ocrReader.value.process(InputImage.fromBitmap(b, 0))).textBlocks.flatMap { it.lines }.map { it.text to (it.boundingBox?.top ?: 0) }.sortedBy { it.second }

    /** What the text reader made of the last picture. */
    internal fun onRead(m: CardMatcher.Match?, place: Quad?, look: PrintingLook? = null) {
        if (toPc) return
        if (held != null) {                          // waiting for the last card to leave
            val was = heldAt
            when {
                m != null && m.name == held -> {
                    goneFrames = 0; heldAt = place
                    val x = found.lastOrNull()
                    if (m.sure && again == null && x != null && x.card.name == m.name && !x.card.sure) {
                        if (sureId == m.id) { settle(x, m) } else sureId = m.id
                    }
                }
                // an outline that hasn't moved is still the same card, just not readable right now
                m == null && place != null && was != null && place.farthest(was) < 0.15f * place.width -> { }
                ++goneFrames >= 2 -> { held = null; goneFrames = 0; candidate = null; if (again != null) { again = null; show() } }
            }
            if (held != null) return
        }
        if (m == null) { candidate = null; return }
        if (candidate != m.name) { candidate = m.name; tries = 0; sureId = null }
        tries++
        val same = m.sure && sureId == m.id
        if (m.sure) sureId = m.id
        if (!same && tries < (if (look != null && canLook) 2 else 4)) return               // read it again, for the printing
        candidate = null; sureId = null; held = m.name; heldAt = place; goneFrames = 0
        // the card just scanned, back in the picture (or an unreadable number on the same card): don't count it again by itself
        val y = found.lastOrNull(); val x = y?.card
        if (x != null && x.name == m.name && (x.id == m.id && x.sure && m.sure || !otherArt(y.look, look) && (x.id == m.id || !m.sure || !x.sure))) {
            again = if (m.sure) m else x
            last.text = "${m.name} again?"; hint.text = "Already scanned  · tap for another copy"
            return
        }
        accept(m, look)
    }

    @Volatile private var canLook = false
    private val looker = Executors.newSingleThreadExecutor()        // compares a card with pictures of its printings
    private fun otherArt(a: PrintingLook?, b: PrintingLook?) = a != null && b != null && !a.sameArt(b)

    /** The printing of a card already taken is known now. */
    private fun settle(x: Taken, m: CardMatcher.Match) {
        val i = found.indexOfFirst { it === x }; if (i < 0) return
        found[i] = Taken(m, if (x.picked) x.finish else options.finishFor(m), x.condition, x.lang, x.picked, x.look)
        if (!toPc) { if (i == found.size - 1 && again == null) show() else showCount() }
    }

    /** The one place a card is taken. */
    private fun accept(m: CardMatcher.Match, look: PrintingLook? = null) {
        val finish = options.finishFor(m)
        val x = Taken(m, finish, options.condition, options.lang, options.finish != "nonfoil" && finish == options.finish, look); found.add(x)
        again = null
        beep(ToneGenerator.TONE_PROP_BEEP, 120)
        show()
        // the small print couldn't be read: see which printing it looks like, while the next card is scanned
        if (!m.sure && look != null) { looking++; looker.execute { val c = try { matcher.closer(m, look) } catch (_: Exception) { m }; runOnUiThread { looking--; if (c !== m) settle(x, c) } } }
    }

    /** One more of the last card, by the button or a tap on the picture. */
    private fun addAnother() {
        if (!toPc) {
            val x = found.lastOrNull(); val m = again?.takeIf { it.sure || it.name != x?.card?.name } ?: x?.card
            if (m != null) accept(m, x?.look?.takeIf { x.card.name == m.name })
            return
        }
        if (!sender.ready) { hint.text = "The PC isn't ready for another one yet."; return }
        val now = android.os.SystemClock.elapsedRealtime()
        if (now < whole) { wholeNow = true; whole = 0 } else taker.ask(now)          // each copy gets its own picture: its printing, finish and wear can differ
        hint.text = "Hold the next copy in view…"
    }

    // ---------------------------------------------------------------- on my PC

    /** Phone or PC, also in the middle of scanning. Cards the phone already has stay with the phone. */
    private fun switchTo(k: String) {
        if (closing || options.to == k) return
        if (toPc && sender.waiting > 0) { hint.text = "The PC is still busy with ${sender.waiting}. One moment…"; return }
        if (toPc) lifecycleScope.launch { sender.finish() }
        options.to = k; sent.clear(); taker.reset(); best = null; again = null; held = null; candidate = null
        last.text = "Point the camera at a card"
        hint.text = if (toPc) PC_HINT else "Reading on the phone"
        moreBtn.isEnabled = if (toPc) sent.isNotEmpty() else found.isNotEmpty()
        showWhere(); showCount()
        if (toPc) sender.start() else if (found.isNotEmpty()) show()
    }

    private fun showWhere() {
        strip.forPc(toPc)
        for ((k, b) in where) b.alpha = if (k == options.to) 1f else 0.45f
        count.textSize = if (toPc) 14f else 18f
    }

    /** One camera picture while the PC does the reading: is there a card that lies still, and not the one before it? Its buffers are reused. */
    internal fun forPc(fr: CameraFrame, at: Quad?, now: Long) {
        if (closing || !pcReady) return
        if (wholeNow) { wholeNow = false; val all = Shot(fr.copy(), null); runOnUiThread { take(all, null, true) }; return }
        val look = at?.let { CardLook.of(fr, it) }; val sharp = at?.let { CardLook.sharpness(fr, it) } ?: 0f
        val what = taker.see(at, look, sharp, now, at != null && Fingers.over(fr, at))
        when (what) {
            PictureTaker.Do.KEEP -> { best = Shot(fr.copy(), at); bestSharp = sharp }
            PictureTaker.Do.TAKE, PictureTaker.Do.TAKE_COPY -> {
                val shot = best?.takeIf { bestSharp > sharp } ?: Shot(fr.copy(), at)
                best = null; bestSharp = 0f; val card = taker.last
                runOnUiThread { take(shot, card, what == PictureTaker.Do.TAKE_COPY) }
            }
            PictureTaker.Do.SAME_AGAIN -> {
                // it may be another one that looks alike (Plains #313 and #315): the PC reads it, and keeps the picture if it doesn't add it
                val shot = if (sender.keepsRepeats) best?.takeIf { bestSharp > sharp } ?: Shot(fr.copy(), at) else null
                best = null; bestSharp = 0f
                runOnUiThread { if (toPc && !closing && !isDestroyed) sameAgain(shot) }
            }
            PictureTaker.Do.NO_EDGES -> { whole = now + 8000; runOnUiThread { hint.text = "No card edges in view. Tap again to send the whole picture." } }
            PictureTaker.Do.MOVING -> best = null
            PictureTaker.Do.FINGERS -> { best = null; runOnUiThread { hint.text = "Fingers off the card for a clean picture. Tap to take it anyway." } }
            PictureTaker.Do.NOTHING -> if (at == null) best = null
        }
    }

    /** A picture is taken: the card can go, the rest happens by itself. */
    @SuppressLint("SetTextI18n")
    private fun take(shot: Shot, card: PictureTaker.Card?, copy: Boolean) {
        if (!toPc || closing || isDestroyed) return
        val x = Sent(card, copy, ++pictures); sent.add(x)
        beep(ToneGenerator.TONE_PROP_BEEP, 120)
        last.text = "Picture ${x.number} taken"; hint.text = "Sending it to the PC…"
        moreBtn.isEnabled = true
        picture(shot, options.forPc(null), x)
    }

    /** The card from before is back, or another copy of it, which looks the same. Not counted without a tap, but never quietly. */
    @SuppressLint("SetTextI18n")
    private fun sameAgain(shot: Shot?) {
        beep(ToneGenerator.TONE_PROP_BEEP2, 250)
        last.text = "Same card again?"
        hint.text = if (shot == null) "Already sent. Tap for another copy." else "Not counted. Tap if it's another copy."
        if (shot != null) { val x = Sent(null, false, pictures, again = true); sent.add(x); picture(shot, options.forPc(null), x) }
    }

    @SuppressLint("SetTextI18n")
    override fun pcSent(about: Any?) {
        val x = about as? Sent ?: return
        if (x.again) return
        if (!toPc || x !== sent.lastOrNull()) return
        last.text = "✓ Picture ${x.number} sent"; hint.text = "Put the next card down."
    }

    /** The card laid flat in color with a bit of the table around it, as a JPEG, on its way to the PC. */
    private fun picture(shot: Shot, how: String, about: Sent) {
        val fr = shot.frame; val q = shot.corners
        sender.send(how, !about.copy, about) {
            val edge = if (q == null) 0f else 0.08f                 // the PC counts on this and on the shape (PhoneCorners in Recognizer.cs)
            val x = fr.width - 1f; val y = fr.height - 1f
            val on = q ?: Quad(floatArrayOf(0f, x, x, 0f), floatArrayOf(0f, 0f, y, y))
            val w = (on.width * (1 + 2 * edge)).toInt().coerceIn(16, 1700); val h = if (q == null) w * fr.height / fr.width else w * 88 / 63
            val b = bitmap(fr.flatten(on, w, h, -edge, -edge, 1 + edge, 1 + edge, color = true), w, h)
            java.io.ByteArrayOutputStream().also { b.compress(Bitmap.CompressFormat.JPEG, 92, it); b.recycle() }.toByteArray()
        }
    }

    override fun pcState(text: String, ready: Boolean) {
        val was = pcReady; pcReady = ready && toPc
        if (toPc && !closing && was != pcReady && sent.isNotEmpty()) {          // in the middle of a pile: a card laid down now isn't taken
            hint.text = if (pcReady) "Ready again. Lay the card down again if there was no beep." else "Wait: no pictures are taken right now."
            if (!pcReady) beep(ToneGenerator.TONE_PROP_NACK, 250)
        }
        if (toPc) { count.text = text; count.setTextColor(if (ready || sender.waiting > 0) Color.WHITE else 0xFFFBBF24.toInt()) }
    }

    /** The PC has read a picture, maybe a few cards ago: the big line stays with the newest one, unless the person has to do something. */
    @SuppressLint("SetTextI18n")
    override fun pcReply(r: PcLink.ScanReply, about: Any?) {
        val x = about as? Sent
        if (!toPc || x == null) return
        val newest = x === sent.lastOrNull()
        when {
            r.held -> {
                sent.remove(x); x.card?.let(taker::repeat)
                if (newest) { last.text = "${r.name} again?"; hint.text = "Not added again. Tap for another copy." } else hint.text = "${r.name} came twice in a row: only added once. Look on the PC."
                if (!x.again) beep(ToneGenerator.TONE_PROP_BEEP2, 250)
            }
            r.ok -> hint.text = (if (x.again) "Another one, added: " else "✓ ") + "${r.name}  ${listOfNotNull(r.setCode, r.number?.let { "#$it" }).joinToString(" ")}" + (r.price?.let { "  $%.2f".format(it) } ?: "") +
                (if (!r.pinned) "  · check the printing on the PC" else if (r.finishUnsure) "  · check the finish on the PC" else "")
            else -> {
                sent.remove(x); x.card?.let(taker::forget)          // not on the PC's list: showing it again is no repeat
                last.text = (if (r.noCard) "No card found in picture " else "The PC couldn't read picture ") + x.number
                hint.text = if (newest) "Take the card away and show it again." else "Scan that card again."
                beep(ToneGenerator.TONE_PROP_NACK, 250)
            }
        }
    }

    /** The PC line at the top: carry on after a pause or stop there, or type the PC's address. */
    private fun pcTapped() {
        if (sender.halted) return sender.resume()
        val box = EditText(this).apply { hint = "e.g. 192.168.1.20 (blank: find it by itself)"; setText(sender.host); isSingleLine = true }
        AlertDialog.Builder(this).setTitle("PC address").setMessage("The PC app shows it under Phone camera, and in Settings → Phone link.").setView(box)
            .setPositiveButton("Save") { _, _ -> sender.host = box.text.toString() }.setNegativeButton("Cancel", null).show()
    }

    /** Done: the last pictures go out first, then the PC moves on to its review. */
    private fun finishPc() {
        if (closing) return
        closing = true
        lifecycleScope.launch {
            var waited = 0
            while (sender.waiting > 0 && waited < 60_000) { hint.text = if (sender.unsent > 0) "Sending the last ${sender.unsent} to the PC…" else "The PC is reading the last ${sender.waiting}…"; delay(200); waited += if (sender.connected) 200 else 1200 }
            val left = sender.waiting
            if (left > 0) {
                closing = false
                AlertDialog.Builder(this@ScanActivity).setTitle("$left card${if (left == 1) "" else "s"} not on the PC's list yet").setMessage("The PC isn't answering. Leave and drop ${if (left == 1) "it" else "them"}?")
                    .setPositiveButton("Leave") { _, _ -> closing = true; lifecycleScope.launch { sender.finish(); handBack() } }.setNegativeButton("Keep trying", null).show()
                return@launch
            }
            sender.finish(); handBack()
        }
    }

    /** The last card taken, and the total. */
    @SuppressLint("SetTextI18n")
    private fun show() {
        moreBtn.isEnabled = found.isNotEmpty()
        found.lastOrNull()?.let { x ->
            val m = x.card; val copies = found.asReversed().takeWhile { it.card.id == m.id }.size
            last.text = "${m.name}${if (copies > 1) "  ×$copies" else ""}  ${m.price(x.finish)?.let { "$%.2f".format(it) } ?: ""}"
            hint.text = "${m.set} #${m.number}${if (m.sure) "" else "  · check the printing afterwards"}${if (x.finish == "nonfoil") "" else "  · ${x.finish}"}  · tap for another copy"
        }
        showCount()
    }

    @SuppressLint("SetTextI18n")
    private fun showCount() {
        if (toPc) return                                   // the PC line is there
        count.setTextColor(Color.WHITE)
        val total = found.sumOf { val p = it.card.price(it.finish) ?: 0.0; if (options.ignoreLow && p < 1) 0.0 else p }
        count.text = "${found.size} card${if (found.size == 1) "" else "s"}" + if (options.showValue) " · $%.2f".format(total) else ""
    }

    @SuppressLint("SetTextI18n")
    private fun undo() {
        if (toPc) {
            lifecycleScope.launch {
                val error = sender.undo()
                if (error != null) { hint.text = error; return@launch }
                val x = sent.removeLastOrNull()
                x?.card?.let(taker::forget)
                last.text = if (x == null) "Removed the last card" else "Removed picture ${x.number}"; hint.text = "Also from the list on the PC."
            }
            return
        }
        val x = found.removeLastOrNull() ?: return
        again = null; show()
        last.text = "Removed ${x.card.name}"; hint.text = ""
        held = x.card.name; goneFrames = 0                  // still under the camera: don't take it straight back
    }

    private var looking = 0
    private fun finishWithResult() {
        if (toPc) return finishPc()
        if (closing) return
        closing = true
        lifecycleScope.launch {         // the last printings are still being looked up
            var waited = 0; while (looking > 0 && waited < 6000) { hint.text = "Checking the last printings…"; delay(100); waited += 100 }
            handBack()
        }
    }

    private fun handBack() {
        val arr = JSONArray()
        for (x in found) arr.put(JSONObject().put("id", x.card.id).put("sure", x.card.sure).put("foil", x.finish == "foil")
            .put("finish", x.finish).put("finSure", x.picked).put("condition", x.condition).put("lang", x.lang))
        setResult(RESULT_OK, Intent().putExtra(RESULT, arr.toString()).putExtra(OPTIONS, options.json()))
        finish()
    }

    override fun onStart() { super.onStart(); sender.away = false }
    override fun onStop() { super.onStop(); sender.away = true }
    override fun onDestroy() { super.onDestroy(); exec.shutdown(); reader.shutdown(); looker.shutdownNow(); if (beeper.isInitialized()) beeper.value?.release(); if (ocrReader.isInitialized()) ocrReader.value.close() }
}
