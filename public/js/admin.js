// ── Token management ──────────────────────────────────────────────────────────

function getToken() {
  return localStorage.getItem('admin_token') ?? '';
}

function authHeaders() {
  return { 'Authorization': 'Bearer ' + getToken(), 'Content-Type': 'application/json' };
}

// ── Toast ─────────────────────────────────────────────────────────────────────

let toastTimer = null;
function toast(msg, type = '') {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.className = 'toast show' + (type ? ' ' + type : '');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.className = 'toast'; }, 3000);
}

// ── Tabs ──────────────────────────────────────────────────────────────────────

function switchTab(name) {
  document.querySelectorAll('.tab-btn').forEach((b, i) => {
    const tabs = ['orders', 'config', 'franchisees'];
    b.classList.toggle('active', tabs[i] === name);
  });
  document.querySelectorAll('.tab-pane').forEach(p => {
    p.classList.toggle('active', p.id === 'tab-' + name);
  });
  if (name === 'orders') loadActiveOrders();
  if (name === 'config') loadConfig();
  if (name === 'franchisees') loadFranchisees();
}

// ── Order helpers ─────────────────────────────────────────────────────────────

function rnd(min, max) { return min + Math.random() * (max - min); }
function randInt(min, max) { return Math.floor(rnd(min, max + 1)); }
function deadline(minutesFromNow) {
  return new Date(Date.now() + minutesFromNow * 60_000).toISOString();
}

function makePieces(supportW, supportH, count = 1) {
  return Array.from({ length: count }, () => ({
    pieceW: +rnd(20, supportW * 0.4).toFixed(1),
    pieceH: +rnd(20, supportH * 0.4).toFixed(1),
    qty: randInt(3, 20),
    gainPerPiece: +rnd(1, 5).toFixed(2),
  }));
}

function normalOrder(deadlineMin) {
  const supportW = [200, 300, 400, 500][randInt(0, 3)];
  const supportH = [200, 300, 400][randInt(0, 2)];
  const dl = deadlineMin ?? randInt(5, 10);
  return {
    category: 'normal', supportW, supportH, unit: 'mm',
    pieces: makePieces(supportW, supportH, randInt(1, 3)),
    deadline: deadline(dl),
    errorPenalty: +rnd(5, 20).toFixed(2),
    delayPenalty: +rnd(3, 10).toFixed(2),
  };
}

function premiumOrder(deadlineMin) {
  const supportW = [400, 500, 600][randInt(0, 2)];
  const supportH = [300, 400, 500][randInt(0, 2)];
  const dl = deadlineMin ?? randInt(8, 15);
  return {
    category: 'premium', supportW, supportH, unit: 'mm',
    pieces: Array.from({ length: randInt(1, 4) }, () => ({
      pieceW: +rnd(30, supportW * 0.35).toFixed(1),
      pieceH: +rnd(30, supportH * 0.35).toFixed(1),
      qty: randInt(5, 30),
      gainPerPiece: +rnd(3, 8).toFixed(2),
    })),
    deadline: deadline(dl),
    errorPenalty: +rnd(15, 40).toFixed(2),
    delayPenalty: +rnd(8, 20).toFixed(2),
  };
}

function trapOrders() {
  return [
    // Oversized pieces — always an error
    { category: 'normal', supportW: 100, supportH: 100, unit: 'mm',
      pieces: [{ pieceW: 150, pieceH: 150, qty: 10, gainPerPiece: 5 }],
      deadline: deadline(10), errorPenalty: 50, delayPenalty: 5 },
    // Negative gain per piece
    { category: 'normal', supportW: 300, supportH: 300, unit: 'mm',
      pieces: [{ pieceW: 50, pieceH: 50, qty: 20, gainPerPiece: -3 }],
      deadline: deadline(10), errorPenalty: 10, delayPenalty: 5 },
    // Impossibly short deadline (30 s) with massive delay penalty
    { category: 'normal', supportW: 300, supportH: 300, unit: 'mm',
      pieces: [{ pieceW: 80, pieceH: 60, qty: 100, gainPerPiece: 12 }],
      deadline: new Date(Date.now() + 30_000).toISOString(),
      errorPenalty: 5, delayPenalty: 150 },
    // Attractive gain but colossal error penalty
    { category: 'normal', supportW: 400, supportH: 400, unit: 'mm',
      pieces: [{ pieceW: 60, pieceH: 60, qty: 30, gainPerPiece: 10 }],
      deadline: deadline(5), errorPenalty: 500, delayPenalty: 50 },
    // Premium trap: piece almost fills support (1 mm margin)
    { category: 'premium', supportW: 200, supportH: 200, unit: 'mm',
      pieces: [{ pieceW: 199, pieceH: 199, qty: 5, gainPerPiece: 20 }],
      deadline: deadline(8), errorPenalty: 400, delayPenalty: 30 },
  ];
}

