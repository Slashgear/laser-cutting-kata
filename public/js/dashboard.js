const orders = new Map();

const PALETTE = ['#6c63ff','#38bdf8','#fb923c','#22c55e','#facc15','#f472b6','#a78bfa','#34d399'];

function fmt(isoStr) {
  if (!isoStr) return '—';
  const d = new Date(isoStr);
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

function countdown(endsAt) {
  const delta = Math.max(0, new Date(endsAt) - Date.now());
  const s = Math.ceil(delta / 1000);
  return s > 0 ? `${s}s` : 'done';
}

function badge(status) {
  return `<span class="status-badge badge-${status}">${status}</span>`;
}

function isExpired(o) {
  if (o.status === 'completed' || o.status === 'cancelled') return true;
  if (o.deadline && new Date(o.deadline) < Date.now() && o.status === 'pending') return true;
  return false;
}

function renderRow(o) {
  const tr = document.createElement('tr');
  tr.id = `row-${o.id}`;
  if (isExpired(o)) tr.style.display = 'none';
  const cutsAt = o.cuttingEndsAt
    ? `<span class="countdown" data-ends="${o.cuttingEndsAt}">${countdown(o.cuttingEndsAt)}</span>`
    : '—';
  tr.innerHTML = `
    <td title="${o.id}">${o.id.slice(0, 8)}…</td>
    <td class="${o.category === 'premium' ? 'cat-premium' : 'cat-normal'}">${o.category}</td>
    <td>${o.supportW}×${o.supportH} ${o.unit}</td>
    <td style="font-size:0.7rem">${(o.pieces||[]).map(p=>`${p.pieceW.toFixed(0)}×${p.pieceH.toFixed(0)} ×${p.qty}`).join(', ')||'—'}</td>
    <td>${fmt(o.deadline)}</td>
    <td>+${(o.pieces||[]).reduce((s,p)=>s+p.qty*p.gainPerPiece,0).toFixed(1)}</td>
    <td>${badge(o.status)}</td>
    <td>${o.claimedBy ? o.claimedBy.slice(0, 8) + '…' : '—'}</td>
    <td>${cutsAt}</td>
  `;
  return tr;
}

function flashRow(id) {
  const row = document.getElementById(`row-${id}`);
  if (!row) return;
  row.classList.remove('flash');
  void row.offsetWidth;
  row.classList.add('flash');
}

function updateStats() {
  const counts = { pending: 0, claimed: 0, cutting: 0, completed: 0, cancelled: 0 };
  for (const o of orders.values()) {
    if (counts[o.status] !== undefined) counts[o.status]++;
  }
  document.getElementById('count-pending').textContent = counts.pending;
  document.getElementById('count-claimed').textContent = counts.claimed;
  document.getElementById('count-cutting').textContent = counts.cutting;
  document.getElementById('count-completed').textContent = counts.completed;
}

function upsertRow(order) {
  orders.set(order.id, order);
  const existing = document.getElementById(`row-${order.id}`);
  const empty = document.getElementById('empty-state');
  if (empty) empty.remove();

  if (existing) {
    existing.replaceWith(renderRow(order));
    if (!isExpired(order)) flashRow(order.id);
  } else {
    document.getElementById('orders-body').appendChild(renderRow(order));
  }
  updateStats();
}

setInterval(() => {
  document.querySelectorAll('.countdown[data-ends]').forEach(el => {
    el.textContent = countdown(el.dataset.ends);
  });
  // Hide newly-expired pending rows
  for (const o of orders.values()) {
    if (o.status === 'pending' && o.deadline && new Date(o.deadline) < Date.now()) {
      const row = document.getElementById(`row-${o.id}`);
      if (row) row.style.display = 'none';
    }
  }
}, 1000);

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

  // Grid lines + Y labels
  for (let v = Math.ceil(minV / gridStep) * gridStep; v <= maxV + gridStep * 0.01; v += gridStep) {
    const y = sy(v);
    out += `<line x1="${PAD.left}" x2="${W - PAD.right}" y1="${y.toFixed(1)}" y2="${y.toFixed(1)}" stroke="#1e1e1e" stroke-dasharray="2,3"/>`;
    out += `<text x="${PAD.left - 4}" y="${(y + 3).toFixed(1)}" text-anchor="end" fill="#444" font-size="9">${Math.round(v)}</text>`;
  }

  // Zero line
  if (minV < 0) {
    const y0 = sy(0);
    out += `<line x1="${PAD.left}" x2="${W - PAD.right}" y1="${y0.toFixed(1)}" y2="${y0.toFixed(1)}" stroke="#333"/>`;
  }

  // Series
  extended.forEach((s, i) => {
    const color = PALETTE[i % PALETTE.length];
    const pts = s.map(p => `${sx(p.t).toFixed(1)},${sy(p.v).toFixed(1)}`).join(' ');
    out += `<polyline points="${pts}" fill="none" stroke="${color}" stroke-width="1.5" opacity="0.85"/>`;
    const last = s[s.length - 2] ?? s[s.length - 1];
    out += `<circle cx="${sx(last.t).toFixed(1)}" cy="${sy(last.v).toFixed(1)}" r="2.5" fill="${color}"/>`;
  });

  // X labels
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

function connect() {
  const es = new EventSource('/stream/dashboard');

  es.addEventListener('snapshot', e => {
    const snap = JSON.parse(e.data);
    snap.forEach(o => upsertRow(o));
    document.getElementById('conn-dot').className = 'dot connected';
    document.getElementById('conn-label').textContent = 'Live';
    loadChart();
  });

  es.addEventListener('order.new', e => {
    upsertRow(JSON.parse(e.data));
  });

  es.addEventListener('order.claimed', e => {
    const { orderId, franchiseeId, quantity } = JSON.parse(e.data);
    const o = orders.get(orderId);
    if (o) upsertRow({ ...o, status: 'claimed', claimedBy: franchiseeId, claimedQuantity: quantity });
  });

  es.addEventListener('order.cutting_started', e => {
    const { orderId, cuttingEndsAt } = JSON.parse(e.data);
    const o = orders.get(orderId);
    if (o) upsertRow({ ...o, status: 'cutting', cuttingEndsAt });
  });

  es.addEventListener('order.completed', e => {
    const { orderId } = JSON.parse(e.data);
    const o = orders.get(orderId);
    if (o) upsertRow({ ...o, status: 'completed' });
    loadChart();
  });

  es.addEventListener('order.cancelled', e => {
    const { orderId } = JSON.parse(e.data);
    const o = orders.get(orderId);
    if (o) upsertRow({ ...o, status: 'cancelled' });
  });

  es.onerror = () => {
    document.getElementById('conn-dot').className = 'dot disconnected';
    document.getElementById('conn-label').textContent = 'Reconnecting…';
    es.close();
    setTimeout(connect, 3000);
  };
}

connect();
