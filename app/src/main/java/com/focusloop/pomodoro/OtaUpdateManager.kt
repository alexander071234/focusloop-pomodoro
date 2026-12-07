package com.focusloop.pomodoro

import android.content.Context
import org.json.JSONObject
import java.io.BufferedInputStream
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest
import java.util.zip.ZipInputStream
import kotlin.concurrent.thread

class OtaUpdateManager(private val context: Context) {

    companion object {
        const val NATIVE_VERSION_CODE = 1
        const val NATIVE_VERSION_NAME = "1.0.0"
        const val BUILTIN_BUNDLE_CODE = 1
        const val BUILTIN_BUNDLE_VERSION = "1.0.0"
        const val DEFAULT_REPO = "alexander071234/focusloop-pomodoro"
        private const val PREFS_NAME = "focusloop_ota_prefs"
    }

    private val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
    private val bundlesRoot = File(context.filesDir, "ota_bundles")
    private val tmpRoot = File(context.filesDir, "ota_tmp")

    @Volatile
    private var checking = false

    fun getRepoSlug(): String = prefs.getString("repo_slug", DEFAULT_REPO) ?: DEFAULT_REPO

    fun setRepoSlug(slug: String) {
        if (slug.contains("/")) {
            prefs.edit().putString("repo_slug", slug.trim()).apply()
        }
    }

    fun getActiveBundleCode(): Int = prefs.getInt("active_bundle_code", BUILTIN_BUNDLE_CODE)

    fun getActiveBundleVersion(): String =
        prefs.getString("active_bundle_version", BUILTIN_BUNDLE_VERSION) ?: BUILTIN_BUNDLE_VERSION

    fun getStagedBundleCode(): Int = prefs.getInt("staged_bundle_code", 0)

    fun getStagedBundleVersion(): String =
        prefs.getString("staged_bundle_version", "") ?: ""

    fun getStagedChangelog(): String =
        prefs.getString("staged_changelog", "") ?: ""

    fun isPendingHealthCheck(): Boolean = prefs.getBoolean("pending_health_check", false)

    fun getActiveBundleDir(): File? {
        val code = getActiveBundleCode()
        if (code <= BUILTIN_BUNDLE_CODE) return null
        val dir = File(bundlesRoot, "v$code")
        val index = File(dir, "index.html")
        return if (dir.exists() && index.exists()) dir else null
    }

    /**
     * If a staged update was already downloaded and verified, promote it to active
     * before loading WebView (ONLY called when timer is IDLE).
     */
    @Synchronized
    fun promoteStagedIfAvailable(): Boolean {
        val stagedCode = getStagedBundleCode()
        if (stagedCode <= getActiveBundleCode()) return false
        val stagedDir = File(bundlesRoot, "v$stagedCode")
        if (!File(stagedDir, "index.html").exists()) {
            clearStaged()
            return false
        }
        val prevCode = getActiveBundleCode()
        val prevVer = getActiveBundleVersion()
        val stagedVer = getStagedBundleVersion().ifBlank { "1.0.$stagedCode" }

        prefs.edit()
            .putInt("prev_verified_code", prevCode)
            .putString("prev_verified_version", prevVer)
            .putInt("active_bundle_code", stagedCode)
            .putString("active_bundle_version", stagedVer)
            .putBoolean("pending_health_check", true)
            .putInt("staged_bundle_code", 0)
            .putString("staged_bundle_version", "")
            .apply()
        return true
    }

    @Synchronized
    fun markAppReady() {
        if (isPendingHealthCheck()) {
            val activeCode = getActiveBundleCode()
            prefs.edit()
                .putBoolean("pending_health_check", false)
                .apply()
            // Clean up old unused bundle folders except active and previous verified
            val prevCode = prefs.getInt("prev_verified_code", BUILTIN_BUNDLE_CODE)
            bundlesRoot.listFiles()?.forEach { dir ->
                if (dir.isDirectory && dir.name != "v$activeCode" && dir.name != "v$prevCode") {
                    dir.deleteRecursively()
                }
            }
        }
    }

