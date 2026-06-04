const orders = new Map();
let selectedId = null;
let scale = 1;
let offsetX = 0, offsetY = 0;
let cuttingPlan = null;
let laserAnimation = null;

const PIECE_COLORS = ['#3b82f6', '#f59e0b', '#10b981', '#ec4899', '#8b5cf6'];
const LASER_COLORS = { 0: '#3b82f6', 1: '#cd7f32', 2: '#c0c0c0', 3: '#ffd700' };

function laserColor(upgrade) { return LASER_COLORS[upgrade] ?? LASER_COLORS[0]; }

function formatRemaining(endsAt) {
  const ms = (typeof endsAt === 'number' ? endsAt : new Date(endsAt).getTime()) - Date.now();
  if (ms <= 0) return '0:00';
  const s = Math.ceil(ms / 1000);
  const m = Math.floor(s / 60);
  return `${m}:${String(s % 60).padStart(2, '0')}`;
}

function updateCountdowns() {
  // Detail view
  const detailEl = document.getElementById('detail-countdown');
  if (detailEl) {
    const o = selectedId ? orders.get(selectedId) : null;
    if (o && o.status === 'cutting' && o.cuttingEndsAt) {
      const remaining = (typeof o.cuttingEndsAt === 'number' ? o.cuttingEndsAt : new Date(o.cuttingEndsAt).getTime()) - Date.now();
      detailEl.textContent = formatRemaining(o.cuttingEndsAt);
      detailEl.style.display = 'block';
      detailEl.classList.toggle('urgent', remaining < 10_000);
    } else {
      detailEl.style.display = 'none';
    }
  }

  // Grid cells
  gridSlots.forEach(slot => {
    if (!slot.el || !slot.orderId) return;
    const o = orders.get(slot.orderId);
    const timeEl = slot.el.querySelector('.gc-time');
    if (!timeEl) return;
    if (o && o.status === 'cutting' && o.cuttingEndsAt) {
      const remaining = (typeof o.cuttingEndsAt === 'number' ? o.cuttingEndsAt : new Date(o.cuttingEndsAt).getTime()) - Date.now();
      timeEl.textContent = formatRemaining(o.cuttingEndsAt);
      timeEl.classList.toggle('urgent', remaining < 10_000);
    } else {
      timeEl.textContent = '';
    }
  });
}

setInterval(updateCountdowns, 1000);

// ── Shared: build laser path segments from placements ──────────────────────

function buildSegments(placements) {
  const segs = [];
  for (const p of placements) {
    const c = [
      { x: p.x,            y: p.y },
      { x: p.x + p.pieceW, y: p.y },
      { x: p.x + p.pieceW, y: p.y + p.pieceH },
      { x: p.x,            y: p.y + p.pieceH },
      { x: p.x,            y: p.y },
    ];
    for (let i = 0; i < c.length - 1; i++) segs.push({ from: c[i], to: c[i + 1] });
  }
  return segs;
}

// ── Shared: draw an order onto any canvas element ──────────────────────────

