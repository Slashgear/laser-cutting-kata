let token = null;
let me = null;
let activeOrder = null;
let pendingClaimOrderId = null;
let pendingToken = null;

const GAME_TABS = ['orders', 'upgrades', 'leaderboard', 'history', 'client'];

function tabFromUrl() {
  const seg = window.location.pathname.split('/').filter(Boolean).pop();
  return GAME_TABS.includes(seg) ? seg : null;
}
let sse = null;
let countdownInterval = null;
let deadlineInterval = null;
let cutLaserAnimation = null;

const CUT_PIECE_COLORS = ['#3b82f6', '#f59e0b', '#10b981', '#ec4899', '#8b5cf6'];
const CUT_LASER_COLORS = { 0: '#3b82f6', 1: '#cd7f32', 2: '#c0c0c0', 3: '#ffd700' };
function cutLaserColor(u) { return CUT_LASER_COLORS[u] ?? CUT_LASER_COLORS[0]; }
const pendingOrders = new Map();

// ── Auth ──────────────────────────────────────────────────────────────────

function showAuthTab(tab) {
  document.getElementById('tab-register').style.display = tab === 'register' ? '' : 'none';
  document.getElementById('tab-login').style.display    = tab === 'login'    ? '' : 'none';
}

async function register() {
  const id   = document.getElementById('reg-id').value.trim();
  const name = document.getElementById('reg-name').value.trim();
  if (!id || !name) { document.getElementById('reg-error').textContent = 'ID and name required.'; return; }
  const res  = await fetch('/franchisees', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ id, name }),
  });
  const data = await res.json();
  if (!res.ok) { document.getElementById('reg-error').textContent = data.error; return; }
  showTokenReveal(data.token);
}

function showTokenReveal(t) {
  pendingToken = t;
  document.getElementById('token-value').textContent = t;
  document.getElementById('token-reveal').style.display = 'flex';
}

async function dismissTokenReveal() {
  document.getElementById('token-reveal').style.display = 'none';
  await connectWithToken(pendingToken);
  pendingToken = null;
}

async function copyToken() {
  const text = document.getElementById('token-value').textContent;
  try {
    await navigator.clipboard.writeText(text);
    const btn = document.getElementById('copy-token-btn');
    btn.textContent = 'Copied!';
    setTimeout(() => { btn.textContent = 'Copy'; }, 2000);
  } catch {}
}

async function loginWithToken() {
  const t = document.getElementById('login-token').value.trim();
  if (!t) { document.getElementById('login-error').textContent = 'Token required.'; return; }
  try { await connectWithToken(t); }
  catch { document.getElementById('login-error').textContent = 'Invalid token.'; }
}

async function connectWithToken(t) {
  token = t;
  localStorage.setItem('laser_token', t);
  await refreshProfile();
  openSse();
  showTokenStrip(t);
  switchTab(tabFromUrl() || 'orders');
}

function showTokenStrip(t) {
  document.getElementById('current-token').textContent = t;
  document.getElementById('token-strip').style.display = 'flex';
}

async function copyCurrentToken() {
  try {
    await navigator.clipboard.writeText(token);
    const btn = event.target;
    btn.textContent = 'Copied!';
    setTimeout(() => { btn.textContent = 'Copy'; }, 2000);
  } catch {}
}

function logout() {
  token = null; me = null;
  localStorage.removeItem('laser_token');
  if (sse) { sse.close(); sse = null; }
  document.getElementById('profile-bar').style.display  = 'none';
  document.getElementById('token-strip').style.display  = 'none';
  document.getElementById('player-tabs').style.display  = 'none';
  showPage('login');
}

async function refreshProfile() {
  const res = await fetch('/me', { headers: { Authorization: `Bearer ${token}` } });
  if (!res.ok) throw new Error('invalid token');
  me = await res.json();
  renderProfile();
  activeOrder = me.currentOrderId;
}

const UPGRADE_NAMES = ['', '🥉 Bronze', '🥈 Silver', '🥇 Gold'];

function renderProfile() {
  document.getElementById('profile-bar').style.display = 'flex';
  document.getElementById('profile-name').textContent = me.id;
  const tierEl = document.getElementById('profile-tier');
  tierEl.textContent = me.status;
  tierEl.className = `tier-badge tier-${me.status}`;
  document.getElementById('profile-earnings').textContent =
    '$' + me.totalEarnings.toFixed(2);
  const upEl = document.getElementById('profile-upgrade');
  const lvl = me.laserUpgrade ?? 0;
  const speedStr = me.effectiveLaserSpeed != null
    ? ` — ${me.effectiveLaserSpeed} u/s`
    : '';
  upEl.textContent = (lvl > 0 ? `${UPGRADE_NAMES[lvl]} ×${me.laserMultiplier}` : '⊙ Base laser') + speedStr;
}

// ── Tabs ──────────────────────────────────────────────────────────────────

function switchTab(name) {
  document.querySelectorAll('.player-tab').forEach(t => t.classList.remove('active'));
  document.querySelector(`.player-tab[data-tab="${name}"]`).classList.add('active');
  history.pushState({}, '', '/player/' + name);
  showPage(name);
  if (name === 'leaderboard') loadChart();
  if (name === 'history')     loadHistory();
  if (name === 'upgrades')    renderUpgrades();
}

