'use strict';

/**
 * WireGuard .conf parsing, validation and country detection.
 *
 * A config belongs to a country when we can tell: the author left a comment,
 * the filename says so, or the endpoint host does. Otherwise the UI asks the
 * user to assign one - the country list itself is always the full list.
 */

const fs = require('fs');
const path = require('path');

const countries = require('../../../shared/countries.json').countries;

/** Common names people use in filenames that are not the official one. */
const ALIASES = {
  usa: 'US', us: 'US', 'united states': 'US', 'united states of america': 'US', america: 'US',
  uk: 'GB', 'united kingdom': 'GB', britain: 'GB', 'great britain': 'GB', england: 'GB',
  korea: 'KR', 'south korea': 'KR', 'republic of korea': 'KR',
  'north korea': 'KP', 'dprk': 'KP',
  russia: 'RU', 'russian federation': 'RU',
  holland: 'NL', 'the netherlands': 'NL',
  'czech republic': 'CZ', czechia: 'CZ',
  'ivory coast': 'CI', "cote d'ivoire": 'CI',
  myanmar: 'MM', burma: 'MM',
  vietnam: 'VN', 'viet nam': 'VN',
  turkiye: 'TR', turkey: 'TR',
  uae: 'AE', 'emirates': 'AE',
  macedonia: 'MK', 'north macedonia': 'MK',
  swaziland: 'SZ', eswatini: 'SZ',
  'cape verde': 'CV', cabo: 'CV',
  'east timor': 'TL', timor: 'TL',
  bolivia: 'BO', 'dr congo': 'CD', 'drc': 'CD', congo: 'CG',
  tanzania: 'TZ', moldova: 'MD', 'saudi': 'SA',
  palestine: 'PS', 'hong kong': 'HK', hongkong: 'HK', macau: 'MO', macao: 'MO',
  taiwan: 'TW', kosovo: 'XK',
  'new zealand': 'NZ', nz: 'NZ', australia: 'AU', 'south africa': 'ZA',
  'saudi arabia': 'SA', 'united arab emirates': 'AE',
  'dominican republic': 'DO', 'costa rica': 'CR', 'el salvador': 'SV',
  'south sudan': 'SS', 'central african republic': 'CF',
  'north atlantic': 'IS', 'svalbard': 'SJ',
};

const BY_CODE = new Map();
const BY_NAME = new Map();
for (const c of countries) {
  BY_CODE.set(c.code, c);
  BY_NAME.set(c.name.toLowerCase(), c);
  BY_NAME.set(c.name.toLowerCase().replace(/[^a-z0-9]+/g, ''), c);
}
for (const [alias, code] of Object.entries(ALIASES)) {
  if (BY_CODE.has(code) && !BY_NAME.has(alias)) BY_NAME.set(alias, BY_CODE.get(code));
}

function countryByCode(code) {
  if (!code) return null;
  return BY_CODE.get(String(code).toUpperCase()) || null;
}

function countryByName(name) {
  if (!name) return null;
  const k = String(name).toLowerCase().trim();
  return (
    BY_NAME.get(k) ||
    BY_NAME.get(k.replace(/[^a-z0-9]+/g, '')) ||
    null
  );
}

/** Parse a WireGuard INI config into sections and key/value pairs. */
function parseConfig(text) {
  const result = { interface: {}, peers: [], comments: [], unsupported: [] };
  let section = null;
  let currentPeer = null;

  for (const rawLine of String(text || '').split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;

    if (line.startsWith('#') || line.startsWith(';')) {
      result.comments.push(line.slice(1).trim());
      continue;
    }

    const sec = line.match(/^\[(.+)\]$/);
    if (sec) {
      const name = sec[1].trim().toLowerCase();
      if (name === 'interface') {
        section = 'interface';
        currentPeer = null;
      } else if (name === 'peer') {
        section = 'peer';
        currentPeer = {};
        result.peers.push(currentPeer);
      } else {
        section = null;
      }
      continue;
    }

    const kv = line.match(/^([A-Za-z0-9]+)\s*=\s*(.*)$/);
    if (!kv) continue;
    const key = kv[1];
    const value = kv[2].trim();

    if (section === 'interface') {
      result.interface[key] = value;
      result.interface[key.toLowerCase()] = value;
    } else if (section === 'peer' && currentPeer) {
      currentPeer[key] = value;
      currentPeer[key.toLowerCase()] = value;
    } else {
      result.unsupported.push(key);
    }
  }

  return result;
}

/**
 * A WireGuard key is 32 bytes of Curve25519 encoded as base64, which is 43
 * characters plus exactly one `=` of padding (44 total).
 *
 * The previous pattern, `{42}==`, demanded two padding characters - a shape no
 * real key has - so `validateForWindows` rejected every config ever imported
 * and connecting always failed with "not a valid WireGuard key".
 */
