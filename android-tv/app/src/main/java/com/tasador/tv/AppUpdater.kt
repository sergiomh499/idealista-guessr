package com.tasador.tv

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.Settings
import androidx.core.content.FileProvider
import com.google.gson.JsonParser
import okhttp3.OkHttpClient
import okhttp3.Request
import java.io.File
import java.io.FileOutputStream
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicReference

class AppUpdater(private val context: Context) {
    private val client = OkHttpClient.Builder()
        .connectTimeout(10, TimeUnit.SECONDS)
        .readTimeout(60, TimeUnit.SECONDS)
        .followRedirects(true)
        .build()

    data class UpdateStatus(
        val supported: Boolean = true,
        val currentVersion: String,
        val latestVersion: String = currentVersion,
        val updateAvailable: Boolean = false,
        val downloadUrl: String? = null,
        val releaseNotes: String = "",
        val state: String = "idle", // idle | checking | downloading | installing | error
        val progress: Int = 0,
        val error: String? = null
    )

    private val currentVer: String by lazy {
        runCatching {
            @Suppress("DEPRECATION")
            context.packageManager.getPackageInfo(context.packageName, 0).versionName ?: "1.0.0"
        }.getOrDefault("1.0.0")
    }

    private val statusRef = AtomicReference(UpdateStatus(currentVersion = currentVer))

    fun getStatus(): UpdateStatus = statusRef.get()

    private fun parseSemVer(raw: String): List<Int> {
        return raw.trim().removePrefix("v").split(".")
            .map { it.replace(Regex("[^\\d]"), "").toIntOrNull() ?: 0 }
            .let { list -> list + List((3 - list.size).coerceAtLeast(0)) { 0 } }
    }

    private fun isNewer(latest: String, current: String): Boolean {
        val a = parseSemVer(latest)
        val b = parseSemVer(current)
        for (i in 0 until 3) {
            if (a[i] > b[i]) return true
            if (a[i] < b[i]) return false
        }
        return false
    }

    fun checkForUpdate(): UpdateStatus {
        val prev = statusRef.get()
        if (prev.state == "downloading") return prev
        statusRef.set(prev.copy(state = "checking", error = null))

        return try {
            val req = Request.Builder()
                .url("https://api.github.com/repos/sergiomh499/idealista-guessr/releases/latest")
                .header("User-Agent", "TasadorTV/$currentVer")
                .header("Accept", "application/vnd.github+json")
                .build()

            client.newCall(req).execute().use { res ->
                if (!res.isSuccessful) {
                    val next = prev.copy(state = "idle", error = "No se pudo comprobar (${res.code})")
                    statusRef.set(next)
                    return next
                }
                val body = res.body?.string() ?: ""
                val json = JsonParser.parseString(body).asJsonObject
                val tag = json.get("tag_name")?.asString?.removePrefix("v") ?: currentVer
                val notes = json.get("body")?.takeIf { !it.isJsonNull }?.asString?.take(400) ?: ""
                var apkUrl: String? = null
                json.getAsJsonArray("assets")?.forEach { el ->
                    val obj = el.asJsonObject
                    val name = obj.get("name")?.asString ?: ""
                    if (name.endsWith(".apk")) {
                        apkUrl = obj.get("browser_download_url")?.asString
                    }
                }
                val available = isNewer(tag, currentVer) && !apkUrl.isNullOrBlank()
                val next = UpdateStatus(
                    supported = true,
                    currentVersion = currentVer,
                    latestVersion = tag,
                    updateAvailable = available,
                    downloadUrl = apkUrl,
                    releaseNotes = notes,
                    state = "idle",
                    progress = 0,
                    error = null
                )
                statusRef.set(next)
                next
            }
        } catch (e: Exception) {
            val next = prev.copy(state = "idle", error = e.message)
            statusRef.set(next)
            next
        }
    }

    fun downloadAndInstall(): UpdateStatus {
        var st = statusRef.get()
        if (st.downloadUrl.isNullOrBlank()) {
            st = checkForUpdate()
        }
        val url = st.downloadUrl ?: run {
            val err = st.copy(state = "error", error = "No hay archivo APK disponible.")
            statusRef.set(err)
            return err
        }

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !context.packageManager.canRequestPackageInstalls()) {
            val permIntent = Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES).apply {
                data = Uri.parse("package:${context.packageName}")
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            runCatching { context.startActivity(permIntent) }
            val needPerm = st.copy(
                state = "error",
                error = "Activa 'Permitir desde esta fuente' para Tasador en la pantalla de ajustes y vuelve a pulsar Actualizar."
            )
            statusRef.set(needPerm)
            return needPerm
        }

        statusRef.set(st.copy(state = "downloading", progress = 1, error = null))

        return try {
            val updatesDir = File(context.cacheDir, "updates").apply { mkdirs() }
            val apkFile = File(updatesDir, "tasador-update.apk")

            val req = Request.Builder()
                .url(url)
                .header("User-Agent", "TasadorTV/$currentVer")
                .build()

            client.newCall(req).execute().use { res ->
                if (!res.isSuccessful) throw RuntimeException("HTTP ${res.code}")
                val body = res.body ?: throw RuntimeException("Respuesta vacía")
                val total = body.contentLength()
                var downloaded = 0L
                body.byteStream().use { input ->
                    FileOutputStream(apkFile).use { output ->
                        val buf = ByteArray(8192)
                        var read: Int
                        while (input.read(buf).also { read = it } != -1) {
                            output.write(buf, 0, read)
                            downloaded += read
                            if (total > 0) {
                                val pct = ((downloaded * 100) / total).toInt().coerceIn(1, 99)
                                statusRef.set(statusRef.get().copy(state = "downloading", progress = pct))
                            }
                        }
                    }
                }
            }

            val apkUri = FileProvider.getUriForFile(context, "${context.packageName}.fileprovider", apkFile)
            val installIntent = Intent(Intent.ACTION_VIEW).apply {
                setDataAndType(apkUri, "application/vnd.android.package-archive")
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_GRANT_READ_URI_PERMISSION)
            }
            context.startActivity(installIntent)

            val done = statusRef.get().copy(state = "installing", progress = 100, error = null)
            statusRef.set(done)
            done
        } catch (e: Exception) {
            val err = statusRef.get().copy(state = "error", error = "Error descargando actualización: ${e.message}")
            statusRef.set(err)
            err
        }
    }
}
