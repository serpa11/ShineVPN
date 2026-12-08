package com.shine.vpn.data

import android.content.Context
import org.json.JSONObject

/** One country in the master list. */
data class Country(val code: String, val name: String) {
    /**
     * Emoji flag derived from the ISO code. Android ships Noto Color Emoji,
     * which renders regional indicator pairs, so this is reliable here (it is
     * not on Windows, which is why the desktop app uses SVGs instead).
     */
    val flag: String
        get() = buildString {
            for (ch in code) {
                val upper = ch.uppercaseChar()
                if (upper in 'A'..'Z') append(Character.toChars(0x1F1E6 + (upper.code - 'A'.code)))
            }
        }
}

/**
 * The canonical country list plus the "which country is this config for?"
 * heuristic, ported from the desktop app so both platforms agree.
 */
object Countries {

    private var cache: List<Country>? = null
    private var index: Map<String, Country>? = null

    fun all(context: Context): List<Country> {
        cache?.let { return it }
        val json = context.assets.open("countries.json").bufferedReader().use { it.readText() }
        val arr = JSONObject(json).getJSONArray("countries")
        val list = ArrayList<Country>(arr.length())
        for (i in 0 until arr.length()) {
            val o = arr.getJSONObject(i)
            list.add(Country(o.getString("code"), o.getString("name")))
        }
        cache = list
        return list
    }

    private fun byCode(context: Context): Map<String, Country> {
        index?.let { return it }
        val map = all(context).associateBy { it.code.uppercase() }
        index = map
        return map
    }

    fun byCode(context: Context, code: String?): Country? =
        if (code.isNullOrBlank()) null else byCode(context)[code.uppercase()]

    fun nameOf(context: Context, code: String?): String =
        byCode(context, code)?.name ?: code ?: "Unknown"

    /** Common shorthand found in filenames that is not the official name. */
    private val ALIASES = mapOf(
        "usa" to "US", "us" to "US", "united states" to "US",
        "united states of america" to "US", "america" to "US",
        "uk" to "GB", "united kingdom" to "GB", "britain" to "GB",
        "great britain" to "GB", "england" to "GB",
        "korea" to "KR", "south korea" to "KR", "republic of korea" to "KR",
        "north korea" to "KP", "dprk" to "KP",
        "russia" to "RU", "russian federation" to "RU",
        "holland" to "NL", "the netherlands" to "NL",
        "czech republic" to "CZ", "czechia" to "CZ",
        "ivory coast" to "CI", "cote d'ivoire" to "CI",
        "myanmar" to "MM", "burma" to "MM",
        "vietnam" to "VN", "viet nam" to "VN",
        "turkiye" to "TR", "turkey" to "TR",
        "uae" to "AE", "emirates" to "AE",
        "macedonia" to "MK", "north macedonia" to "MK",
        "swaziland" to "SZ", "eswatini" to "SZ",
        "cape verde" to "CV", "cabo" to "CV",
        "east timor" to "TL", "timor" to "TL",
        "bolivia" to "BO", "dr congo" to "CD", "drc" to "CD", "congo" to "CG",
        "tanzania" to "TZ", "moldova" to "MD", "saudi" to "SA",
        "palestine" to "PS", "hong kong" to "HK", "hongkong" to "HK",
        "macau" to "MO", "macao" to "MO", "taiwan" to "TW", "kosovo" to "XK",
        "new zealand" to "NZ", "nz" to "NZ", "australia" to "AU",
        "south africa" to "ZA", "saudi arabia" to "SA",
        "united arab emirates" to "AE", "dominican republic" to "DO",
        "costa rica" to "CR", "el salvador" to "SV",
        "south sudan" to "SS", "central african republic" to "CF",
    )

    /** Normalised lookup: official name, alias, or a name with punctuation stripped. */
    private fun lookup(context: Context, raw: String): Country? {
        val key = raw.lowercase().trim()
        if (key.isEmpty()) return null
        val countries = all(context)
        countries.firstOrNull { it.name.lowercase() == key }?.let { return it }
        countries.firstOrNull { it.name.lowercase().replace(Regex("[^a-z0-9]"), "") == key.replace(Regex("[^a-z0-9]"), "") }
            ?.let { return it }
        ALIASES[key]?.let { return byCode(context, it) }
        return null
    }

