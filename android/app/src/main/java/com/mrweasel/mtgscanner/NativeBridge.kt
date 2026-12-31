package com.mrweasel.mtgscanner

import android.content.Context
import android.content.Intent
import android.database.sqlite.SQLiteDatabase
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.webkit.JavascriptInterface
import androidx.core.content.FileProvider
import androidx.lifecycle.lifecycleScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

/** What the page can call as window.NativeBridge.*. Everything returns strings (JSON where it's structured). */
class NativeBridge(private val app: AppActivity) {
    private val prefs = app.getSharedPreferences("app", Context.MODE_PRIVATE)
    private val catalog = Catalog.get(app)
    private val ai by lazy { Ai(app) }
    @Volatile private var downloading = false
    @Volatile private var progress = ""
    @Volatile private var updating = false

    fun startup() {
        if (catalog.ready() && wifiOrAllowed() && System.currentTimeMillis() - prefs.getLong("catalogChecked", 0) > 3 * 86_400_000L) catalogDownload()
        app.lifecycleScope.launch(Dispatchers.IO) {
            File(app.cacheDir, "exports/SchmidtTCG-update.apk").let { if (System.currentTimeMillis() - it.lastModified() > 3_600_000L) it.delete() }       // installed by now
            ai.prepare()
        }
    }

