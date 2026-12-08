package com.shine.vpn.data

import android.content.Context
import android.net.Uri
import android.provider.OpenableColumns
import org.json.JSONObject
import java.io.File

/**
 * Local, offline store for WireGuard configs.
 *
 *   filesDir/configs/        your configs, one .conf each, copied in on import
 *   filesDir/index.json       which country each config belongs to
 *
 * Nothing leaves the device.
 */
class ConfigStore(private val context: Context) {

    data class StoredConfig(
        val id: String,
        val name: String,
        val country: String?,
        val endpoint: String?,
        val peers: Int,
        val importedAt: Long,
        val updatedAt: Long,
    )

    data class ImportOutcome(
        val ok: Boolean,
        val config: StoredConfig? = null,
        val error: String? = null,
        val duplicate: Boolean = false,
    )

    private val dir: File
        get() = File(context.filesDir, "configs").apply { mkdirs() }

    private val indexFile: File
        get() = File(context.filesDir, "index.json")

    /**
     * The tunnel name doubles as the network interface name, and WireGuard
     * caps that at 15 characters (`Tunnel.NAME_MAX_LENGTH`). Long names are
     * shortened with a hash suffix so two configs can never collide into the
     * same tunnel.
     */
    private fun sanitize(raw: String): String {
        val base = raw.removeSuffix(".conf")
            .replace(Regex("[^A-Za-z0-9_=+.-]"), "_")
            .replace(Regex("_+"), "_")
            .ifEmpty { "shine" }
        if (base.length <= 15) return base
        val hash = Integer.toHexString(base.hashCode()).take(6)
        return base.take(15 - hash.length - 1) + "-" + hash
    }

    private fun loadIndex(): JSONObject = try {
        JSONObject(indexFile.readText())
    } catch (_: Exception) {
        JSONObject()
    }

    private fun saveIndex(index: JSONObject) {
        indexFile.writeText(index.toString())
    }

    private fun countPeers(text: String): Int =
        text.lineSequence().count { it.trim().equals("[Peer]", ignoreCase = true) }

    private fun describe(file: File, index: JSONObject): StoredConfig {
        val id = sanitize(file.name)
        val text = try { file.readText() } catch (_: Exception) { "" }
        val binding = index.optJSONObject(id)
        val detected = Countries.detect(context, text, file.name)
        val stat = file.lastModified()
        return StoredConfig(
            id = id,
            name = file.name.removeSuffix(".conf"),
            country = binding?.optString("country")?.takeIf { it.isNotEmpty() } ?: detected,
            endpoint = Countries.firstEndpoint(text),
            peers = countPeers(text),
            importedAt = binding?.optLong("importedAt")?.takeIf { it > 0 } ?: stat,
            updatedAt = stat,
        )
    }

    fun list(): List<StoredConfig> {
        val index = loadIndex()
        return dir.listFiles { f -> f.isFile && f.name.endsWith(".conf", ignoreCase = true) }
            ?.mapNotNull { describe(it, index) }
            ?.sortedBy { it.name.lowercase() }
            ?: emptyList()
    }

    fun fileFor(id: String): File? =
        dir.listFiles { f -> f.isFile && f.name.endsWith(".conf", ignoreCase = true) }
            ?.firstOrNull { sanitize(it.name) == id }

    fun textOf(id: String): String? = try {
        fileFor(id)?.readText()
    } catch (_: Exception) {
        null
    }

    fun pathOf(id: String): String? = fileFor(id)?.absolutePath

    fun remove(id: String): Boolean {
        val file = fileFor(id) ?: return false
        if (!file.delete()) return false
        val index = loadIndex()
        index.remove(id)
        saveIndex(index)
        return true
    }

    fun setCountry(id: String, code: String?) {
        val index = loadIndex()
        val entry = index.optJSONObject(id) ?: JSONObject().put("importedAt", System.currentTimeMillis())
        if (code.isNullOrBlank()) entry.remove("country") else entry.put("country", code)
        index.put(id, entry)
        saveIndex(index)
    }

