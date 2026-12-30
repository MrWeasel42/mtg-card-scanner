package com.mrweasel.mtgscanner

import android.annotation.SuppressLint
import android.content.Context
import android.graphics.drawable.GradientDrawable
import android.view.Gravity
import android.view.ViewGroup.LayoutParams.WRAP_CONTENT
import android.widget.HorizontalScrollView
import android.widget.LinearLayout
import android.widget.PopupMenu
import android.widget.TextView
import org.json.JSONArray
import org.json.JSONObject

/**
 * The scan page's settings, which stay on the camera screen while scanning. The page sends its own (scanStart), changes
 * come back to it with the cards. A change counts for the cards scanned after it.
 */
class ScanOptions(json: String?) {
    private val j = try { JSONObject(json ?: "{}") } catch (_: Exception) { JSONObject() }     // older pages send a plain word
    var finish: String = j.optString("finish", "nonfoil")
    var condition: String = j.optString("condition", "Near Mint")
    var lang: String = j.optString("lang", "en")
    var preferFoil = j.optBoolean("preferFoil", false)
    var showValue = j.optBoolean("showValue", true)
    var ignoreLow = j.optBoolean("ignoreLow", false)

    val finishes = pairs("finishes", listOf("nonfoil" to "Normal", "foil" to "Foil", "etched" to "Etched"))
    val conditions = pairs("conditions", listOf("Near Mint" to "NM", "Lightly Played" to "LP", "Moderately Played" to "MP", "Heavily Played" to "HP", "Damaged" to "DMG"))
    val langs = pairs("langs", listOf("en" to "English"))

    private fun pairs(k: String, otherwise: List<Pair<String, String>>): List<Pair<String, String>> {
        val a: JSONArray = j.optJSONArray(k) ?: return otherwise
        return (0 until a.length()).map { a.getJSONArray(it) }.map { it.getString(0) to it.getString(1) }.ifEmpty { otherwise }
    }

    /** What finish a card scanned now gets: the one picked, foil if that's preferred and it exists, else one it comes in. */
    fun finishFor(m: CardMatcher.Match): String = when {
        finish != "nonfoil" && finish in m.finishes -> finish
        preferFoil && "foil" in m.finishes -> "foil"
        m.finishes.isEmpty() || "nonfoil" in m.finishes -> if (m.finishes.isEmpty()) finish else "nonfoil"
        else -> m.finishes[0]
    }

    fun json(): String = JSONObject().put("finish", finish).put("condition", condition).put("lang", lang)
        .put("preferFoil", preferFoil).put("showValue", showValue).put("ignoreLow", ignoreLow).toString()
}

/** The settings as a row of buttons that scrolls sideways. */
@SuppressLint("ViewConstructor", "SetTextI18n")
class OptionStrip(ctx: Context, private val o: ScanOptions, private val changed: () -> Unit) : HorizontalScrollView(ctx) {
    private val dp = resources.displayMetrics.density
    private val row = LinearLayout(ctx).apply { gravity = Gravity.CENTER_VERTICAL; setPadding((10 * dp).toInt(), (8 * dp).toInt(), (10 * dp).toInt(), (8 * dp).toInt()) }

    init {
        isHorizontalScrollBarEnabled = false
        setBackgroundColor(0xB30F1528.toInt())
        addView(row)
        choice("Finish of the cards you scan next", { o.finishes }, { o.finish }) { o.finish = it }
        choice("Condition of the cards you scan next", { o.conditions }, { o.condition }) { o.condition = it }
        choice("Language of the cards you scan next", { o.langs }, { o.lang }) { o.lang = it }
        toggle("Prefer foil", { o.preferFoil }) { o.preferFoil = it }
        toggle("Show total", { o.showValue }) { o.showValue = it }
        toggle("Ignore under $1", { o.ignoreLow }) { o.ignoreLow = it }
    }

    private fun chip(): TextView = TextView(context).apply {
        textSize = 14f; maxLines = 1; gravity = Gravity.CENTER; minHeight = (40 * dp).toInt(); setPadding((14 * dp).toInt(), 0, (14 * dp).toInt(), 0)
        row.addView(this, LinearLayout.LayoutParams(WRAP_CONTENT, WRAP_CONTENT).apply { marginEnd = (8 * dp).toInt() })
    }
    private fun paint(v: TextView, on: Boolean) {
        v.setTextColor(if (on) 0xFF0F1528.toInt() else 0xFFE8ECF5.toInt())
        v.background = GradientDrawable().apply { cornerRadius = 20 * dp; setColor(if (on) 0xFF2DD4BF.toInt() else 0xFF18213A.toInt()); setStroke(dp.toInt().coerceAtLeast(1), if (on) 0xFF2DD4BF.toInt() else 0xFF28344F.toInt()) }
    }
    private fun choice(what: String, all: () -> List<Pair<String, String>>, get: () -> String, set: (String) -> Unit) {
        val v = chip()
        fun draw() { v.text = "${all().firstOrNull { it.first == get() }?.second ?: get()}  ▾"; v.contentDescription = "$what: ${v.text}"; paint(v, get() != all()[0].first) }
        v.setOnClickListener {
            PopupMenu(context, v).apply {
                all().forEachIndexed { i, p -> menu.add(0, i, i, if (p.first == p.second || p.second.length > 3) p.second else "${p.second}  ${p.first}") }
                setOnMenuItemClickListener { m -> set(all()[m.itemId].first); draw(); changed(); true }
            }.show()
        }
        draw()
    }
    private fun toggle(what: String, get: () -> Boolean, set: (Boolean) -> Unit) {
        val v = chip()
        fun draw() { v.text = if (get()) "✓ $what" else what; v.contentDescription = "$what: ${if (get()) "on" else "off"}"; paint(v, get()) }
        v.setOnClickListener { set(!get()); draw(); changed() }
        draw()
    }
}
