'use strict';

/**
 * WireGuard for Windows backend.
 *
 * Shine VPN is a "bring your own config" client: it ships no servers of its
 * own. When you press Connect it drives the official WireGuard for Windows
 * service (`wireguard.exe /installtunnelservice`) and then observes the real
 * tunnel adapter for state, address and throughput.
 *
 * Everything reported to the UI therefore comes from the OS, not from us.
 */

const { execFile, execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const { parseConfig, sanitizeTunnelName, validateForWindows, readConfigText } = require('./config');

/** Well-known install locations, plus PATH. */
const CANDIDATE_PATHS = [
  path.join(process.env['ProgramFiles'] || 'C:\\Program Files', 'WireGuard', 'wireguard.exe'),
  path.join(process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'WireGuard', 'wireguard.exe'),
  'C:\\Program Files\\WireGuard\\wireguard.exe',
];

let cachedExePath;
let cachedAt = 0;

/** Locate wireguard.exe. Cached for 10s so the UI can poll cheaply. */
function findWireGuard(force) {
  const now = Date.now();
  if (!force && cachedExePath !== undefined && now - cachedAt < 10000) return cachedExePath;
  cachedAt = now;

  for (const p of CANDIDATE_PATHS) {
    try {
      if (fs.existsSync(p)) {
        cachedExePath = p;
        return p;
      }
    } catch (_) { /* ignore */ }
  }
  try {
    const where = execFileSync('where.exe', ['wireguard.exe'], { windowsHide: true, encoding: 'utf8' });
    const first = String(where).split(/\r?\n/).map((s) => s.trim()).find(Boolean);
    if (first) {
      cachedExePath = first;
      return first;
    }
  } catch (_) { /* not on PATH */ }

  cachedExePath = null;
  return null;
}

function isInstalled() {
  return findWireGuard() !== null;
}

/** True when this process is already running elevated. */
function isElevated() {
  try {
    execFileSync('net', ['session'], { stdio: 'ignore', windowsHide: true });
    return true;
  } catch (_) {
    return false;
  }
}

/** Run a PowerShell one-liner and return stdout. */
function ps(script, opts) {
  return new Promise((resolve, reject) => {
    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script],
      { windowsHide: true, maxBuffer: 8 * 1024 * 1024, ...(opts || {}) },
      (err, stdout, stderr) => {
        if (err) {
          const e = new Error((stderr || stdout || err.message || '').toString().trim());
          e.code = err.code;
          e.stdout = String(stdout || '');
          reject(e);
        } else {
          resolve(String(stdout || ''));
        }
      }
    );
  });
}

/**
 * Run something that needs administrator rights by asking PowerShell to
 * start it with `-Verb RunAs`. `-Wait` keeps us in the loop so the caller
 * sees the real exit code, and cancelling the UAC prompt surfaces as an
 * error we can turn into "cancelled".
 */
function runElevated(file, args) {
  const argList = (args || []).map((a) => `'${String(a).replace(/'/g, "''")}'`).join(',');
  const script =
    `try { $p = Start-Process -FilePath '${file.replace(/'/g, "''")}' ` +
    (argList ? `-ArgumentList @(${argList}) ` : '') +
    `-Verb RunAs -Wait -PassThru -ErrorAction Stop; ` +
    `Write-Output $p.ExitCode } catch { Write-Error $_.Exception.Message; exit 1 }`;
  return ps(script).then((out) => {
    const text = String(out).trim();
    if (/canceled|cancelled|The operation was canceled/i.test(text)) {
      const e = new Error('Administrator permission was declined.');
      e.cancelled = true;
      throw e;
    }
    const m = text.match(/-?\d+/);
    return m ? parseInt(m[0], 10) : 0;
  });
}

/**
 * Strip the keys WireGuard for Windows does not understand (they are Linux
 * only) rather than failing the import - most exported configs contain them.
 */
function windowsFriendly(confPath) {
  const raw = readConfigText(confPath);
  const supported = {
    interface: ['privatekey', 'address', 'dns', 'mtu', 'table'],
    peer: ['publickey', 'presharedkey', 'allowedips', 'endpoint', 'persistentkeepalive'],
  };
  const out = [];
  let section = null;
  const dropped = [];
  for (const line of raw.split(/\r?\n/)) {
    const s = line.trim();
    const sec = s.match(/^\[(.+)\]$/);
    if (sec) {
      section = sec[1].trim().toLowerCase();
      out.push(line);
      continue;
    }
    const kv = s.match(/^([A-Za-z0-9]+)\s*=\s*(.*)$/);
    if (kv && section && (section === 'interface' || section === 'peer')) {
      const key = kv[1].toLowerCase();
      if (!supported[section].includes(key)) {
        dropped.push(kv[1]);
        continue;
      }
    }
    out.push(line);
  }
  return { text: out.join('\n'), dropped };
}

