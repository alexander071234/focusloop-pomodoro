package com.focusloop.pomodoro

import android.media.AudioAttributes
import android.media.AudioFormat
import android.media.AudioTrack
import kotlin.concurrent.thread
import kotlin.math.PI
import kotlin.math.exp
import kotlin.math.sin
import kotlin.random.Random

class AmbientSoundEngine {
    @Volatile
    private var currentPreset: String = "none"

    @Volatile
    private var running: Boolean = false

    @Volatile
    private var volume: Float = 0.45f

    private var workerThread: Thread? = null
    private var audioTrack: AudioTrack? = null

    @Synchronized
    fun setSound(preset: String, vol: Float = volume) {
        volume = vol.coerceIn(0.05f, 1.0f)
        val normalized = preset.lowercase().trim()
        if (normalized == "none" || normalized.isEmpty()) {
            stop()
            return
        }
        currentPreset = normalized
        if (!running) {
            startLoop()
        }
    }

    @Synchronized
    fun setVolume(vol: Float) {
        volume = vol.coerceIn(0.05f, 1.0f)
    }

    fun getCurrentPreset(): String = if (running) currentPreset else "none"

    @Synchronized
    fun stop() {
        running = false
        currentPreset = "none"
        try {
            audioTrack?.pause()
            audioTrack?.flush()
            audioTrack?.release()
        } catch (_: Exception) {
        }
        audioTrack = null
        workerThread = null
    }

    fun playCompletionChime() {
        thread(name = "FocusChimeThread", isDaemon = true) {
            try {
                val sampleRate = 22050
                val durationSec = 1.1
                val totalSamples = (sampleRate * durationSec).toInt()
                val buffer = ShortArray(totalSamples)
                // Gentle two-note warm bell (C5 -> G5)
                for (i in 0 until totalSamples) {
                    val t = i.toDouble() / sampleRate
                    val note1 = if (t < 0.55) sin(2.0 * PI * 523.25 * t) * exp(-4.2 * t) else 0.0
                    val note2 = if (t >= 0.22) {
                        val t2 = t - 0.22
                        sin(2.0 * PI * 783.99 * t2) * exp(-3.4 * t2)
                    } else 0.0
                    val sample = ((note1 + note2) * 0.35 * Short.MAX_VALUE).toInt()
                        .coerceIn(Short.MIN_VALUE.toInt(), Short.MAX_VALUE.toInt())
                    buffer[i] = sample.toShort()
                }
                val track = AudioTrack.Builder()
                    .setAudioAttributes(
                        AudioAttributes.Builder()
                            .setUsage(AudioAttributes.USAGE_NOTIFICATION)
                            .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                            .build()
                    )
                    .setAudioFormat(
                        AudioFormat.Builder()
                            .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
                            .setSampleRate(sampleRate)
                            .setChannelMask(AudioFormat.CHANNEL_OUT_MONO)
                            .build()
                    )
                    .setBufferSizeInBytes(buffer.size * 2)
                    .setTransferMode(AudioTrack.MODE_STATIC)
                    .build()
                track.write(buffer, 0, buffer.size)
                track.play()
                Thread.sleep(1250)
                track.release()
            } catch (_: Exception) {
            }
        }
    }

    private fun startLoop() {
        running = true
        workerThread = thread(name = "FocusAmbientAudio", isDaemon = true) {
            val sampleRate = 22050
            val minBuf = AudioTrack.getMinBufferSize(
                sampleRate,
                AudioFormat.CHANNEL_OUT_MONO,
                AudioFormat.ENCODING_PCM_16BIT
            ).coerceAtLeast(4096)

            val track = try {
                AudioTrack.Builder()
                    .setAudioAttributes(
                        AudioAttributes.Builder()
                            .setUsage(AudioAttributes.USAGE_MEDIA)
                            .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
                            .build()
                    )
                    .setAudioFormat(
                        AudioFormat.Builder()
                            .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
                            .setSampleRate(sampleRate)
                            .setChannelMask(AudioFormat.CHANNEL_OUT_MONO)
                            .build()
                    )
                    .setBufferSizeInBytes(minBuf * 2)
                    .setTransferMode(AudioTrack.MODE_STREAM)
                    .build()
            } catch (_: Exception) {
                running = false
                return@thread
            }

            audioTrack = track
            try {
                track.play()
            } catch (_: Exception) {
                running = false
                return@thread
            }

            val chunk = ShortArray(2048)
            var brown = 0.0
            var lp1 = 0.0
            var lp2 = 0.0
            var dropEnv = 0.0
            val rng = Random(System.currentTimeMillis())

            while (running) {
                val preset = currentPreset
                val gain = volume.toDouble()
                for (i in chunk.indices) {
                    val white = rng.nextDouble(-1.0, 1.0)
                    val out: Double = when (preset) {
                        "rain" -> {
                            // Soft pink-ish rain bed + subtle micro-droplets
                            lp1 = lp1 * 0.82 + white * 0.18
                            if (rng.nextDouble() < 0.0018) {
                                dropEnv = rng.nextDouble(0.18, 0.42)
                            }
                            dropEnv *= 0.965
                            val drop = white * dropEnv
                            (lp1 * 0.55 + drop * 0.35) * 0.48 * gain
                        }
                        "library" -> {
                            // Deep warm room tone + very gentle air murmur
                            brown = (brown + 0.018 * white) / 1.018
                            lp1 = lp1 * 0.94 + brown * 0.06
                            lp2 = lp2 * 0.88 + white * 0.12
                            (lp1 * 2.4 + lp2 * 0.08) * 0.42 * gain
                        }
                        else -> {
                            // "brown" - velvet deep brown noise
                            brown = (brown + 0.024 * white) / 1.024
                            lp1 = lp1 * 0.90 + brown * 0.10
                            (lp1 * 2.8) * 0.50 * gain
                        }
                    }
                    val pcm = (out * Short.MAX_VALUE).toInt()
                        .coerceIn(Short.MIN_VALUE.toInt(), Short.MAX_VALUE.toInt())
                    chunk[i] = pcm.toShort()
                }
                try {
                    val written = track.write(chunk, 0, chunk.size)
                    if (written < 0) break
                } catch (_: Exception) {
                    break
                }
            }
        }
    }
}