// ── Upgrades ──────────────────────────────────────────────────────────────

const UPGRADE_DEFS = [
  { level: 1, name: 'Bronze', icon: '🥉', cls: 'up-bronze', multiplier: 1.5,  price: 500  },
  { level: 2, name: 'Silver', icon: '🥈', cls: 'up-silver', multiplier: 2.5,  price: 2000 },
  { level: 3, name: 'Gold',   icon: '🥇', cls: 'up-gold',   multiplier: 4,    price: 5000 },
];

function renderUpgrades() {
  const grid = document.getElementById('upgrade-grid');
  if (!grid || !me) return;
  const currentLevel = me.laserUpgrade ?? 0;
  const earnings = me.totalEarnings ?? 0;

  grid.innerHTML = UPGRADE_DEFS.map(u => {
    const isCurrent   = u.level === currentLevel;
    const isAffordable = !isCurrent && u.level === currentLevel + 1 && earnings >= u.price;
    const isLocked     = !isCurrent && u.level !== currentLevel + 1;
    const isNext       = u.level === currentLevel + 1;
    let cardClass = `upgrade-card ${u.cls}`;
    if (isCurrent)    cardClass += ' current';
    else if (isAffordable) cardClass += ' affordable';
    else if (isLocked) cardClass += ' locked';

    const btn = isCurrent
      ? `<div style="font-size:0.75rem;color:#16a34a;font-weight:600">✓ Active</div>`
      : isNext
        ? `<button class="btn-primary btn-small" onclick="buyUpgrade()" ${earnings < u.price ? 'disabled style="opacity:0.4"' : ''}>
             Buy — $${u.price.toLocaleString()}
           </button>`
        : `<div style="font-size:0.72rem;color:#aaa">Unlock previous level first</div>`;

    const baseSpeed = me.laserSpeed ?? null;
    const absSpeed = baseSpeed != null
      ? `<div style="font-size:0.75rem;color:#888;margin-bottom:6px">${baseSpeed * u.multiplier} u/s</div>`
      : '';

    return `
      <div class="${cardClass}">
        <div class="upgrade-icon">${u.icon}</div>
        <div class="upgrade-name">${u.name}</div>
        <div class="upgrade-mult">×${u.multiplier} laser speed</div>
        ${absSpeed}
        ${btn}
      </div>`;
  }).join('');
  document.getElementById('upgrade-msg').textContent = '';
}

async function buyUpgrade() {
  const res = await fetch('/me/upgrade', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
  });
  const data = await res.json();
  if (!res.ok) {
    document.getElementById('upgrade-msg').style.color = '#dc2626';
    document.getElementById('upgrade-msg').textContent = data.error;
    return;
  }
  me.laserUpgrade = data.laserUpgrade;
  me.laserMultiplier = data.laserMultiplier;
  me.totalEarnings = data.totalEarnings;
  renderProfile();
  renderUpgrades();
  document.getElementById('upgrade-msg').style.color = '#16a34a';
  document.getElementById('upgrade-msg').textContent =
    `✓ ${data.upgradeName} upgrade activated — laser now ×${data.laserMultiplier}`;
}

// ── Navigation ────────────────────────────────────────────────────────────

function showPage(name) {
  document.querySelectorAll('.page').forEach(p => p.classList.remove('active'));
  document.getElementById(`page-${name}`).classList.add('active');
  const gameTabs = GAME_TABS;
  const tabs = document.getElementById('player-tabs');
  if (tabs) tabs.style.display = gameTabs.includes(name) && token ? 'flex' : 'none';
  if (name !== 'plan') { clearInterval(deadlineInterval); deadlineInterval = null; }
  if (name !== 'cutting') stopCutLaser();
}

// ── SSE ───────────────────────────────────────────────────────────────────

function openSse() {
  if (sse) sse.close();
  sse = new EventSource(`/stream/orders?token=${encodeURIComponent(token)}`);

  sse.addEventListener('snapshot', e => {
    const orders = JSON.parse(e.data);
    pendingOrders.clear();
    orders.forEach(o => pendingOrders.set(o.id, o));
    renderOrdersList();
  });

  sse.addEventListener('order.new', e => {
    const o = JSON.parse(e.data);
    pendingOrders.set(o.id, o);
    renderOrdersList();
    highlightRow(o.id);
  });

  sse.addEventListener('order.completed', e => {
    const result = JSON.parse(e.data);
    if (activeOrder === result.orderId) {
      clearInterval(countdownInterval);
      showResult(result);
    }
    // Refresh chart/history if visible
    const active = document.querySelector('.page.active');
    if (active?.id === 'page-leaderboard') loadChart();
    if (active?.id === 'page-history')     loadHistory();
  });

  sse.addEventListener('status.changed', e => {
    const { franchiseeId, newStatus } = JSON.parse(e.data);
    if (me && franchiseeId === me.id) { me.status = newStatus; renderProfile(); }
  });

  sse.onerror = () => setTimeout(openSse, 3000);
}