    /**
     * Decode raw config bytes regardless of how the file was saved.
     *
     * Android makes this messy in the same way Windows does: some providers
     * ship UTF-16LE (Notepad's "Unicode"), some add a UTF-8 BOM. Decoding any
     * of those as plain UTF-8 yields NUL bytes, the section headers never
     * match, and the file is rejected as "not a WireGuard config".
     */
    private fun decodeConfig(bytes: ByteArray): String {
        if (bytes.size >= 2 && bytes[0] == 0xFF.toByte() && bytes[1] == 0xFE.toByte()) {
            return bytes.copyOfRange(2, bytes.size).decodeToString().removePrefix("\uFEFF")
        }
        if (bytes.size >= 2 && bytes[0] == 0xFE.toByte() && bytes[1] == 0xFF.toByte()) {
            // Swap the payload back to little-endian before decoding. The
            // length has to be even, or the last byte pair would read past
            // the end of the array.
            val body = bytes.size - 2
            val usable = body - (body % 2)
            val swapped = ByteArray(usable)
            for (i in 0 until usable step 2) {
                swapped[i] = bytes[3 + i]
                swapped[i + 1] = bytes[2 + i]
            }
            return swapped.decodeToString().removePrefix("\uFEFF")
        }

        // No BOM. UTF-16 without one still shows up as a NUL in every other
        // byte, so sample before deciding.
        val sample = minOf(bytes.size, 512)
        var nulEven = 0
        var nulOdd = 0
        for (i in 0 until sample) {
            if (bytes[i] == 0.toByte()) {
                if (i % 2 == 0) nulEven++ else nulOdd++
            }
        }
        val pairs = sample / 2
        if (pairs > 0 && (nulOdd * 10 / pairs > 4 || nulEven * 10 / pairs > 4)) {
            val le = nulOdd >= nulEven
            val usable = if (sample % 2 == 0) sample else sample - 1
            val out = ByteArray(usable)
            for (i in 0 until usable step 2) {
                out[i] = if (le) bytes[i] else bytes[i + 1]
                out[i + 1] = if (le) bytes[i + 1] else bytes[i]
            }
            return out.decodeToString().removePrefix("\uFEFF")
        }

        return bytes.decodeToString().removePrefix("\uFEFF")
    }

    /** Pull a picked document into local storage, rejecting non-configs. */
    fun importFrom(uri: Uri, suggestedName: String?): ImportOutcome {
        val name = (suggestedName ?: displayName(uri) ?: uri.lastPathSegment ?: "config.conf")
            .let { if (it.endsWith(".conf", ignoreCase = true)) it else "$it.conf" }

        val bytes = try {
            context.contentResolver.openInputStream(uri)?.use { it.readBytes() }
        } catch (_: Exception) {
            null
        } ?: return ImportOutcome(ok = false, error = "Could not read that file.")

        val text = decodeConfig(bytes)

        if (!text.contains(Regex("(?i)\\[Interface\\]"))) {
            return ImportOutcome(ok = false, error = "No [Interface] section, so this is not a WireGuard config.")
        }
        if (!text.contains(Regex("(?i)\\[Peer\\]"))) {
            return ImportOutcome(ok = false, error = "No [Peer] section, so this is not a WireGuard config.")
        }

        // Never overwrite an existing config silently.
        var target = File(dir, name)
        if (target.exists() && target.readText() != text) {
            val stem = name.removeSuffix(".conf")
            var n = 2
            while (File(dir, "$stem-$n.conf").exists()) n++
            target = File(dir, "$stem-$n.conf")
        } else if (target.exists()) {
            val index = loadIndex()
            return ImportOutcome(ok = true, config = describe(target, index), duplicate = true)
        }

        target.writeText(text)

        val index = loadIndex()
        val id = sanitize(target.name)
        if (!index.has(id)) {
            index.put(
                id,
                JSONObject()
                    .put("importedAt", System.currentTimeMillis())
                    .put("country", Countries.detect(context, text, target.name) ?: ""),
            )
        }
        saveIndex(index)
        return ImportOutcome(ok = true, config = describe(target, index))
    }

    private fun displayName(uri: Uri): String? = try {
        context.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { c ->
            if (c.moveToFirst()) {
                val i = c.getColumnIndex(OpenableColumns.DISPLAY_NAME)
                if (i >= 0) c.getString(i) else null
            } else null
        }
    } catch (_: Exception) {
        null
    }
}