function drawOrderOnCanvas(canvas, order, plan, drawScale, padding, ox, oy) {
  const cW = Math.round(order.supportW * drawScale + padding * 2);
  const cH = Math.round(order.supportH * drawScale + padding * 2);
  canvas.width  = cW;
  canvas.height = cH;
  canvas.style.width  = cW + 'px';
  canvas.style.height = cH + 'px';

  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, cW, cH);

  ctx.fillStyle = '#1a1a1a';
  ctx.fillRect(ox, oy, order.supportW * drawScale, order.supportH * drawScale);

  ctx.strokeStyle = '#222';
  ctx.lineWidth = 0.5;
  const gridStep = Math.pow(10, Math.floor(Math.log10(Math.max(order.supportW, order.supportH))) - 1) * drawScale;
  for (let x = ox; x <= ox + order.supportW * drawScale; x += gridStep) {
    ctx.beginPath(); ctx.moveTo(x, oy); ctx.lineTo(x, oy + order.supportH * drawScale); ctx.stroke();
  }
  for (let y = oy; y <= oy + order.supportH * drawScale; y += gridStep) {
    ctx.beginPath(); ctx.moveTo(ox, y); ctx.lineTo(ox + order.supportW * drawScale, y); ctx.stroke();
  }

  ctx.strokeStyle = '#444';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(ox, oy, order.supportW * drawScale, order.supportH * drawScale);

  if (plan && plan.placements) {
    plan.placements.forEach((p, i) => {
      const color  = PIECE_COLORS[i % PIECE_COLORS.length];
      const valid  = p.x >= 0 && p.y >= 0 && p.x + p.pieceW <= order.supportW && p.y + p.pieceH <= order.supportH;
      const c      = valid ? color : '#ef4444';
      ctx.shadowColor = c + '66'; ctx.shadowBlur = 12 * drawScale;
      ctx.fillStyle   = c + '26';
      ctx.fillRect(ox + p.x * drawScale, oy + p.y * drawScale, p.pieceW * drawScale, p.pieceH * drawScale);
      ctx.shadowBlur  = 0;
      ctx.strokeStyle = c; ctx.lineWidth = 2; ctx.setLineDash([6, 3]);
      ctx.strokeRect(ox + p.x * drawScale, oy + p.y * drawScale, p.pieceW * drawScale, p.pieceH * drawScale);
      ctx.setLineDash([]);
      ctx.fillStyle = c;
      [[p.x, p.y], [p.x + p.pieceW, p.y], [p.x + p.pieceW, p.y + p.pieceH], [p.x, p.y + p.pieceH]].forEach(([cx, cy]) => {
        ctx.beginPath(); ctx.arc(ox + cx * drawScale, oy + cy * drawScale, 3, 0, Math.PI * 2); ctx.fill();
      });
    });
  }
}

// ── SSE connection ─────────────────────────────────────────────────────────

function connect() {
  const es = new EventSource('/stream/dashboard');

  es.addEventListener('snapshot', e => {
    JSON.parse(e.data).forEach(o => upsertOrder(o));
    document.getElementById('conn-dot').classList.add('live');
    document.getElementById('conn-label').textContent = 'Live';
    renderList();
    if (viewMode === 'grid') renderGrid();
  });

  ['order.new', 'order.claimed', 'order.cutting_started', 'order.completed', 'order.cancelled'].forEach(evt => {
    es.addEventListener(evt, e => {
      const data = JSON.parse(e.data);
      const id = data.orderId ?? data.id;
      if (evt === 'order.new') {
        upsertOrder(data);
      } else if (orders.has(id)) {
        const o = orders.get(id);
        if (evt === 'order.claimed')         { o.status = 'claimed'; o.claimedBy = data.franchiseeId; }
        if (evt === 'order.cutting_started') {
          o.status = 'cutting'; o.cuttingEndsAt = data.cuttingEndsAt; o.laserUpgrade = data.laserUpgrade ?? 0;
          fetchPlanIfSelected(id);
          if (viewMode === 'grid') {
            const slot = gridSlotFor(id) ?? assignToGrid(id);
            if (slot) fetchGridPlan(slot);
          }
        }
        if (evt === 'order.completed') {
          o.status = 'completed';
          stopLaser();
          if (viewMode === 'grid') {
            const s = gridSlotFor(id);
            if (s) { stopCellLaser(s); renderGridCell(s); setTimeout(() => releaseGridSlot(s), 3000); }
          }
        }
        if (evt === 'order.cancelled') {
          o.status = 'cancelled';
          if (viewMode === 'grid') {
            const s = gridSlotFor(id);
            if (s) { stopCellLaser(s); renderGridCell(s); setTimeout(() => releaseGridSlot(s), 2000); }
          }
        }
      }
      renderList();
      if (selectedId === id) renderCanvas();
      if (viewMode === 'grid') {
        const s = gridSlotFor(id);
        if (s) renderGridCell(s);
      }
    });
  });

  es.onerror = () => {
    document.getElementById('conn-dot').classList.remove('live');
    document.getElementById('conn-label').textContent = 'Reconnecting…';
    es.close();
    setTimeout(connect, 3000);
  };
}

