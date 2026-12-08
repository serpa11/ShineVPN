'use strict';

/**
 * Where Shine VPN keeps your configs and preferences.
 *
 *   %APPDATA%\ShineVPN\
 *     configs\*.conf      your WireGuard configs, copied in on import
 *     index.json          which country each config belongs to
 *     settings.json       app preferences
 *
 * Nothing here is sent anywhere - it is a local, offline store.
 */

const fs = require('fs');
const path = require('path');
const { app } = require('electron');

const { parseConfig, detectCountry, endpointHost, sanitizeTunnelName, readConfigText } = require('./config');

function rootDir() {
  return path.join(app.getPath('userData'), 'ShineVPN');
}

function configsDir() {
  const d = path.join(rootDir(), 'configs');
  fs.mkdirSync(d, { recursive: true });
  return d;
}

function indexPath() {
  return path.join(rootDir(), 'index.json');
}

function settingsPath() {
  return path.join(rootDir(), 'settings.json');
}

function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (_) {
    return fallback;
  }
}

function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(value, null, 2), 'utf8');
  fs.renameSync(tmp, file);
}

function loadIndex() {
  return readJson(indexPath(), { servers: {} });
}

function saveIndex(index) {
  writeJson(indexPath(), index);
}

/**
 * Extensions we accept without having to inspect the file first. Anything
 * outside this list is still imported if it parses as a WireGuard config, but
 * the content check happens before the copy so a stray .exe is never stored.
 *
 * Notepad saves as .txt, some providers ship .ini, and a file with no
 * extension at all still works if its contents parse. What decides is content.
 */
const CONFIG_EXTENSIONS = new Set(['.conf', '.cfg', '.ini', '.txt', '']);

function isConfigFile(f) {
  return CONFIG_EXTENSIONS.has(path.extname(String(f || '')).toLowerCase());
}

// Deliberately no kill switch: on Windows a correct one has to rewrite the
// routing table, and a crash before it is undone leaves the machine without
// a network until a reboot. See README -> "Not implemented on purpose".
const DEFAULT_SETTINGS = {
  lastServerId: null,
  startWithWindows: false,
  showNotifications: true,
};

function getSettings() {
  return { ...DEFAULT_SETTINGS, ...readJson(settingsPath(), {}) };
}

function setSettings(patch) {
  const next = { ...getSettings(), ...patch };
  writeJson(settingsPath(), next);
  return next;
}

/** Read one stored config back into a rich record. */
function describe(file) {
  const base = path.basename(file);
  const id = sanitizeTunnelName(base);
  let text = '';
  try {
    text = readConfigText(file);
  } catch (_) {
    return null;
  }

  const index = loadIndex();
  const binding = index.servers[id] || {};
  const parsed = parseConfig(text);
  const detected = detectCountry(text, base);
  const countryCode = binding.country || detected || null;

  let stats = { size: 0, mtime: 0 };
  try {
    const s = fs.statSync(file);
    stats = { size: s.size, mtime: s.mtimeMs };
  } catch (_) { /* ignore */ }

  const peers = parsed.peers.length;
  const endpoint = endpointHost(text);

  return {
    id,
    file,
    name: path.basename(base, path.extname(base)),
    country: countryCode,
    countryDetected: !binding.country && !!detected,
    endpoint,
    peers,
    hasDns: !!(parsed.interface.DNS || parsed.interface.dns),
    importedAt: binding.importedAt || stats.mtime,
    updatedAt: stats.mtime,
    size: stats.size,
  };
}

function listConfigs() {
  const dir = configsDir();
  let files = [];
  try {
    files = fs.readdirSync(dir).filter(isConfigFile);
  } catch (_) {
    return [];
  }
  return files
    .map((f) => describe(path.join(dir, f)))
    .filter(Boolean)
    .sort((a, b) => a.name.localeCompare(b.name));
}

function configPathFor(id) {
  const dir = configsDir();
  const files = fs.readdirSync(dir).filter(isConfigFile);
  for (const f of files) {
    if (sanitizeTunnelName(f) === id) return path.join(dir, f);
  }
  return null;
}

/**
 * Copy configs into the store. Rejects anything that is not a WireGuard
 * config so a stray file cannot end up being handed to the VPN service.
 *
 * The extension is only a hint: what decides is the content.
 */
function importFiles(sourcePaths) {
  const dir = configsDir();
  const results = [];
  const index = loadIndex();

  for (const src of sourcePaths || []) {
    let stat;
    try {
      stat = fs.statSync(src);
    } catch (_) {
      results.push({ ok: false, file: src, error: 'File not found.' });
      continue;
    }

    if (stat.isDirectory()) {
      let kids = [];
      try {
        kids = fs.readdirSync(src).filter(isConfigFile);
      } catch (_) { /* ignore */ }
      const nested = importFiles(kids.map((k) => path.join(src, k)));
      results.push(...nested);
      continue;
    }

    if (!isConfigFile(src)) {
      results.push({ ok: false, file: src, error: 'That does not look like a config file.' });
      continue;
    }

    let text;
    try {
      text = readConfigText(src);
    } catch (e) {
      results.push({ ok: false, file: src, error: 'Could not read file.' });
      continue;
    }

    const parsed = parseConfig(text);
    if (!parsed.interface || Object.keys(parsed.interface).length === 0) {
      results.push({ ok: false, file: src, error: 'No [Interface] section, so this is not a WireGuard config.' });
      continue;
    }
    if (!parsed.peers.length) {
      results.push({ ok: false, file: src, error: 'No [Peer] section, so this is not a WireGuard config.' });
      continue;
    }

    // Never overwrite an existing config silently: give it a unique name.
    const wanted = path.basename(src);
    let target = path.join(dir, wanted);
    if (fs.existsSync(target) && readConfigText(target) !== text) {
      const stem = path.basename(wanted, path.extname(wanted));
      let n = 2;
      while (fs.existsSync(path.join(dir, `${stem}-${n}.conf`))) n++;
      target = path.join(dir, `${stem}-${n}.conf`);
    } else if (fs.existsSync(target)) {
      // Identical file already imported.
      const id = sanitizeTunnelName(path.basename(target));
      results.push({ ok: true, file: target, id, duplicate: true, country: index.servers[id] ? index.servers[id].country : detectCountry(text, wanted) });
      continue;
    }

    fs.writeFileSync(target, text, 'utf8');

    const id = sanitizeTunnelName(path.basename(target));
    const detected = detectCountry(text, path.basename(target));
    index.servers[id] = {
      country: (index.servers[id] && index.servers[id].country) || detected || null,
      importedAt: Date.now(),
    };
    saveIndex(index);

    results.push({ ok: true, file: target, id, country: index.servers[id].country });
  }

  return results;
}

function removeConfig(id) {
  const file = configPathFor(id);
  if (!file) return false;
  try {
    fs.unlinkSync(file);
  } catch (_) {
    return false;
  }
  const index = loadIndex();
  delete index.servers[id];
  saveIndex(index);
  return true;
}

function setCountry(id, code) {
  const index = loadIndex();
  if (!index.servers[id]) index.servers[id] = { importedAt: Date.now() };
  index.servers[id].country = code || null;
  saveIndex(index);
  return describe(configPathFor(id));
}

module.exports = {
  rootDir,
  configsDir,
  getSettings,
  setSettings,
  listConfigs,
  configPathFor,
  describe,
  importFiles,
  removeConfig,
  setCountry,
};