// ── Orders list ───────────────────────────────────────────────────────────

const PIECE_COLORS = [
  { fill: 'rgba(34,197,94,0.3)',  stroke: '#16a34a' },
  { fill: 'rgba(59,130,246,0.3)', stroke: '#2563eb' },
  { fill: 'rgba(249,115,22,0.3)', stroke: '#ea580c' },
  { fill: 'rgba(168,85,247,0.3)', stroke: '#9333ea' },
  { fill: 'rgba(236,72,153,0.3)', stroke: '#db2777' },
];

function estimatedGain(order) {
  return order.pieces.reduce((s, p) => s + p.qty * p.gainPerPiece, 0);
}

function pieceSummary(pieces) {
  return pieces.map(p => `${p.pieceW.toFixed(0)}×${p.pieceH.toFixed(0)} ×${p.qty}`).join(', ');
}

function renderOrdersList() {
  const tbody    = document.getElementById('orders-list');
  const noOrders = document.getElementById('no-orders');
  const table    = document.getElementById('orders-table');
  tbody.innerHTML = '';
  if (pendingOrders.size === 0) {
    noOrders.style.display = ''; table.style.display = 'none';
    document.getElementById('orders-count').textContent = '';
    return;
  }
  // Filter out expired (past deadline) orders
  const active = [...pendingOrders.values()].filter(o => new Date(o.deadline) > Date.now());
  if (active.length === 0) {
    noOrders.style.display = ''; table.style.display = 'none';
    document.getElementById('orders-count').textContent = '';
    return;
  }
  noOrders.style.display = 'none'; table.style.display = '';
  document.getElementById('orders-count').textContent = `${active.length} available`;
  const sorted = active.sort((a, b) => estimatedGain(b) - estimatedGain(a));
  for (const o of sorted) {
    const tr = document.createElement('tr');
    tr.id = `ord-${o.id}`;
    const deadline = new Date(o.deadline);
    const diffMin = Math.round((deadline - Date.now()) / 60000);
    const gain = estimatedGain(o);
    tr.innerHTML = `
      <td><span class="tag tag-${o.category}">${o.category}</span></td>
      <td>${o.supportW}×${o.supportH} ${o.unit}</td>
      <td style="font-size:0.72rem">${pieceSummary(o.pieces)}</td>
      <td>${diffMin > 0 ? diffMin + 'min' : '<span style="color:#dc2626">expired</span>'}</td>
      <td style="color:#16a34a;font-weight:600">+${gain.toFixed(1)}</td>
      <td style="color:#dc2626">-${o.errorPenalty.toFixed(1)}</td>
      <td style="color:#f59e0b">-${o.delayPenalty.toFixed(1)}</td>
      <td><button class="btn-primary btn-small" onclick="openClaim('${o.id}')">Claim</button></td>
    `;
    tbody.appendChild(tr);
  }
}

function highlightRow(orderId) {
  const row = document.getElementById(`ord-${orderId}`);
  if (!row) return;
  row.classList.remove('new-order-row'); void row.offsetWidth; row.classList.add('new-order-row');
}

// ── Claim ─────────────────────────────────────────────────────────────────

function openClaim(orderId) {
  if (activeOrder) { alert('You already have an active order.'); return; }
  pendingClaimOrderId = orderId;
  const o = pendingOrders.get(orderId);
  const gain = estimatedGain(o);
  document.getElementById('claim-order-info').innerHTML =
    `${o.category.toUpperCase()} — support ${o.supportW}×${o.supportH} ${o.unit} — ${o.pieces.length} piece type(s) — est. gain +${gain.toFixed(1)}`;
  document.getElementById('claim-error').textContent = '';
  document.getElementById('claim-modal').style.display = 'flex';
}

function closeClaim() {
  document.getElementById('claim-modal').style.display = 'none';
  pendingClaimOrderId = null;
}

async function confirmClaim() {
  const res = await fetch(`/orders/${pendingClaimOrderId}/claim`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({}),
  });
  const data = await res.json();
  if (!res.ok) { document.getElementById('claim-error').textContent = data.error; return; }
  activeOrder = pendingClaimOrderId;
  pendingOrders.delete(pendingClaimOrderId);
  closeClaim();
  showPlanPage(data.order);
}

// ── Cutting plan visualizer ───────────────────────────────────────────────

let currentOrderForPlan = null;
const flipStates = new Map(); // key: `${pieceIdx}-${copyIdx}` → boolean

function isFlipped(i, copy) { return flipStates.get(`${i}-${copy}`) ?? false; }

function toggleFlip(i, copy) {
  const key = `${i}-${copy}`;
  flipStates.set(key, !flipStates.get(key));
  // Update button label to reflect new state
  const btn = document.getElementById(`flip-btn-${i}-${copy}`);
  if (btn) btn.textContent = flipStates.get(key) ? '⟳ Flipped' : '⟳ Flip';
  updateViz();
}

