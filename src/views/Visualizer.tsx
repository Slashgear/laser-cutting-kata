import { html } from "hono/html";
import { Layout } from "./Layout";

const CSS = `
  body { font-family: 'Courier New', monospace; background: #0a0a0a; color: #e0e0e0; }
  .page-content {
    display: grid;
    grid-template-columns: 320px 1fr;
    overflow: hidden;
  }
  aside {
    border-right: 1px solid #222;
    overflow-y: auto;
    background: #0d0d0d;
    display: flex;
    flex-direction: column;
  }
  .sidebar-header {
    padding: 14px 16px;
    border-bottom: 1px solid #1e1e1e;
    font-size: 0.65rem;
    letter-spacing: 2px;
    text-transform: uppercase;
    color: #555;
    display: flex;
    align-items: center;
    gap: 8px;
  }
  .conn-dot {
    width: 8px; height: 8px; border-radius: 50%; background: #ef4444;
    transition: background 0.3s;
  }
  .conn-dot.live { background: #22c55e; box-shadow: 0 0 6px #22c55e; }
  #conn-label { font-size: 0.65rem; color: #555; margin-left: auto; }
  #order-list { flex: 1; overflow-y: auto; }
  .order-item {
    padding: 10px 16px;
    border-bottom: 1px solid #141414;
    cursor: pointer;
    transition: background 0.15s;
    font-size: 0.75rem;
  }
  .order-item:hover { background: #141414; }
  .order-item.active { background: #1a1a1a; border-left: 2px solid #fb923c; }
  .order-item .oi-id { color: #666; font-size: 0.65rem; margin-bottom: 2px; }
  .order-item .oi-dims { color: #aaa; }
  .order-item .oi-status { font-size: 0.65rem; margin-top: 3px; }
  .status-cutting   { color: #fb923c; }
  .status-completed { color: #22c55e; }
  .status-claimed   { color: #38bdf8; }
  .status-pending   { color: #6c63ff; }
  .status-cancelled { color: #ef4444; }
  main {
    display: flex; flex-direction: column;
    overflow: hidden; padding: 20px; gap: 16px;
  }
  #canvas-wrap {
    flex: 1;
    display: flex; align-items: center; justify-content: center;
    background: #111; border: 1px solid #222; border-radius: 6px;
    overflow: hidden; position: relative;
  }
  canvas { display: block; }
  #info-bar { display: grid; grid-template-columns: repeat(auto-fill, minmax(160px, 1fr)); gap: 10px; }
  .info-chip {
    background: #111; border: 1px solid #1e1e1e; border-radius: 4px; padding: 8px 12px; font-size: 0.7rem;
  }
  .info-chip .label { color: #555; margin-bottom: 2px; font-size: 0.62rem; letter-spacing: 1px; text-transform: uppercase; }
  .info-chip .value { color: #e0e0e0; font-weight: bold; }
  #placeholder {
    position: absolute; text-align: center; color: #333; font-size: 0.85rem; pointer-events: none;
  }
  .laser-beam {
    position: absolute; width: 2px;
    background: #3b82f6;
    border-radius: 1px; pointer-events: none; display: none;
    box-shadow: 0 0 8px 2px #3b82f6aa;
  }
  #zoom-controls {
    position: absolute; bottom: 12px; right: 12px;
    display: flex; flex-direction: column; gap: 4px;
  }
  .zoom-btn {
    width: 28px; height: 28px; background: #1e1e1e; border: 1px solid #333;
    color: #aaa; border-radius: 4px; cursor: pointer; font-size: 1rem;
    display: flex; align-items: center; justify-content: center;
  }
  .zoom-btn:hover { background: #333; color: #fff; }
`;

export function VisualizerView() {
  return Layout({
    title: "Visualizer",
    currentPath: "/visualizer",
    pageStyle: CSS,
    requireAdminAuth: true,
    children: html`
      <aside>
        <div class="sidebar-header">
          Active orders
          <div class="conn-dot" id="conn-dot"></div>
          <span id="conn-label">Connecting…</span>
        </div>
        <div id="order-list">
          <div style="padding:20px;color:#333;font-size:0.78rem">Waiting for orders…</div>
        </div>
      </aside>

      <main>
        <div id="canvas-wrap">
          <div id="placeholder">Select an order on the left<br />to visualize its cutting plan</div>
          <canvas id="canvas"></canvas>
          <div class="laser-beam" id="laser-beam"></div>
          <div id="zoom-controls">
            <button class="zoom-btn" onclick="zoom(1.2)" title="Zoom in">+</button>
            <button class="zoom-btn" onclick="zoom(0.8)" title="Zoom out">−</button>
            <button class="zoom-btn" onclick="resetZoom()" title="Fit" style="font-size:0.65rem">
              fit
            </button>
          </div>
        </div>
        <div id="info-bar"></div>
      </main>

      <script src="/js/visualizer.js"></script>
    `,
  });
}