    @JavascriptInterface fun version(): String = try { app.packageManager.getPackageInfo(app.packageName, 0).versionName ?: "" } catch (_: Exception) { "" }
    @JavascriptInterface fun insets(): String = app.cssInsets
    /** This app can open the camera and the photo picker for a page (graded cards). Older builds don't have this function. */
    @JavascriptInterface fun canPickPhotos(): String = "true"
    /** A phone notification (price alerts). Asks for the notification permission the first time on Android 13+. */
    @JavascriptInterface fun notify(title: String, body: String) {
        app.runOnUiThread {
            if (android.os.Build.VERSION.SDK_INT >= 33 && app.checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS) != android.content.pm.PackageManager.PERMISSION_GRANTED) {
                app.requestPermissions(arrayOf(android.Manifest.permission.POST_NOTIFICATIONS), 7); return@runOnUiThread
            }
            val nm = app.getSystemService(android.app.NotificationManager::class.java)
            if (android.os.Build.VERSION.SDK_INT >= 26) nm.createNotificationChannel(android.app.NotificationChannel("prices", "Price alerts", android.app.NotificationManager.IMPORTANCE_DEFAULT))
            val open = android.app.PendingIntent.getActivity(app, 0, Intent(app, AppActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP), android.app.PendingIntent.FLAG_IMMUTABLE)
            val n = androidx.core.app.NotificationCompat.Builder(app, "prices").setSmallIcon(R.mipmap.ic_launcher).setContentTitle(title).setContentText(body)
                .setStyle(androidx.core.app.NotificationCompat.BigTextStyle().bigText(body)).setContentIntent(open).setAutoCancel(true).build()
            try { nm.notify((System.currentTimeMillis() % 100000).toInt(), n) } catch (_: SecurityException) { }
        }
    }
    // ---------------------------------------------------------------------------------------------- live site + updates
    /** The build number of this APK (the GitHub run number), to compare with the newest release. */
    @JavascriptInterface fun versionCode(): String = try { androidx.core.content.pm.PackageInfoCompat.getLongVersionCode(app.packageManager.getPackageInfo(app.packageName, 0)).toString() } catch (_: Exception) { "0" }
    /** Bundled page, once: keep its localStorage (sign-in, settings, life profiles…) and open the live site. */
    @JavascriptInterface fun moveOut(json: String) { if (!app.trusted) return; prefs.edit().putString("moveData", json).apply(); app.openLive() }
    /** Live site, on start: the data handed over by moveOut (once), or "". */
    @JavascriptInterface fun moveIn(): String { if (!app.trusted) return ""; val s = prefs.getString("moveData", "") ?: ""; if (s.isNotEmpty()) prefs.edit().remove("moveData").apply(); return s }
    /** Download the newest APK and open Android's installer. Progress comes back as onNative("update", {...}). */
    @JavascriptInterface fun installUpdate(url: String) {
        if (!app.trusted || !url.startsWith("https://github.com/MrWeasel42/mtg-card-scanner/")) return
        if (android.os.Build.VERSION.SDK_INT >= 26 && !app.packageManager.canRequestPackageInstalls()) {
            app.send("update", JSONObject().put("state", "permission").toString())
            app.runOnUiThread { app.startActivity(Intent(android.provider.Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, android.net.Uri.parse("package:${app.packageName}"))) }
            return
        }
        if (updating) return
        updating = true
        app.lifecycleScope.launch(Dispatchers.IO) {
            try {
                val dir = File(app.cacheDir, "exports").apply { mkdirs() }
                val f = File(dir, "SchmidtTCG-update.apk")
                var c = URL(url).openConnection() as HttpURLConnection
                var hops = 0
                while (c.responseCode in 300..399 && hops++ < 5) { val next = c.getHeaderField("Location"); c.disconnect(); c = URL(next).openConnection() as HttpURLConnection }
                if (c.responseCode !in 200..299) throw Exception("HTTP ${c.responseCode}")
                val total = c.contentLengthLong; var got = 0L; var last = 0L
                c.inputStream.use { input -> f.outputStream().use { out ->
                    val buf = ByteArray(64 * 1024); while (true) { val n = input.read(buf); if (n < 0) break; out.write(buf, 0, n); got += n
                        if (got - last > 512 * 1024) { last = got; app.send("update", JSONObject().put("state", "downloading").put("got", got).put("total", total).toString()) } } } }
                c.disconnect()
                if (total > 0 && got != total) throw Exception("the download stopped halfway")
                val uri = FileProvider.getUriForFile(app, "${app.packageName}.files", f)
                app.send("update", JSONObject().put("state", "installing").toString())
                app.runOnUiThread { app.startActivity(Intent(Intent.ACTION_VIEW).setDataAndType(uri, "application/vnd.android.package-archive").addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)) }
            } catch (e: Exception) { app.send("update", JSONObject().put("state", "error").put("error", e.message ?: "download failed").toString()) }
            finally { updating = false }
        }
    }
    @JavascriptInterface fun exit() { app.runOnUiThread { app.finish() } }

    // ---------------------------------------------------------------------------------------------- catalog
    @JavascriptInterface fun catalogReady(): String = catalog.ready().toString()
    @JavascriptInterface fun catalogStatus(): String = JSONObject().apply {
        put("ready", catalog.ready()); put("downloading", downloading); put("progress", progress)
        put("wifiOnly", prefs.getBoolean("wifiOnly", true))
        if (catalog.ready()) {
            put("cards", catalog.count()); put("size", "${catalog.file.length() / 1_048_576} MB")
            put("updated", SimpleDateFormat("MMM d, yyyy", Locale.US).format(Date(catalog.file.lastModified())))
        }
    }.toString()
    @JavascriptInterface fun setWifiOnly(v: Boolean) { prefs.edit().putBoolean("wifiOnly", v).apply() }
    private fun wifiOrAllowed(): Boolean {
        if (!prefs.getBoolean("wifiOnly", true)) return true
        val cm = app.getSystemService(ConnectivityManager::class.java)
        val caps = cm.getNetworkCapabilities(cm.activeNetwork) ?: return false
        return caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) || caps.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET)
    }
    @JavascriptInterface fun catalogDownload() {
        if (downloading) return
        downloading = true
        app.lifecycleScope.launch(Dispatchers.IO) {
            val msg = try {
                catalog.download { p -> progress = p; app.send("catalog", JSONObject().put("progress", p).toString()) }
            } catch (e: Exception) { "Download failed: ${e.message}" }
            prefs.edit().putLong("catalogChecked", System.currentTimeMillis()).apply()
            downloading = false; progress = ""
            app.send("catalog", JSONObject().put("message", msg).toString())
        }
    }
    @JavascriptInterface fun sql(query: String, argsJson: String): String = if (!app.trusted) "[]" else try {
        val args = JSONArray(argsJson).let { a -> Array(a.length()) { i -> a.get(i).toString() } }
        catalog.query(query, args).toString()
    } catch (e: Exception) { "[]" }

    // ---------------------------------------------------------------------------------------------- rules
    private val rulesFile get() = File(app.filesDir, "rules.txt")
    @JavascriptInterface fun rulesStatus(): String = JSONObject().apply {
        put("ready", rulesFile.exists()); put("date", prefs.getString("rulesDate", ""))
    }.toString()
    @JavascriptInterface fun rulesText(): String = if (rulesFile.exists()) rulesFile.readText(Charsets.UTF_8).removePrefix("﻿") else ""
    @JavascriptInterface fun rulesDownload() {
        app.lifecycleScope.launch(Dispatchers.IO) {
            val msg = try {
                // 1) our copy (a weekly GitHub job keeps it current) from GitHub, then the website; 2) Wizards' rules page
                var text: String? = null; var date = ""
                for (base in listOf("https://raw.githubusercontent.com/MrWeasel42/mtg-card-scanner/main/app/rules/", "https://schmidt-tcg.vercel.app/rules/")) {
                    if (text != null) break
                    try {
                        val meta = JSONObject(fetch(base + "rules.json").toString(Charsets.UTF_8))
                        val t = fetch(base + "rules.txt").toString(Charsets.UTF_8)
                        if (t.contains("100.1")) { text = t; date = meta.optString("date") }
                    } catch (_: Exception) { }
                }
                if (text == null) {
                    // the file name has a space in it ("MagicCompRules 20261106.txt"); links may also be JSON-escaped or %20-encoded
                    val page = fetch("https://magic.wizards.com/en/rules").toString(Charsets.UTF_8)
                        .replace("\\/", "/").replace("\\u0020", " ").replace("&#32;", " ").replace("&#x20;", " ").replace("%20", " ")
                    val link = Regex("""https?://media\.wizards\.com/[^"'<>\\]*?MagicCompRules[^"'<>\\]*?\.txt""", RegexOption.IGNORE_CASE).findAll(page)
                        .map { it.value.trim() }.maxByOrNull { Regex("""(\d{8})""").find(it)?.value ?: "" }?.replace(" ", "%20")
                        ?: throw Exception("couldn't reach the rules (check your internet connection)")
                    val bytes = fetch(link)
                    text = try { Charsets.UTF_8.newDecoder().decode(java.nio.ByteBuffer.wrap(bytes)).toString() } catch (_: Exception) { String(bytes, Charsets.ISO_8859_1) }
                    date = Regex("""(\d{8})""").find(link)?.value?.let { "${it.substring(4, 6)}/${it.substring(6)}/${it.substring(0, 4)}" } ?: ""
                }
                text = text!!.removePrefix("\uFEFF").replace("\r\n", "\n").replace('\r', '\n')
                File(app.filesDir, "rules.tmp").apply { writeText(text, Charsets.UTF_8); renameTo(rulesFile) }
                prefs.edit().putString("rulesDate", date).apply()
                "Rules downloaded${if (date.isNotEmpty()) " (effective $date)" else ""}."
            } catch (e: Exception) { "Rules download failed: ${e.message}" }
            app.send("rules", JSONObject().put("message", msg).toString())
        }
    }

    // ---------------------------------------------------------------------------------------------- AI (Gemini Nano)
    @JavascriptInterface fun aiStatus(): String = ai.status
    @JavascriptInterface fun ask(prompt: String) {
        app.lifecycleScope.launch(Dispatchers.IO) {
            val out = JSONObject()
            try { out.put("text", ai.ask(prompt)) } catch (e: Exception) { out.put("error", "The on-phone AI couldn't answer: ${e.message}") }
            app.send("ask", out.toString())
        }
    }

    // ---------------------------------------------------------------------------------------------- scanner, files, PC link
    /** options: the scan page's settings as JSON (ScanOptions). Changes come back as onNative("scanSettings", {...}), then the cards as "scan". */
    @JavascriptInterface fun scanStart(options: String) {
        app.runOnUiThread { app.scanLauncher.launch(Intent(app, ScanActivity::class.java).putExtra(ScanActivity.OPTIONS, options)) }
    }
    @JavascriptInterface fun saveFile(name: String, text: String) {
        if (!app.trusted) return
        val dir = File(app.cacheDir, "exports").apply { mkdirs() }
        val f = File(dir, name.replace(Regex("""[\\/:*?"<>|]"""), "_")).apply { writeText(text) }
        val uri = FileProvider.getUriForFile(app, "${app.packageName}.files", f)
        val send = Intent(Intent.ACTION_SEND).apply {
            type = if (name.endsWith(".csv")) "text/csv" else "text/plain"
            putExtra(Intent.EXTRA_STREAM, uri); addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        }
        app.runOnUiThread { app.startActivity(Intent.createChooser(send, name)) }
    }
    /** Pages from before the one scan screen: scan with this phone, read and review on the PC. */
    @JavascriptInterface fun openPcLink() = scanStart("""{"to":"pc"}""")
    /** The camera screen can send to the PC (options "to"). */
    @JavascriptInterface fun scanToPc(): Boolean = true
    /** Is the PC there? Comes back as onNative("pc", {found, name, vpn}). */
    @JavascriptInterface fun pcCheck() {
        if (!app.trusted) return
        app.lifecycleScope.launch(Dispatchers.IO) {
            val link = PcLink(app); val pc = link.find()
            app.send("pc", JSONObject().put("found", pc != null).put("name", pc?.name ?: "").put("vpn", link.vpn()).toString())
        }
    }
    /** Where the PC is, from the account (views_game.js, pcLookUp): "10.0.0.5,10.0.0.6". The camera screen uses it too. */
    @JavascriptInterface fun setPcKnown(addresses: String) { if (app.trusted) PcLink(app).known = addresses }
    /** The PC's address when it was typed in; "" = found by itself. The camera screen uses the same one. */
    @JavascriptInterface fun pcAddress(): String = PcLink(app).typed
    @JavascriptInterface fun setPcAddress(host: String) { if (app.trusted) PcLink(app).typed = host }

    companion object {
        fun fetch(url: String): ByteArray {
            val c = URL(url).openConnection() as HttpURLConnection
            c.setRequestProperty("User-Agent", "SchmidtTCG/1.0 (Android)")
            c.connectTimeout = 15000; c.readTimeout = 60000
            try {
                if (c.responseCode !in 200..299) throw Exception("HTTP ${c.responseCode} from ${URL(url).host}")
                return c.inputStream.use { it.readBytes() }
            } finally { c.disconnect() }
        }
    }
}