    @Synchronized
    fun rollbackToPreviousVerified(): Int {
        val brokenCode = getActiveBundleCode()
        val prevCode = prefs.getInt("prev_verified_code", BUILTIN_BUNDLE_CODE)
        val prevVer = prefs.getString("prev_verified_version", BUILTIN_BUNDLE_VERSION)
            ?: BUILTIN_BUNDLE_VERSION

        val targetCode = if (prevCode > BUILTIN_BUNDLE_CODE &&
            File(File(bundlesRoot, "v$prevCode"), "index.html").exists() &&
            prevCode != brokenCode
        ) prevCode else BUILTIN_BUNDLE_CODE

        val targetVer = if (targetCode == BUILTIN_BUNDLE_CODE) BUILTIN_BUNDLE_VERSION else prevVer

        prefs.edit()
            .putInt("active_bundle_code", targetCode)
            .putString("active_bundle_version", targetVer)
            .putBoolean("pending_health_check", false)
            .apply()

        if (brokenCode > BUILTIN_BUNDLE_CODE) {
            File(bundlesRoot, "v$brokenCode").deleteRecursively()
        }
        return targetCode
    }

    fun getStatusJson(): String {
        val obj = JSONObject()
        obj.put("nativeVersionCode", NATIVE_VERSION_CODE)
        obj.put("nativeVersionName", NATIVE_VERSION_NAME)
        obj.put("activeBundleCode", getActiveBundleCode())
        obj.put("activeBundleVersion", getActiveBundleVersion())
        obj.put("stagedBundleCode", getStagedBundleCode())
        obj.put("stagedBundleVersion", getStagedBundleVersion())
        obj.put("stagedChangelog", getStagedChangelog())
        obj.put("repoSlug", getRepoSlug())
        obj.put("lastCheckedAt", prefs.getLong("last_checked_at", 0L))
        obj.put("isChecking", checking)
        return obj.toString()
    }

    fun checkForUpdatesAsync(onResult: (JSONObject) -> Unit) {
        if (checking) return
        checking = true
        thread(name = "FocusOtaCheck", isDaemon = true) {
            val result = JSONObject()
            try {
                val repo = getRepoSlug()
                val manifestText = fetchRemoteText(
                    apiUrl = "https://api.github.com/repos/$repo/contents/ota/manifest.json",
                    rawUrl = "https://raw.githubusercontent.com/$repo/main/ota/manifest.json?t=${System.currentTimeMillis()}"
                )
                prefs.edit().putLong("last_checked_at", System.currentTimeMillis()).apply()

                val manifest = JSONObject(manifestText)
                val remoteCode = manifest.optInt("bundleCode", BUILTIN_BUNDLE_CODE)
                val remoteVer = manifest.optString("bundleVersion", BUILTIN_BUNDLE_VERSION)
                val minNative = manifest.optInt("minNativeVersionCode", 1)
                val expectedSha = manifest.optString("sha256", "").lowercase().trim()
                val changelog = manifest.optString("changelog", "최신 학습 알고리즘 및 UI 개선")
                val customUrl = manifest.optString("bundleUrl", "")

                val currentHighest = maxOf(getActiveBundleCode(), getStagedBundleCode())

                if (minNative > NATIVE_VERSION_CODE) {
                    result.put("status", "incompatible_native")
                    result.put("remoteVersion", remoteVer)
                } else if (remoteCode <= currentHighest) {
                    result.put("status", "up_to_date")
                    result.put("activeVersion", getActiveBundleVersion())
                    if (getStagedBundleCode() > getActiveBundleCode()) {
                        result.put("status", "staged_ready")
                        result.put("stagedVersion", getStagedBundleVersion())
                    }
                } else {
                    // Download & verify SHA-256
                    tmpRoot.mkdirs()
                    val zipFile = File(tmpRoot, "bundle_v$remoteCode.zip")
                    if (zipFile.exists()) zipFile.delete()

                    val downloaded = if (customUrl.startsWith("https://")) {
                        downloadFile(customUrl, zipFile, isGitHubApi = false)
                    } else {
                        downloadFile(
                            "https://api.github.com/repos/$repo/contents/ota/bundle.zip",
                            zipFile,
                            isGitHubApi = true
                        ) || downloadFile(
                            "https://raw.githubusercontent.com/$repo/main/ota/bundle.zip?t=${System.currentTimeMillis()}",
                            zipFile,
                            isGitHubApi = false
                        )
                    }

                    if (!downloaded || !zipFile.exists()) {
                        result.put("status", "error")
                        result.put("message", "번들 다운로드 실패")
                    } else {
                        val actualSha = computeSha256(zipFile)
                        if (expectedSha.isNotEmpty() && actualSha != expectedSha) {
                            zipFile.delete()
                            result.put("status", "error")
                            result.put("message", "SHA-256 무결성 검증 실패")
                        } else {
                            val targetDir = File(bundlesRoot, "v$remoteCode")
                            if (targetDir.exists()) targetDir.deleteRecursively()
                            targetDir.mkdirs()
                            unzipSafely(zipFile, targetDir)
                            zipFile.delete()

                            if (!File(targetDir, "index.html").exists()) {
                                targetDir.deleteRecursively()
                                result.put("status", "error")
                                result.put("message", "번들 구조 오류 (index.html 누락)")
                            } else {
                                prefs.edit()
                                    .putInt("staged_bundle_code", remoteCode)
                                    .putString("staged_bundle_version", remoteVer)
                                    .putString("staged_changelog", changelog)
                                    .apply()
                                result.put("status", "staged_ready")
                                result.put("stagedCode", remoteCode)
                                result.put("stagedVersion", remoteVer)
                                result.put("changelog", changelog)
                            }
                        }
                    }
                }
            } catch (e: Exception) {
                result.put("status", "offline_or_unavailable")
                result.put("message", e.message ?: "네트워크 연결을 확인해 주세요")
            } finally {
                checking = false
            }
            onResult(result)
        }
    }

