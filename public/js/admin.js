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
    const tabs = ['inject', 'orders', 'config', 'franchisees'];
    b.classList.toggle('active', tabs[i] === name);
  });
  document.querySelectorAll('.tab-pane').forEach(p => {
    p.classList.toggle('active', p.id === 'tab-' + name);
  });
  if (name === 'orders') loadOrdersList();
  if (name === 'config') loadConfig();
  if (name === 'franchisees') loadFranchisees();
}

// ── Modal ─────────────────────────────────────────────────────────────────────

function openModal(title, bodyHtml, actionsHtml) {
  document.getElementById('modal-title').textContent = title;
  document.getElementById('modal-body').innerHTML = bodyHtml;
  document.getElementById('modal-actions').innerHTML = actionsHtml;
  document.getElementById('modal-overlay').classList.add('show');
}

function closeModal() {
  document.getElementById('modal-overlay').classList.remove('show');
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

// Low-cost: easy but better gain — only for bottom-ranked players
function lowCostOrder(phase) {
  const supports = phase === 3
    ? [[300, 300], [350, 300], [400, 350]]
    : [[200, 200], [250, 200], [250, 250]];
  const [supportW, supportH] = supports[randInt(0, supports.length - 1)];
  const densityRange = phase === 3 ? [0.45, 0.55] : [0.30, 0.42];
  const supportArea = supportW * supportH;
  const targetArea = supportArea * rnd(...densityRange);
  const pieceW = randInt(Math.floor(supportW * 0.25), Math.floor(supportW * 0.45));
  const pieceH = randInt(Math.floor(supportH * 0.25), Math.floor(supportH * 0.45));
  const qty = Math.max(1, Math.round(targetArea / (pieceW * pieceH)));
  const gainMult = phase === 3 ? 3.5 : 2.5;
  return {
    category: 'low-cost', supportW, supportH, unit: 'mm',
    pieces: [{ pieceW, pieceH, qty, gainPerPiece: +rnd(3 * gainMult, 6 * gainMult).toFixed(2) }],
    deadline: deadline(randInt(12, 20)),
    errorPenalty: +rnd(2, 6).toFixed(2),
    delayPenalty: +rnd(2, 5).toFixed(2),
  };
}

// Challenge: 75–85% density, 2–4 piece types, tight deadline
function challengeOrder() {
  const supportW = [400, 500, 600][randInt(0, 2)];
  const supportH = [400, 500][randInt(0, 1)];
  const supportArea = supportW * supportH;
  const targetArea = supportArea * rnd(0.75, 0.85);

  const pieces = [];
  let usedArea = 0;
  const count = randInt(2, 4);
  for (let i = 0; i < count; i++) {
    const isLast = i === count - 1;
    const share = isLast ? (targetArea - usedArea) : (targetArea - usedArea) * rnd(0.3, 0.55);
    const pieceW = randInt(Math.floor(supportW * 0.12), Math.floor(supportW * 0.3));
    const pieceH = randInt(Math.floor(supportH * 0.12), Math.floor(supportH * 0.3));
    const qty = Math.max(1, Math.round(share / (pieceW * pieceH)));
    usedArea += qty * pieceW * pieceH;
    pieces.push({ pieceW, pieceH, qty, gainPerPiece: +rnd(8, 20).toFixed(2) });
  }

  return {
    category: 'normal', supportW, supportH, unit: 'mm',
    pieces,
    deadline: deadline(randInt(5, 8)),
    errorPenalty: +rnd(20, 50).toFixed(2),
    delayPenalty: +rnd(15, 35).toFixed(2),
  };
}

// Geometric trap: min(pieceW, pieceH) > min(supportW, supportH)
// → impossible to fit in any orientation, player MUST cancel
function geometricTrapOrders() {
  return Array.from({ length: 3 }, (_, i) => {
    const supportW = randInt(250, 450);
    const supportH = randInt(200, 350);
    const minSupport = Math.min(supportW, supportH);

    if (i < 2) {
      // Type 1: single piece that can't fit even flipped
      const pieceW = minSupport + randInt(20, 80);
      const pieceH = minSupport + randInt(10, 50);
      return {
        category: 'premium', supportW, supportH, unit: 'mm',
        pieces: [{ pieceW, pieceH, qty: 1, gainPerPiece: +rnd(80, 150).toFixed(2) }],
        deadline: deadline(randInt(6, 10)),
        errorPenalty: +rnd(40, 80).toFixed(2),
        delayPenalty: +rnd(400, 700).toFixed(2),
      };
    } else {
      // Type 2: total area > 100% of support (mathematically impossible)
      const pieceW = Math.floor(supportW * 0.6);
      const pieceH = Math.floor(supportH * 0.6);
      return {
        category: 'premium', supportW, supportH, unit: 'mm',
        pieces: [{ pieceW, pieceH, qty: 3, gainPerPiece: +rnd(60, 120).toFixed(2) }],
        deadline: deadline(randInt(6, 10)),
        errorPenalty: +rnd(40, 80).toFixed(2),
        delayPenalty: +rnd(400, 700).toFixed(2),
      };
    }
  });
}

// Tactical trap: 92–97% density, theoretically solvable but very hard
// High gain, but cancellation penalty is ruinous
function tacticalTrapOrders() {
  return Array.from({ length: 3 }, () => {
    const supportW = [300, 400][randInt(0, 1)];
    const supportH = [300, 400][randInt(0, 1)];
    const supportArea = supportW * supportH;
    const targetArea = supportArea * rnd(0.92, 0.97);

    const pieces = [];
    let usedArea = 0;
    const count = randInt(3, 4);
    for (let i = 0; i < count; i++) {
      const isLast = i === count - 1;
      const share = isLast ? (targetArea - usedArea) : (targetArea - usedArea) * rnd(0.35, 0.5);
      const pieceW = randInt(Math.floor(supportW * 0.15), Math.floor(supportW * 0.35));
      const pieceH = randInt(Math.floor(supportH * 0.15), Math.floor(supportH * 0.35));
      const qty = Math.max(1, Math.round(share / (pieceW * pieceH)));
      usedArea += qty * pieceW * pieceH;
      pieces.push({ pieceW, pieceH, qty, gainPerPiece: +rnd(20, 50).toFixed(2) });
    }

    return {
      category: 'premium', supportW, supportH, unit: 'mm',
      pieces,
      deadline: deadline(randInt(7, 12)),
      errorPenalty: +rnd(40, 80).toFixed(2),
      delayPenalty: +rnd(300, 600).toFixed(2),
    };
  });
}

// Phase 2 — medium standard orders: density 50–65%
function phase2StandardOrder() {
  const supportW = [250, 300, 400][randInt(0, 2)];
  const supportH = [250, 300, 350][randInt(0, 2)];
  const supportArea = supportW * supportH;
  const targetArea = supportArea * rnd(0.50, 0.65);
  const count = randInt(1, 3);
  const pieces = [];
  let usedArea = 0;
  for (let i = 0; i < count; i++) {
    const isLast = i === count - 1;
    const share = isLast ? (targetArea - usedArea) : (targetArea - usedArea) * rnd(0.4, 0.65);
    const pieceW = randInt(Math.floor(supportW * 0.18), Math.floor(supportW * 0.38));
    const pieceH = randInt(Math.floor(supportH * 0.18), Math.floor(supportH * 0.38));
    const qty = Math.max(1, Math.round(share / (pieceW * pieceH)));
    usedArea += qty * pieceW * pieceH;
    pieces.push({ pieceW, pieceH, qty, gainPerPiece: +rnd(4, 12).toFixed(2) });
  }
  return {
    category: 'normal', supportW, supportH, unit: 'mm',
    pieces,
    deadline: deadline(randInt(6, 10)),
    errorPenalty: +rnd(8, 20).toFixed(2),
    delayPenalty: +rnd(6, 15).toFixed(2),
  };
}

// Phase 2 — first premium: density 60–75%, higher stakes
function phase2PremiumOrder() {
  const supportW = [400, 500][randInt(0, 1)];
  const supportH = [350, 450][randInt(0, 1)];
  const supportArea = supportW * supportH;
  const targetArea = supportArea * rnd(0.60, 0.75);
  const count = randInt(2, 3);
  const pieces = [];
  let usedArea = 0;
  for (let i = 0; i < count; i++) {
    const isLast = i === count - 1;
    const share = isLast ? (targetArea - usedArea) : (targetArea - usedArea) * rnd(0.4, 0.6);
    const pieceW = randInt(Math.floor(supportW * 0.15), Math.floor(supportW * 0.32));
    const pieceH = randInt(Math.floor(supportH * 0.15), Math.floor(supportH * 0.32));
    const qty = Math.max(1, Math.round(share / (pieceW * pieceH)));
    usedArea += qty * pieceW * pieceH;
    pieces.push({ pieceW, pieceH, qty, gainPerPiece: +rnd(10, 25).toFixed(2) });
  }
  return {
    category: 'premium', supportW, supportH, unit: 'mm',
    pieces,
    deadline: deadline(randInt(8, 12)),
    errorPenalty: +rnd(20, 50).toFixed(2),
    delayPenalty: +rnd(60, 150).toFixed(2),
  };
}

// Phase 3 — medium-hard: density 80–90%
function phase3MediumOrder() {
  const supportW = [400, 500, 600][randInt(0, 2)];
  const supportH = [400, 500][randInt(0, 1)];
  const supportArea = supportW * supportH;
  const targetArea = supportArea * rnd(0.80, 0.90);
  const count = randInt(3, 4);
  const pieces = [];
  let usedArea = 0;
  for (let i = 0; i < count; i++) {
    const isLast = i === count - 1;
    const share = isLast ? (targetArea - usedArea) : (targetArea - usedArea) * rnd(0.3, 0.5);
    const pieceW = randInt(Math.floor(supportW * 0.12), Math.floor(supportW * 0.28));
    const pieceH = randInt(Math.floor(supportH * 0.12), Math.floor(supportH * 0.28));
    const qty = Math.max(1, Math.round(share / (pieceW * pieceH)));
    usedArea += qty * pieceW * pieceH;
    pieces.push({ pieceW, pieceH, qty, gainPerPiece: +rnd(12, 30).toFixed(2) });
  }
  return {
    category: 'normal', supportW, supportH, unit: 'mm',
    pieces,
    deadline: deadline(randInt(5, 8)),
    errorPenalty: +rnd(25, 60).toFixed(2),
    delayPenalty: +rnd(20, 45).toFixed(2),
  };
}

// Phase 3 — hard premium: density 75–85%, ruinous cancel penalty
function phase3PremiumOrder() {
  const supportW = [500, 600][randInt(0, 1)];
  const supportH = [450, 550][randInt(0, 1)];
  const supportArea = supportW * supportH;
  const targetArea = supportArea * rnd(0.75, 0.86);
  const count = randInt(3, 5);
  const pieces = [];
  let usedArea = 0;
  for (let i = 0; i < count; i++) {
    const isLast = i === count - 1;
    const share = isLast ? (targetArea - usedArea) : (targetArea - usedArea) * rnd(0.28, 0.45);
    const pieceW = randInt(Math.floor(supportW * 0.12), Math.floor(supportW * 0.3));
    const pieceH = randInt(Math.floor(supportH * 0.12), Math.floor(supportH * 0.3));
    const qty = Math.max(1, Math.round(share / (pieceW * pieceH)));
    usedArea += qty * pieceW * pieceH;
    pieces.push({ pieceW, pieceH, qty, gainPerPiece: +rnd(25, 60).toFixed(2) });
  }
  return {
    category: 'premium', supportW, supportH, unit: 'mm',
    pieces,
    deadline: deadline(randInt(7, 11)),
    errorPenalty: +rnd(50, 100).toFixed(2),
    delayPenalty: +rnd(200, 500).toFixed(2),
  };
}

const PRESETS = {
  // Phase 1
  p1_warmup:          () => easyBatch(),
  // Phase 2
  p2_standard:        () => Array.from({ length: 5 }, () => phase2StandardOrder()),
  p2_premium:         () => Array.from({ length: 3 }, () => phase2PremiumOrder()),
  p2_lowcost:         () => Array.from({ length: 3 }, () => lowCostOrder(2)),
  // Phase 3
  p3_medium:          () => Array.from({ length: 5 }, () => phase3MediumOrder()),
  p3_premium:         () => Array.from({ length: 3 }, () => phase3PremiumOrder()),
  p3_lowcost:         () => Array.from({ length: 3 }, () => lowCostOrder(3)),
  // Legacy / outils libres
  easy10:             () => easyBatch(),
  normal10:           () => Array.from({ length: 10 }, () => normalOrder()),
  challenge5:         () => Array.from({ length: 5 }, () => challengeOrder()),
  premium5:           () => Array.from({ length: 5 }, () => premiumOrder()),
  bigbatch:           () => [
    ...Array.from({ length: 12 }, () => normalOrder()),
    ...Array.from({ length: 8 }, () => premiumOrder()),
  ],
  traps:              () => trapOrders(),
  geo_traps:          () => geometricTrapOrders(),
  tactical_traps:     () => tacticalTrapOrders(),
};

let _pendingInjectOrders = null;

function runPreset(name) {
  const orders = PRESETS[name]?.();
  if (!orders) return;
  _pendingInjectOrders = orders;
  const label = document.querySelector(`[onclick="runPreset('${name}')"] .pc-label`)?.textContent ?? name;
  const catCounts = orders.reduce((acc, o) => {
    acc[o.category] = (acc[o.category] || 0) + 1;
    return acc;
  }, {});
  const breakdown = Object.entries(catCounts)
    .map(([cat, n]) => `<span class="cat-${cat}">${n} ${cat}</span>`)
    .join(', ');
  openModal(
    `Inject: ${label}`,
    `<p>About to inject <strong>${orders.length} order(s)</strong>:<br>${breakdown}</p>`,
    `<button onclick="closeModal()">Cancel</button>
     <button class="primary" onclick="confirmInject()">Inject</button>`,
  );
}

async function confirmInject() {
  const orders = _pendingInjectOrders;
  if (!orders) return;
  document.querySelector('#modal-actions .primary').textContent = 'Injecting…';
  document.querySelector('#modal-actions .primary').disabled = true;
  const res = await fetch('/admin/orders', {
    method: 'POST',
    headers: authHeaders(),
    body: JSON.stringify(orders),
  });
  if (res.ok) {
    const created = await res.json();
    document.getElementById('modal-body').innerHTML =
      `<p style="color:#22c55e">✓ ${created.length} order(s) injected successfully.</p>`;
    document.getElementById('modal-actions').innerHTML =
      `<button class="primary" onclick="closeModal()">Close</button>`;
  } else {
    const err = await res.json().catch(() => ({ error: res.statusText }));
    document.getElementById('modal-body').innerHTML =
      `<p style="color:#ef4444">Error: ${err.error ?? res.statusText}</p>`;
    document.getElementById('modal-actions').innerHTML =
      `<button onclick="closeModal()">Close</button>`;
  }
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

// ── Orders list (dedicated tab) ───────────────────────────────────────────────

let _allOrders = [];

async function loadOrdersList() {
  const res = await fetch('/admin/orders', { headers: authHeaders() });
  if (!res.ok) { toast('Failed to load orders', 'error'); return; }
  _allOrders = await res.json();
  renderOrdersList();
}

function renderOrdersList() {
  const statusFilter = document.getElementById('ol-status')?.value ?? 'all';
  const catFilter = document.getElementById('ol-category')?.value ?? 'all';

  const list = _allOrders.filter(o =>
    (statusFilter === 'all' || o.status === statusFilter) &&
    (catFilter === 'all' || o.category === catFilter),
  );

  const countEl = document.getElementById('ol-count');
  if (countEl) countEl.textContent = `${list.length} / ${_allOrders.length} orders`;

  const tbody = document.getElementById('ol-tbody');
  if (list.length === 0) {
    tbody.innerHTML = `<tr><td colspan="10" style="color:#333;padding:16px;text-align:center">No orders match the current filters</td></tr>`;
    return;
  }

  const fmtDl = iso => {
    const d = new Date(iso);
    const diff = Math.round((d - Date.now()) / 60000);
    if (diff > 60) return `+${Math.round(diff / 60)}h`;
    return diff > 0 ? `+${diff}m` : `${diff}m`;
  };
  const densityColor = d => d >= 90 ? '#ef4444' : d >= 70 ? '#fb923c' : d >= 50 ? '#facc15' : '#22c55e';
  const catLabel = c => c === 'premium'
    ? `<span class="tier-premium">${c}</span>`
    : c === 'low-cost'
      ? `<span style="color:#38bdf8">${c}</span>`
      : c;

  tbody.innerHTML = list.map(o => `
    <tr>
      <td style="font-size:0.63rem;color:#555;font-family:monospace" title="${o.id}">${o.id.slice(0, 8)}</td>
      <td>${catLabel(o.category)}</td>
      <td>${o.supportW}×${o.supportH}</td>
      <td style="color:${densityColor(o.density)};font-weight:bold">${o.density}%</td>
      <td>${o.pieceTypes} type${o.pieceTypes > 1 ? 's' : ''} / ${o.totalQty} pcs</td>
      <td style="color:#888">${o.errorPenalty.toFixed(0)} / ${o.delayPenalty.toFixed(0)}</td>
      <td class="st-${o.status}">${o.status}</td>
      <td>${o.claimedBy ?? '—'}</td>
      <td>${fmtDl(o.deadline)}</td>
      <td>${o.status === 'pending'
        ? `<button class="kick-btn" onclick="deleteOrderFromList('${o.id}')">✕</button>`
        : ''}</td>
    </tr>
  `).join('');
}

async function deleteOrderFromList(id) {
  const res = await fetch(`/admin/orders/${id}`, { method: 'DELETE', headers: authHeaders() });
  if (res.ok) { toast('Order deleted', 'success'); loadOrdersList(); }
  else { const e = await res.json().catch(() => ({})); toast(`Error: ${e.error ?? 'unknown'}`, 'error'); }
}

// ── Active orders (inject tab quick view) ─────────────────────────────────────

async function loadActiveOrders() {
  const res = await fetch('/admin/orders', { headers: authHeaders() });
  if (!res.ok) { toast('Failed to load orders', 'error'); return; }
  const list = (await res.json()).filter(o => ['pending', 'claimed', 'cutting'].includes(o.status));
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

