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
 * "On my PC" (PcSender): each card's picture goes to the Windows app, which reads it and lists it for review there. The
 * phone's own reading then only tells when a new card is there.
 */
class ScanActivity : AppCompatActivity(), PcSender.Listener {
    companion object { const val RESULT = "cards"; const val OPTIONS = "options"; private const val MORE_READS = 12 }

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
    @Volatile private var lay = false                               // which way the last card that could be read was lying
    private val ocrReader = lazy { TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS) }
    private val matcher by lazy { CardMatcher.get(this) }
    private val beeper by lazy { ToneGenerator(AudioManager.STREAM_NOTIFICATION, 90) }

    /** A camera picture and the card's corners in it (upright pixels, the card's own top first; null: no outline found). Its buffers are reused: only good during accept(). */
    class Shot(val frame: CameraFrame, val corners: Quad?)
    /** A card taken, with the settings of that moment. */
    class Taken(val card: CardMatcher.Match, val finish: String, val condition: String, val lang: String, val picked: Boolean)
    private val found = mutableListOf<Taken>()
    private val sender by lazy { PcSender(this, lifecycleScope, this) }
    private val toPc get() = options.to == "pc"
    /** Cards sent to the PC, as the phone read them (to know a repeat). */
    private val sent = mutableListOf<Taken>()
    private val taken get() = if (toPc) sent else found
    private var unread = 0                    // times in a row a card lying still couldn't be read
    private var unreadAt: Quad? = null
    private var more = 0                      // another copy was asked for: a new picture of it, within this many reads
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
        outline.setOnClickListener { if (again != null || held != null) addAnother() }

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
        strip = OptionStrip(this, options) { showCount() }
        low.addView(strip, LinearLayout.LayoutParams(MATCH_PARENT, WRAP_CONTENT))
        low.addView(bottom, LinearLayout.LayoutParams(MATCH_PARENT, WRAP_CONTENT))
        root.addView(low, FrameLayout.LayoutParams(MATCH_PARENT, WRAP_CONTENT, Gravity.BOTTOM))
        showCount()
        setContentView(root)
        showWhere()
        if (toPc) { hint.text = "The PC reads each card. Review them there."; sender.start() }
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
        val lines: List<String>; val small: List<String>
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
            lines = a.map { it.first }; small = b.map { it.first }
        }
        val m = try { matcher.match(lines, small) } catch (_: Exception) { null }
        if (m != null && at != null) lay = flip
        val upright = if (at != null && lay) at.turned() else at        // can't be read: most likely lying like the ones before it
        if (m == null && at != null) flip = !flip          // maybe it's upside down: try the other way next time
        runOnUiThread { try { if (!isDestroyed) onRead(m, place, Shot(fr, upright)) } finally { busy = false } }     // the picture's buffers are free again after this
    }

    private fun bitmap(px: IntArray, w: Int, h: Int) = Bitmap.createBitmap(px, w, h, Bitmap.Config.ARGB_8888)
    /** The text lines and where each starts, top to bottom. */
    private fun ocr(b: Bitmap): List<Pair<String, Int>> =
        Tasks.await(ocrReader.value.process(InputImage.fromBitmap(b, 0))).textBlocks.flatMap { it.lines }.map { it.text to (it.boundingBox?.top ?: 0) }.sortedBy { it.second }

    /** What the text reader made of the last picture. */
    internal fun onRead(m: CardMatcher.Match?, place: Quad?, shot: Shot) {
        if (toPc && (closing || !sender.ready)) { candidate = null; unread = 0; return }      // no PC, or it's behind: nothing is taken
        if (more > 0 && anotherCopy(m, place, shot)) return
        if (held != null) {                          // waiting for the last card to leave
            val was = heldAt
            when {
                m != null && m.name == held -> {
                    goneFrames = 0; heldAt = place
                    val x = found.lastOrNull()
                    if (!toPc && m.sure && again == null && x != null && x.card.name == m.name && !x.card.sure) {
                        if (sureId == m.id) { found[found.size - 1] = Taken(m, if (x.picked) x.finish else options.finishFor(m), x.condition, x.lang, x.picked); show() } else sureId = m.id
                    }
                }
                // an outline that hasn't moved is still the same card, just not readable right now
                m == null && place != null && was != null && place.farthest(was) < 0.15f * place.width -> { }
                ++goneFrames >= 2 -> { held = null; goneFrames = 0; candidate = null; if (again != null) { again = null; show() } }
            }
            if (held != null) return
        }
        if (m == null) { candidate = null; if (toPc) unreadable(place, shot); return }
        unread = 0
        if (candidate != m.name) { candidate = m.name; tries = 0; sureId = null }
        tries++
        val same = m.sure && sureId == m.id
        if (m.sure) sureId = m.id
        if (!same && tries < 4) return               // read it again, for the printing
        candidate = null; sureId = null; held = m.name; heldAt = place; goneFrames = 0
        // the card just scanned, back in the picture (or an unreadable number on the same card): don't count it again by itself
        val x = taken.lastOrNull()?.card
        if (x != null && x.name == m.name && (x.id == m.id || !m.sure || !x.sure)) {
            again = if (m.sure) m else x
            last.text = "${m.name} again?"; hint.text = "Already scanned  · tap for another copy"
            return
        }
        accept(m, shot)
    }

    /** The one place a card is taken. shot is null when it's another copy the person asked for (on the phone's own list: no picture needed). */
    private fun accept(m: CardMatcher.Match, shot: Shot?) {
        val finish = options.finishFor(m)
        if (toPc) {
            if (shot == null) return
            picture(shot, options.forPc(m))
            sent.add(Taken(m, finish, options.condition, options.lang, false))
            again = null; moreBtn.isEnabled = true
            beeper.startTone(ToneGenerator.TONE_PROP_BEEP, 120)
            last.text = m.name; hint.text = "Sending to the PC…"
            return
        }
        found.add(Taken(m, finish, options.condition, options.lang, options.finish != "nonfoil" && finish == options.finish))
        again = null
        beeper.startTone(ToneGenerator.TONE_PROP_BEEP, 120)
        show()
    }

    /** One more of the last card, by the button or a tap on the picture. */
    private fun addAnother() {
        if (toPc && !sender.ready) { hint.text = "The PC isn't ready for another one yet."; return }
        if (toPc) {                 // each copy gets its own picture: its printing, finish and wear can differ
            if (moreBtn.isEnabled) { more = MORE_READS; hint.text = "Hold the next copy in view…" }
            return
        }
        val m = again ?: taken.lastOrNull()?.card
        if (m != null) accept(m, null)
    }

    /** Another copy was asked for: takes a new picture as soon as a card is in view. False: it's a different card, scan it as usual. */
    private fun anotherCopy(m: CardMatcher.Match?, place: Quad?, shot: Shot): Boolean {
        val name = again?.name ?: sent.lastOrNull()?.card?.name
        if (m != null && name != null && m.name != name) { more = 0; again = null; held = null; return false }
        more--
        // a card that can't be read this time gets another try first, then goes as it is
        if (shot.corners == null || m == null && more > MORE_READS - 4) {
            if (more == 0) hint.text = "No card in view. Lay the next copy down, then tap again."
            return true
        }
        more = 0; unread = 0; candidate = null; again = null; goneFrames = 0
        held = m?.name ?: held ?: ""; heldAt = place
        val x = m ?: sent.lastOrNull()?.card
        picture(shot, options.forPc(x), hold = false)
        if (x != null) sent.add(Taken(x, options.finishFor(x), options.condition, options.lang, false))
        beeper.startTone(ToneGenerator.TONE_PROP_BEEP, 120)
        last.text = x?.name ?: "Another copy"; hint.text = "Sending a new picture to the PC…"
        return true
    }

    // ---------------------------------------------------------------- on my PC

    /** Phone or PC, also in the middle of scanning. Cards the phone already has stay with the phone. */
    private fun switchTo(k: String) {
        if (closing || options.to == k) return
        if (toPc && sender.waiting > 0) { hint.text = "Still sending ${sender.waiting}. One moment…"; return }
        if (toPc) lifecycleScope.launch { sender.finish() }
        options.to = k; sent.clear(); again = null; held = null; candidate = null; unread = 0; more = 0
        last.text = "Point the camera at a card"
        hint.text = if (toPc) "The PC reads each card. Review them there." else "Reading on the phone"
        moreBtn.isEnabled = taken.isNotEmpty()
        showWhere(); showCount()
        if (toPc) sender.start() else if (found.isNotEmpty()) show()
    }

    private fun showWhere() {
        strip.forPc(toPc)
        for ((k, b) in where) b.alpha = if (k == options.to) 1f else 0.45f
        count.textSize = if (toPc) 14f else 18f
    }

    /** A card that lies still but can't be read here (foreign, worn, glare): the PC reads better, so it gets the picture. */
    private fun unreadable(place: Quad?, shot: Shot) {
        val was = unreadAt; unreadAt = place
        if (place == null || shot.corners == null) { unread = 0; return }
        unread = if (was != null && place.farthest(was) < 0.05f * place.width) unread + 1 else 1
        if (unread < 6) return
        unread = 0; held = ""; heldAt = place; goneFrames = 0           // "" is no card's name: held until the outline is gone
        sent.clear(); again = null
        picture(shot, options.forPc(null)); moreBtn.isEnabled = true
        beeper.startTone(ToneGenerator.TONE_PROP_BEEP, 120)
        last.text = "Card sent"; hint.text = "The phone couldn't read it. Asking the PC…"
    }

    /** The card laid flat in color with a bit of the table around it, as a JPEG, on its way to the PC. */
    private fun picture(shot: Shot, how: String, hold: Boolean = true) {
        val fr = shot.frame.copy(); val q = shot.corners
        sender.send(how, hold) {
            val edge = if (q == null) 0f else 0.08f                 // the PC counts on this and on the shape (PhoneCorners in Recognizer.cs)
            val x = fr.width - 1f; val y = fr.height - 1f
            val on = q ?: Quad(floatArrayOf(0f, x, x, 0f), floatArrayOf(0f, 0f, y, y))
            val w = (on.width * (1 + 2 * edge)).toInt().coerceIn(16, 1700); val h = if (q == null) w * fr.height / fr.width else w * 88 / 63
            val b = bitmap(fr.flatten(on, w, h, -edge, -edge, 1 + edge, 1 + edge, color = true), w, h)
            java.io.ByteArrayOutputStream().also { b.compress(Bitmap.CompressFormat.JPEG, 92, it); b.recycle() }.toByteArray()
        }
    }

    override fun pcState(text: String, ready: Boolean) { if (toPc) { count.text = text; count.setTextColor(if (ready || sender.waiting > 0) Color.WHITE else 0xFFFBBF24.toInt()) } }

    @SuppressLint("SetTextI18n")
    override fun pcReply(r: PcLink.ScanReply) {
        if (!toPc) return
        val number = listOfNotNull(r.setCode, r.number?.let { "#$it" }).joinToString(" ")
        when {
            r.held -> { last.text = "${r.name} again?"; hint.text = "Already on the PC. Tap for another copy." }
            r.ok -> {
                last.text = "✓ ${r.name}  ${r.price?.let { "$%.2f".format(it) } ?: ""}"
                hint.text = number + (if (r.finish.isNullOrEmpty()) "" else "  · ${r.finish}") +
                    (if (!r.pinned) "  · check the printing on the PC" else if (r.finishUnsure) "  · check the finish on the PC" else "")
            }
            else -> {
                sent.clear()          // not on the PC's list: showing it again is no repeat
                last.text = if (r.noCard) "The PC found no card in that picture" else "The PC couldn't read that one"
                hint.text = "Take the card away and show it again."
                beeper.startTone(ToneGenerator.TONE_PROP_NACK, 250)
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
            while (sender.waiting > 0 && waited < 60_000) { hint.text = "Sending the last ${sender.waiting} to the PC…"; delay(200); waited += if (sender.connected) 200 else 1200 }
            val left = sender.waiting
            if (left > 0) {
                closing = false
                AlertDialog.Builder(this@ScanActivity).setTitle("$left card${if (left == 1) "" else "s"} not on the PC yet").setMessage("The PC isn't answering. Leave and drop ${if (left == 1) "it" else "them"}?")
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
                again = null; held = x?.card?.name ?: held; goneFrames = 0
                last.text = "Removed ${x?.card?.name ?: "the last card"}"; hint.text = "Also from the list on the PC."
            }
            return
        }
        val x = found.removeLastOrNull() ?: return
        again = null; show()
        last.text = "Removed ${x.card.name}"; hint.text = ""
        held = x.card.name; goneFrames = 0                  // still under the camera: don't take it straight back
    }

    private fun finishWithResult() { if (toPc) finishPc() else handBack() }

    private fun handBack() {
        val arr = JSONArray()
        for (x in found) arr.put(JSONObject().put("id", x.card.id).put("sure", x.card.sure).put("foil", x.finish == "foil")
            .put("finish", x.finish).put("finSure", x.picked).put("condition", x.condition).put("lang", x.lang))
        setResult(RESULT_OK, Intent().putExtra(RESULT, arr.toString()).putExtra(OPTIONS, options.json()))
        finish()
    }

    override fun onDestroy() { super.onDestroy(); exec.shutdown(); reader.shutdown(); if (ocrReader.isInitialized()) ocrReader.value.close() }
}