function showPlanPage(order) {
  currentOrderForPlan = order;
  flipStates.clear();
  const gain = estimatedGain(order);
  document.getElementById('plan-info').innerHTML = `
    <div class="info-item"><div class="label">Support</div><div class="value">${order.supportW}×${order.supportH} ${order.unit}</div></div>
    <div class="info-item"><div class="label">Piece types</div><div class="value">${order.pieces.length}</div></div>
    <div class="info-item"><div class="label">Est. gain</div><div class="value" style="color:#16a34a">+${gain.toFixed(1)}</div></div>
    <div class="info-item"><div class="label">Error penalty</div><div class="value" style="color:#dc2626">−${order.errorPenalty.toFixed(1)}</div></div>
  `;

  const piecesInputs = document.getElementById('pieces-inputs');
  piecesInputs.innerHTML = order.pieces.map((p, i) => {
    const c = PIECE_COLORS[i % PIECE_COLORS.length];
    const header = `<div style="font-size:0.72rem;color:${c.stroke};font-weight:600;margin:8px 0 4px;padding-left:4px">
      ${p.pieceW.toFixed(1)}×${p.pieceH.toFixed(1)} ${order.unit} · ${p.qty} cop${p.qty > 1 ? 'ies' : 'y'} · +${p.gainPerPiece.toFixed(2)}/pc
    </div>`;
    const rows = Array.from({ length: p.qty }, (_, copy) => `
      <div class="piece-placement-row">
        <div class="piece-color-dot" style="background:${c.stroke}"></div>
        <div class="piece-info" style="font-size:0.7rem">Copy ${copy + 1}</div>
        <div class="piece-coord">X <input type="number" min="0" step="1" value="0" id="piece-x-${i}-${copy}" oninput="updateViz()"></div>
        <div class="piece-coord">Y <input type="number" min="0" step="1" value="0" id="piece-y-${i}-${copy}" oninput="updateViz()"></div>
        <button id="flip-btn-${i}-${copy}" onclick="toggleFlip(${i},${copy})" style="font-size:0.68rem;padding:2px 6px;border-radius:4px;border:1px solid #555;background:#1a1a1a;color:#ccc;cursor:pointer">⟳ Flip</button>
        <div class="piece-valid-indicator pv-ok" id="piece-valid-${i}-${copy}">✓</div>
      </div>`).join('');
    return header + rows;
  }).join('');

  buildSvg(order);
  updateViz();
  showPage('plan');

  const deadlineMs = new Date(order.deadline).getTime();
  clearInterval(deadlineInterval);
  deadlineInterval = setInterval(() => {
    const delta = Math.max(0, deadlineMs - Date.now());
    const s = Math.floor(delta / 1000);
    const el = document.getElementById('plan-deadline-countdown');
    if (!el) return;
    el.textContent = String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0');
    el.style.color = s < 60 ? '#dc2626' : '#fb923c';
    if (delta === 0) { clearInterval(deadlineInterval); deadlineInterval = null; }
  }, 500);
}

function buildSvg(order) {
  const svg = document.getElementById('viz-svg');
  const W = order.supportW, H = order.supportH;
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  const step = Math.pow(10, Math.floor(Math.log10(Math.max(W, H))) - 1);
  const sw = W * 0.002;
  let grid = '';
  for (let x = step; x < W; x += step)
    grid += `<line x1="${x}" y1="0" x2="${x}" y2="${H}" stroke="#e2e8f0" stroke-width="${sw}"/>`;
  for (let y = step; y < H; y += step)
    grid += `<line x1="0" y1="${y}" x2="${W}" y2="${y}" stroke="#e2e8f0" stroke-width="${sw}"/>`;

  const pieceRects = order.pieces.map((p, i) => {
    const c = PIECE_COLORS[i % PIECE_COLORS.length];
    return Array.from({ length: p.qty }, (_, copy) => `
      <rect id="viz-piece-${i}-${copy}" x="0" y="0" width="${p.pieceW}" height="${p.pieceH}"
        fill="${c.fill}" stroke="${c.stroke}" stroke-width="${W*0.004}" rx="${W*0.004}" opacity="0.9"/>
      <text id="viz-label-${i}-${copy}" x="0" y="0" font-size="${W*0.04}" fill="${c.stroke}" font-weight="bold"></text>`
    ).join('');
  }).join('');

  svg.innerHTML = `
    <rect x="0" y="0" width="${W}" height="${H}" fill="#f1f5f9" stroke="#cbd5e1" stroke-width="${W*0.005}"/>
    ${grid}
    ${pieceRects}
    <text x="${W/2}" y="${H - W*0.02}" text-anchor="middle" font-size="${W*0.04}" fill="#94a3b8">${W} ${order.unit}</text>
    <text x="${W*0.03}" y="${H/2}" text-anchor="middle" font-size="${W*0.04}" fill="#94a3b8"
      transform="rotate(-90 ${W*0.03} ${H/2})">${H} ${order.unit}</text>
  `;
}

function rectOverlap(ax, ay, aw, ah, bx, by, bw, bh) {
  return ax < bx + bw && bx < ax + aw && ay < by + bh && by < ay + ah;
}