function upsertOrder(o) {
  const id = o.id ?? o.orderId;
  if (id) orders.set(id, { ...orders.get(id), ...o, id });
}

// ── Detail view ────────────────────────────────────────────────────────────

function pieceSummary(o) {
  if (!o.pieces || o.pieces.length === 0) return '—';
  if (o.pieces.length === 1) { const p = o.pieces[0]; return `${p.pieceW.toFixed(0)}×${p.pieceH.toFixed(0)} ×${p.qty}`; }
  return `${o.pieces.length} types`;
}

function renderList() {
  const list = document.getElementById('order-list');
  const relevant = [...orders.values()].filter(o => o.status === 'cutting').sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));
  if (relevant.length === 0) { list.innerHTML = '<div style="padding:20px;color:#333;font-size:0.78rem">No active orders</div>'; return; }
  list.innerHTML = relevant.map(o => `
    <div class="order-item ${selectedId === o.id ? 'active' : ''}" onclick="selectOrder('${o.id}')">
      <div class="oi-id">${o.id.slice(0, 12)}…</div>
      <div class="oi-dims">${pieceSummary(o)} on ${(o.supportW||0).toFixed(0)}×${(o.supportH||0).toFixed(0)} ${o.unit||''}</div>
      <div class="oi-status status-${o.status}">${o.status}${o.claimedBy ? ' · ' + (o.claimedBy||'').slice(0,8) : ''}</div>
    </div>
  `).join('');
}

async function selectOrder(id) {
  selectedId = id; cuttingPlan = null; stopLaser();
  renderList();
  await fetchPlanIfSelected(id);
  renderCanvas();
}

async function fetchPlanIfSelected(id) {
  if (selectedId !== id) return;
  try {
    const res = await fetch(`/orders/${id}/cutting-plan`);
    if (res.ok) {
      cuttingPlan = await res.json();
      const o = orders.get(id);
      if (o && cuttingPlan.laserUpgrade !== undefined) o.laserUpgrade = cuttingPlan.laserUpgrade;
      renderCanvas();
      if (o && o.status === 'cutting' && o.cuttingEndsAt) startLaser(o);
    }
  } catch {}
}

