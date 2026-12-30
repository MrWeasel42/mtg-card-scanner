package com.mrweasel.mtgscanner

import android.content.Context
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.Path
import android.view.View
import kotlin.math.hypot

/** Draws the outline that follows the card's edges. With no card in sight, a faint card shape shows where to aim. */
class OutlineView(ctx: Context) : View(ctx) {
    private val dp = resources.displayMetrics.density
    private val line = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = 0xFF2EC4C6.toInt(); style = Paint.Style.STROKE; strokeWidth = 4 * dp; strokeJoin = Paint.Join.ROUND }
    private val aim = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = 0x66FFFFFF; style = Paint.Style.STROKE; strokeWidth = 2 * dp }
    private val path = Path()
    private var target: Quad? = null        // in fractions of the view
    private var shown: Quad? = null         // in pixels, gliding to the target

    fun show(q: Quad?) { target = q; postInvalidateOnAnimation() }

    override fun onDraw(c: Canvas) {
        val t = target?.map { x, y -> x * width to y * height }
        if (t == null) {
            shown = null
            val w = width * 0.78f; val h = w * 88 / 63; val l = (width - w) / 2; val top = (height - h) / 2.2f
            c.drawRoundRect(l, top, l + w, top + h, 12 * dp, 12 * dp, aim)
            return
        }
        val s = shown
        // glide between camera pictures; jump when it's a different place altogether
        val q = if (s == null || s.farthest(t) > t.width * 0.5f) t else s.mix(t, 0.4f)
        shown = q
        path.rewind()
        val r = q.width * 0.06f
        for (i in 0..3) {
            val a = (i + 3) and 3; val b = (i + 1) and 3
            val la = r / hypot(q.x[a] - q.x[i], q.y[a] - q.y[i]); val lb = r / hypot(q.x[b] - q.x[i], q.y[b] - q.y[i])
            val x0 = q.x[i] + (q.x[a] - q.x[i]) * la; val y0 = q.y[i] + (q.y[a] - q.y[i]) * la
            if (i == 0) path.moveTo(x0, y0) else path.lineTo(x0, y0)
            path.quadTo(q.x[i], q.y[i], q.x[i] + (q.x[b] - q.x[i]) * lb, q.y[i] + (q.y[b] - q.y[i]) * lb)
        }
        path.close()
        c.drawPath(path, line)
        if (q.farthest(t) > 0.5f) postInvalidateOnAnimation()
    }
}
