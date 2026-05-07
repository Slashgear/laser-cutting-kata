const orders = new Map();
let selectedId = null;
let scale = 1;
let offsetX = 0, offsetY = 0;
let cuttingPlan = null;
let laserAnimation = null;

const PIECE_COLORS = ['#3b82f6', '#f59e0b', '#10b981', '#ec4899', '#8b5cf6'];
const LASER_COLORS = {
  0: '#3b82f6',
  1: '#cd7f32',
  2: '#c0c0c0',
  3: '#ffd700',
};

function laserColor(upgrade) {
  return LASER_COLORS[upgrade] ?? LASER_COLORS[0];
}

function connect() {
  const es = new EventSource('/stream/dashboard');

  es.addEventListener('snapshot', e => {
    JSON.parse(e.data).forEach(o => upsertOrder(o));
    document.getElementById('conn-dot').classList.add('live');
    document.getElementById('conn-label').textContent = 'Live';
    renderList();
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
          o.status = 'cutting';
          o.cuttingEndsAt = data.cuttingEndsAt;
          o.laserUpgrade = data.laserUpgrade ?? 0;
          fetchPlanIfSelected(id);
        }
        if (evt === 'order.completed')       { o.status = 'completed'; stopLaser(); }
        if (evt === 'order.cancelled')       { o.status = 'cancelled'; }
      }
      renderList();
      if (selectedId === id) renderCanvas();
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

function pieceSummary(o) {
  if (!o.pieces || o.pieces.length === 0) return '—';
  if (o.pieces.length === 1) {
    const p = o.pieces[0];
    return `${p.pieceW.toFixed(0)}×${p.pieceH.toFixed(0)} ×${p.qty}`;
  }
  return `${o.pieces.length} types`;
}

function renderList() {
  const list = document.getElementById('order-list');
  const relevant = [...orders.values()]
    .filter(o => o.status === 'cutting')
    .sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));

  if (relevant.length === 0) {
    list.innerHTML = '<div style="padding:20px;color:#333;font-size:0.78rem">No active orders</div>';
    return;
  }

  list.innerHTML = relevant.map(o => `
    <div class="order-item ${selectedId === o.id ? 'active' : ''}" onclick="selectOrder('${o.id}')">
      <div class="oi-id">${o.id.slice(0, 12)}…</div>
      <div class="oi-dims">${pieceSummary(o)} on ${(o.supportW||0).toFixed(0)}×${(o.supportH||0).toFixed(0)} ${o.unit||''}</div>
      <div class="oi-status status-${o.status}">${o.status}${o.claimedBy ? ' · ' + (o.claimedBy||'').slice(0,8) : ''}</div>
    </div>
  `).join('');
}

async function selectOrder(id) {
  selectedId = id;
  cuttingPlan = null;
  stopLaser();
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
      if (o && cuttingPlan.laserUpgrade !== undefined) {
        o.laserUpgrade = cuttingPlan.laserUpgrade;
      }
      renderCanvas();
      if (o && o.status === 'cutting' && o.cuttingEndsAt) {
        startLaser(o);
      }
    }
  } catch {}
}