function renderCanvas() {
  const wrap        = document.getElementById('canvas-wrap');
  const canvas      = document.getElementById('canvas');
  const placeholder = document.getElementById('placeholder');
  const infoBar     = document.getElementById('info-bar');

  if (!selectedId || !orders.has(selectedId)) {
    placeholder.style.display = ''; canvas.style.display = 'none'; infoBar.innerHTML = ''; return;
  }

  const o = orders.get(selectedId);
  placeholder.style.display = 'none'; canvas.style.display = 'block';

  const wrapW = wrap.clientWidth, wrapH = wrap.clientHeight;
  const padding = 40;
  const fitScale = Math.min((wrapW - padding * 2) / o.supportW, (wrapH - padding * 2) / o.supportH);
  const drawScale = fitScale * scale;
  const ox = padding + offsetX, oy = padding + offsetY;

  drawOrderOnCanvas(canvas, o, cuttingPlan, drawScale, padding, ox, oy);

  // Labels (detail-view only)
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#555';
  ctx.font = `${Math.max(10, 12 * drawScale / fitScale)}px 'Courier New'`;
  ctx.textAlign = 'center';
  ctx.fillText(`${o.supportW} ${o.unit}`, ox + o.supportW * drawScale / 2, oy - 8);
  ctx.save();
  ctx.translate(ox - 10, oy + o.supportH * drawScale / 2);
  ctx.rotate(-Math.PI / 2);
  ctx.fillText(`${o.supportH} ${o.unit}`, 0, 0);
  ctx.restore();

  if (cuttingPlan && cuttingPlan.placements) {
    cuttingPlan.placements.forEach((p, i) => {
      const ctx2   = canvas.getContext('2d');
      const color  = PIECE_COLORS[i % PIECE_COLORS.length];
      const valid  = p.x >= 0 && p.y >= 0 && p.x + p.pieceW <= o.supportW && p.y + p.pieceH <= o.supportH;
      const c      = valid ? color : '#ef4444';
      ctx2.fillStyle = c;
      ctx2.font = `bold ${Math.max(9, 11 * drawScale / fitScale)}px 'Courier New'`; ctx2.textAlign = 'left';
      const labelY = oy + p.y * drawScale + 14 * drawScale / fitScale;
      if (labelY < oy + (p.y + p.pieceH) * drawScale - 4) ctx2.fillText(`${p.pieceW.toFixed(0)}×${p.pieceH.toFixed(0)} ${o.unit}`, ox + p.x * drawScale + 4, labelY);
      ctx2.fillStyle = '#666';
      ctx2.font = `${Math.max(8, 9 * drawScale / fitScale)}px 'Courier New'`;
      ctx2.fillText(`(${p.x.toFixed(0)}, ${p.y.toFixed(0)})`, ox + p.x * drawScale + 4, oy + p.y * drawScale - 6);
    });
  } else if (o.status !== 'pending') {
    const ctx3 = canvas.getContext('2d');
    ctx3.fillStyle = '#333'; ctx3.font = '12px Courier New'; ctx3.textAlign = 'center';
    ctx3.fillText('No cutting plan submitted yet', ox + o.supportW * drawScale / 2, oy + o.supportH * drawScale / 2);
  }

  const upgrade = o.laserUpgrade ?? 0;
  const upgradeName = ['Base', 'Bronze', 'Silver', 'Gold'][upgrade] ?? 'Base';
  const totalPieces = (o.pieces || []).reduce((s, p) => s + p.qty, 0);
  infoBar.innerHTML = [
    { label: 'Status',     value: `<span class="status-${o.status}">${o.status}</span>` },
    { label: 'Support',    value: `${o.supportW}×${o.supportH} ${o.unit}` },
    { label: 'Pieces',     value: cuttingPlan ? `${cuttingPlan.placements.length} types` : `${(o.pieces||[]).length} types` },
    { label: 'Qty',        value: totalPieces || '—' },
    { label: 'Laser',      value: `<span style="color:${laserColor(upgrade)};font-weight:600">${upgradeName}</span>` },
    { label: 'Cuts at',    value: o.cuttingEndsAt ? new Date(o.cuttingEndsAt).toLocaleTimeString() : '—' },
    { label: 'Claimed by', value: o.claimedBy ? o.claimedBy.slice(0, 12) + '…' : '—' },
  ].map(({ label, value }) => `<div class="info-chip"><div class="label">${label}</div><div class="value">${value}</div></div>`).join('');
}

function buildLaserPath() {
  if (!cuttingPlan || !cuttingPlan.placements) return null;
  return buildSegments(cuttingPlan.placements);
}