const BASE64_KEY = /^[A-Za-z0-9+/]{43}=?$/;

function looksLikeKey(v) {
  return typeof v === 'string' && BASE64_KEY.test(v.trim());
}

/**
 * Read a config file as text regardless of how it was saved.
 *
 * Windows makes this messy: Notepad's "Unicode" option writes UTF-16LE, older
 * tools write UTF-16BE, and some exporters add a UTF-8 BOM. Decoding any of
 * those as plain UTF-8 yields a string full of NUL bytes, the section headers
 * never match, and the file is rejected as "not a WireGuard config".
 *
 * @param {Buffer} buf raw file bytes
 * @returns {string} decoded text with any BOM removed
 */
function decodeConfigBuffer(buf) {
  if (!Buffer.isBuffer(buf)) return String(buf == null ? '' : buf);

  // UTF-16 byte-order marks take priority: they are unambiguous.
  if (buf.length >= 2 && buf[0] === 0xff && buf[1] === 0xfe) {
    return buf.toString('utf16le').replace(/^\uFEFF/, '');
  }
  if (buf.length >= 2 && buf[0] === 0xfe && buf[1] === 0xff) {
    const swapped = Buffer.from(buf);
    if (swapped.length % 2 !== 0) swapped.subarray(0, swapped.length - 1).swap16();
    else swapped.swap16();
    return swapped.toString('utf16le').replace(/^\uFEFF/, '');
  }
  if (buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) {
    return buf.toString('utf8').replace(/^\uFEFF/, '');
  }

  // No BOM. UTF-16 without one is still detectable: ASCII text has a NUL in
  // every other byte, so look at a sample before deciding.
  const sample = buf.subarray(0, Math.min(buf.length, 512));
  let nulEven = 0;
  let nulOdd = 0;
  for (let i = 0; i < sample.length; i++) {
    if (sample[i] === 0) (i % 2 === 0 ? nulEven++ : nulOdd++);
  }
  const pairs = Math.floor(sample.length / 2);
  if (pairs > 0 && (nulOdd / pairs > 0.4 || nulEven / pairs > 0.4)) {
    const bytes = nulOdd >= nulEven ? Buffer.from(buf) : (() => {
      const b = Buffer.from(buf);
      if (b.length % 2 !== 0) return b.subarray(0, b.length - 1);
      b.swap16();
      return b;
    })();
    return bytes.toString('utf16le').replace(/^\uFEFF/, '');
  }

  return buf.toString('utf8').replace(/^\uFEFF/, '');
}

/** Read a config from disk, handling whatever encoding Windows gave it. */
function readConfigText(file) {
  return decodeConfigBuffer(fs.readFileSync(file));
}

/**
 * Structural check aimed at what WireGuard for Windows actually accepts.
 * Returns human-readable errors (blocking) and warnings (informational).
 */
function validateForWindows(parsed) {
  const errors = [];
  const warnings = [];

  const iface = parsed.interface || {};
  const privateKey = iface.PrivateKey || iface.privatekey;
  if (!privateKey) errors.push('The [Interface] section is missing PrivateKey.');
  else if (!looksLikeKey(privateKey)) errors.push('PrivateKey is not a valid WireGuard key.');

  const address = iface.Address || iface.address;
  if (!address) {
    errors.push('The [Interface] section is missing Address (the IP the tunnel gives this device).');
  } else if (!address.split(',').some((a) => a.trim())) {
    errors.push('Address is empty.');
  }

  if (!parsed.peers.length) errors.push('The config has no [Peer] section.');

  parsed.peers.forEach((peer, i) => {
    const label = parsed.peers.length > 1 ? `Peer ${i + 1}` : 'Peer';
    const pub = peer.PublicKey || peer.publicKey || peer.publickey;
    if (!pub) errors.push(`[${label}] is missing PublicKey.`);
    else if (!looksLikeKey(pub)) errors.push(`[${label}] PublicKey is not a valid WireGuard key.`);

    const psk = peer.PresharedKey || peer.presharedkey;
    if (psk && !looksLikeKey(psk)) errors.push(`[${label}] PresharedKey is not a valid WireGuard key.`);

    const endpoint = peer.Endpoint || peer.endpoint;
    if (!endpoint) warnings.push(`[${label}] has no Endpoint, so the tunnel cannot reach anything.`);
    else if (!/^\[[^\]]+\]:\d+$|^[A-Za-z0-9.\-]+:\d+$/.test(endpoint.trim())) {
      errors.push(`[${label}] Endpoint "${endpoint}" is not host:port.`);
    } else {
      const port = Number(endpoint.trim().split(':').pop());
      if (!(port > 0 && port <= 65535)) errors.push(`[${label}] Endpoint port must be 1-65535.`);
    }

    const allowed = peer.AllowedIPs || peer.allowedips;
    if (!allowed) warnings.push(`[${label}] has no AllowedIPs, so no traffic will be routed.`);
  });

  const dropped = ['PostUp', 'PostDown', 'PreUp', 'PreDown', 'Table', 'FwMark', 'SaveConfig'];
  const present = Object.keys(iface).filter((k) => dropped.includes(k));
  if (present.length) {
    warnings.push(`${present.join(', ')} ${present.length > 1 ? 'are' : 'is'} Linux-only and will be ignored on Windows.`);
  }

  return { ok: errors.length === 0, errors, warnings };
}