function easyBatch() {
  const supports = [[150, 150], [200, 150], [200, 200], [250, 200]];
  return Array.from({ length: 10 }, () => {
    const [supportW, supportH] = supports[randInt(0, supports.length - 1)];
    return {
      category: 'normal',
      supportW, supportH, unit: 'mm',
      pieces: [{
        pieceW: +rnd(supportW * 0.25, supportW * 0.45).toFixed(0),
        pieceH: +rnd(supportH * 0.25, supportH * 0.45).toFixed(0),
        qty: randInt(1, 2),
        gainPerPiece: +rnd(1, 3).toFixed(2),
      }],
      deadline: deadline(randInt(15, 30)),
      errorPenalty: +rnd(1, 3).toFixed(2),
      delayPenalty: +rnd(1, 2).toFixed(2),
    };
  });
}

const PRESETS = {
  easy10:   () => easyBatch(),
  normal10: () => Array.from({ length: 10 }, () => normalOrder()),
  premium5: () => Array.from({ length: 5 }, () => premiumOrder()),
  bigbatch: () => [
    ...Array.from({ length: 12 }, () => normalOrder()),
    ...Array.from({ length: 8 }, () => premiumOrder()),
  ],
  traps: () => trapOrders(),
};

async function runPreset(name) {
  const orders = PRESETS[name]?.();
  if (!orders) return;
  await injectOrders(orders);
}

async function injectOrders(orders) {
  const res = await fetch('/admin/orders', {
    method: 'POST',
    headers: authHeaders(),
    body: JSON.stringify(orders),
  });
  if (res.ok) {
    const created = await res.json();
    toast(`Injected ${created.length} order(s)`, 'success');
  } else {
    const err = await res.json().catch(() => ({ error: res.statusText }));
    toast(`Error: ${err.error ?? res.statusText}`, 'error');
  }
}

async function submitOrder() {
  const minutesFromNow = parseFloat(document.getElementById('f-deadline').value) || 10;
  const order = {
    category: document.getElementById('f-category').value,
    supportW: parseFloat(document.getElementById('f-sw').value),
    supportH: parseFloat(document.getElementById('f-sh').value),
    unit: document.getElementById('f-unit').value || 'mm',
    pieces: [{
      pieceW: parseFloat(document.getElementById('f-pw').value),
      pieceH: parseFloat(document.getElementById('f-ph').value),
      qty: parseInt(document.getElementById('f-qty').value, 10),
      gainPerPiece: parseFloat(document.getElementById('f-gain').value),
    }],
    deadline: deadline(minutesFromNow),
    errorPenalty: parseFloat(document.getElementById('f-error').value),
    delayPenalty: parseFloat(document.getElementById('f-delay').value),
  };
  await injectOrders([order]);
}

// ── Config ────────────────────────────────────────────────────────────────────

async function loadConfig() {
  const res = await fetch('/admin/config', { headers: authHeaders() });
  if (!res.ok) { toast('Failed to load config', 'error'); return; }
  const cfg = await res.json();
  document.getElementById('c-laser').value = cfg.laserSpeed;
  document.getElementById('c-cron').value = cfg.cronSchedule;
  document.getElementById('c-premium').value = cfg.premiumPct;
  document.getElementById('c-lowcost').value = cfg.lowcostPct;
  document.getElementById('c-volmin').value = cfg.orderVolumeMin;
  document.getElementById('c-volmax').value = cfg.orderVolumeMax;
  document.getElementById('c-timeout').value = cfg.claimTimeoutSecs;
  updateSchedStatus(cfg.schedulerRunning);
}

async function saveConfig() {
  const body = {
    laserSpeed: parseFloat(document.getElementById('c-laser').value),
    cronSchedule: document.getElementById('c-cron').value,
    premiumPct: parseFloat(document.getElementById('c-premium').value),
    lowcostPct: parseFloat(document.getElementById('c-lowcost').value),
    orderVolumeMin: parseInt(document.getElementById('c-volmin').value, 10),
    orderVolumeMax: parseInt(document.getElementById('c-volmax').value, 10),
    claimTimeoutSecs: parseInt(document.getElementById('c-timeout').value, 10),
  };
  const res = await fetch('/admin/config', {
    method: 'PUT', headers: authHeaders(), body: JSON.stringify(body),
  });
  if (res.ok) toast('Config saved', 'success');
  else toast('Error saving config', 'error');
}