/** The offline card catalog: the sorter's catalog.sqlite from the GitHub release, kept in the app's files. */
class Catalog private constructor(ctx: Context) {
    val file = File(ctx.filesDir, "catalog.sqlite")
    private val tmp = File(ctx.filesDir, "catalog.download")
    @Volatile private var db: SQLiteDatabase? = null

    fun ready() = file.exists() && file.length() > 1_000_000
    @Synchronized fun open(): SQLiteDatabase? {
        if (db == null && ready()) db = try { SQLiteDatabase.openDatabase(file.path, null, SQLiteDatabase.OPEN_READONLY) } catch (_: Exception) { null }
        return db
    }
    fun count(): Int = try { open()?.rawQuery("SELECT COUNT(*) FROM cards", null)?.use { it.moveToFirst(); it.getInt(0) } ?: 0 } catch (_: Exception) { 0 }

    fun query(sql: String, args: Array<String>): JSONArray {
        val out = JSONArray()
        val d = open() ?: return out
        d.rawQuery(sql, args).use { c ->
            val n = c.columnCount
            while (c.moveToNext()) {
                val o = JSONObject()
                for (i in 0 until n) {
                    when (c.getType(i)) {
                        android.database.Cursor.FIELD_TYPE_NULL -> o.put(c.getColumnName(i), JSONObject.NULL)
                        android.database.Cursor.FIELD_TYPE_INTEGER -> o.put(c.getColumnName(i), c.getLong(i))
                        android.database.Cursor.FIELD_TYPE_FLOAT -> o.put(c.getColumnName(i), c.getDouble(i))
                        else -> o.put(c.getColumnName(i), c.getString(i))
                    }
                }
                out.put(o)
            }
        }
        return out
    }