function updateViz() {
  const o = currentOrderForPlan;
  if (!o) return;

  // Collect all placed rects for overlap detection (using effective dimensions)
  const placed = [];
  o.pieces.forEach((p, i) => {
    Array.from({ length: p.qty }, (_, copy) => {
      const x = parseFloat(document.getElementById(`piece-x-${i}-${copy}`)?.value) || 0;
      const y = parseFloat(document.getElementById(`piece-y-${i}-${copy}`)?.value) || 0;
      const flipped = isFlipped(i, copy);
      const w = flipped ? p.pieceH : p.pieceW;
      const h = flipped ? p.pieceW : p.pieceH;
      placed.push({ i, copy, x, y, w, h });
    });
  });

  // Mark which rects overlap with any other
  const overlapping = new Set();
  for (let a = 0; a < placed.length; a++) {
    for (let b = a + 1; b < placed.length; b++) {
      const ra = placed[a], rb = placed[b];
      if (rectOverlap(ra.x, ra.y, ra.w, ra.h, rb.x, rb.y, rb.w, rb.h)) {
        overlapping.add(`${ra.i}-${ra.copy}`);
        overlapping.add(`${rb.i}-${rb.copy}`);
      }
    }
  }

  let allValid = true;

  o.pieces.forEach((p, i) => {
    const c = PIECE_COLORS[i % PIECE_COLORS.length];
    Array.from({ length: p.qty }, (_, copy) => {
      const x = parseFloat(document.getElementById(`piece-x-${i}-${copy}`)?.value) || 0;
      const y = parseFloat(document.getElementById(`piece-y-${i}-${copy}`)?.value) || 0;
      const flipped = isFlipped(i, copy);
      const w = flipped ? p.pieceH : p.pieceW;
      const h = flipped ? p.pieceW : p.pieceH;
      const inBounds = x >= 0 && y >= 0 && x + w <= o.supportW && y + h <= o.supportH;
      const hasOverlap = overlapping.has(`${i}-${copy}`);
      const valid = inBounds && !hasOverlap;
      if (!valid) allValid = false;

      const rect = document.getElementById(`viz-piece-${i}-${copy}`);
      if (rect) {
        rect.setAttribute('x', x); rect.setAttribute('y', y);
        rect.setAttribute('width', w); rect.setAttribute('height', h);
        rect.setAttribute('fill', valid ? c.fill : 'rgba(239,68,68,0.3)');
        rect.setAttribute('stroke', valid ? c.stroke : '#dc2626');
      }
      const label = document.getElementById(`viz-label-${i}-${copy}`);
      if (label) {
        label.setAttribute('x', x + o.supportW * 0.02);
        label.setAttribute('y', y + o.supportW * 0.07);
        label.setAttribute('fill', valid ? c.stroke : '#dc2626');
        label.textContent = `${w.toFixed(0)}×${h.toFixed(0)}`;
      }
      const vi = document.getElementById(`piece-valid-${i}-${copy}`);
      if (vi) {
        vi.textContent = valid ? '✓' : '✗';
        vi.className = `piece-valid-indicator ${valid ? 'pv-ok' : 'pv-err'}`;
      }
    });
  });

  const st = document.getElementById('viz-status');
  if (st) {
    const hasOverlaps = overlapping.size > 0;
    if (allValid) {
      st.style.cssText = 'font-size:0.8rem;margin-bottom:12px;padding:8px;border-radius:6px;background:#f0fdf4;color:#16a34a;border:1px solid #bbf7d0';
      st.textContent = '✓ All pieces fit within support';
    } else if (hasOverlaps) {
      st.style.cssText = 'font-size:0.8rem;margin-bottom:12px;padding:8px;border-radius:6px;background:#fef2f2;color:#dc2626;border:1px solid #fecaca';
      st.textContent = '✗ Pieces are overlapping — overlapping cuts are forbidden and will incur an error penalty';
    } else {
      st.style.cssText = 'font-size:0.8rem;margin-bottom:12px;padding:8px;border-radius:6px;background:#fef2f2;color:#dc2626;border:1px solid #fecaca';
      st.textContent = '✗ One or more pieces exceed support bounds — error penalty will apply';
    }
  }
}

async function submitPlan() {
  const o = currentOrderForPlan;
  const placements = o.pieces.flatMap((p, i) =>
    Array.from({ length: p.qty }, (_, copy) => ({
      pieceId: p.id,
      x: parseFloat(document.getElementById(`piece-x-${i}-${copy}`)?.value) || 0,
      y: parseFloat(document.getElementById(`piece-y-${i}-${copy}`)?.value) || 0,
      flipped: isFlipped(i, copy),
    }))
  );
  const res = await fetch(`/orders/${activeOrder}/cutting-plan`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ placements }),
  });
  const data = await res.json();
  if (!res.ok) { document.getElementById('plan-error').textContent = data.error; return; }
  const enrichedPlacements = placements.map(pl => {
    const piece = o.pieces.find(p => p.id === pl.pieceId);
    return { ...pl, pieceW: pl.flipped ? piece.pieceH : piece.pieceW, pieceH: pl.flipped ? piece.pieceW : piece.pieceH };
  });
  showCuttingPage(data.cuttingEndsAt, o, enrichedPlacements);
}

