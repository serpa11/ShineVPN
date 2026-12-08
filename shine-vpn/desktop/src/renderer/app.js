'use strict';

/* ==========================================================================
   Shine VPN - renderer
   Pure presentation. Every fact it shows arrives over the preload bridge.
   ========================================================================== */

const api = window.shine;

const $ = (sel, root) => (root || document).querySelector(sel);
const $$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));

const state = {
  view: 'connect',
  status: null,
  configs: [],
  settings: {},
  wg: null,
  countries: [],
  byCode: new Map(),
  search: '',
  expanded: new Set(),
  selectedId: null,
  latency: new Map(),
  latencyPending: new Set(),
  busy: false,
};

/* ------------------------------------------------------------- utilities */

function fmtBytes(n) {
  if (!n || n < 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let i = 0;
  let v = n;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v < 10 && i > 0 ? v.toFixed(1) : Math.round(v)} ${units[i]}`;
}

function fmtRate(bytesPerSecond) {
  if (!bytesPerSecond) return '0 B/s';
  return `${fmtBytes(bytesPerSecond)}/s`;
}

function fmtDuration(seconds) {
  if (!seconds || seconds < 0) return '0:00';
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = Math.floor(seconds % 60);
  const pad = (x) => String(x).padStart(2, '0');
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
}

function countryOf(code) {
  return code ? state.byCode.get(code) || null : null;
}

function countryName(code) {
  const c = countryOf(code);
  return c ? c.name : code || 'Unknown';
}

/** A flag image that degrades to a two-letter badge if the SVG is missing. */
function flagEl(code, cls) {
  if (!code) {
    const span = document.createElement('span');
    span.className = `flag-fallback${cls ? ' ' + cls : ''}`;
    span.textContent = '?';
    return span;
  }
  const img = document.createElement('img');
  img.className = `flag${cls ? ' ' + cls : ''}`;
  img.alt = '';
  img.draggable = false;
  img.src = `flags/${code.toLowerCase()}.svg`;
  img.onerror = () => {
    const span = document.createElement('span');
    span.className = `flag-fallback${cls ? ' ' + cls : ''}`;
    span.textContent = code;
    if (img.parentNode) img.parentNode.replaceChild(span, img);
  };
  return img;
}

function toast(message, isError) {
  const wrap = $('#toastWrap');
  const el = document.createElement('div');
  el.className = 'toast' + (isError ? ' is-error' : '');
  el.textContent = message;
  wrap.appendChild(el);
  setTimeout(() => {
    el.style.transition = 'opacity .25s ease, transform .25s ease';
    el.style.opacity = '0';
    el.style.transform = 'translateY(6px)';
    setTimeout(() => el.remove(), 260);
  }, isError ? 5200 : 3200);
}

function selectedConfig() {
  return state.configs.find((c) => c.id === state.selectedId) || null;
}

function configsFor(code) {
  return state.configs.filter((c) => c.country === code);
}

/* ------------------------------------------------------------ navigation */

function setView(view) {
  state.view = view;
  try {
    if (location.hash !== '#' + view) history.replaceState(null, '', '#' + view);
  } catch (_) { /* file:// URLs can be picky - the view still switches */ }
  $$('.nav-item').forEach((b) => b.classList.toggle('is-active', b.dataset.view === view));
  $$('.view').forEach((v) => v.classList.toggle('is-active', v.id === `view-${view}`));
  if (view === 'servers') {
    renderServers();
    $('#search').focus();
  }
  if (view === 'settings') renderSettings();
  if (view === 'connect') updateConnect();
}

/* ------------------------------------------------------- connect screen */

function buildConnect() {
  const root = $('#connectBody');

  if (!state.configs.length) {
    root.innerHTML = `
      <div class="empty">
        <h2>No servers yet</h2>
        <p>Shine VPN is free because it ships with no servers of its own -
           bring a WireGuard <code>.conf</code> and it becomes your server.
           Import one and every country unlocks.</p>
        <div class="empty-actions">
          <button class="btn btn-primary" id="emptyImport">Import configs</button>
          <button class="btn btn-ghost" id="emptyFolder">Open config folder</button>
        </div>`;
    $('#emptyImport', root).addEventListener('click', doImport);
    $('#emptyFolder', root).addEventListener('click', () => api.openConfigs());
    return;
  }

  root.innerHTML = `
    <div class="status-pill" id="pill"><span id="pillText">Disconnected</span></div>

    <div class="power-wrap">
      <button class="power" id="powerBtn" aria-label="Connect">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
          <path d="M12 3v9"/>
          <path d="M18.4 6.6a9 9 0 1 1-12.8 0"/>
        </svg>
      </button>
    </div>

    <button class="server-line" id="serverLine">
      <span class="sl-flag" id="slFlag"></span>
      <span class="sl-main">
        <span class="sl-name" id="slName"></span>
        <span class="sl-sub" id="slSub"></span>
      </span>
      <span class="sl-change">Change</span>
    </button>

    <div class="stats">
      <div class="stat"><div class="stat-label">IP address</div><div class="stat-value is-dim" id="stIp"></div></div>
      <div class="stat"><div class="stat-label">Download</div><div class="stat-value is-dim" id="stDown">0 B/s</div></div>
      <div class="stat"><div class="stat-label">Upload</div><div class="stat-value is-dim" id="stUp">0 B/s</div></div>
      <div class="stat"><div class="stat-label">Session</div><div class="stat-value is-dim" id="stTime">0:00</div></div>
    </div>

    <div class="notice" id="notice" hidden></div>`;

  $('#powerBtn').addEventListener('click', togglePower);
  $('#serverLine').addEventListener('click', () => setView('servers'));
}

function updateConnect() {
  if (!state.configs.length) return;

  const status = state.status || {};
  const phase = status.phase || 'disconnected';
  const connected = phase === 'connected';
  const busyPhase = phase === 'connecting' || phase === 'disconnecting';

  const pill = $('#pill');
  const pillText = $('#pillText');
  if (pill) {
    pill.classList.toggle('is-on', connected);
    pill.classList.toggle('is-busy', busyPhase);
    pillText.textContent =
      phase === 'connected' ? 'Connected'
      : phase === 'connecting' ? 'Connecting…'
      : phase === 'disconnecting' ? 'Disconnecting…'
      : phase === 'error' ? 'Connection failed'
      : 'Disconnected';
  }

  const power = $('#powerBtn');
  if (power) {
    power.classList.toggle('is-on', connected);
    power.classList.toggle('is-busy', busyPhase);
    power.disabled = busyPhase || !state.wg || !state.wg.installed;
    power.setAttribute('aria-label', connected ? 'Disconnect' : 'Connect');
  }

  // Server line reflects the selection, or the tunnel that is actually up.
  const activeId = connected || busyPhase ? status.serverId : state.selectedId;
  const record = state.configs.find((c) => c.id === activeId) || selectedConfig() || state.configs[0];

  const slFlag = $('#slFlag');
  if (slFlag && record) {
    // Only rebuild the flag when the country actually changes - this runs
    // once a second with the stats.
    if (slFlag.dataset.country !== (record.country || '')) {
      slFlag.dataset.country = record.country || '';
      slFlag.replaceChildren(flagEl(record.country));
    }
    const name = $('#slName');
    const sub = $('#slSub');
    if (name) name.textContent = record.country ? countryName(record.country) : record.name;
    const bits = [];
    bits.push(record.endpoint || 'no endpoint');
    const lat = state.latency.get(record.id);
    if (lat != null) bits.push(`${lat} ms`);
    if (sub) sub.textContent = bits.join('  ·  ');
  }

  const on = connected;
  const ip = $('#stIp');
  const down = $('#stDown');
  const up = $('#stUp');
  const time = $('#stTime');
  if (ip) {
    ip.textContent = on && status.ip ? status.ip : '';
    ip.classList.toggle('is-dim', !(on && status.ip));
  }
  if (down) {
    down.textContent = on ? fmtRate(status.rxRate) : '0 B/s';
    down.classList.toggle('is-dim', !on);
  }
  if (up) {
    up.textContent = on ? fmtRate(status.txRate) : '0 B/s';
    up.classList.toggle('is-dim', !on);
  }
  if (time) {
    time.textContent = on ? fmtDuration(status.duration) : '0:00';
    time.classList.toggle('is-dim', !on);
  }

  renderNotice(status);
}

function renderNotice(status) {
  const notice = $('#notice');
  if (!notice) return;

  const parts = [];
  let actions = '';

  if (status.phase === 'error' && status.error) {
    parts.push(`<strong>Could not connect.</strong>\n${escapeHtml(status.error)}`);
    if (status.errorCode === 'NOT_INSTALLED') {
      actions = `<div class="notice-actions">
        <button class="btn btn-sm btn-primary" data-act="install">Install WireGuard</button>
      </div>`;
    } else if (/permission|administrator|elevat/i.test(status.error || '')) {
      actions = `<div class="notice-actions">
        <button class="btn btn-sm" data-act="retry">Try again</button>
      </div>`;
    }
  } else if (status.warnings && status.warnings.length) {
    parts.push(escapeHtml(status.warnings.join('\n')));
  } else if (status.phase === 'disconnected' && status.error) {
    parts.push(escapeHtml(status.error));
  }

  if (!parts.length) {
    notice.hidden = true;
    notice.innerHTML = '';
    return;
  }

  notice.hidden = false;
  notice.innerHTML = parts.join('<br>') + actions;
  $$('[data-act]', notice).forEach((btn) => {
    btn.addEventListener('click', async () => {
      if (btn.dataset.act === 'install') api.downloadWireGuard();
      if (btn.dataset.act === 'retry' && state.selectedId) await api.connect(state.selectedId);
    });
  });
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

async function togglePower() {
  if (state.busy) return;
  const phase = state.status ? state.status.phase : 'disconnected';

  if (phase === 'connected') {
    state.busy = true;
    try {
      await api.disconnect();
    } catch (err) {
      toast(err.message, true);
    } finally {
      state.busy = false;
    }
    return;
  }

  if (!state.selectedId) {
    setView('servers');
    toast('Pick a server first.', true);
    return;
  }

  state.busy = true;
  try {
    const status = await api.connect(state.selectedId);
    if (status && status.phase === 'error' && status.error) toast(status.error, true);
  } catch (err) {
    toast(err.message, true);
  } finally {
    state.busy = false;
  }
}

/* --------------------------------------------------------- servers screen */

function renderServers() {
  const list = $('#serversList');
  if (!list) return;

  const q = state.search.trim().toLowerCase();
  const norm = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

  // 1. The user's own configs come first - they are the only ones that connect.
  const mine = state.configs.filter((c) => {
    if (!q) return true;
    const hay = norm(`${countryName(c.country)} ${c.country || ''} ${c.name} ${c.endpoint || ''}`);
    return hay.includes(norm(q));
  });

  const chunks = [];

  if (mine.length) {
    chunks.push(`<div class="group-label">Your servers</div>`);
    for (const c of mine) chunks.push(serverRowHtml(c, true));
  }

  // 2. Every country there has ever been.
  const countries = state.countries.filter((ct) => {
    if (!q) return true;
    return norm(`${ct.name} ${ct.code}`).includes(norm(q));
  });

  if (countries.length) {
    chunks.push(`<div class="group-label">${q ? 'Countries' : 'All countries'} · ${countries.length}</div>`);
    for (const ct of countries) {
      const owned = configsFor(ct.code);
      const isOpen = state.expanded.has(ct.code);
      chunks.push(countryRowHtml(ct, owned, isOpen));
      if (isOpen && owned.length > 1) {
        for (const c of owned) chunks.push(serverRowHtml(c, true, true));
      }
    }
  }

  if (!chunks.length) {
    chunks.push(`<div class="list-empty">Nothing matches “${escapeHtml(state.search)}”.</div>`);
  }

  list.innerHTML = chunks.join('');
  wireFlags(list);

  $$('.server-row', list).forEach((row) => {
    row.addEventListener('click', () => {
      const id = row.dataset.id;
      const code = row.dataset.code;

      if (row.dataset.kind === 'config') {
        selectServer(id);
      } else if (row.dataset.kind === 'country') {
        const owned = configsFor(code);
        if (owned.length === 1) selectServer(owned[0].id);
        else if (owned.length > 1) {
          if (state.expanded.has(code)) state.expanded.delete(code);
          else state.expanded.add(code);
          renderServers();
        } else {
          toast(`No config for ${countryName(code)} yet. Import a .conf to unlock it.`);
        }
      }
    });
  });

  $$('.sr-action', list).forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      doImport();
    });
  });
}

function serverRowHtml(config, selectable, isSub) {
  const selected = config.id === state.selectedId;
  const status = state.status || {};
  const live = status.serverId === config.id && status.phase === 'connected';
  const lat = state.latency.get(config.id);

  return `
    <div class="server-row${selected ? ' is-selected' : ''}${isSub ? ' sub-row' : ''}"
         data-kind="config" data-id="${escapeHtml(config.id)}">
      ${flagHtml(config.country)}
      <span class="sr-main">
        <span class="sr-name">${escapeHtml(config.country ? countryName(config.country) : config.name)}</span>
        <span class="sr-sub">${escapeHtml(config.endpoint || 'no endpoint')}${config.peers > 1 ? ` · ${config.peers} peers` : ''}</span>
      </span>
      <span class="sr-meta">${lat == null ? '' : `${lat} ms`}</span>
      <span class="sr-action">${live ? 'Connected' : selected ? 'Selected' : 'Connect'}</span>
    </div>`;
}

function countryRowHtml(country, owned, isOpen) {
  const selected = owned.some((c) => c.id === state.selectedId);
  const status = state.status || {};
  const live = owned.some((c) => c.id === status.serverId) && status.phase === 'connected';

  let sub;
  if (owned.length) {
    sub = owned.length === 1 ? owned[0].name : `${owned.length} configs`;
  } else {
    sub = 'No config imported';
  }

  const meta = owned.length ? (owned.length === 1 ? '' : `${owned.length}`) : '';
  const action = owned.length ? (live ? 'Connected' : selected ? 'Selected' : 'Connect') : 'Import';

  return `
    <div class="server-row${selected && owned.length ? ' is-selected' : ''}${owned.length ? '' : ' is-disabled'}"
         data-kind="country" data-code="${country.code}">
      ${flagHtml(country.code)}
      <span class="sr-main">
        <span class="sr-name">${escapeHtml(country.name)}</span>
        <span class="sr-sub">${escapeHtml(sub)}</span>
      </span>
      <span class="code-badge">${country.code}</span>
      <span class="sr-meta">${meta}</span>
      <span class="sr-action">${action}</span>
    </div>`;
}

function flagHtml(code) {
  if (!code) return `<span class="flag-fallback">?</span>`;
  return `<img class="flag" alt="" draggable="false" data-code="${code}" src="flags/${code.toLowerCase()}.svg">`;
}

/** Attach fallbacks after a batch of rows has been inserted (CSP forbids
 *  inline onerror attributes, so this runs from JS instead). */
function wireFlags(root) {
  $$('img.flag', root).forEach((img) => {
    img.addEventListener('error', () => {
      const span = document.createElement('span');
      span.className = 'flag-fallback';
      span.textContent = img.dataset.code || '?';
      if (img.parentNode) img.parentNode.replaceChild(span, img);
    });
    // The error may already have fired before this listener was attached.
    if (img.complete && img.naturalWidth === 0) img.dispatchEvent(new Event('error'));
  });
}

function selectServer(id) {
  state.selectedId = id;
  api.setSettings({ lastServerId: id }).catch(() => {});
  const record = state.configs.find((c) => c.id === id);
  if (record) measureLatency(record.id);
  renderServers();
  updateConnect();
  setView('connect');
}

function measureLatency(id) {
  if (state.latencyPending.has(id) || state.latency.has(id)) return;
  state.latencyPending.add(id);
  api
    .measureLatency(id)
    .then((ms) => {
      if (ms != null) state.latency.set(id, ms);
      else state.latency.set(id, null);
    })
    .catch(() => state.latency.set(id, null))
    .finally(() => {
      state.latencyPending.delete(id);
      if (state.view === 'servers') renderServers();
      updateConnect();
    });
}

/* -------------------------------------------------------- settings screen */

function renderSettings() {
  const root = $('#settingsBody');
  if (!root) return;

  const wg = state.wg || { installed: false };
  const settings = state.settings || {};

  let wgAction = '';
  let wgSub = '';
  if (wg.installed) {
    wgSub = `Found at <code>${escapeHtml(wg.path)}</code>`;
    if (!wg.elevated) {
      wgSub += '<br>Connecting asks Windows for administrator rights when you press Connect.';
    }
    wgAction = `<button class="btn btn-sm" data-act="reveal-wg">Show file</button>`;
  } else {
    wgSub = 'Shine VPN drives the official WireGuard client, so it needs to be installed once. It is free and open source.';
    wgAction = `<button class="btn btn-sm btn-primary" data-act="install">Install</button>`;
  }

  root.innerHTML = `
    <h2>Settings</h2>
    <p class="lede">Everything here stays on this machine. No account, no telemetry.</p>

    <div class="card">
      <div class="card-head">WireGuard</div>
      <div class="row">
        <div class="row-main">
          <div class="row-title">${wg.installed ? 'Installed' : 'Not installed'}</div>
          <div class="row-sub">${wgSub}</div>
        </div>
        ${wgAction}
      </div>
    </div>

    <div class="card">
      <div class="card-head">Configs · ${state.configs.length}</div>
      <div class="row">
        <div class="row-main">
          <div class="row-title">Import configs</div>
          <div class="row-sub">Add <code>.conf</code> files, or drop them anywhere in this window.</div>
        </div>
        <button class="btn btn-sm btn-primary" data-act="import">Import</button>
      </div>
      <div class="row">
        <div class="row-main">
          <div class="row-title">Config folder</div>
          <div class="row-sub"><code>${escapeHtml(configFolderLabel())}</code></div>
        </div>
        <button class="btn btn-sm" data-act="open-folder">Open</button>
      </div>
    </div>

    <div class="card">
      <div class="card-head">Preferences</div>
      <div class="row">
        <div class="row-main">
          <div class="row-title">Start with Windows</div>
          <div class="row-sub">Open Shine VPN when you sign in.</div>
        </div>
        <button class="toggle" role="switch" data-key="startWithWindows"
                aria-checked="${settings.startWithWindows ? 'true' : 'false'}" aria-label="Start with Windows"></button>
      </div>
      <div class="row">
        <div class="row-main">
          <div class="row-title">Notifications</div>
          <div class="row-sub">Tell me when the tunnel goes up or down.</div>
        </div>
        <button class="toggle" role="switch" data-key="showNotifications"
                aria-checked="${settings.showNotifications ? 'true' : 'false'}" aria-label="Notifications"></button>
      </div>
    </div>

    <div class="card">
      <div class="about">
        <strong>Shine VPN</strong> is a free VPN client that ships with no servers of its own.
        Point it at any WireGuard config and it connects; every country in the list is
        available the moment you have a config for it.<br><br>
        <strong>No kill switch, on purpose.</strong> On Windows a correct kill switch has to
        rewrite the routing table, and a crash before it is undone leaves the machine offline
        until a reboot. Your tunnel simply goes down if something fails.
      </div>
    </div>`;

  $$('[data-act]', root).forEach((btn) => {
    btn.addEventListener('click', async () => {
      const act = btn.dataset.act;
      try {
        if (act === 'install') await api.downloadWireGuard();
        if (act === 'reveal-wg' && state.wg && state.wg.path) await api.reveal(state.wg.path);
        if (act === 'import') await doImport();
        if (act === 'open-folder') await api.openConfigs();
      } catch (err) {
        toast(err.message, true);
      }
    });
  });

  $$('.toggle', root).forEach((btn) => {
    btn.addEventListener('click', async () => {
      const key = btn.dataset.key;
      const next = !state.settings[key];
      try {
        state.settings = await api.setSettings({ [key]: next });
        btn.setAttribute('aria-checked', next ? 'true' : 'false');
      } catch (err) {
        toast(err.message, true);
      }
    });
  });
}

function configFolderLabel() {
  return '…\\AppData\\Roaming\\Shine VPN\\ShineVPN\\configs';
}

/* ------------------------------------------------------------ sidebar/foot */

function renderFoot() {
  const sub = $('#footSub');
  if (!sub) return;
  const n = state.configs.length;
  sub.textContent = n
    ? `${n} config${n === 1 ? '' : 's'} imported`
    : 'Bring your own config';
}

/* -------------------------------------------------------------- importing */

async function doImport() {
  try {
    const results = await api.importDialog();
    await applyImport(results);
  } catch (err) {
    if (!err.cancelled) toast(err.message, true);
  }
}

async function applyImport(results) {
  if (!results || !results.length) return;

  const added = results.filter((r) => r.ok && !r.duplicate);
  const failed = results.filter((r) => !r.ok);

  state.configs = await api.listConfigs();

  if (added.length) {
    const first = added[0];
    if (!state.selectedId || !state.configs.some((c) => c.id === state.selectedId)) {
      state.selectedId = first.id;
    }
    const names = added.map((r) => countryName(r.country) || 'unknown country');
    toast(`Imported ${added.length} config${added.length === 1 ? '' : 's'}: ${names.slice(0, 3).join(', ')}${names.length > 3 ? '…' : ''}`);
    added.forEach((r) => r.id && measureLatency(r.id));
  }

  if (failed.length) {
    toast(`${failed.length} file${failed.length === 1 ? '' : 's'} rejected: ${failed[0].error}`, true);
  }

  rebuild();
}

/* ------------------------------------------------------------ drag & drop */

function wireDragDrop() {
  const zone = $('#dropzone');
  let depth = 0;

  window.addEventListener('dragenter', (e) => {
    if (!e.dataTransfer || !Array.from(e.dataTransfer.types || []).includes('Files')) return;
    e.preventDefault();
    depth++;
    zone.hidden = false;
  });

  window.addEventListener('dragover', (e) => {
    if (!zone.hidden) e.preventDefault();
  });

  window.addEventListener('dragleave', (e) => {
    if (zone.hidden) return;
    depth = Math.max(0, depth - 1);
    if (depth === 0) zone.hidden = true;
  });

  window.addEventListener('drop', async (e) => {
    if (zone.hidden) return;
    e.preventDefault();
    depth = 0;
    zone.hidden = true;

    const files = Array.from((e.dataTransfer && e.dataTransfer.files) || []);
    const paths = files.map((f) => api.getPathForFile(f)).filter(Boolean);
    if (!paths.length) return;

    try {
      const results = await api.importPaths(paths);
      await applyImport(results);
    } catch (err) {
      toast(err.message, true);
    }
  });
}

/* ----------------------------------------------------------------- boot */

function rebuild() {
  if (!state.selectedId || !state.configs.some((c) => c.id === state.selectedId)) {
    state.selectedId = (state.settings && state.settings.lastServerId) || (state.configs[0] && state.configs[0].id) || null;
  }
  buildConnect();
  updateConnect();
  renderFoot();
  if (state.view === 'servers') renderServers();
  if (state.view === 'settings') renderSettings();
}

async function boot() {
  $('#connectBody').innerHTML = `<div class="boot"><span class="spin"></span></div>`;

  try {
    const data = await api.bootstrap();
    state.countries = data.countries;
    state.byCode = new Map(data.countries.map((c) => [c.code, c]));
    state.settings = data.settings;
    state.status = data.status;
    state.wg = data.wireguard;
    state.configs = data.configs;
    state.selectedId = data.settings.lastServerId || (data.configs[0] && data.configs[0].id) || null;

    const searchInput = $('#search');
    if (searchInput) searchInput.placeholder = `Search ${data.countries.length} countries`;

    api.onStatus((status) => {
      state.status = status;
      updateConnect();
      renderFoot();
      if (state.view === 'servers') renderServers();
    });

    $$('.nav-item').forEach((btn) => btn.addEventListener('click', () => setView(btn.dataset.view)));
    $('#importBtn').addEventListener('click', doImport);
    $('#search').addEventListener('input', (e) => {
      state.search = e.target.value;
      renderServers();
    });

    wireDragDrop();
    rebuild();

    // Deep link, so a reload keeps the view you were on (and so the preview
    // server can open a specific screen).
    const hash = (location.hash || '').replace('#', '');
    if (hash === 'servers' || hash === 'settings' || hash === 'connect') setView(hash);

    // Warm latency for every imported config so the list is informative on
    // first sight. This is a handful of ICMP probes at most.
    state.configs.forEach((c) => measureLatency(c.id));
  } catch (err) {
    $('#connectBody').innerHTML = `<div class="empty"><h2>Could not start</h2>
      <p>${escapeHtml(err.message)}</p></div>`;
  }
}

document.addEventListener('DOMContentLoaded', boot);
