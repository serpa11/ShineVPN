'use strict';

/**
 * Shine VPN - Windows main process.
 *
 * Owns the window, the IPC surface and the connection state machine. The
 * renderer is pure presentation: it cannot touch the filesystem, spawn
 * processes or read configs directly.
 */

const { app, BrowserWindow, ipcMain, dialog, shell, Notification } = require('electron');
const path = require('path');
const fs = require('fs');

const store = require('./store');
const wg = require('./wireguard');
const { Connection } = require('./connection');
const { countries } = require('../shared/countries.json');

const isDev = process.argv.includes('--dev');

let mainWindow = null;
let busy = false;

const connection = new Connection();

function send(channel, payload) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send(channel, payload);
  }
}

connection.on('status', (status) => send('vpn:status', status));

function notify(title, body) {
  const settings = store.getSettings();
  if (!settings.showNotifications) return;
  try {
    if (Notification.isSupported()) new Notification({ title, body, silent: false }).show();
  } catch (_) { /* notifications are cosmetic */ }
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1120,
    height: 740,
    minWidth: 900,
    minHeight: 620,
    show: false,
    backgroundColor: '#000000',
    title: 'Shine VPN',
    titleBarStyle: 'hidden',
    titleBarOverlay: { color: '#00000000', symbolColor: '#ffffff', height: 44 },
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      spellcheck: false,
    },
  });

  mainWindow.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));

  // Surface renderer errors on stdout - the only way to see them when the
  // window is not being watched.
  mainWindow.webContents.on('did-finish-load', () => console.log('[shine] renderer loaded'));
  mainWindow.webContents.on('did-fail-load', (_e, code, desc) => {
    console.error(`[shine] renderer failed to load: ${code} ${desc}`);
  });
  mainWindow.webContents.on('console-message', (_e, level, message, line, sourceId) => {
    if (level >= 3) console.error(`[shine:renderer] ${message} (${sourceId}:${line})`);
    else if (isDev) console.log(`[shine:renderer] ${message}`);
  });

  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
    if (isDev) mainWindow.webContents.openDevTools({ mode: 'right' });
  });

  // Everything opens in the user's default browser, never inside the app.
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: 'deny' };
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

/* ------------------------------------------------------------------ IPC */

function handle(channel, fn) {
  ipcMain.handle(channel, async (_event, ...args) => {
    try {
      return { ok: true, data: await fn(...args) };
    } catch (err) {
      return {
        ok: false,
        error: err && err.message ? err.message : String(err),
        code: (err && err.code) || 'ERROR',
        cancelled: !!(err && err.cancelled),
      };
    }
  });
}

function registerIpc() {
  handle('vpn:bootstrap', () => ({
    countries,
    settings: store.getSettings(),
    status: connection.status(),
    wireguard: wireguardInfo(),
    configs: store.listConfigs(),
  }));

  handle('vpn:status', () => connection.status());

  handle('vpn:connect', async (serverId) => {
    if (busy) return connection.status();
    busy = true;
    try {
      const status = await connection.connect(serverId);
      if (status.phase === 'connected') {
        const record = store.listConfigs().find((c) => c.id === serverId);
        notify('Connected', record ? `${record.name} is active.` : 'Tunnel is up.');
      } else if (status.phase === 'error' && status.error) {
        notify('Connection failed', status.error);
      }
      return status;
    } finally {
      busy = false;
    }
  });

  handle('vpn:disconnect', async () => {
    if (busy) return connection.status();
    busy = true;
    try {
      const status = await connection.disconnect();
      notify('Disconnected', 'Your traffic is no longer going through the tunnel.');
      return status;
    } finally {
      busy = false;
    }
  });

  handle('vpn:list', () => store.listConfigs());

  handle('vpn:import-dialog', async () => {
    const result = await dialog.showOpenDialog(mainWindow, {
      title: 'Import WireGuard configs',
      properties: ['openFile', 'multiSelections'],
      // The extension is only a hint; store.importFiles decides on content.
      filters: [
        { name: 'WireGuard configs', extensions: ['conf', 'cfg', 'ini', 'txt'] },
        { name: 'All files', extensions: ['*'] },
      ],
    });
    if (result.canceled || !result.filePaths.length) return [];
    return store.importFiles(result.filePaths);
  });

  handle('vpn:import-paths', (paths) => store.importFiles(Array.isArray(paths) ? paths : [paths]));

  handle('vpn:remove', (id) => {
    const status = connection.status();
    if (status.serverId === id && status.phase !== 'disconnected') {
      throw new Error('Disconnect before removing this server.');
    }
    return store.removeConfig(id);
  });

  handle('vpn:set-country', (id, code) => store.setCountry(id, code));

  handle('vpn:latency', (id) => connection.measureLatency(id));

  handle('vpn:settings-get', () => store.getSettings());

  handle('vpn:settings-set', (patch) => {
    const next = store.setSettings(patch || {});
    if (patch && 'startWithWindows' in patch) {
      app.setLoginItemSettings({ openAtLogin: !!next.startWithWindows });
    }
    return next;
  });

  handle('vpn:wireguard', () => wireguardInfo());

  handle('vpn:open-configs', () => {
    const dir = store.configsDir();
    shell.openPath(dir);
    return dir;
  });

  handle('vpn:reveal', (p) => {
    if (p && fs.existsSync(p)) shell.showItemInFolder(p);
    return true;
  });

  handle('vpn:open-external', (url) => {
    if (typeof url === 'string' && /^https?:\/\//i.test(url)) shell.openExternal(url);
    return true;
  });

  handle('vpn:download-wireguard', () => {
    shell.openExternal('https://www.wireguard.com/install/');
    return true;
  });
}

function wireguardInfo() {
  const exe = wg.findWireGuard();
  return { installed: !!exe, path: exe || null, elevated: wg.isElevated() };
}

/* ------------------------------------------------------- lifecycle */

async function adoptExistingTunnel() {
  // If a tunnel is already running (left up from a previous session, or
  // managed outside the app) adopt it rather than lying about the state.
  const tunnels = await wg.listTunnels();
  if (!tunnels.length) return;

  const configs = store.listConfigs();
  for (const tunnel of tunnels) {
    const match = configs.find((c) => c.id === tunnel);
    if (!match) continue;
    const q = await wg.query(tunnel);
    if (q.present && /up/i.test(q.status)) {
      connection.state.tunnelName = tunnel;
      connection.state.serverId = match.id;
      connection.state.country = match.country;
      connection.state.phase = 'connected';
      connection.state.ip = q.ip;
      connection.state.dns = q.dns;
      connection.state.link = q.link;
      connection.state.rx = q.rx;
      connection.state.tx = q.tx;
      connection.state.startedAt = Date.now();
      connection.lastSample = { rx: q.rx, tx: q.tx, at: Date.now() };
      connection.startPolling();
      connection.publish();
      return;
    }
  }
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(async () => {
    // Match the OS-level login item with the stored preference on launch.
    try {
      app.setLoginItemSettings({ openAtLogin: !!store.getSettings().startWithWindows });
    } catch (_) { /* ignore */ }

    registerIpc();
    createWindow();
    await adoptExistingTunnel();
  });

  app.on('window-all-closed', () => {
    app.quit();
  });

  app.on('before-quit', () => {
    connection.dispose();
  });
}