    private fun clearStaged() {
        prefs.edit()
            .putInt("staged_bundle_code", 0)
            .putString("staged_bundle_version", "")
            .putString("staged_changelog", "")
            .apply()
    }

    private fun fetchRemoteText(apiUrl: String, rawUrl: String): String {
        try {
            return httpGetText(apiUrl, isGitHubApi = true)
        } catch (_: Exception) {
        }
        return httpGetText(rawUrl, isGitHubApi = false)
    }

    private fun httpGetText(urlStr: String, isGitHubApi: Boolean): String {
        val conn = (URL(urlStr).openConnection() as HttpURLConnection).apply {
            connectTimeout = 7000
            readTimeout = 8000
            requestMethod = "GET"
            useCaches = false
            setRequestProperty("Cache-Control", "no-cache")
            setRequestProperty("User-Agent", "FocusLoop-Android/$NATIVE_VERSION_NAME")
            if (isGitHubApi) {
                setRequestProperty("Accept", "application/vnd.github.raw+json")
            }
        }
        try {
            if (conn.responseCode !in 200..299) {
                throw IllegalStateException("HTTP ${conn.responseCode}")
            }
            return conn.inputStream.bufferedReader(Charsets.UTF_8).use { it.readText() }
        } finally {
            conn.disconnect()
        }
    }

    private fun downloadFile(urlStr: String, dest: File, isGitHubApi: Boolean): Boolean {
        var conn: HttpURLConnection? = null
        return try {
            conn = (URL(urlStr).openConnection() as HttpURLConnection).apply {
                connectTimeout = 8000
                readTimeout = 15000
                requestMethod = "GET"
                useCaches = false
                setRequestProperty("Cache-Control", "no-cache")
                setRequestProperty("User-Agent", "FocusLoop-Android/$NATIVE_VERSION_NAME")
                if (isGitHubApi) {
                    setRequestProperty("Accept", "application/vnd.github.raw+json")
                }
            }
            if (conn.responseCode !in 200..299) return false
            conn.inputStream.use { input ->
                FileOutputStream(dest).use { output ->
                    input.copyTo(output)
                }
            }
            dest.length() > 0
        } catch (_: Exception) {
            false
        } finally {
            conn?.disconnect()
        }
    }

    private fun computeSha256(file: File): String {
        val digest = MessageDigest.getInstance("SHA-256")
        BufferedInputStream(FileInputStream(file)).use { bis ->
            val buf = ByteArray(8192)
            var read: Int
            while (bis.read(buf).also { read = it } != -1) {
                digest.update(buf, 0, read)
            }
        }
        return digest.digest().joinToString("") { "%02x".format(it) }
    }

    private fun unzipSafely(zipFile: File, destDir: File) {
        val canonicalDest = destDir.canonicalPath
        ZipInputStream(BufferedInputStream(FileInputStream(zipFile))).use { zis ->
            var entry = zis.nextEntry
            val buffer = ByteArray(8192)
            while (entry != null) {
                val outFile = File(destDir, entry.name)
                val canonicalOut = outFile.canonicalPath
                if (!canonicalOut.startsWith(canonicalDest + File.separator) && canonicalOut != canonicalDest) {
                    throw SecurityException("Zip Slip blocked: ${entry.name}")
                }
                if (entry.isDirectory) {
                    outFile.mkdirs()
                } else {
                    outFile.parentFile?.mkdirs()
                    FileOutputStream(outFile).use { fos ->
                        var count: Int
                        while (zis.read(buffer).also { count = it } != -1) {
                            fos.write(buffer, 0, count)
                        }
                    }
                }
                zis.closeEntry()
                entry = zis.nextEntry
            }
        }
    }
}