function renderCanvas() {
  const wrap = document.getElementById('canvas-wrap');
  const canvas = document.getElementById('canvas');
  const placeholder = document.getElementById('placeholder');
  const infoBar = document.getElementById('info-bar');

  if (!selectedId || !orders.has(selectedId)) {
    placeholder.style.display = '';
    canvas.style.display = 'none';
    infoBar.innerHTML = '';
    return;
  }

  const o = orders.get(selectedId);
  placeholder.style.display = 'none';
  canvas.style.display = 'block';

  const wrapW = wrap.clientWidth;
  const wrapH = wrap.clientHeight;

  const padding = 40;
  const fitScale = Math.min(
    (wrapW - padding * 2) / o.supportW,
    (wrapH - padding * 2) / o.supportH
  );
  const drawScale = fitScale * scale;

  const cW = Math.round(o.supportW * drawScale + padding * 2);
  const cH = Math.round(o.supportH * drawScale + padding * 2);
  canvas.width  = cW;
  canvas.height = cH;
  canvas.style.width  = cW + 'px';
  canvas.style.height = cH + 'px';

  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, cW, cH);

  const ox = padding + offsetX;
  const oy = padding + offsetY;

  ctx.fillStyle = '#1a1a1a';
  ctx.fillRect(ox, oy, o.supportW * drawScale, o.supportH * drawScale);

  ctx.strokeStyle = '#222';
  ctx.lineWidth = 0.5;
  const gridStep = Math.pow(10, Math.floor(Math.log10(Math.max(o.supportW, o.supportH))) - 1) * drawScale;
  for (let x = ox; x <= ox + o.supportW * drawScale; x += gridStep) {
    ctx.beginPath(); ctx.moveTo(x, oy); ctx.lineTo(x, oy + o.supportH * drawScale); ctx.stroke();
  }
  for (let y = oy; y <= oy + o.supportH * drawScale; y += gridStep) {
    ctx.beginPath(); ctx.moveTo(ox, y); ctx.lineTo(ox + o.supportW * drawScale, y); ctx.stroke();
  }

  ctx.strokeStyle = '#444';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(ox, oy, o.supportW * drawScale, o.supportH * drawScale);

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
      const color = PIECE_COLORS[i % PIECE_COLORS.length];
      const valid = p.x >= 0 && p.y >= 0 && p.x + p.pieceW <= o.supportW && p.y + p.pieceH <= o.supportH;
      const fillColor = valid ? color : '#ef4444';
      const strokeColor = valid ? color : '#ef4444';

      ctx.shadowColor = valid ? color + '66' : 'rgba(239,68,68,0.4)';
      ctx.shadowBlur = 12 * drawScale;
      ctx.fillStyle = fillColor + '26';
      ctx.fillRect(ox + p.x * drawScale, oy + p.y * drawScale, p.pieceW * drawScale, p.pieceH * drawScale);
      ctx.shadowBlur = 0;

      ctx.strokeStyle = strokeColor;
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 3]);
      ctx.strokeRect(ox + p.x * drawScale, oy + p.y * drawScale, p.pieceW * drawScale, p.pieceH * drawScale);
      ctx.setLineDash([]);

      ctx.fillStyle = strokeColor;
      [[p.x, p.y], [p.x + p.pieceW, p.y], [p.x + p.pieceW, p.y + p.pieceH], [p.x, p.y + p.pieceH]].forEach(([cx, cy]) => {
        ctx.beginPath();
        ctx.arc(ox + cx * drawScale, oy + cy * drawScale, 3, 0, Math.PI * 2);
        ctx.fill();
      });

      ctx.fillStyle = strokeColor;
      ctx.font = `bold ${Math.max(9, 11 * drawScale / fitScale)}px 'Courier New'`;
      ctx.textAlign = 'left';
      const labelX = ox + p.x * drawScale + 4;
      const labelY = oy + p.y * drawScale + 14 * drawScale / fitScale;
      if (labelY < oy + (p.y + p.pieceH) * drawScale - 4) {
        ctx.fillText(`${p.pieceW.toFixed(0)}×${p.pieceH.toFixed(0)} ${o.unit}`, labelX, labelY);
      }
      ctx.fillStyle = '#666';
      ctx.font = `${Math.max(8, 9 * drawScale / fitScale)}px 'Courier New'`;
      ctx.textAlign = 'left';
      ctx.fillText(`(${p.x.toFixed(0)}, ${p.y.toFixed(0)})`, labelX, oy + p.y * drawScale - 6);
    });
  } else if (o.status !== 'pending') {
    ctx.fillStyle = '#333';
    ctx.font = '12px Courier New';
    ctx.textAlign = 'center';
    ctx.fillText('No cutting plan submitted yet', ox + o.supportW * drawScale / 2, oy + o.supportH * drawScale / 2);
  }

  const upgrade = o.laserUpgrade ?? 0;
  const upgradeName = ['Base', 'Bronze', 'Silver', 'Gold'][upgrade] ?? 'Base';
  const totalPieces = (o.pieces || []).reduce((s, p) => s + p.qty, 0);

  infoBar.innerHTML = [
    { label: 'Status', value: `<span class="status-${o.status}">${o.status}</span>` },
    { label: 'Support', value: `${o.supportW}×${o.supportH} ${o.unit}` },
    { label: 'Pieces', value: cuttingPlan ? `${cuttingPlan.placements.length} types` : `${(o.pieces||[]).length} types` },
    { label: 'Qty', value: totalPieces || '—' },
    { label: 'Laser', value: `<span style="color:${laserColor(upgrade)};font-weight:600">${upgradeName}</span>` },
    { label: 'Cuts at', value: o.cuttingEndsAt ? new Date(o.cuttingEndsAt).toLocaleTimeString() : '—' },
    { label: 'Claimed by', value: o.claimedBy ? o.claimedBy.slice(0, 12) + '…' : '—' },
  ].map(({ label, value }) =>
    `<div class="info-chip"><div class="label">${label}</div><div class="value">${value}</div></div>`
  ).join('');
}