    /**
     * Two-letter ISO codes that are also everyday English words.
     *
     * Tokenising "no-country.conf" yields ["no", "country"] and a bare "no"
     * then matches Norway, filing the config under the wrong country. These are
     * skipped for *filenames* only; a `# Country: no` comment or a
     * `no.wireguard.example` host label is deliberate and still wins.
     */
    private val AMBIGUOUS_CODES = setOf(
        "no", "in", "is", "it", "at", "be", "do", "so", "to", "my", "me", "re",
        "or", "an", "as", "by", "of", "we", "if", "on", "up", "go",
    )

    private fun isCode(context: Context, token: String): Country? =
        if (token.length == 2 && token !in AMBIGUOUS_CODES) byCode(context, token) else null

    /** Two-letter match with no English-word filter, for deliberate signals. */
    private fun isCodeStrict(context: Context, token: String): Country? =
        if (token.length == 2) byCode(context, token) else null

    /**
     * Work out which country a config belongs to: an explicit comment wins,
     * then the filename, then the endpoint host. Returns null when nothing
     * matches - the UI then asks the user to assign one.
     */
    fun detect(context: Context, text: String, filename: String): String? {
        // 1. "# Country: Germany" / "; location = nl"
        val commentRegex = Regex(
            """(?i)(?:#|;)\s*(?:country|location|region|server\s*location)\s*[:=]\s*(.+)$"""
        )
        for (line in text.lineSequence()) {
            if (!line.trimStart().startsWith("#") && !line.trimStart().startsWith(";")) continue
            val m = commentRegex.find(line) ?: continue
            val hit = lookup(context, m.groupValues[1]) ?: isCodeStrict(context, m.groupValues[1].trim())
            if (hit != null) return hit.code
        }

        // 2. Filename: "de-01.conf", "Germany.conf", "us_east_1.conf"
        val base = filename.substringBeforeLast('.', filename)
        val tokens = base.lowercase().split(Regex("[^a-z0-9]+")).filter { it.isNotEmpty() }
        for (t in tokens) isCode(context, t)?.let { return it.code }
        for (t in tokens) lookup(context, t)?.let { return it.code }
        if (tokens.isNotEmpty()) lookup(context, tokens.joinToString(""))?.let { return it.code }
        for (i in 0 until tokens.size - 1) {
            lookup(context, "${tokens[i]} ${tokens[i + 1]}")?.let { return it.code }
        }

        // 3. Endpoint host: "de.wireguard.example.com", "vpn-nl-01.example.net"
        //    Host labels are deliberate, so they bypass the English-word filter.
        for (host in endpointHosts(text)) {
            val labels = host.split('.').filter { it.isNotEmpty() }
            for (label in labels) {
                isCodeStrict(context, label)?.let { return it.code }
                lookup(context, label)?.let { return it.code }
            }
            val hostTokens = host.lowercase().split(Regex("[^a-z0-9]+")).filter { it.isNotEmpty() }
            for (i in 0 until hostTokens.size - 1) {
                lookup(context, "${hostTokens[i]} ${hostTokens[i + 1]}")?.let { return it.code }
            }
            for (t in hostTokens) {
                isCodeStrict(context, t)?.let { return it.code }
                lookup(context, t)?.let { return it.code }
            }
        }
        return null
    }

    /** Every `Endpoint = host:port` in the config, host only. */
    fun endpointHosts(text: String): List<String> =
        text.lineSequence()
            .map { it.trim() }
            .filter { it.startsWith("Endpoint", ignoreCase = true) }
            .mapNotNull { Regex("""(?i)Endpoint\s*=\s*(.+)$""").find(it) }
            .map { it.groupValues[1].trim() }
            .map { e -> e.removePrefix("[").substringBefore("]").substringBefore(':') }
            .filter { it.isNotEmpty() }
            .toList()

    /** First endpoint host, used for display. */
    fun firstEndpoint(text: String): String? = endpointHosts(text).firstOrNull()
}
