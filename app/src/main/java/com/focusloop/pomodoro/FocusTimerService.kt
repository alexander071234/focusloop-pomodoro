package com.focusloop.pomodoro

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Binder
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.PowerManager
import android.os.SystemClock
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat
import org.json.JSONObject

class FocusTimerService : Service() {

    companion object {
        const val CHANNEL_ACTIVE = "focusloop_timer_active"
        const val CHANNEL_ALERTS = "focusloop_timer_alerts"
        const val NOTIF_ID_ACTIVE = 1001
        const val NOTIF_ID_ALERT = 1002

        const val ACTION_TOGGLE_PAUSE = "com.focusloop.pomodoro.TOGGLE_PAUSE"
        const val ACTION_RETURN_NUDGE = "com.focusloop.pomodoro.RETURN_NUDGE"
    }

    inner class LocalBinder : Binder() {
        fun getService(): FocusTimerService = this@FocusTimerService
    }

    private val binder = LocalBinder()
    private val handler = Handler(Looper.getMainLooper())
    private val soundEngine = AmbientSoundEngine()
    private var wakeLock: PowerManager.WakeLock? = null

    private val listeners = mutableSetOf<(JSONObject) -> Unit>()

    // State fields (Single Source of Truth)
    private var phase: String = "IDLE" // IDLE | FOCUS | BLURT_PENDING | BREAK
    private var timerMode: String = "POMODORO" // POMODORO | STOPWATCH
    private var studyMode: String = "EXAM" // EXAM (50/10) | SPRINT (25/5)
    private var totalSeconds: Int = 50 * 60
    private var breakDurationSeconds: Int = 10 * 60
    private var isPaused: Boolean = false

    private var subjectId: String = ""
    private var subjectName: String = "자유 집중"
    private var taskTitle: String = ""
    private var passStage: String = "1-2" // "1-2" | "3-5" | "6+"
    private var soundPreset: String = "none"
    private var soundVolume: Float = 0.45f

    private var sessionId: String = ""
    private var startedAtEpochMs: Long = 0L
    private var accumulatedElapsedMs: Long = 0L
    private var lastResumeRealtimeMs: Long = 0L
    private var completedFocusSeconds: Int = 0
    private var distractionCount: Int = 0
    private var parkingNotesJson: String = "[]"

    private val tickRunnable = object : Runnable {
        override fun run() {
            onTick()
            if ((phase == "FOCUS" || phase == "BREAK") && !isPaused) {
                handler.postDelayed(this, 500L)
            }
        }
    }

    override fun onCreate() {
        super.onCreate()
        createNotificationChannels()
    }

