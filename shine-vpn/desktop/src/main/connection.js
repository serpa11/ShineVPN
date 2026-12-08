'use strict';

/**
 * Connection state machine.
 *
 * Phases: disconnected -> connecting -> connected -> disconnecting -> disconnected
 *
 * Every fact in the status blob is measured from the OS (adapter state,
 * addresses, byte counters) - the UI never guesses at whether you are
 * protected.
 */

const { EventEmitter } = require('events');
const store = require('./store');
const wg = require('./wireguard');
const { ping } = require('./latency');

const CONNECT_TIMEOUT_MS = 25000;
const POLL_MS = 1000;

class Connection extends EventEmitter {
  constructor() {
    super();
    this.state = {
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
    };
    this.timer = null;
    this.pollHandle = null;
    this.lastSample = null;
    this.busy = false;
  }

  status() {
    const s = { ...this.state };
    s.duration = s.startedAt ? Math.max(0, Math.floor((Date.now() - s.startedAt) / 1000)) : 0;
    s.protected = s.phase === 'connected';
    return s;
  }

  publish() {
    this.emit('status', this.status());
  }

  set(patch) {
    this.state = { ...this.state, ...patch };
    this.publish();
  }

  /** Connect to a stored config by id. */
  async connect(serverId) {
    if (this.busy) return this.status();
    this.busy = true;

    try {
      const file = store.configPathFor(serverId);
      if (!file) throw Object.assign(new Error('That config is no longer imported.'), { code: 'MISSING' });

      const record = store.describe(file);
      this.set({
        phase: 'connecting',
        serverId,
        country: record ? record.country : null,
        error: null,
        warnings: [],
        ip: '',
        rx: 0,
        tx: 0,
        rxRate: 0,
        txRate: 0,
        startedAt: null,
        duration: 0,
      });

      const { tunnelName, dropped } = await wg.connect(file);
      this.state.tunnelName = tunnelName;
      if (dropped && dropped.length) {
        this.state.warnings = [`${dropped.join(', ')} ignored because Windows does not support it.`];
      }

      // Wait for the adapter to come up before claiming we are protected.
      const deadline = Date.now() + CONNECT_TIMEOUT_MS;
      let up = false;
      while (Date.now() < deadline) {
        const q = await wg.query(tunnelName);
        if (q.present && /up/i.test(q.status)) {
          up = true;
          this.lastSample = { rx: q.rx, tx: q.tx, at: Date.now() };
          this.set({
            phase: 'connected',
            ip: q.ip,
            dns: q.dns,
            link: q.link,
            rx: q.rx,
            tx: q.tx,
            startedAt: Date.now(),
            error: null,
          });
          break;
        }
        await sleep(500);
      }

      if (!up) {
        await wg.disconnect(tunnelName).catch(() => {});
        throw Object.assign(
          new Error('The tunnel did not come up. Check the config and try again.'),
          { code: 'TIMEOUT' }
        );
      }

      store.setSettings({ lastServerId: serverId });
      this.startPolling();
      return this.status();
    } catch (err) {
      const message = err && err.message ? err.message : 'Could not connect.';
      this.set({
        phase: 'error',
        error: message,
        errorCode: (err && err.code) || 'UNKNOWN',
        ip: '',
        startedAt: null,
        tunnelName: null,
      });
      // Let the UI show the failure, then settle back to a clean state.
      clearTimeout(this.timer);
      this.timer = setTimeout(() => {
        if (this.state.phase === 'error') this.set({ phase: 'disconnected', error: message });
      }, 6000);
      return this.status();
    } finally {
      this.busy = false;
    }
  }

  async disconnect() {
    if (this.busy) return this.status();
    this.busy = true;
    try {
      const tunnelName = this.state.tunnelName;
      this.set({ phase: 'disconnecting' });
      this.stopPolling();
      if (tunnelName) await wg.disconnect(tunnelName);

      // The adapter can linger a moment after the service is removed.
      const deadline = Date.now() + 8000;
      while (Date.now() < deadline) {
        const q = tunnelName ? await wg.query(tunnelName) : { present: false };
        if (!q.present) break;
        await sleep(300);
      }

      this.set({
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
      });
      return this.status();
    } catch (err) {
      this.set({
        phase: 'disconnected',
        error: err && err.message ? err.message : 'Could not disconnect cleanly.',
      });
      return this.status();
    } finally {
      this.busy = false;
    }
  }

  startPolling() {
    this.stopPolling();
    this.pollHandle = setInterval(() => this.poll(), POLL_MS);
  }

  stopPolling() {
    if (this.pollHandle) clearInterval(this.pollHandle);
    this.pollHandle = null;
  }

  async poll() {
    const tunnelName = this.state.tunnelName;
    if (!tunnelName) return;

    const q = await wg.query(tunnelName);

    if (!q.present) {
      // The tunnel vanished underneath us - report it honestly.
      this.stopPolling();
      this.set({
        phase: 'disconnected',
        serverId: null,
        country: null,
        tunnelName: null,
        ip: '',
        rx: 0,
        tx: 0,
        rxRate: 0,
        txRate: 0,
        startedAt: null,
        error: 'The tunnel stopped unexpectedly.',
      });
      return;
    }

    const now = Date.now();
    let rxRate = this.state.rxRate;
    let txRate = this.state.txRate;
    if (this.lastSample) {
      const dt = (now - this.lastSample.at) / 1000;
      if (dt >= 0.8) {
        rxRate = Math.max(0, Math.round((q.rx - this.lastSample.rx) / dt));
        txRate = Math.max(0, Math.round((q.tx - this.lastSample.tx) / dt));
        this.lastSample = { rx: q.rx, tx: q.tx, at: now };
      }
    } else {
      this.lastSample = { rx: q.rx, tx: q.tx, at: now };
    }

    const patch = { rx: q.rx, tx: q.tx, rxRate, txRate, ip: q.ip, dns: q.dns, link: q.link };
    if (this.state.phase !== 'connected' && /up/i.test(q.status)) patch.phase = 'connected';
    this.set(patch);
  }

  /** Latency for one config's endpoint (null when ICMP is blocked). */
  measureLatency(serverId) {
    const file = store.configPathFor(serverId);
    if (!file) return Promise.resolve(null);
    let host = null;
    try {
      host = require('./config').endpointHost(require('./config').readConfigText(file));
    } catch (_) { /* ignore */ }
    return ping(host);
  }

  dispose() {
    this.stopPolling();
    clearTimeout(this.timer);
  }
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

module.exports = { Connection };
