package com.focusloop.pomodoro

import android.Manifest
import android.annotation.SuppressLint
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.ServiceConnection
import android.content.pm.PackageManager
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.PowerManager
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager
import android.view.HapticFeedbackConstants
import android.view.WindowManager
import android.webkit.JavascriptInterface
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.webkit.WebViewAssetLoader
import org.json.JSONObject
import java.io.File
import java.io.FileInputStream
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

class MainActivity : AppCompatActivity() {

    companion object {
        private const val APP_URL = "https://appassets.androidplatform.net/app/index.html"
        private const val HEALTH_CHECK_TIMEOUT_MS = 5000L
    }

    private lateinit var webView: WebView
    private lateinit var storageManager: StorageManager
    private lateinit var otaManager: OtaUpdateManager
    private lateinit var flipSensorManager: FlipSensorManager

    private val mainHandler = Handler(Looper.getMainLooper())
    private var timerService: FocusTimerService? = null
    private var serviceBound = false
    private var flipToFocusArmed = false
    private var pendingExportJson: String = ""
    private var isLaunchingDocumentPicker = false

    private val serviceStateListener: (JSONObject) -> Unit = { state ->
        pushToJs("window.__onNativeTimerState && window.__onNativeTimerState(${state});")
    }

    private val healthCheckWatchdog = Runnable {
        if (otaManager.isPendingHealthCheck()) {
            val rolledBackTo = otaManager.rollbackToPreviousVerified()
            webView.clearCache(true)
            webView.loadUrl(APP_URL)
            mainHandler.postDelayed({
                val msg = JSONObject().put("rolledBackToCode", rolledBackTo).toString()
                pushToJs("window.__onNativeOtaRollback && window.__onNativeOtaRollback($msg);")
            }, 900L)
        }
    }

    private val serviceConnection = object : ServiceConnection {
        override fun onServiceConnected(name: ComponentName?, service: IBinder?) {
            val binder = service as? FocusTimerService.LocalBinder ?: return
            timerService = binder.getService()
            serviceBound = true
            timerService?.addListener(serviceStateListener)
        }

        override fun onServiceDisconnected(name: ComponentName?) {
            timerService?.removeListener(serviceStateListener)
            timerService = null
            serviceBound = false
        }
    }

    private val notifPermissionLauncher = registerForActivityResult(
        ActivityResultContracts.RequestPermission()
    ) { _ -> }

    private val exportBackupLauncher = registerForActivityResult(
        ActivityResultContracts.CreateDocument("application/json")
    ) { uri: Uri? ->
        isLaunchingDocumentPicker = false
        if (uri != null && pendingExportJson.isNotBlank()) {
            val ok = try {
                contentResolver.openOutputStream(uri)?.use { out ->
                    out.write(pendingExportJson.toByteArray(Charsets.UTF_8))
                }
                true
            } catch (_: Exception) {
                false
            }
            val payload = JSONObject().put("success", ok).toString()
            pushToJs("window.__onNativeBackupExported && window.__onNativeBackupExported($payload);")
        }
    }

    private val importBackupLauncher = registerForActivityResult(
        ActivityResultContracts.OpenDocument()
    ) { uri: Uri? ->
        isLaunchingDocumentPicker = false
        if (uri != null) {
            try {
                val content = contentResolver.openInputStream(uri)?.bufferedReader(Charsets.UTF_8)?.use {
                    it.readText()
                } ?: ""
                if (content.isNotBlank()) {
                    // Validate valid JSON before saving
                    JSONObject(content)
                    storageManager.saveJson(content)
                    val resp = JSONObject().put("success", true).toString()
                    pushToJs("window.__onNativeBackupImported && window.__onNativeBackupImported($resp);")
                }
            } catch (e: Exception) {
                val resp = JSONObject()
                    .put("success", false)
                    .put("error", e.message ?: "유효하지 않은 백업 파일")
                    .toString()
                pushToJs("window.__onNativeBackupImported && window.__onNativeBackupImported($resp);")
            }
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        storageManager = StorageManager(applicationContext)
        otaManager = OtaUpdateManager(applicationContext)

        flipSensorManager = FlipSensorManager(
            context = applicationContext,
            onFaceDownConfirmed = {
                performHaptic("medium")
                val evt = JSONObject().put("type", "FACE_DOWN").toString()
                pushToJs("window.__onNativeFlipEvent && window.__onNativeFlipEvent($evt);")
            },
            onPickedUpConfirmed = {
                performHaptic("warning")
                val evt = JSONObject().put("type", "PICKED_UP").toString()
                pushToJs("window.__onNativeFlipEvent && window.__onNativeFlipEvent($evt);")
            }
        )

        // Start & bind foreground-capable timer service
        val svcIntent = Intent(this, FocusTimerService::class.java)
        startService(svcIntent)
        bindService(svcIntent, serviceConnection, Context.BIND_AUTO_CREATE)

        // Request Android 13+ notification permission seamlessly once
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            if (ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS)
                != PackageManager.PERMISSION_GRANTED
            ) {
                notifPermissionLauncher.launch(Manifest.permission.POST_NOTIFICATIONS)
            }
        }