async function cancelClaim() {
  if (!confirm('Cancel this claim? The delay penalty will be applied.')) return;
  const res = await fetch(`/orders/${activeOrder}/claim`, {
    method: 'DELETE', headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) { document.getElementById('plan-error').textContent = (await res.json()).error; return; }
  activeOrder = null; await refreshProfile(); showPage('orders');
}

// ── Cutting countdown + embedded visualizer ───────────────────────────────

function showCuttingPage(endsAt, order, placements) {
  showPage('cutting');
  const end = new Date(endsAt).getTime();
  clearInterval(countdownInterval);
  countdownInterval = setInterval(() => {
    const delta = Math.max(0, end - Date.now());
    const s = Math.floor(delta / 1000);
    document.getElementById('countdown-display').textContent =
      String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0');
    if (delta === 0) clearInterval(countdownInterval);
  }, 500);
  if (order && placements) {
    renderCutCanvas(order, placements);
    startCutLaser(order, placements, endsAt);
  }
}

function renderCutCanvas(order, placements) {
  const wrap = document.getElementById('cut-viz-wrap');
  const canvas = document.getElementById('cut-canvas');
  if (!wrap || !canvas) return;
  const PAD = 24;
  const wW = wrap.clientWidth || 400;
  const wH = wrap.clientHeight || 300;
  const fit = Math.min((wW - PAD * 2) / order.supportW, (wH - PAD * 2) / order.supportH);
  const cW = Math.round(order.supportW * fit + PAD * 2);
  const cH = Math.round(order.supportH * fit + PAD * 2);
  canvas.width = cW; canvas.height = cH;
  canvas.style.width = cW + 'px'; canvas.style.height = cH + 'px';
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, cW, cH);
  const ox = PAD, oy = PAD;
  ctx.fillStyle = '#1a1a1a';
  ctx.fillRect(ox, oy, order.supportW * fit, order.supportH * fit);
  ctx.strokeStyle = '#222'; ctx.lineWidth = 0.5;
  const step = Math.pow(10, Math.floor(Math.log10(Math.max(order.supportW, order.supportH))) - 1) * fit;
  for (let x = ox; x <= ox + order.supportW * fit; x += step) { ctx.beginPath(); ctx.moveTo(x, oy); ctx.lineTo(x, oy + order.supportH * fit); ctx.stroke(); }
  for (let y = oy; y <= oy + order.supportH * fit; y += step) { ctx.beginPath(); ctx.moveTo(ox, y); ctx.lineTo(ox + order.supportW * fit, y); ctx.stroke(); }
  ctx.strokeStyle = '#555'; ctx.lineWidth = 1.5; ctx.setLineDash([]);
  ctx.strokeRect(ox, oy, order.supportW * fit, order.supportH * fit);
  placements.forEach((p, i) => {
    const color = CUT_PIECE_COLORS[i % CUT_PIECE_COLORS.length];
    ctx.fillStyle = color + '22';
    ctx.fillRect(ox + p.x * fit, oy + p.y * fit, p.pieceW * fit, p.pieceH * fit);
    ctx.strokeStyle = color; ctx.lineWidth = 1.5; ctx.setLineDash([5, 3]);
    ctx.strokeRect(ox + p.x * fit, oy + p.y * fit, p.pieceW * fit, p.pieceH * fit);
    ctx.setLineDash([]);
  });
}

function buildCutLaserPath(placements) {
  const segs = [];
  for (const p of placements) {
    const corners = [
      { x: p.x, y: p.y }, { x: p.x + p.pieceW, y: p.y },
      { x: p.x + p.pieceW, y: p.y + p.pieceH }, { x: p.x, y: p.y + p.pieceH },
      { x: p.x, y: p.y },
    ];
    for (let i = 0; i < corners.length - 1; i++) segs.push({ from: corners[i], to: corners[i + 1] });
  }
  return segs;
}

function stopCutLaser() {
  if (cutLaserAnimation) { cancelAnimationFrame(cutLaserAnimation); cutLaserAnimation = null; }
  const beam = document.getElementById('cut-beam');
  if (beam) beam.style.display = 'none';
}

