'use strict';

/**
 * The only bridge between the page and the machine.
 *
 * The renderer runs with contextIsolation on and no Node access; everything
 * it can do goes through these wrappers, which unwrap the main process's
 * `{ ok, data }` envelope into plain values or thrown errors.
 */

const { contextBridge, ipcRenderer, webUtils } = require('electron');
const { countries } = require('../shared/countries.json');

async function invoke(channel, ...args) {
  const res = await ipcRenderer.invoke(channel, ...args);
  if (res && res.ok) return res.data;
  const err = new Error(res ? res.error : 'No response from the app.');
  if (res) {
    err.code = res.code;
    err.cancelled = res.cancelled;
  }
  throw err;
}

contextBridge.exposeInMainWorld('shine', {
  /** Full ISO country list, used for the picker and for assigning configs. */
  countries,

  /** Drag & drop needs a real path, which only the preload can resolve. */
  getPathForFile(file) {
    try {
      return webUtils.getPathForFile(file);
    } catch (_) {
      return null;
    }
  },

  /** Subscribe to pushed connection status. Returns an unsubscribe fn. */
  onStatus(callback) {
    const handler = (_event, status) => callback(status);
    ipcRenderer.on('vpn:status', handler);
    return () => ipcRenderer.removeListener('vpn:status', handler);
  },

  bootstrap: () => invoke('vpn:bootstrap'),
  getStatus: () => invoke('vpn:status'),
  connect: (serverId) => invoke('vpn:connect', serverId),
  disconnect: () => invoke('vpn:disconnect'),

  listConfigs: () => invoke('vpn:list'),
  importDialog: () => invoke('vpn:import-dialog'),
  importPaths: (paths) => invoke('vpn:import-paths', paths),
  removeConfig: (id) => invoke('vpn:remove', id),
  setCountry: (id, code) => invoke('vpn:set-country', id, code),
  measureLatency: (serverId) => invoke('vpn:latency', serverId),

  getSettings: () => invoke('vpn:settings-get'),
  setSettings: (patch) => invoke('vpn:settings-set', patch),

  wireguard: () => invoke('vpn:wireguard'),
  openConfigs: () => invoke('vpn:open-configs'),
  reveal: (p) => invoke('vpn:reveal', p),
  openExternal: (url) => invoke('vpn:open-external', url),
  downloadWireGuard: () => invoke('vpn:download-wireguard'),
});
