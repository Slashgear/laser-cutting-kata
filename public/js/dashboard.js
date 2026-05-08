const orders = new Map();
const MAX_EVENTS = 60;

const PALETTE = ['#6c63ff','#38bdf8','#fb923c','#22c55e','#facc15','#f472b6','#a78bfa','#34d399'];

function nowStr() {
  return new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

function shortId(id) { return id ? id.slice(0, 8) + '…' : '—'; }

// ── Event feed ────────────────────────────────────────────────────────────────

const FEED_KEY = 'dashboard_events';

function loadStoredEvents() {
  try { return JSON.parse(sessionStorage.getItem(FEED_KEY) || '[]'); } catch { return []; }
}

function saveStoredEvents(events) {
  try { sessionStorage.setItem(FEED_KEY, JSON.stringify(events)); } catch {}
}

function renderEventDiv(ev) {
  const div = document.createElement('div');
  div.className = 'ev';
  div.innerHTML = `
    <span class="ev-time">${ev.time}</span>
    <span class="ev-badge ${ev.badgeClass}">${ev.badgeLabel}</span>
    <span class="ev-detail">${ev.detail}</span>
  `;
  return div;
}

function restoreFeed() {
  const stored = loadStoredEvents();
  if (stored.length === 0) return;
  const feed = document.getElementById('events-feed');
  const empty = document.getElementById('feed-empty');
  if (empty) empty.remove();
  stored.forEach(ev => feed.appendChild(renderEventDiv(ev)));
}

function addEvent(badgeClass, badgeLabel, detail) {
  const feed = document.getElementById('events-feed');
  const empty = document.getElementById('feed-empty');
  if (empty) empty.remove();

  const ev = { time: nowStr(), badgeClass, badgeLabel, detail };
  const div = renderEventDiv(ev);
  feed.insertBefore(div, feed.firstChild);
  while (feed.children.length > MAX_EVENTS) feed.removeChild(feed.lastChild);

  const stored = [ev, ...loadStoredEvents()].slice(0, MAX_EVENTS);
  saveStoredEvents(stored);
}

// ── Stats ─────────────────────────────────────────────────────────────────────

function updateStats() {
  const counts = { pending: 0, claimed: 0, cutting: 0, completed: 0 };
  for (const o of orders.values()) {
    if (counts[o.status] !== undefined) counts[o.status]++;
  }
  document.getElementById('count-pending').textContent = counts.pending;
  document.getElementById('count-claimed').textContent = counts.claimed;
  document.getElementById('count-cutting').textContent = counts.cutting;
  document.getElementById('count-completed').textContent = counts.completed;
}

// ── Chart ─────────────────────────────────────────────────────────────────────

async function loadChart() {
  const res = await fetch('/leaderboard/curves');
  if (!res.ok) return;
  renderChart(await res.json());
}

function renderChart({ series, gameStart }) {
  const svg = document.getElementById('chart-svg');
  const empty = document.getElementById('chart-empty');
  if (!svg) return;

  if (!series || series.length === 0) {
    svg.innerHTML = '';
    if (empty) empty.style.display = '';
    return;
  }
  if (empty) empty.style.display = 'none';

  const now = Date.now();
  const t0 = gameStart ?? Math.min(...series.flat().map(p => p.t));

  const extended = series.map(s => {
    if (s.length === 0) return [];
    const last = s[s.length - 1];
    return [{ t: t0, v: 0 }, ...s, { t: now, v: last.v }];
  }).filter(s => s.length > 0);

  if (extended.length === 0) {
    svg.innerHTML = '';
    if (empty) empty.style.display = '';
    return;
  }

  const rect = svg.getBoundingClientRect();
  const W = Math.max(rect.width || 260, 100);
  const H = Math.max(rect.height || 200, 80);
  const PAD = { top: 10, right: 8, bottom: 24, left: 40 };
  const innerW = W - PAD.left - PAD.right;
  const innerH = H - PAD.top - PAD.bottom;

  const allV = extended.flat().map(p => p.v);
  const allT = extended.flat().map(p => p.t);
  const minV = Math.min(0, ...allV);
  const maxV = Math.max(...allV, 1);
  const minT = Math.min(...allT);
  const maxT = Math.max(...allT, minT + 1);

  const sx = t => PAD.left + (t - minT) / (maxT - minT) * innerW;
  const sy = v => PAD.top + (1 - (v - minV) / (maxV - minV)) * innerH;

  const range = maxV - minV || 1;
  const raw = Math.pow(10, Math.floor(Math.log10(range)));
  const gridStep = range / raw > 5 ? raw * 2 : raw;

  let out = '';

  for (let v = Math.ceil(minV / gridStep) * gridStep; v <= maxV + gridStep * 0.01; v += gridStep) {
    const y = sy(v);
    out += `<line x1="${PAD.left}" x2="${W - PAD.right}" y1="${y.toFixed(1)}" y2="${y.toFixed(1)}" stroke="#1e1e1e" stroke-dasharray="2,3"/>`;
    out += `<text x="${PAD.left - 4}" y="${(y + 3).toFixed(1)}" text-anchor="end" fill="#444" font-size="9">${Math.round(v)}</text>`;
  }

  if (minV < 0) {
    const y0 = sy(0);
    out += `<line x1="${PAD.left}" x2="${W - PAD.right}" y1="${y0.toFixed(1)}" y2="${y0.toFixed(1)}" stroke="#333"/>`;
  }

  extended.forEach((s, i) => {
    const color = PALETTE[i % PALETTE.length];
    const pts = s.map(p => `${sx(p.t).toFixed(1)},${sy(p.v).toFixed(1)}`).join(' ');
    out += `<polyline points="${pts}" fill="none" stroke="${color}" stroke-width="1.5" opacity="0.85"/>`;
    const last = s[s.length - 2] ?? s[s.length - 1];
    out += `<circle cx="${sx(last.t).toFixed(1)}" cy="${sy(last.v).toFixed(1)}" r="2.5" fill="${color}"/>`;
  });

  for (let i = 0; i <= 4; i++) {
    const frac = i / 4;
    const t = minT + frac * (maxT - minT);
    const sec = Math.round((t - t0) / 1000);
    const label = sec >= 60 ? `${Math.round(sec / 60)}m` : `${sec}s`;
    out += `<text x="${sx(t).toFixed(1)}" y="${H - 4}" text-anchor="middle" fill="#444" font-size="9">${label}</text>`;
  }

  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  svg.innerHTML = out;
}

// ── SSE ───────────────────────────────────────────────────────────────────────

function connect() {
  restoreFeed();
  const es = new EventSource('/stream/dashboard');

  es.addEventListener('snapshot', e => {
    const snap = JSON.parse(e.data);
    snap.forEach(o => { orders.set(o.id, o); });
    document.getElementById('conn-dot').className = 'dot connected';
    document.getElementById('conn-label').textContent = 'Live';
    updateStats();
    loadChart();
  });

  es.addEventListener('order.new', e => {
    const o = JSON.parse(e.data);
    orders.set(o.id, o);
    const pieces = (o.pieces || []).map(p => `${p.pieceW.toFixed(0)}×${p.pieceH.toFixed(0)} ×${p.qty}`).join(', ');
    const gain = (o.pieces || []).reduce((s, p) => s + p.qty * p.gainPerPiece, 0).toFixed(1);
    addEvent('ev-new', 'new order',
      `<span class="ev-hl">${shortId(o.id)}</span> · ${o.category} · ${o.supportW}×${o.supportH} ${o.unit} · ${pieces} · <span class="ev-hl">+${gain}</span>`);
    updateStats();
  });

  es.addEventListener('order.claimed', e => {
    const { orderId, franchiseeId } = JSON.parse(e.data);
    const o = orders.get(orderId);
    if (o) { orders.set(orderId, { ...o, status: 'claimed', claimedBy: franchiseeId }); updateStats(); }
    addEvent('ev-claimed', 'claimed',
      `<span class="ev-hl">${shortId(orderId)}</span> by <span class="ev-hl">${shortId(franchiseeId)}</span>`);
  });

  es.addEventListener('order.cutting_started', e => {
    const { orderId, franchiseeId } = JSON.parse(e.data);
    const o = orders.get(orderId);
    if (o) { orders.set(orderId, { ...o, status: 'cutting' }); updateStats(); }
    addEvent('ev-cutting', 'cutting',
      `<span class="ev-hl">${shortId(orderId)}</span> by <span class="ev-hl">${shortId(franchiseeId)}</span>`);
  });

  es.addEventListener('order.completed', e => {
    const { orderId, franchiseeId, gain } = JSON.parse(e.data);
    const o = orders.get(orderId);
    if (o) { orders.set(orderId, { ...o, status: 'completed' }); updateStats(); }
    const gainStr = gain >= 0 ? `+${gain.toFixed(2)}` : gain.toFixed(2);
    addEvent('ev-completed', 'completed',
      `<span class="ev-hl">${shortId(orderId)}</span> by <span class="ev-hl">${shortId(franchiseeId)}</span> · <span class="ev-hl">${gainStr}</span>`);
    loadChart();
  });

  es.addEventListener('order.cancelled', e => {
    const { orderId } = JSON.parse(e.data);
    const o = orders.get(orderId);
    if (o) { orders.set(orderId, { ...o, status: 'cancelled' }); updateStats(); }
    addEvent('ev-cancelled', 'cancelled', `<span class="ev-hl">${shortId(orderId)}</span>`);
  });

  es.addEventListener('status.changed', e => {
    const { franchiseeId, oldStatus, newStatus } = JSON.parse(e.data);
    addEvent('ev-status', 'status',
      `<span class="ev-hl">${shortId(franchiseeId)}</span> ${oldStatus} → <span class="ev-hl">${newStatus}</span>`);
  });

  es.onerror = () => {
    document.getElementById('conn-dot').className = 'dot disconnected';
    document.getElementById('conn-label').textContent = 'Reconnecting…';
    es.close();
    setTimeout(connect, 3000);
  };
}

connect();
