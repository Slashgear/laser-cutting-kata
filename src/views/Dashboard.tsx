import { html } from "hono/html";
import { Layout } from "./Layout";

const CSS = `
  body { font-family: 'Courier New', monospace; background: #0a0a0a; color: #e0e0e0; }
  .page-content { display: flex; flex-direction: column; overflow: hidden; }
  #stats-bar {
    background: #111; border-bottom: 1px solid #222;
    padding: 8px 20px; display: flex; align-items: center; gap: 16px; flex-shrink: 0;
  }
  .status-pill { display: flex; align-items: center; gap: 6px; font-size: 0.72rem; color: #888; }
  .status-pill .dot { width: 8px; height: 8px; border-radius: 50%; }
  .dot.connected    { background: #22c55e; box-shadow: 0 0 6px #22c55e; }
  .dot.disconnected { background: #ef4444; }
  #stats { margin-left: auto; display: flex; gap: 16px; font-size: 0.72rem; }
  .stat { color: #888; }
  .stat span { color: #fff; font-weight: bold; }
  #chart-section {
    flex-shrink: 0; padding: 12px 20px;
    border-bottom: 1px solid #222; background: #0d0d0d;
  }
  #chart-section h2 {
    font-size: 0.62rem; letter-spacing: 2px; text-transform: uppercase;
    color: #444; margin-bottom: 8px; text-align: center;
  }
  #chart-svg { width: 100%; height: 200px; display: block; }
  #chart-empty { color: #333; font-size: 0.72rem; text-align: center; padding: 60px 0; }
  main { flex: 1; overflow-y: auto; padding: 16px; }
  #events-feed { display: flex; flex-direction: column; gap: 5px; }
  #feed-empty { color: #333; font-size: 0.72rem; text-align: center; padding: 40px 0; }
  .ev {
    display: flex; align-items: center; gap: 10px;
    padding: 8px 12px; border-radius: 4px;
    border: 1px solid #1a1a1a; background: #0d0d0d;
    font-size: 0.72rem; animation: ev-in 0.3s ease-out;
  }
  @keyframes ev-in { from { opacity: 0; transform: translateY(-4px); } to { opacity: 1; } }
  .ev-time { color: #333; font-size: 0.64rem; white-space: nowrap; flex-shrink: 0; }
  .ev-badge {
    display: inline-block; padding: 2px 7px; border-radius: 3px;
    font-size: 0.61rem; letter-spacing: 0.5px; text-transform: uppercase;
    font-weight: bold; white-space: nowrap; flex-shrink: 0;
  }
  .ev-new       { background: #1a1a2e; color: #6c63ff; border: 1px solid #6c63ff40; }
  .ev-claimed   { background: #0f2027; color: #38bdf8; border: 1px solid #38bdf840; }
  .ev-cutting   { background: #1c0f00; color: #fb923c; border: 1px solid #fb923c40; }
  .ev-completed { background: #052e16; color: #22c55e; border: 1px solid #22c55e40; }
  .ev-cancelled { background: #1c0505; color: #ef4444; border: 1px solid #ef444440; }
  .ev-status    { background: #1a1500; color: #facc15; border: 1px solid #facc1540; }
  .ev-detail { color: #555; flex: 1; }
  .ev-hl { color: #bbb; }
`;

export function DashboardView() {
  return Layout({
    title: "Dashboard",
    currentPath: "/dashboard",
    pageStyle: CSS,
    requireAdminAuth: true,
    children: html`
      <div id="stats-bar">
        <div class="status-pill">
          <div class="dot disconnected" id="conn-dot"></div>
          <span id="conn-label">Disconnected</span>
        </div>
        <div id="stats">
          <div class="stat">Pending <span id="count-pending">0</span></div>
          <div class="stat">Claimed <span id="count-claimed">0</span></div>
          <div class="stat">Cutting <span id="count-cutting">0</span></div>
          <div class="stat">Done <span id="count-completed">0</span></div>
        </div>
      </div>

      <div id="chart-section">
        <h2>Earnings Curves</h2>
        <svg id="chart-svg"></svg>
        <div id="chart-empty">No transactions yet</div>
      </div>

      <main>
        <div id="events-feed">
          <div id="feed-empty">Waiting for events…</div>
        </div>
      </main>

      <script src="/js/dashboard.js"></script>
    `,
  });
}
