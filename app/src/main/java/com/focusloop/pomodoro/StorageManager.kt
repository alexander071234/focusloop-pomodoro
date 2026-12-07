package com.focusloop.pomodoro

import android.content.Context
import java.io.File

class StorageManager(context: Context) {
    private val dataFile = File(context.filesDir, "focusloop_store_v1.json")
    private val tempFile = File(context.filesDir, "focusloop_store_v1.json.tmp")
    private val backupFile = File(context.filesDir, "focusloop_store_v1.json.bak")

    @Synchronized
    fun loadJson(): String {
        return try {
            when {
                dataFile.exists() && dataFile.length() > 0 -> dataFile.readText(Charsets.UTF_8)
                backupFile.exists() && backupFile.length() > 0 -> backupFile.readText(Charsets.UTF_8)
                else -> ""
            }
        } catch (_: Exception) {
            try {
                if (backupFile.exists()) backupFile.readText(Charsets.UTF_8) else ""
            } catch (_: Exception) {
                ""
            }
        }
    }

    @Synchronized
    fun saveJson(json: String): Boolean {
        if (json.isBlank()) return false
        return try {
            tempFile.writeText(json, Charsets.UTF_8)
            if (dataFile.exists() && dataFile.length() > 0) {
                dataFile.copyTo(backupFile, overwrite = true)
            }
            if (!tempFile.renameTo(dataFile)) {
                tempFile.copyTo(dataFile, overwrite = true)
                tempFile.delete()
            }
            true
        } catch (_: Exception) {
            false
        }
    }
}