function startLaser(order) {
  stopLaser();
  if (!cuttingPlan || !cuttingPlan.placements) return;
  const wrap = document.getElementById('canvas-wrap');
  const beam = document.getElementById('laser-beam');
  beam.style.display = 'block';
  const upgrade = order.laserUpgrade ?? 0;
  beam.style.background = laserColor(upgrade);
  beam.style.boxShadow = `0 0 8px 2px ${laserColor(upgrade)}aa`;
  const endsAt = new Date(order.cuttingEndsAt).getTime();
  const totalMs = endsAt - Date.now();
  if (totalMs <= 0) { stopLaser(); return; }
  const canvas = document.getElementById('canvas');
  const padding = 40;
  const wrapW = wrap.clientWidth, wrapH = wrap.clientHeight;
  const fitScale = Math.min((wrapW - padding * 2) / order.supportW, (wrapH - padding * 2) / order.supportH);
  const drawScale = fitScale * scale;
  const segs = buildLaserPath();
  if (!segs) return;
  const distances = segs.map(s => Math.hypot(s.to.x - s.from.x, s.to.y - s.from.y));
  const totalDist = distances.reduce((a, b) => a + b, 0);
  const cumDist = distances.reduce((acc, d) => [...acc, acc[acc.length - 1] + d], [0]);
  const BEAM_SIZE = 10;
  beam.style.width = `${BEAM_SIZE}px`; beam.style.height = `${BEAM_SIZE}px`; beam.style.borderRadius = '50%';

  function drawBeam(progress) {
    const dist = progress * totalDist;
    let segIdx = 0;
    for (let i = 1; i < cumDist.length; i++) { if (cumDist[i] >= dist) { segIdx = i - 1; break; } }
    const segStart = cumDist[segIdx], segEnd = cumDist[segIdx + 1];
    if (segEnd === undefined) return;
    const t = segEnd > segStart ? (dist - segStart) / (segEnd - segStart) : 0;
    const seg = segs[segIdx];
    const bx = seg.from.x + (seg.to.x - seg.from.x) * t;
    const by = seg.from.y + (seg.to.y - seg.from.y) * t;
    const wrapRect = wrap.getBoundingClientRect(), canvasRect = canvas.getBoundingClientRect();
    beam.style.left = `${canvasRect.left - wrapRect.left + padding + offsetX + bx * drawScale - BEAM_SIZE / 2}px`;
    beam.style.top  = `${canvasRect.top  - wrapRect.top  + padding + offsetY + by * drawScale - BEAM_SIZE / 2}px`;
  }

  let start = null;
  function animate(ts) {
    if (!start) start = ts;
    const progress = Math.min((ts - start) / totalMs, 1);
    drawBeam(progress);
    laserAnimation = progress < 1 ? requestAnimationFrame(animate) : (stopLaser(), null);
  }
  laserAnimation = requestAnimationFrame(animate);
}

function stopLaser() {
  if (laserAnimation) { cancelAnimationFrame(laserAnimation); laserAnimation = null; }
  const beam = document.getElementById('laser-beam');
  if (beam) beam.style.display = 'none';
}

function zoom(factor) { scale = Math.min(5, Math.max(0.2, scale * factor)); renderCanvas(); }
function resetZoom()   { scale = 1; offsetX = 0; offsetY = 0; renderCanvas(); }

// ── Grid view ──────────────────────────────────────────────────────────────

let viewMode = 'detail';

// Each slot: { orderId, plan, animId, el, canvas, beam }
const gridSlots = Array.from({ length: 9 }, () => ({
  orderId: null, plan: null, animId: null, el: null, canvas: null, beam: null,
}));

function initGrid() {
  const container = document.getElementById('grid-view');
  container.innerHTML = '';
  gridSlots.forEach((slot, i) => {
    const cell = document.createElement('div');
    cell.className = 'gc';
    cell.innerHTML = `
      <div class="gc-header">
        <span class="gc-id">—</span>
        <span class="gc-status"></span>
        <span class="gc-by"></span>
        <span class="gc-time"></span>
      </div>
      <div class="gc-wrap">
        <div class="gc-empty">Empty slot</div>
        <canvas style="display:none"></canvas>
        <div class="gc-beam" style="position:absolute;border-radius:50%;pointer-events:none;display:none"></div>
      </div>
    `;
    slot.el     = cell;
    slot.canvas = cell.querySelector('canvas');
    slot.beam   = cell.querySelector('.gc-beam');
    container.appendChild(cell);
  });
}

function gridSlotFor(orderId) {
  return gridSlots.find(s => s.orderId === orderId) ?? null;
}

function assignToGrid(orderId) {
  const free = gridSlots.find(s => !s.orderId);
  if (!free) return null;
  free.orderId = orderId;
  free.plan = null;
  return free;
}

