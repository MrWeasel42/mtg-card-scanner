package com.mrweasel.mtgscanner

import android.content.Context
import com.google.mlkit.genai.common.DownloadStatus
import com.google.mlkit.genai.common.FeatureStatus
import com.google.mlkit.genai.prompt.Generation

/**
 * Rules answers written by Gemini Nano, the AI model built into the phone (Pixel 8 Pro and newer, recent Galaxy S).
 * Free, offline, no API key. The app first finds the matching Comprehensive Rules sections, then asks the model to
 * answer only from those (so it cites real rule numbers). Phones without Gemini Nano just get the rule search.
 */
class Ai(@Suppress("unused") private val ctx: Context) {
    private val model by lazy { Generation.getClient() }
    @Volatile var status = "checking"

    suspend fun prepare() {
        status = try {
            when (model.checkStatus()) {
                FeatureStatus.AVAILABLE -> "available"
                FeatureStatus.DOWNLOADING -> "downloading the on-phone AI model"
                FeatureStatus.DOWNLOADABLE -> {
                    status = "downloading the on-phone AI model"
                    model.download().collect { s ->
                        status = when (s) {
                            is DownloadStatus.DownloadCompleted -> "available"
                            is DownloadStatus.DownloadFailed -> "AI model download failed"
                            else -> "downloading the on-phone AI model"
                        }
                    }
                    status
                }
                else -> "unavailable"
            }
        } catch (e: Throwable) { "unavailable" }
    }

    suspend fun ask(prompt: String): String {
        if (status != "available") prepare()
        if (status != "available") throw Exception(status)
        val r = model.generateContent(prompt)
        return r.candidates.firstOrNull()?.text?.trim().orEmpty().ifEmpty { "(no answer)" }
    }
}