/** Install (connect) a tunnel. Needs administrator rights. */
async function connect(configFile) {
  const exe = findWireGuard(true);
  if (!exe) {
    const e = new Error('WireGuard for Windows is not installed.');
    e.code = 'NOT_INSTALLED';
    throw e;
  }

  const check = validateForWindows(parseConfig(readConfigText(configFile)));
  if (!check.ok) {
    const e = new Error(check.errors.join('\n'));
    e.code = 'INVALID_CONFIG';
    throw e;
  }

  // Hand WireGuard a copy that only uses keys it understands.
  const { text, dropped } = windowsFriendly(configFile);
  const friendlyPath = path.join(path.dirname(configFile), '.' + path.basename(configFile) + '.wg');
  fs.writeFileSync(friendlyPath, text, 'utf8');

  const tunnelName = sanitizeTunnelName(path.basename(configFile));

  let code;
  if (isElevated()) {
    code = await new Promise((resolve, reject) => {
      execFile(exe, ['/installtunnelservice', friendlyPath], { windowsHide: true }, (err) =>
        resolve(err && typeof err.code === 'number' ? err.code : 0)
      );
    });
  } else {
    code = await runElevated(exe, ['/installtunnelservice', friendlyPath]);
  }

  try { fs.unlinkSync(friendlyPath); } catch (_) { /* already gone */ }

  if (code !== 0) {
    const e = new Error('WireGuard refused the tunnel (exit code ' + code + ').');
    e.code = 'INSTALL_FAILED';
    throw e;
  }

  return { tunnelName, dropped };
}

/** Remove (disconnect) a tunnel. Needs administrator rights. */
async function disconnect(tunnelName) {
  const exe = findWireGuard(true);
  if (!exe) return false;

  const name = sanitizeTunnelName(tunnelName);
  let code;
  if (isElevated()) {
    code = await new Promise((resolve) => {
      execFile(exe, ['/uninstalltunnelservice', name], { windowsHide: true }, (err) =>
        resolve(err && typeof err.code === 'number' ? err.code : 0)
      );
    });
  } else {
    code = await runElevated(exe, ['/uninstalltunnelservice', name]);
  }
  return code === 0;
}

/** Read live state for a tunnel adapter straight out of the network stack. */
async function query(tunnelName) {
  const name = sanitizeTunnelName(tunnelName);
  const safe = name.replace(/'/g, "''");
  const script = `
    $ErrorActionPreference = 'SilentlyContinue'
    $a = Get-NetAdapter -Name '${safe}' | Select-Object -First 1
    if (-not $a) { Write-Output 'ABSENT'; exit 0 }
    $ip = (Get-NetIPAddress -InterfaceIndex $a.ifIndex -AddressFamily IPv4 -ErrorAction SilentlyContinue |
            Where-Object { $_.IPAddress -notlike '169.254.*' } | Select-Object -First 1).IPAddress
    $st = Get-NetAdapterStatistics -Name '${safe}' -ErrorAction SilentlyContinue
    $dns = (Get-DnsClientServerAddress -InterfaceIndex $a.ifIndex -AddressFamily IPv4 -ErrorAction SilentlyContinue |
            Select-Object -First 1).ServerAddresses -join ','
    Write-Output ('STATE=' + $a.Status)
    Write-Output ('IP=' + $ip)
    Write-Output ('RX=' + $(if ($st) { $st.ReceivedBytes } else { 0 }))
    Write-Output ('TX=' + $(if ($st) { $st.SentBytes } else { 0 }))
    Write-Output ('DNS=' + $dns)
    Write-Output ('LINK=' + $a.LinkSpeed)
  `;
  try {
    const out = await ps(script);
    const r = { present: false, status: 'absent', ip: '', rx: 0, tx: 0, dns: '', link: '' };
    for (const line of out.split(/\r?\n/)) {
      const i = line.indexOf('=');
      if (i < 0) continue;
      const k = line.slice(0, i).trim();
      const v = line.slice(i + 1).trim();
      if (k === 'STATE') {
        r.present = v.toLowerCase() !== 'absent';
        r.status = v;
      } else if (k === 'IP') r.ip = v;
      else if (k === 'RX') r.rx = Number(v) || 0;
      else if (k === 'TX') r.tx = Number(v) || 0;
      else if (k === 'DNS') r.dns = v;
      else if (k === 'LINK') r.link = v;
    }
    return r;
  } catch (_) {
    return { present: false, status: 'absent', ip: '', rx: 0, tx: 0, dns: '', link: '' };
  }
}

/** Every WireGuard tunnel currently installed on this machine. */
async function listTunnels() {
  try {
    const out = await ps(`Get-Service -Name 'WireGuardTunnel*' -ErrorAction SilentlyContinue | ForEach-Object { $_.Name }`);
    return out
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean)
      .map((s) => s.replace(/^WireGuardTunnel\$/, ''));
  } catch (_) {
    return [];
  }
}

module.exports = { findWireGuard, isInstalled, isElevated, connect, disconnect, query, listTunnels, ps, runElevated };