function renderGridCell(slot) {
  if (!slot.el) return;
  const header = slot.el.querySelector('.gc-header');
  const empty  = slot.el.querySelector('.gc-empty');

  if (!slot.orderId || !orders.has(slot.orderId)) {
    header.querySelector('.gc-id').textContent = '—';
    header.querySelector('.gc-status').textContent = '';
    header.querySelector('.gc-by').textContent = '';
    empty.style.display = 'flex';
    slot.canvas.style.display = 'none';
    return;
  }

  const o = orders.get(slot.orderId);
  header.querySelector('.gc-id').textContent = o.id.slice(0, 8) + '…';
  header.querySelector('.gc-status').textContent = o.status;
  header.querySelector('.gc-status').style.color = { cutting: '#fb923c', completed: '#22c55e', claimed: '#38bdf8', cancelled: '#ef4444' }[o.status] || '#555';
  header.querySelector('.gc-by').textContent = o.claimedBy ? o.claimedBy.slice(0, 10) : '';

  const wrap = slot.el.querySelector('.gc-wrap');
  const W = wrap.clientWidth || 200;
  const H = wrap.clientHeight || 150;

  if (!slot.plan) {
    empty.style.display = 'flex';
    empty.textContent = o.status === 'cutting' ? 'Loading plan…' : 'No plan yet';
    slot.canvas.style.display = 'none';
    return;
  }

  empty.style.display = 'none';
  slot.canvas.style.display = 'block';

  const padding = 8;
  const fitScale = Math.min((W - padding * 2) / o.supportW, (H - padding * 2) / o.supportH);
  slot.canvas.width  = W;
  slot.canvas.height = H;
  slot.canvas.style.width  = W + 'px';
  slot.canvas.style.height = H + 'px';

  const ctx = slot.canvas.getContext('2d');
  ctx.clearRect(0, 0, W, H);
  ctx.fillStyle = '#1a1a1a';
  ctx.fillRect(padding, padding, o.supportW * fitScale, o.supportH * fitScale);
  ctx.strokeStyle = '#333'; ctx.lineWidth = 1;
  ctx.strokeRect(padding, padding, o.supportW * fitScale, o.supportH * fitScale);

  slot.plan.placements.forEach((p, i) => {
    const color = PIECE_COLORS[i % PIECE_COLORS.length];
    const valid = p.x >= 0 && p.y >= 0 && p.x + p.pieceW <= o.supportW && p.y + p.pieceH <= o.supportH;
    const c = valid ? color : '#ef4444';
    ctx.fillStyle   = c + '30';
    ctx.fillRect(padding + p.x * fitScale, padding + p.y * fitScale, p.pieceW * fitScale, p.pieceH * fitScale);
    ctx.strokeStyle = c; ctx.lineWidth = 1.5; ctx.setLineDash([4, 2]);
    ctx.strokeRect(padding + p.x * fitScale, padding + p.y * fitScale, p.pieceW * fitScale, p.pieceH * fitScale);
    ctx.setLineDash([]);
  });

  if (o.status === 'cutting' && o.cuttingEndsAt && !slot.animId) startCellLaser(slot);
}

async function fetchGridPlan(slot) {
  if (!slot.orderId) return;
  try {
    const res = await fetch(`/orders/${slot.orderId}/cutting-plan`);
    if (res.ok) {
      slot.plan = await res.json();
      const o = orders.get(slot.orderId);
      if (o && slot.plan.laserUpgrade !== undefined) o.laserUpgrade = slot.plan.laserUpgrade;
      renderGridCell(slot);
      if (o && o.status === 'cutting' && o.cuttingEndsAt) startCellLaser(slot);
    }
  } catch {}
}