/** WireGuard tunnel names come from the filename - keep them service-safe. */
function sanitizeTunnelName(name) {
  const base = String(name || '').replace(/\.conf$/i, '');
  const cleaned = base.replace(/[^A-Za-z0-9_-]/g, '_').replace(/_{2,}/g, '_');
  return (cleaned || 'shine').slice(0, 64);
}

/**
 * Two-letter ISO codes that are also everyday English words.
 *
 * Filename tokenising turns "no-country.conf" into ["no", "country"] and the
 * bare "no" then matches Norway, so a config gets filed under the wrong
 * country. These tokens are only skipped for *filenames*, where English words
 * are common; an explicit `# Country: no` comment or a `no.wireguard.example`
 * endpoint label is a deliberate signal and still wins.
 */
const AMBIGUOUS_CODES = new Set([
  'no', 'in', 'is', 'it', 'at', 'be', 'do', 'so', 'to', 'my', 'me', 're',
  'or', 'an', 'as', 'by', 'of', 'we', 'if', 'on', 'up', 'go',
]);

/** Try to work out which country a config is for. */
function detectCountry(text, filename) {
  const comments = String(text || '').split(/\r?\n/).filter((l) => /^\s*[#;]/.test(l));

  // 1. Explicit comment: "# Country: Germany", "# country = DE", "; location: nl"
  for (const line of comments) {
    const m = line.match(/(?:#|;)\s*(?:country|location|region|server\s*location)\s*[:=]\s*(.+)$/i);
    if (m) {
      const hit = countryByName(m[1]) || countryByCode(m[1]);
      if (hit) return hit.code;
    }
  }

  // 2. Filename: "de-01.conf", "Germany.conf", "us_east_1.conf"
  const base = path.basename(String(filename || ''), path.extname(String(filename || '')));
  const tokens = base.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);

  for (const t of tokens) {
    if (AMBIGUOUS_CODES.has(t)) continue;
    if (t.length === 2 && BY_CODE.has(t.toUpperCase())) return t.toUpperCase();
  }
  for (const t of tokens) {
    const hit = countryByName(t);
    if (hit) return hit.code;
  }
  // Whole-name match ("unitedstates", "southkorea")
  const joined = tokens.join('');
  if (joined) {
    const hit = countryByName(joined);
    if (hit) return hit.code;
  }
  // Two adjacent tokens ("south korea", "new zealand")
  for (let i = 0; i + 1 < tokens.length; i++) {
    const hit = countryByName(tokens[i] + ' ' + tokens[i + 1]);
    if (hit) return hit.code;
  }

  // 3. Endpoint host: "de.wireguard.example.com", "vpn-nl-01.example.net"
  const parsed = parseConfig(text);
  for (const peer of parsed.peers) {
    const endpoint = peer.Endpoint || peer.endpoint || '';
    const host = endpoint.replace(/^\[[^\]]+\]/, '').split(':')[0];
    if (!host) continue;
    const labels = host.split('.').filter(Boolean);
    for (const label of labels) {
      if (label.length === 2 && BY_CODE.has(label.toUpperCase())) return label.toUpperCase();
      const hit = countryByName(label);
      if (hit) return hit.code;
    }
    const hostTokens = host.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
    for (let i = 0; i + 1 < hostTokens.length; i++) {
      const hit = countryByName(hostTokens[i] + ' ' + hostTokens[i + 1]);
      if (hit) return hit.code;
    }
    for (const t of hostTokens) {
      if (t.length === 2 && BY_CODE.has(t.toUpperCase())) return t.toUpperCase();
      const hit = countryByName(t);
      if (hit) return hit.code;
    }
  }

  return null;
}

/** Endpoint host:port -> just the host, for latency checks. */
function endpointHost(text) {
  const parsed = parseConfig(text);
  for (const peer of parsed.peers) {
    const endpoint = peer.Endpoint || peer.endpoint;
    if (endpoint) return endpoint.replace(/^\[([^\]]+)\].*/, '$1').split(':')[0];
  }
  return null;
}

module.exports = {
  countries,
  parseConfig,
  validateForWindows,
  sanitizeTunnelName,
  detectCountry,
  endpointHost,
  countryByCode,
  countryByName,
  decodeConfigBuffer,
  readConfigText,
};