        // Promote already-staged OTA bundle on fresh idle cold start
        otaManager.promoteStagedIfAvailable()

        webView = WebView(this).apply {
            setBackgroundColor(Color.BLACK)
            isVerticalScrollBarEnabled = false
            isHorizontalScrollBarEnabled = false
            overScrollMode = WebView.OVER_SCROLL_NEVER
        }
        setContentView(webView)

        val assetLoader = WebViewAssetLoader.Builder()
            .setDomain("appassets.androidplatform.net")
            .addPathHandler("/app/", OtaAwarePathHandler())
            .build()

        webView.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            databaseEnabled = true
            mediaPlaybackRequiresUserGesture = false
            cacheMode = WebSettings.LOAD_NO_CACHE
            textZoom = 100 // Protect 360dp responsive layout against OS extreme font scaling overflow
            allowFileAccess = false
            allowContentAccess = false
        }

        webView.addJavascriptInterface(FocusJsBridge(), "FocusNative")

        webView.webViewClient = object : WebViewClient() {
            override fun shouldInterceptRequest(
                view: WebView?,
                request: WebResourceRequest
            ): WebResourceResponse? {
                return assetLoader.shouldInterceptRequest(request.url)
            }

            override fun shouldOverrideUrlLoading(
                view: WebView?,
                request: WebResourceRequest?
            ): Boolean = false
        }

        webView.webChromeClient = WebChromeClient()

        // Accurate Android IME (soft keyboard) visibility & height callback for 2-Step Blurting Modal
        ViewCompat.setOnApplyWindowInsetsListener(webView) { v, insets ->
            val imeVisible = insets.isVisible(WindowInsetsCompat.Type.ime())
            val imeBottomPx = insets.getInsets(WindowInsetsCompat.Type.ime()).bottom
            val sysBars = insets.getInsets(WindowInsetsCompat.Type.systemBars())
            val density = resources.displayMetrics.density.coerceAtLeast(1f)
            val imeDp = (imeBottomPx / density).toInt()
            v.setPadding(sysBars.left, sysBars.top, sysBars.right, if (imeVisible) imeBottomPx else sysBars.bottom)
            pushToJs("window.__onNativeImeChanged && window.__onNativeImeChanged($imeVisible, $imeDp);")
            WindowInsetsCompat.CONSUMED
        }

        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                pushToJs("window.__onNativeBackPressed && window.__onNativeBackPressed();")
            }
        })

        loadAppWithWatchdog()

        // Background silent OTA check after boot (never interrupts active focus)
        mainHandler.postDelayed({
            triggerBackgroundOtaCheck()
        }, 2200L)
    }

    override fun onStop() {
        super.onStop()
        // Detect app-switch distraction during active FOCUS (ignore screen-off lock!)
        if (!isLaunchingDocumentPicker) {
            val pm = getSystemService(Context.POWER_SERVICE) as PowerManager
            val screenStillInteractive = pm.isInteractive
            if (screenStillInteractive && !flipSensorManager.isFaceDown()) {
                timerService?.recordDistractionAndNotify()
            }
        }
    }

    override fun onResume() {
        super.onResume()
        timerService?.let { svc ->
            pushToJs("window.__onNativeTimerState && window.__onNativeTimerState(${svc.getStateJson()});")
        }
    }

    override fun onDestroy() {
        mainHandler.removeCallbacks(healthCheckWatchdog)
        flipSensorManager.setEnabled(false)
        if (serviceBound) {
            timerService?.removeListener(serviceStateListener)
            unbindService(serviceConnection)
            serviceBound = false
        }
        // If completely idle when closing app, stop background service cleanly to save battery
        if (timerService?.isActivelyStudyingOrReviewing() == false) {
            stopService(Intent(this, FocusTimerService::class.java))
        }
        super.onDestroy()
    }

    private fun loadAppWithWatchdog() {
        mainHandler.removeCallbacks(healthCheckWatchdog)
        if (otaManager.isPendingHealthCheck()) {
            mainHandler.postDelayed(healthCheckWatchdog, HEALTH_CHECK_TIMEOUT_MS)
        }
        webView.loadUrl(APP_URL)
    }

    private fun triggerBackgroundOtaCheck() {
        otaManager.checkForUpdatesAsync { result ->
            pushToJs("window.__onNativeOtaStatus && window.__onNativeOtaStatus($result);")
        }
    }

    private fun pushToJs(script: String) {
        mainHandler.post {
            try {
                webView.evaluateJavascript(script, null)
            } catch (_: Exception) {
            }
        }
    }

    private fun performHaptic(kind: String) {
        mainHandler.post {
            try {
                val vibrator: Vibrator? = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                    val vm = getSystemService(Context.VIBRATOR_MANAGER_SERVICE) as VibratorManager
                    vm.defaultVibrator
                } else {
                    @Suppress("DEPRECATION")
                    getSystemService(Context.VIBRATOR_SERVICE) as Vibrator
                }
                when (kind) {
                    "tick" -> webView.performHapticFeedback(HapticFeedbackConstants.CLOCK_TICK)
                    "medium" -> vibrator?.vibrate(VibrationEffect.createOneShot(35L, VibrationEffect.DEFAULT_AMPLITUDE))
                    "success" -> vibrator?.vibrate(VibrationEffect.createWaveform(longArrayOf(0, 30, 55, 50), -1))
                    "warning" -> vibrator?.vibrate(VibrationEffect.createWaveform(longArrayOf(0, 70, 60, 70), -1))
                    else -> webView.performHapticFeedback(HapticFeedbackConstants.KEYBOARD_TAP)
                }
            } catch (_: Exception) {
            }
        }
    }

    private inner class OtaAwarePathHandler : WebViewAssetLoader.PathHandler {
        override fun handle(path: String): WebResourceResponse? {
            val cleanPath = path.trimStart('/').ifEmpty { "index.html" }
            val mime = guessMimeType(cleanPath)
            val headers = mapOf(
                "Cache-Control" to "no-store, no-cache, must-revalidate",
                "Access-Control-Allow-Origin" to "https://appassets.androidplatform.net"
            )

            // 1. Serve from verified/active OTA bundle directory if present
            val activeDir = otaManager.getActiveBundleDir()
            if (activeDir != null) {
                try {
                    val candidate = File(activeDir, cleanPath)
                    val rootCanon = activeDir.canonicalPath
                    val candCanon = candidate.canonicalPath
                    if (candCanon.startsWith(rootCanon + File.separator) && candidate.isFile) {
                        return WebResourceResponse(mime, "UTF-8", 200, "OK", headers, FileInputStream(candidate))
                    }
                } catch (_: Exception) {
                }
            }

            // 2. Fallback to built-in APK assets/www/
            return try {
                val stream = assets.open("www/$cleanPath")
                WebResourceResponse(mime, "UTF-8", 200, "OK", headers, stream)
            } catch (_: Exception) {
                null
            }
        }

        private fun guessMimeType(path: String): String {
            val lower = path.lowercase(Locale.ROOT)
            return when {
                lower.endsWith(".html") -> "text/html"
                lower.endsWith(".css") -> "text/css"
                lower.endsWith(".js") || lower.endsWith(".mjs") -> "application/javascript"
                lower.endsWith(".json") -> "application/json"
                lower.endsWith(".svg") -> "image/svg+xml"
                lower.endsWith(".png") -> "image/png"
                lower.endsWith(".woff2") -> "font/woff2"
                else -> "application/octet-stream"
            }
        }
    }

    inner class FocusJsBridge {

        @JavascriptInterface
        fun onAppReady() {
            mainHandler.post {
                mainHandler.removeCallbacks(healthCheckWatchdog)
                otaManager.markAppReady()
            }
        }

        @JavascriptInterface
        fun loadStore(): String = storageManager.loadJson()

        @JavascriptInterface
        fun saveStore(json: String): Boolean = storageManager.saveJson(json)

        @JavascriptInterface
        fun getTimerState(): String = timerService?.getStateJson()?.toString() ?: "{}"

        @JavascriptInterface
        fun startFocus(configJson: String) {
            mainHandler.post {
                try {
                    val cfg = JSONObject(configJson)
                    timerService?.startFocusSession(cfg)
                } catch (_: Exception) {
                }
            }
        }

        @JavascriptInterface
        fun pauseTimer() {
            mainHandler.post { timerService?.pauseTimer() }
        }

        @JavascriptInterface
        fun resumeTimer() {
            mainHandler.post { timerService?.resumeTimer() }
        }

        @JavascriptInterface
        fun finishEarly(openBlurt: Boolean) {
            mainHandler.post { timerService?.finishFocusEarly(openBlurt) }
        }

        @JavascriptInterface
        fun startBreak(seconds: Int) {
            mainHandler.post { timerService?.startBreakSession(seconds) }
        }

        @JavascriptInterface
        fun resetTimer() {
            mainHandler.post { timerService?.resetToIdle() }
        }

        @JavascriptInterface
        fun setAmbientSound(preset: String, volume: Float) {
            mainHandler.post { timerService?.setAmbientSound(preset, volume) }
        }

        @JavascriptInterface
        fun updateParkingNotes(notesJson: String) {
            mainHandler.post { timerService?.updateParkingNotes(notesJson) }
        }

        @JavascriptInterface
        fun setFlipToFocusEnabled(enabled: Boolean) {
            mainHandler.post {
                flipToFocusArmed = enabled
                flipSensorManager.setEnabled(enabled)
            }
        }

        @JavascriptInterface
        fun isFlipSensorAvailable(): Boolean = flipSensorManager.isSensorAvailable()

        @JavascriptInterface
        fun haptic(kind: String) {
            performHaptic(kind)
        }

        @JavascriptInterface
        fun setImmersiveFocus(active: Boolean) {
            mainHandler.post {
                val controller = WindowCompat.getInsetsController(window, webView)
                if (active) {
                    window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
                    controller.systemBarsBehavior =
                        WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
                    controller.hide(WindowInsetsCompat.Type.systemBars())
                } else {
                    window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
                    controller.show(WindowInsetsCompat.Type.systemBars())
                }
            }
        }

        @JavascriptInterface
        fun setThemeChrome(bgHex: String, isLight: Boolean) {
            mainHandler.post {
                try {
                    val color = Color.parseColor(bgHex)
                    window.statusBarColor = color
                    window.navigationBarColor = color
                    webView.setBackgroundColor(color)
                    val controller = WindowCompat.getInsetsController(window, webView)
                    controller.isAppearanceLightStatusBars = isLight
                    controller.isAppearanceLightNavigationBars = isLight
                } catch (_: Exception) {
                }
            }
        }

        @JavascriptInterface
        fun getOtaStatus(): String = otaManager.getStatusJson()

        @JavascriptInterface
        fun checkOtaNow() {
            triggerBackgroundOtaCheck()
        }

        @JavascriptInterface
        fun applyStagedOta(): Boolean {
            // Golden rule: NEVER reload during active timer or blurt review!
            val busy = timerService?.isActivelyStudyingOrReviewing() == true
            if (busy) return false
            val promoted = otaManager.promoteStagedIfAvailable()
            if (promoted) {
                mainHandler.post {
                    webView.clearCache(true)
                    loadAppWithWatchdog()
                }
            }
            return promoted
        }

        @JavascriptInterface
        fun exportBackupJson(jsonContent: String) {
            mainHandler.post {
                pendingExportJson = jsonContent
                isLaunchingDocumentPicker = true
                val stamp = SimpleDateFormat("yyyyMMdd_HHmm", Locale.US).format(Date())
                exportBackupLauncher.launch("FocusLoop_Backup_$stamp.json")
            }
        }

        @JavascriptInterface
        fun importBackupJson() {
            mainHandler.post {
                isLaunchingDocumentPicker = true
                importBackupLauncher.launch(arrayOf("application/json", "text/*"))
            }
        }

        @JavascriptInterface
        fun minimizeApp() {
            mainHandler.post { moveTaskToBack(true) }
        }
    }
}