function startCellLaser(slot) {
  stopCellLaser(slot);
  const o = orders.get(slot.orderId);
  if (!o || !slot.plan || !slot.plan.placements || !o.cuttingEndsAt) return;

  const wrap = slot.el.querySelector('.gc-wrap');
  const W = wrap.clientWidth || 200;
  const H = wrap.clientHeight || 150;
  const padding = 8;
  const fitScale = Math.min((W - padding * 2) / o.supportW, (H - padding * 2) / o.supportH);

  const segs = buildSegments(slot.plan.placements);
  if (!segs.length) return;

  const distances = segs.map(s => Math.hypot(s.to.x - s.from.x, s.to.y - s.from.y));
  const totalDist = distances.reduce((a, b) => a + b, 0);
  const cumDist = distances.reduce((acc, d) => [...acc, acc[acc.length - 1] + d], [0]);

  const endsAt = typeof o.cuttingEndsAt === 'number' ? o.cuttingEndsAt : new Date(o.cuttingEndsAt).getTime();
  const totalMs = endsAt - Date.now();
  if (totalMs <= 0) return;

  const upgrade = o.laserUpgrade ?? 0;
  const color = laserColor(upgrade);
  const beam = slot.beam;
  beam.style.display = 'block';
  beam.style.width = '8px'; beam.style.height = '8px';
  beam.style.background = color;
  beam.style.boxShadow = `0 0 6px 2px ${color}aa`;

  function drawBeam(progress) {
    const dist = progress * totalDist;
    let segIdx = 0;
    for (let i = 1; i < cumDist.length; i++) { if (cumDist[i] >= dist) { segIdx = i - 1; break; } }
    const seg = segs[segIdx];
    const segStart = cumDist[segIdx], segEnd = cumDist[segIdx + 1];
    if (!seg || segEnd === undefined) return;
    const t = segEnd > segStart ? (dist - segStart) / (segEnd - segStart) : 0;
    const bx = seg.from.x + (seg.to.x - seg.from.x) * t;
    const by = seg.from.y + (seg.to.y - seg.from.y) * t;
    beam.style.left = `${padding + bx * fitScale - 4}px`;
    beam.style.top  = `${padding + by * fitScale - 4}px`;
  }

  let start = null;
  function animate(ts) {
    if (!start) start = ts;
    const progress = Math.min((ts - start) / totalMs, 1);
    drawBeam(progress);
    if (progress < 1) slot.animId = requestAnimationFrame(animate);
    else stopCellLaser(slot);
  }
  slot.animId = requestAnimationFrame(animate);
}

function releaseGridSlot(slot) {
  stopCellLaser(slot);
  slot.orderId = null;
  slot.plan = null;
  renderGridCell(slot);
}

function stopCellLaser(slot) {
  if (slot.animId) { cancelAnimationFrame(slot.animId); slot.animId = null; }
  if (slot.beam) slot.beam.style.display = 'none';
}

function renderGrid() {
  // Assign current cutting orders to empty slots
  const cutting = [...orders.values()]
    .filter(o => o.status === 'cutting' || o.status === 'claimed')
    .sort((a, b) => (a.cuttingEndsAt || 0) - (b.cuttingEndsAt || 0));

  cutting.forEach(o => {
    if (!gridSlotFor(o.id)) assignToGrid(o.id);
  });

  gridSlots.forEach(slot => {
    renderGridCell(slot);
    if (slot.orderId && !slot.plan) fetchGridPlan(slot);
  });
}

function toggleView() {
  viewMode = viewMode === 'detail' ? 'grid' : 'detail';
  const btn = document.getElementById('view-toggle');
  if (viewMode === 'grid') {
    document.body.classList.add('mode-grid');
    btn.textContent = '◉ Detail';
    initGrid();
    renderGrid();
  } else {
    document.body.classList.remove('mode-grid');
    btn.textContent = '⊞ Grid';
    gridSlots.forEach(s => { stopCellLaser(s); s.orderId = null; s.plan = null; });
    renderCanvas();
  }
}

// ── Boot ───────────────────────────────────────────────────────────────────

window.addEventListener('resize', () => {
  if (viewMode === 'detail') renderCanvas();
  else gridSlots.forEach(s => { if (s.orderId) renderGridCell(s); });
});

connect();
