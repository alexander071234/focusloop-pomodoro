package com.focusloop.pomodoro

import android.content.Context
import android.hardware.Sensor
import android.hardware.SensorEvent
import android.hardware.SensorEventListener
import android.hardware.SensorManager
import android.os.Handler
import android.os.Looper
import kotlin.math.abs

class FlipSensorManager(
    context: Context,
    private val onFaceDownConfirmed: () -> Unit,
    private val onPickedUpConfirmed: () -> Unit
) : SensorEventListener {

    private val sensorManager = context.getSystemService(Context.SENSOR_SERVICE) as SensorManager
    private val accelerometer: Sensor? = sensorManager.getDefaultSensor(Sensor.TYPE_ACCELEROMETER)
    private val proximitySensor: Sensor? = sensorManager.getDefaultSensor(Sensor.TYPE_PROXIMITY)
    private val handler = Handler(Looper.getMainLooper())

    private var enabled = false
    private var isCurrentlyFaceDown = false
    private var isProximityNear: Boolean? = null

    private var pendingFaceDown = false
    private var pendingPickUp = false

    private val confirmFaceDownRunnable = Runnable {
        pendingFaceDown = false
        if (enabled && !isCurrentlyFaceDown) {
            isCurrentlyFaceDown = true
            onFaceDownConfirmed()
        }
    }

    private val confirmPickUpRunnable = Runnable {
        pendingPickUp = false
        if (enabled && isCurrentlyFaceDown) {
            isCurrentlyFaceDown = false
            onPickedUpConfirmed()
        }
    }

    fun isSensorAvailable(): Boolean = accelerometer != null

    fun setEnabled(enable: Boolean) {
        if (enabled == enable) return
        enabled = enable
        handler.removeCallbacks(confirmFaceDownRunnable)
        handler.removeCallbacks(confirmPickUpRunnable)
        pendingFaceDown = false
        pendingPickUp = false
        isCurrentlyFaceDown = false

        if (enable && accelerometer != null) {
            sensorManager.registerListener(this, accelerometer, SensorManager.SENSOR_DELAY_NORMAL)
            proximitySensor?.let {
                sensorManager.registerListener(this, it, SensorManager.SENSOR_DELAY_NORMAL)
            }
        } else {
            sensorManager.unregisterListener(this)
        }
    }

    fun isFaceDown(): Boolean = isCurrentlyFaceDown

    override fun onSensorChanged(event: SensorEvent?) {
        if (!enabled || event == null) return

        if (event.sensor.type == Sensor.TYPE_PROXIMITY) {
            val maxRange = event.sensor.maximumRange.coerceAtMost(5f)
            isProximityNear = event.values[0] < maxRange
            return
        }

        if (event.sensor.type == Sensor.TYPE_ACCELEROMETER) {
            val x = event.values[0]
            val y = event.values[1]
            val z = event.values[2]

            // Flat face-down on desk: gravity points along -Z (~ -9.8 m/s^2)
            val flatFaceDown = z < -8.0f && abs(x) < 3.3f && abs(y) < 3.3f &&
                (isProximityNear != false)
            val liftedUp = z > -4.5f || abs(x) > 5.2f || abs(y) > 5.2f

            if (flatFaceDown && !isCurrentlyFaceDown) {
                if (pendingPickUp) {
                    handler.removeCallbacks(confirmPickUpRunnable)
                    pendingPickUp = false
                }
                if (!pendingFaceDown) {
                    pendingFaceDown = true
                    handler.postDelayed(confirmFaceDownRunnable, 1200L)
                }
            } else if (!flatFaceDown && pendingFaceDown) {
                handler.removeCallbacks(confirmFaceDownRunnable)
                pendingFaceDown = false
            }

            if (liftedUp && isCurrentlyFaceDown) {
                if (!pendingPickUp) {
                    pendingPickUp = true
                    handler.postDelayed(confirmPickUpRunnable, 1400L)
                }
            } else if (!liftedUp && pendingPickUp) {
                handler.removeCallbacks(confirmPickUpRunnable)
                pendingPickUp = false
            }
        }
    }

    override fun onAccuracyChanged(sensor: Sensor?, accuracy: Int) {}
}