function startCutLaser(order, placements, endsAt) {
  stopCutLaser();
  const wrap = document.getElementById('cut-viz-wrap');
  const canvas = document.getElementById('cut-canvas');
  const beam = document.getElementById('cut-beam');
  if (!wrap || !canvas || !beam) return;
  const upgrade = me?.laserUpgrade ?? 0;
  const color = cutLaserColor(upgrade);
  beam.style.background = color;
  beam.style.boxShadow = `0 0 8px 2px ${color}aa`;
  beam.style.display = 'block';
  const endTs = new Date(endsAt).getTime();
  const totalMs = endTs - Date.now();
  if (totalMs <= 0) { stopCutLaser(); return; }
  const PAD = 24;
  const wW = wrap.clientWidth || 400;
  const wH = wrap.clientHeight || 300;
  const fit = Math.min((wW - PAD * 2) / order.supportW, (wH - PAD * 2) / order.supportH);
  const segs = buildCutLaserPath(placements);
  const dists = segs.map(s => Math.hypot(s.to.x - s.from.x, s.to.y - s.from.y));
  const total = dists.reduce((a, b) => a + b, 0);
  const cum = dists.reduce((acc, d) => [...acc, acc[acc.length - 1] + d], [0]);
  const SZ = 10;
  let start = null;
  function animate(ts) {
    if (!start) start = ts;
    const prog = Math.min((ts - start) / totalMs, 1);
    const dist = prog * total;
    let si = 0;
    for (let i = 1; i < cum.length; i++) { if (cum[i] >= dist) { si = i - 1; break; } }
    const t = cum[si + 1] > cum[si] ? (dist - cum[si]) / (cum[si + 1] - cum[si]) : 0;
    const seg = segs[si];
    if (!seg) return;
    const bx = seg.from.x + (seg.to.x - seg.from.x) * t;
    const by = seg.from.y + (seg.to.y - seg.from.y) * t;
    const wrapR = wrap.getBoundingClientRect();
    const canvR = canvas.getBoundingClientRect();
    beam.style.left = `${canvR.left - wrapR.left + PAD + bx * fit - SZ / 2}px`;
    beam.style.top  = `${canvR.top  - wrapR.top  + PAD + by * fit - SZ / 2}px`;
    if (prog < 1) { cutLaserAnimation = requestAnimationFrame(animate); }
    else stopCutLaser();
  }
  cutLaserAnimation = requestAnimationFrame(animate);
}

// ── Result ────────────────────────────────────────────────────────────────

function showResult(result) {
  activeOrder = null; me.totalEarnings = result.totalEarnings; me.status = result.newStatus;
  renderProfile();
  const gainEl = document.getElementById('result-gain');
  gainEl.textContent = (result.gain >= 0 ? '+' : '') + result.gain.toFixed(2) + ' pts';
  gainEl.className = 'result-gain ' + (result.gain >= 0 ? 'positive' : 'negative');
  document.getElementById('result-detail').textContent =
    `Total earnings: ${result.totalEarnings.toFixed(2)} pts — Status: ${result.newStatus}`;
  const nb = document.getElementById('result-neighbours');
  nb.innerHTML = '';
  if (result.previousFranchisee) nb.innerHTML += `<div class="neighbour">
    <div class="n-label">▲ Above you</div>
    <div>${result.previousFranchisee.name ?? result.previousFranchisee.id}</div>
    <div style="font-weight:600">${result.previousFranchisee.totalEarnings.toFixed(2)} pts</div></div>`;
  if (result.nextFranchisee) nb.innerHTML += `<div class="neighbour">
    <div class="n-label">▼ Below you</div>
    <div>${result.nextFranchisee.name ?? result.nextFranchisee.id}</div>
    <div style="font-weight:600">${result.nextFranchisee.totalEarnings.toFixed(2)} pts</div></div>`;
  showPage('result');
}

function backToOrders() { showPage('orders'); }

// ── Leaderboard chart ─────────────────────────────────────────────────────

async function loadChart() {
  const url = token
    ? `/leaderboard/curves?token=${encodeURIComponent(token)}`
    : '/leaderboard/curves';
  const res = await fetch(url);
  if (!res.ok) return;
  renderChart(await res.json());
}