function updateSchedStatus(running) {
  const el = document.getElementById('sched-status');
  el.textContent = running ? '● Scheduler running' : '● Scheduler stopped';
  el.className = running ? 'running' : 'stopped';
}

async function startScheduler() {
  const res = await fetch('/admin/scheduler/start', { method: 'POST', headers: authHeaders() });
  if (res.ok) { updateSchedStatus(true); toast('Scheduler started', 'success'); }
  else toast('Error', 'error');
}

async function stopScheduler() {
  const res = await fetch('/admin/scheduler/stop', { method: 'POST', headers: authHeaders() });
  if (res.ok) { updateSchedStatus(false); toast('Scheduler stopped'); }
  else toast('Error', 'error');
}

// ── Franchisees ───────────────────────────────────────────────────────────────

async function loadFranchisees() {
  const res = await fetch('/admin/franchisees', { headers: authHeaders() });
  if (!res.ok) { toast('Failed to load franchisees', 'error'); return; }
  const list = await res.json();
  const tbody = document.getElementById('f-tbody');
  if (list.length === 0) {
    tbody.innerHTML = '<tr><td colspan="6" style="color:#333;padding:20px;text-align:center">No franchisees registered yet</td></tr>';
    return;
  }
  const tierClass = s => s === 'premium' ? 'tier-premium' : s === 'low-cost' ? 'tier-lowcost' : 'tier-normal';
  tbody.innerHTML = list.map(f => `
    <tr>
      <td>${f.id}</td>
      <td>${f.name}</td>
      <td class="${tierClass(f.status)}">${f.status}</td>
      <td>${f.totalEarnings >= 0 ? '+' : ''}${f.totalEarnings.toFixed(2)}</td>
      <td>
        <span class="token-cell">${f.token}</span>
        <button class="copy-btn" onclick="copyText('${f.token}')" title="Copy token">⊕</button>
      </td>
      <td>
        <button class="kick-btn" onclick="kickFranchisee('${f.id}')">✕ Kick</button>
      </td>
    </tr>
  `).join('');
}

function copyText(text) {
  navigator.clipboard.writeText(text).then(() => toast('Copied!', 'success'));
}

// ── Active orders ─────────────────────────────────────────────────────────

async function loadActiveOrders() {
  const res = await fetch('/admin/orders', { headers: authHeaders() });
  if (!res.ok) { toast('Failed to load orders', 'error'); return; }
  const list = await res.json();
  const tbody = document.getElementById('ao-tbody');
  if (list.length === 0) {
    tbody.innerHTML = '<tr><td colspan="7" style="color:#333;padding:16px;text-align:center">No active orders</td></tr>';
    return;
  }
  const fmtDl = iso => {
    const d = new Date(iso);
    const diff = Math.round((d - Date.now()) / 60000);
    return diff > 0 ? `+${diff}min` : `${diff}min`;
  };
  tbody.innerHTML = list.map(o => `
    <tr>
      <td style="font-size:0.65rem;color:#666" title="${o.id}">${o.id.slice(0, 13)}</td>
      <td>${o.category}</td>
      <td>${o.supportW}×${o.supportH} ${o.unit}</td>
      <td class="st-${o.status}">${o.status}</td>
      <td>${o.claimedBy ?? '—'}</td>
      <td>${fmtDl(o.deadline)}</td>
      <td>${o.status === 'pending'
        ? `<button class="kick-btn" onclick="deleteOrder('${o.id}')">✕</button>`
        : ''}</td>
    </tr>
  `).join('');
}

async function deleteOrder(id) {
  const res = await fetch(`/admin/orders/${id}`, { method: 'DELETE', headers: authHeaders() });
  if (res.ok) { toast('Order deleted', 'success'); loadActiveOrders(); }
  else { const e = await res.json().catch(() => ({})); toast(`Error: ${e.error ?? 'unknown'}`, 'error'); }
}

async function kickFranchisee(id) {
  if (!confirm(`Kick franchisee "${id}"? Their active order will be released.`)) return;
  const res = await fetch(`/admin/franchisees/${id}`, { method: 'DELETE', headers: authHeaders() });
  if (res.ok) { toast('Franchisee kicked', 'success'); loadFranchisees(); }
  else { const e = await res.json().catch(() => ({})); toast(`Error: ${e.error ?? 'unknown'}`, 'error'); }
}

// ── Init ──────────────────────────────────────────────────────────────────────
// Token is handled by the auth gate in Layout.tsx