    /** Downloads the newest catalog next to the old one, then swaps it in (the old one keeps working meanwhile). */
    fun download(onProgress: (String) -> Unit): String {
        val url = "https://github.com/MrWeasel42/mtg-card-scanner/releases/download/catalog-latest/catalog.sqlite"
        val packed = open("$url.gz")                                     // a quarter of the size
        val conn = if (packed.responseCode == 404) { packed.disconnect(); open(url) } else packed
        if (conn.responseCode !in 200..299) throw Exception("HTTP ${conn.responseCode}")
        val total = conn.contentLengthLong; var got = 0L; var last = 0L
        val counted = object : java.io.FilterInputStream(conn.inputStream) {
            private fun count(n: Int): Int {
                if (n > 0) got += n
                if (got - last > 1_000_000) { last = got; onProgress(if (total > 0) "${got * 100 / total}%" else "${got / 1_048_576} MB") }
                return n
            }
            override fun read(): Int = super.read().also { if (it >= 0) count(1) }
            override fun read(b: ByteArray, off: Int, len: Int): Int = count(super.read(b, off, len))
        }
        (if (conn === packed) java.util.zip.GZIPInputStream(counted, 1 shl 16) else counted).use { input -> tmp.outputStream().use { input.copyTo(it, 1 shl 16) } }
        conn.disconnect()
        // check it opens before swapping it in
        SQLiteDatabase.openDatabase(tmp.path, null, SQLiteDatabase.OPEN_READONLY).use { it.rawQuery("SELECT COUNT(*) FROM cards", null).use { c -> c.moveToFirst() } }
        synchronized(this) { db?.close(); db = null; tmp.renameTo(file) }
        CardMatcher.reset()
        return "Card data updated: ${count()} printings."
    }

    private fun open(url: String): HttpURLConnection {
        var conn = URL(url).openConnection() as HttpURLConnection
        conn.instanceFollowRedirects = true
        conn.setRequestProperty("User-Agent", "SchmidtTCG/1.0 (Android)")
        conn.connectTimeout = 20000; conn.readTimeout = 60000
        var hops = 0
        while (conn.responseCode in 300..399 && hops++ < 5) {           // GitHub release downloads redirect to another host
            val next = conn.getHeaderField("Location"); conn.disconnect()
            conn = URL(next).openConnection() as HttpURLConnection
            conn.connectTimeout = 20000; conn.readTimeout = 60000
        }
        return conn
    }

    companion object {
        /** Tests: each has its own files. */
        internal fun reset() { inst = null }
        @Volatile private var inst: Catalog? = null
        fun get(ctx: Context) = inst ?: synchronized(this) { inst ?: Catalog(ctx.applicationContext).also { inst = it } }
    }
}