function renderChart({ selfIndex, gameStart, series }) {
  const svg = document.getElementById('chart-svg');
  const W = 800, H = 280;
  const PAD = { top: 24, right: 24, bottom: 32, left: 64 };
  const cW = W - PAD.left - PAD.right;
  const cH = H - PAD.top - PAD.bottom;

  if (!series.length || series.every(s => s.length === 0)) {
    svg.innerHTML = '<text x="400" y="140" text-anchor="middle" fill="#aaa" font-size="14" font-family="system-ui">No data yet — complete an order to see curves</text>';
    return;
  }

  const now = Date.now();
  // Extend each series to "now" at the same last value; prepend a 0 point at game start
  const t0 = gameStart ?? series.flat().reduce((m, p) => Math.min(m, p.t), Infinity);
  const extended = series.map(pts => {
    if (pts.length === 0) return [{ t: t0, v: 0 }, { t: now, v: 0 }];
    const last = pts[pts.length - 1].v;
    return [{ t: t0, v: 0 }, ...pts, { t: now, v: last }];
  });

  const allV = extended.flat().map(p => p.v);
  const vMin = Math.min(0, ...allV);
  const vMax = Math.max(0, ...allV);
  const vRange = vMax - vMin || 1;

  const tx = t => PAD.left + ((t - t0) / (now - t0 || 1)) * cW;
  const ty = v => PAD.top + cH - ((v - vMin) / vRange) * cH;

  // Grid + Y axis labels
  const gridVals = [];
  const step = Math.pow(10, Math.floor(Math.log10(Math.max(Math.abs(vMin), Math.abs(vMax), 1))));
  for (let v = Math.ceil(vMin / step) * step; v <= vMax + step * 0.1; v += step) {
    gridVals.push(Math.round(v));
  }
  if (!gridVals.includes(0)) gridVals.push(0);

  let out = '';

  // Grid lines
  for (const v of gridVals) {
    const y = ty(v);
    const isZero = v === 0;
    out += `<line x1="${PAD.left}" y1="${y}" x2="${W - PAD.right}" y2="${y}"
      stroke="${isZero ? '#555' : '#e5e5e5'}" stroke-width="${isZero ? 1.5 : 0.8}"/>`;
    out += `<text x="${PAD.left - 8}" y="${y + 4}" text-anchor="end" fill="#9ca3af"
      font-size="11" font-family="system-ui">${v >= 0 ? '+' : ''}${v}</text>`;
  }

  // X axis labels (time elapsed)
  const totalSecs = Math.round((now - t0) / 1000);
  const labelCount = Math.min(6, Math.max(2, Math.floor(cW / 100)));
  for (let i = 0; i <= labelCount; i++) {
    const frac = i / labelCount;
    const x = PAD.left + frac * cW;
    const secs = Math.round(frac * totalSecs);
    const label = secs < 60 ? `${secs}s` : `${Math.round(secs / 60)}min`;
    out += `<text x="${x}" y="${H - 6}" text-anchor="middle" fill="#9ca3af" font-size="10" font-family="system-ui">${label}</text>`;
  }

  // Series (others first, self on top)
  const order = [...series.keys()].filter(i => i !== selfIndex);
  if (selfIndex >= 0) order.push(selfIndex);

  for (const i of order) {
    const pts = extended[i];
    const isSelf = i === selfIndex;
    const points = pts.map(p => `${tx(p.t).toFixed(1)},${ty(p.v).toFixed(1)}`).join(' ');
    out += `<polyline points="${points}" fill="none"
      stroke="${isSelf ? '#ef4444' : '#d1d5db'}"
      stroke-width="${isSelf ? 2.5 : 1.5}"
      stroke-linejoin="round"
      opacity="${isSelf ? 1 : 0.7}"/>`;
    // Dot at last real point
    const last = extended[i][extended[i].length - 2];
    out += `<circle cx="${tx(last.t).toFixed(1)}" cy="${ty(last.v).toFixed(1)}"
      r="${isSelf ? 4 : 3}"
      fill="${isSelf ? '#ef4444' : '#d1d5db'}" opacity="${isSelf ? 1 : 0.7}"/>`;
  }

  // Axes
  out += `<line x1="${PAD.left}" y1="${PAD.top}" x2="${PAD.left}" y2="${H - PAD.bottom}" stroke="#e5e5e5" stroke-width="1"/>`;

  svg.innerHTML = out;
}

// ── History ───────────────────────────────────────────────────────────────

async function loadHistory() {
  const res = await fetch('/me/history', { headers: { Authorization: `Bearer ${token}` } });
  if (!res.ok) return;
  renderHistory(await res.json());
}

function renderHistory(items) {
  const empty = document.getElementById('history-empty');
  const table = document.getElementById('history-table');
  const tbody = document.getElementById('history-body');

  if (!items.length) { empty.style.display = ''; table.style.display = 'none'; return; }
  empty.style.display = 'none'; table.style.display = '';

  tbody.innerHTML = items.map(h => {
    const date = new Date(h.completedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    const validBadge = h.wasCancelled
      ? '<span class="hist-badge hist-cancel">cancelled</span>'
      : h.hadError
        ? '<span class="hist-badge hist-err">invalid</span>'
        : '<span class="hist-badge hist-ok">valid</span>';
    const lateBadge = h.wasCancelled ? '' : h.wasLate
      ? '<span class="hist-badge hist-late">late</span>'
      : '<span class="hist-badge hist-ok">on time</span>';
    const netClass = h.net >= 0 ? 'hist-net-pos' : 'hist-net-neg';
    const netStr = (h.net >= 0 ? '+' : '') + h.net.toFixed(2) + ' pts';
    const piecesStr = h.pieces && h.pieces.length > 0
      ? h.pieces.map(p => `${p.pieceW.toFixed(0)}×${p.pieceH.toFixed(0)} ×${p.qty}`).join(', ')
      : '—';
    return `<tr>
      <td style="color:#888;font-size:0.75rem">${date}</td>
      <td style="font-size:0.72rem">${piecesStr}</td>
      <td>${h.supportW}×${h.supportH}</td>
      <td>${validBadge}</td>
      <td>${lateBadge}</td>
      <td class="${netClass}">${netStr}</td>
    </tr>`;
  }).join('');
}

// ── Boot ──────────────────────────────────────────────────────────────────

async function boot() {
  const saved = localStorage.getItem('laser_token');
  if (saved) {
    try { await connectWithToken(saved); } catch { /* bad token, stay on login */ }
  }
}

window.addEventListener('popstate', () => {
  if (!token) return;
  const t = tabFromUrl();
  if (!t) return;
  document.querySelectorAll('.player-tab').forEach(b => b.classList.remove('active'));
  const btn = document.querySelector(`.player-tab[data-tab="${t}"]`);
  if (btn) btn.classList.add('active');
  showPage(t);
  if (t === 'leaderboard') loadChart();
  if (t === 'history') loadHistory();
  if (t === 'upgrades') renderUpgrades();
});

boot();
