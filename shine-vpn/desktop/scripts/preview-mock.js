'use strict';

/**
 * Browser preview only - never loaded by the packaged app.
 *
 * The real preload exposes `window.shine`; this fakes it so the renderer can
 * be opened in an ordinary browser and inspected without WireGuard, Windows
 * or administrator rights.
 */

const COUNTRIES = window.__COUNTRIES__;

const MOCK_CONFIGS = [
  {
    id: 'de-fra-01',
    name: 'de-fra-01',
    country: 'DE',
    countryDetected: true,
    endpoint: 'de-fra-01.example.net',
    peers: 1,
    hasDns: true,
    importedAt: Date.now() - 86400000,
    updatedAt: Date.now() - 86400000,
    size: 612,
  },
  {
    id: 'jp-tyo-02',
    name: 'jp-tyo-02',
    country: 'JP',
    countryDetected: true,
    endpoint: 'jp-tyo-02.example.net',
    peers: 1,
    hasDns: true,
    importedAt: Date.now() - 43200000,
    updatedAt: Date.now() - 43200000,
    size: 598,
  },
  {
    id: 'us-nyc-04',
    name: 'us-nyc-04',
    country: 'US',
    countryDetected: false,
    endpoint: 'us-nyc-04.example.net',
    peers: 2,
    hasDns: true,
    importedAt: Date.now() - 7200000,
    updatedAt: Date.now() - 7200000,
    size: 804,
  },
];

const listeners = [];
let status = {
  phase: 'disconnected',
  serverId: null,
  country: null,
  tunnelName: null,
  ip: '',
  dns: '',
  link: '',
  rx: 0,
  tx: 0,
  rxRate: 0,
  txRate: 0,
  startedAt: null,
  duration: 0,
  error: null,
  warnings: [],
  protected: false,
};

let settings = { lastServerId: 'de-fra-01', startWithWindows: false, showNotifications: true };
let tick = null;

function push() {
  status = { ...status, duration: status.startedAt ? Math.floor((Date.now() - status.startedAt) / 1000) : 0 };
  listeners.forEach((cb) => cb(status));
}

function startTicking() {
  stopTicking();
  let rx = 420000;
  let tx = 90000;
  tick = setInterval(() => {
    rx += 60000 + Math.random() * 400000;
    tx += 12000 + Math.random() * 60000;
    status = { ...status, rx, tx, rxRate: 60000 + Math.random() * 400000, txRate: 12000 + Math.random() * 60000 };
    push();
  }, 1000);
}

function stopTicking() {
  if (tick) clearInterval(tick);
  tick = null;
}

window.shine = {
  countries: COUNTRIES,

  getPathForFile: () => null,

  onStatus(cb) {
    listeners.push(cb);
    return () => {};
  },

  async bootstrap() {
    return {
      countries: COUNTRIES,
      settings,
      status,
      wireguard: { installed: true, path: 'C:\\Program Files\\WireGuard\\wireguard.exe', elevated: false },
      configs: MOCK_CONFIGS,
    };
  },

  async getStatus() {
    return status;
  },

  async connect(serverId) {
    status = { ...status, phase: 'connecting', serverId, error: null, warnings: [] };
    push();
    await new Promise((r) => setTimeout(r, 1600));
    const record = MOCK_CONFIGS.find((c) => c.id === serverId);
    status = {
      ...status,
      phase: 'connected',
      country: record ? record.country : null,
      ip: '10.66.4.21',
      dns: '10.66.0.1',
      link: '1 Gbps',
      startedAt: Date.now(),
      error: null,
    };
    startTicking();
    push();
    return status;
  },

  async disconnect() {
    status = { ...status, phase: 'disconnecting' };
    push();
    await new Promise((r) => setTimeout(r, 900));
    stopTicking();
    status = {
      ...status,
      phase: 'disconnected',
      serverId: null,
      country: null,
      ip: '',
      rx: 0,
      tx: 0,
      rxRate: 0,
      txRate: 0,
      startedAt: null,
      error: null,
    };
    push();
    return status;
  },

  async listConfigs() {
    return MOCK_CONFIGS;
  },

  async importDialog() {
    return [];
  },

  async importPaths() {
    return [];
  },

  async removeConfig() {
    return true;
  },

  async setCountry(id, code) {
    return MOCK_CONFIGS.find((c) => c.id === id) || null;
  },

  async measureLatency(id) {
    await new Promise((r) => setTimeout(r, 400));
    return { 'de-fra-01': 14, 'jp-tyo-02': 112, 'us-nyc-04': 86 }[id] || 40;
  },

  async getSettings() {
    return settings;
  },

  async setSettings(patch) {
    settings = { ...settings, ...patch };
    return settings;
  },

  async wireguard() {
    return { installed: true, path: 'C:\\Program Files\\WireGuard\\wireguard.exe', elevated: false };
  },

  async openConfigs() {},
  async reveal() {},
  async openExternal() {},
  async downloadWireGuard() {},
};
