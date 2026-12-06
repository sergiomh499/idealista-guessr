package com.tasador.tv

import android.annotation.SuppressLint
import android.os.Bundle
import android.view.KeyEvent
import android.view.View
import android.view.WindowManager
import android.webkit.WebChromeClient
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.appcompat.app.AppCompatActivity
import kotlinx.coroutines.*

class MainActivity : AppCompatActivity() {
    private lateinit var webView: WebView
    private lateinit var embeddedServer: EmbeddedServer
    private val uiScope = CoroutineScope(SupervisorJob() + Dispatchers.Main)

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        // Mantener la TV siempre encendida y a pantalla completa
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        hideSystemUI()

        embeddedServer = EmbeddedServer(applicationContext, port = 3000)
        webView = WebView(this).apply {
            setBackgroundColor(0xFF1B1E23.toInt())
            isFocusable = true
            isFocusableInTouchMode = true
            settings.javaScriptEnabled = true
            settings.domStorageEnabled = true
            settings.mediaPlaybackRequiresUserGesture = false
            settings.mixedContentMode = WebSettings.MIXED_CONTENT_ALWAYS_ALLOW
            webViewClient = WebViewClient()
            webChromeClient = WebChromeClient()
        }
        setContentView(webView)

        uiScope.launch {
            withContext(Dispatchers.IO) { embeddedServer.start() }
            delay(400)
            // Abre directamente en modo TV y crea la sala automáticamente con el QR listo
            webView.loadUrl("http://127.0.0.1:3000/?autotv=1")
        }
    }

    private fun hideSystemUI() {
        @Suppress("DEPRECATION")
        window.decorView.systemUiVisibility = (
            View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                or View.SYSTEM_UI_FLAG_FULLSCREEN
                or View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                or View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                or View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
            )
    }

    override fun onKeyDown(keyCode: Int, event: KeyEvent?): Boolean {
        // Navegación cómoda con mando de Android TV (flechas pasan fotos en ronda)
        when (keyCode) {
            KeyEvent.KEYCODE_DPAD_LEFT -> {
                webView.evaluateJavascript("document.getElementById('btnTvPrevPhoto')?.click()", null)
                return true
            }
            KeyEvent.KEYCODE_DPAD_RIGHT -> {
                webView.evaluateJavascript("document.getElementById('btnTvNextPhoto')?.click()", null)
                return true
            }
            KeyEvent.KEYCODE_BACK -> {
                return true // Evita cerrar la sala por accidente
            }
        }
        return super.onKeyDown(keyCode, event)
    }

    override fun onDestroy() {
        super.onDestroy()
        uiScope.cancel()
        embeddedServer.stop()
    }
}