    override fun onBind(intent: Intent?): IBinder = binder

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        when (intent?.action) {
            ACTION_TOGGLE_PAUSE -> {
                if (phase == "FOCUS" || phase == "BREAK") {
                    if (isPaused) resumeTimer() else pauseTimer()
                }
            }
        }
        return START_STICKY
    }

    fun addListener(listener: (JSONObject) -> Unit) {
        listeners.add(listener)
        listener(getStateJson())
    }

    fun removeListener(listener: (JSONObject) -> Unit) {
        listeners.remove(listener)
    }

    fun isActivelyStudyingOrReviewing(): Boolean = phase != "IDLE"

    fun getPhase(): String = phase

    fun startFocusSession(config: JSONObject) {
        handler.removeCallbacks(tickRunnable)
        sessionId = config.optString("sessionId", "sess_${System.currentTimeMillis()}")
        timerMode = config.optString("timerMode", "POMODORO")
        studyMode = config.optString("studyMode", "EXAM")
        totalSeconds = config.optInt("durationSeconds", 50 * 60).coerceAtLeast(10)
        breakDurationSeconds = config.optInt("breakSeconds", 10 * 60).coerceAtLeast(10)
        subjectId = config.optString("subjectId", "")
        subjectName = config.optString("subjectName", "집중 학습")
        taskTitle = config.optString("taskTitle", "")
        passStage = config.optString("passStage", "1-2")
        soundPreset = config.optString("soundPreset", soundPreset)
        soundVolume = config.optDouble("soundVolume", soundVolume.toDouble()).toFloat()

        phase = "FOCUS"
        isPaused = false
        startedAtEpochMs = System.currentTimeMillis()
        accumulatedElapsedMs = 0L
        lastResumeRealtimeMs = SystemClock.elapsedRealtime()
        completedFocusSeconds = 0
        distractionCount = 0
        parkingNotesJson = "[]"

        acquireWakeLock()
        startForegroundCompat(buildOngoingNotification())
        soundEngine.setSound(soundPreset, soundVolume)
        handler.post(tickRunnable)
        broadcastState()
    }

    fun pauseTimer() {
        if ((phase != "FOCUS" && phase != "BREAK") || isPaused) return
        accumulatedElapsedMs += (SystemClock.elapsedRealtime() - lastResumeRealtimeMs).coerceAtLeast(0L)
        isPaused = true
        handler.removeCallbacks(tickRunnable)
        soundEngine.stop()
        releaseWakeLock()
        updateOngoingNotification()
        broadcastState()
    }

    fun resumeTimer() {
        if ((phase != "FOCUS" && phase != "BREAK") || !isPaused) return
        isPaused = false
        lastResumeRealtimeMs = SystemClock.elapsedRealtime()
        acquireWakeLock()
        if (phase == "FOCUS") {
            soundEngine.setSound(soundPreset, soundVolume)
        }
        updateOngoingNotification()
        handler.post(tickRunnable)
        broadcastState()
    }

    fun finishFocusEarly(openBlurtIfEligible: Boolean = true) {
        if (phase != "FOCUS") return
        val elapsedSec = computeCurrentElapsedSeconds()
        handler.removeCallbacks(tickRunnable)
        soundEngine.stop()
        releaseWakeLock()

        if (openBlurtIfEligible && elapsedSec >= 45) {
            completedFocusSeconds = elapsedSec
            phase = "BLURT_PENDING"
            isPaused = false
            stopForegroundCompat()
            broadcastState()
        } else {
            resetToIdle()
        }
    }

    fun startBreakSession(customBreakSec: Int = breakDurationSeconds) {
        handler.removeCallbacks(tickRunnable)
        soundEngine.stop()
        totalSeconds = customBreakSec.coerceAtLeast(10)
        phase = "BREAK"
        timerMode = "POMODORO"
        isPaused = false
        accumulatedElapsedMs = 0L
        lastResumeRealtimeMs = SystemClock.elapsedRealtime()
        acquireWakeLock()
        startForegroundCompat(buildOngoingNotification())
        handler.post(tickRunnable)
        broadcastState()
    }

    fun resetToIdle() {
        handler.removeCallbacks(tickRunnable)
        soundEngine.stop()
        releaseWakeLock()
        phase = "IDLE"
        isPaused = false
        accumulatedElapsedMs = 0L
        completedFocusSeconds = 0
        stopForegroundCompat()
        cancelAlertNotification()
        broadcastState()
    }

    fun setAmbientSound(preset: String, volume: Float) {
        soundPreset = preset
        soundVolume = volume.coerceIn(0.05f, 1.0f)
        if (phase == "FOCUS" && !isPaused) {
            soundEngine.setSound(soundPreset, soundVolume)
        } else if (preset == "none") {
            soundEngine.stop()
        }
        broadcastState()
    }

    fun updateParkingNotes(notesArrayJson: String) {
        parkingNotesJson = notesArrayJson
        broadcastState()
    }

    fun recordDistractionAndNotify() {
        if (phase != "FOCUS" || isPaused) return
        distractionCount += 1
        postReturnNudgeNotification()
        broadcastState()
    }

    private fun computeCurrentElapsedSeconds(): Int {
        val activeDelta = if (!isPaused && (phase == "FOCUS" || phase == "BREAK")) {
            (SystemClock.elapsedRealtime() - lastResumeRealtimeMs).coerceAtLeast(0L)
        } else {
            0L
        }
        return ((accumulatedElapsedMs + activeDelta) / 1000L).toInt()
    }

    private fun onTick() {
        val elapsedSec = computeCurrentElapsedSeconds()
        if (phase == "FOCUS") {
            if (timerMode == "POMODORO" && elapsedSec >= totalSeconds) {
                // Focus session naturally completed!
                handler.removeCallbacks(tickRunnable)
                soundEngine.stop()
                releaseWakeLock()
                completedFocusSeconds = totalSeconds
                phase = "BLURT_PENDING"
                isPaused = false
                stopForegroundCompat()
                soundEngine.playCompletionChime()
                vibrateAlert()
                postCompletionAlert(
                    title = "집중 완료 · 인출 골든타임!",
                    body = "[$subjectName] 책을 덮고 90초 블러팅으로 기억을 고정하세요."
                )
                broadcastState()
                return
            }
        } else if (phase == "BREAK") {
            val remaining = totalSeconds - elapsedSec
            if (remaining <= 0) {
                handler.removeCallbacks(tickRunnable)
                releaseWakeLock()
                phase = "IDLE"
                isPaused = false
                stopForegroundCompat()
                soundEngine.playCompletionChime()
                vibrateAlert()
                postCompletionAlert(
                    title = "휴식 종료 · 다음 루프 시작!",
                    body = "뇌가 회복되었습니다. 다음 인터리빙 세션을 이어가 볼까요?"
                )
                broadcastState()
                return
            }
        }
        updateOngoingNotification()
        broadcastState()
    }

    fun getStateJson(): JSONObject {
        val elapsed = when (phase) {
            "FOCUS", "BREAK" -> computeCurrentElapsedSeconds()
            "BLURT_PENDING" -> completedFocusSeconds
            else -> 0
        }
        val remaining = if (timerMode == "STOPWATCH" && phase == "FOCUS") {
            elapsed
        } else {
            (totalSeconds - elapsed).coerceAtLeast(0)
        }

        return JSONObject().apply {
            put("phase", phase)
            put("timerMode", timerMode)
            put("studyMode", studyMode)
            put("isPaused", isPaused)
            put("totalSeconds", totalSeconds)
            put("elapsedSeconds", elapsed)
            put("remainingSeconds", remaining)
            put("breakDurationSeconds", breakDurationSeconds)
            put("completedFocusSeconds", completedFocusSeconds)
            put("sessionId", sessionId)
            put("startedAtEpochMs", startedAtEpochMs)
            put("subjectId", subjectId)
            put("subjectName", subjectName)
            put("taskTitle", taskTitle)
            put("passStage", passStage)
            put("soundPreset", soundPreset)
            put("soundVolume", soundVolume.toDouble())
            put("distractionCount", distractionCount)
            put("parkingNotesJson", parkingNotesJson)
        }
    }

    private fun broadcastState() {
        val snapshot = getStateJson()
        handler.post {
            listeners.toList().forEach { it(snapshot) }
        }
    }

    private fun formatTime(sec: Int): String {
        val m = sec / 60
        val s = sec % 60
        return "%02d:%02d".format(m, s)
    }

    private fun buildOngoingNotification(): Notification {
        val elapsed = computeCurrentElapsedSeconds()
        val displaySec = if (timerMode == "STOPWATCH" && phase == "FOCUS") {
            elapsed
        } else {
            (totalSeconds - elapsed).coerceAtLeast(0)
        }
        val timeText = formatTime(displaySec)
        val title = when (phase) {
            "BREAK" -> "휴식 중 · $timeText 남음"
            else -> {
                val status = if (isPaused) "일시정지" else "집중 중"
                "$subjectName ($status) · $timeText"
            }
        }
        val subtitle = when (phase) {
            "BREAK" -> "눈과 뇌를 쉬게 해주세요"
            else -> if (taskTitle.isNotBlank()) taskTitle else "${passStage}회독 몰입 루프 진행 중"
        }

        val openIntent = Intent(this, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
        }
        val openPending = PendingIntent.getActivity(
            this, 0, openIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        val toggleIntent = Intent(this, FocusTimerService::class.java).apply {
            action = ACTION_TOGGLE_PAUSE
        }
        val togglePending = PendingIntent.getService(
            this, 1, toggleIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        val actionLabel = if (isPaused) "이어하기" else "일시정지"

        return NotificationCompat.Builder(this, CHANNEL_ACTIVE)
            .setSmallIcon(R.drawable.ic_timer_notif)
            .setContentTitle(title)
            .setContentText(subtitle)
            .setContentIntent(openPending)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setSilent(true)
            .setCategory(NotificationCompat.CATEGORY_PROGRESS)
            .addAction(0, actionLabel, togglePending)
            .build()
    }

    private fun updateOngoingNotification() {
        if (phase != "FOCUS" && phase != "BREAK") return
        val nm = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        nm.notify(NOTIF_ID_ACTIVE, buildOngoingNotification())
    }

    private fun postCompletionAlert(title: String, body: String) {
        val openIntent = Intent(this, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
        }
        val openPending = PendingIntent.getActivity(
            this, 2, openIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        val notif = NotificationCompat.Builder(this, CHANNEL_ALERTS)
            .setSmallIcon(R.drawable.ic_timer_notif)
            .setContentTitle(title)
            .setContentText(body)
            .setContentIntent(openPending)
            .setAutoCancel(true)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .build()
        val nm = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        nm.notify(NOTIF_ID_ALERT, notif)
    }

    private fun postReturnNudgeNotification() {
        val openIntent = Intent(this, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
        }
        val openPending = PendingIntent.getActivity(
            this, 3, openIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        val notif = NotificationCompat.Builder(this, CHANNEL_ALERTS)
            .setSmallIcon(R.drawable.ic_timer_notif)
            .setContentTitle("지금은 [$subjectName] 집중 시간입니다")
            .setContentText("탭하여 포커스루프로 바로 복귀하기 (이탈 ${distractionCount}회 감지)")
            .setContentIntent(openPending)
            .setAutoCancel(true)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .build()
        val nm = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        nm.notify(NOTIF_ID_ALERT, notif)
    }

    private fun cancelAlertNotification() {
        val nm = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        nm.cancel(NOTIF_ID_ALERT)
    }

    private fun startForegroundCompat(notification: Notification) {
        try {
            val type = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK
            } else {
                0
            }
            ServiceCompat.startForeground(this, NOTIF_ID_ACTIVE, notification, type)
        } catch (_: Exception) {
        }
    }

    private fun stopForegroundCompat() {
        try {
            ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE)
        } catch (_: Exception) {
        }
    }

    private fun vibrateAlert() {
        try {
            val vibrator: Vibrator? = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                val vm = getSystemService(Context.VIBRATOR_MANAGER_SERVICE) as VibratorManager
                vm.defaultVibrator
            } else {
                @Suppress("DEPRECATION")
                getSystemService(Context.VIBRATOR_SERVICE) as Vibrator
            }
            vibrator?.vibrate(
                VibrationEffect.createWaveform(longArrayOf(0, 180, 120, 240), -1)
            )
        } catch (_: Exception) {
        }
    }

    private fun acquireWakeLock() {
        try {
            if (wakeLock == null) {
                val pm = getSystemService(Context.POWER_SERVICE) as PowerManager
                wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "FocusLoop::TimerLock")
                wakeLock?.setReferenceCounted(false)
            }
            if (wakeLock?.isHeld != true) {
                wakeLock?.acquire(4 * 60 * 60 * 1000L) // max 4h safety cap
            }
        } catch (_: Exception) {
        }
    }

    private fun releaseWakeLock() {
        try {
            if (wakeLock?.isHeld == true) {
                wakeLock?.release()
            }
        } catch (_: Exception) {
        }
    }

    private fun createNotificationChannels() {
        val nm = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        val activeChannel = NotificationChannel(
            CHANNEL_ACTIVE,
            "진행 중인 집중 타이머",
            NotificationManager.IMPORTANCE_LOW
        ).apply {
            description = "포모도로 집중 및 휴식 실시간 카운트다운"
            setShowBadge(false)
        }
        val alertChannel = NotificationChannel(
            CHANNEL_ALERTS,
            "세션 완료 및 집중 복귀 알림",
            NotificationManager.IMPORTANCE_HIGH
        ).apply {
            description = "세션 종료 블러팅 알림 및 앱 이탈 복귀 가이드"
        }
        nm.createNotificationChannel(activeChannel)
        nm.createNotificationChannel(alertChannel)
    }

    override fun onDestroy() {
        handler.removeCallbacks(tickRunnable)
        soundEngine.stop()
        releaseWakeLock()
        super.onDestroy()
    }
}