function buildLaserPath(order) {
  if (!cuttingPlan || !cuttingPlan.placements) return null;

  const segments = [];
  for (const p of cuttingPlan.placements) {
    const corners = [
      { x: p.x,           y: p.y },
      { x: p.x + p.pieceW, y: p.y },
      { x: p.x + p.pieceW, y: p.y + p.pieceH },
      { x: p.x,           y: p.y + p.pieceH },
      { x: p.x,           y: p.y },
    ];
    for (let i = 0; i < corners.length - 1; i++) {
      segments.push({ from: corners[i], to: corners[i + 1] });
    }
  }
  return segments;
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
  const wrapW = wrap.clientWidth;
  const wrapH = wrap.clientHeight;
  const fitScale = Math.min(
    (wrapW - padding * 2) / order.supportW,
    (wrapH - padding * 2) / order.supportH
  );
  const drawScale = fitScale * scale;

  const segments = buildLaserPath(order);
  if (!segments) return;

  const distances = segments.map(s => Math.hypot(s.to.x - s.from.x, s.to.y - s.from.y));
  const totalDist = distances.reduce((a, b) => a + b, 0);
  const cumDist = distances.reduce((acc, d) => [...acc, acc[acc.length - 1] + d], [0]);

  const BEAM_SIZE = 10;
  beam.style.width = `${BEAM_SIZE}px`;
  beam.style.height = `${BEAM_SIZE}px`;
  beam.style.borderRadius = '50%';

  function drawBeam(progress) {
    const dist = progress * totalDist;
    let segIdx = 0;
    for (let i = 1; i < cumDist.length; i++) {
      if (cumDist[i] >= dist) { segIdx = i - 1; break; }
    }
    const segStart = cumDist[segIdx];
    const segEnd = cumDist[segIdx + 1];
    if (segEnd === undefined) return;
    const t = segEnd > segStart ? (dist - segStart) / (segEnd - segStart) : 0;
    const seg = segments[segIdx];
    const bx = seg.from.x + (seg.to.x - seg.from.x) * t;
    const by = seg.from.y + (seg.to.y - seg.from.y) * t;

    const wrapRect = wrap.getBoundingClientRect();
    const canvasRect = canvas.getBoundingClientRect();
    const canvasOffsetX = canvasRect.left - wrapRect.left;
    const canvasOffsetY = canvasRect.top  - wrapRect.top;
    const screenX = canvasOffsetX + padding + offsetX + bx * drawScale;
    const screenY = canvasOffsetY + padding + offsetY + by * drawScale;

    beam.style.left = `${screenX - BEAM_SIZE / 2}px`;
    beam.style.top  = `${screenY - BEAM_SIZE / 2}px`;
  }

  let start = null;
  function animate(ts) {
    if (!start) start = ts;
    const elapsed = ts - start;
    const progress = Math.min(elapsed / totalMs, 1);
    drawBeam(progress);
    if (progress < 1) {
      laserAnimation = requestAnimationFrame(animate);
    } else {
      stopLaser();
    }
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

window.addEventListener('resize', () => renderCanvas());

connect();
