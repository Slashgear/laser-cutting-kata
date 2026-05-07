import { html } from "hono/html";
import { Layout } from "./Layout";

const CSS = `
  body { font-family: 'Courier New', monospace; background: #0a0a0a; color: #e0e0e0; }
  .page-content {
    display: grid;
    grid-template-rows: auto 1fr;
    grid-template-columns: 1fr 280px;
    overflow: hidden;
  }
  #stats-bar {
    grid-column: 1 / -1;
    background: #111;
    border-bottom: 1px solid #222;
    padding: 8px 20px;
    display: flex;
    align-items: center;
    gap: 16px;
  }
  .status-pill {
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: 0.72rem;
    color: #888;
  }
  .status-pill .dot { width: 8px; height: 8px; border-radius: 50%; }
  .dot.connected    { background: #22c55e; box-shadow: 0 0 6px #22c55e; }
  .dot.disconnected { background: #ef4444; }
  #stats { margin-left: auto; display: flex; gap: 16px; font-size: 0.72rem; }
  .stat { color: #888; }
  .stat span { color: #fff; font-weight: bold; }
  main { overflow-y: auto; padding: 16px; }
  table { width: 100%; border-collapse: collapse; font-size: 0.75rem; }
  thead th {
    text-align: left; padding: 6px 10px;
    border-bottom: 1px solid #333;
    color: #666; letter-spacing: 1px; text-transform: uppercase; font-size: 0.65rem;
    position: sticky; top: 0; background: #0a0a0a;
  }
  tbody tr { border-bottom: 1px solid #1a1a1a; transition: background 0.3s; }
  tbody tr:hover { background: #111; }
  tbody td { padding: 7px 10px; }
  .status-badge {
    display: inline-block; padding: 2px 8px; border-radius: 3px;
    font-size: 0.65rem; letter-spacing: 1px; text-transform: uppercase; font-weight: bold;
  }
  .badge-pending   { background: #1a1a2e; color: #6c63ff; border: 1px solid #6c63ff40; }
  .badge-claimed   { background: #0f2027; color: #38bdf8; border: 1px solid #38bdf840; }
  .badge-cutting   { background: #1c0f00; color: #fb923c; border: 1px solid #fb923c40; }
  .badge-completed { background: #052e16; color: #22c55e; border: 1px solid #22c55e40; }
  .badge-cancelled { background: #1c0505; color: #ef4444; border: 1px solid #ef444440; }
  .cat-premium { color: #facc15; }
  .cat-normal  { color: #888; }
  .flash { animation: flash 1.2s ease-out; }
  @keyframes flash { 0% { background: #2a1a00; } 100% { background: transparent; } }
  aside { border-left: 1px solid #222; padding: 16px; overflow: hidden; background: #0d0d0d; display: flex; flex-direction: column; }
  aside h2 {
    font-size: 0.65rem; letter-spacing: 2px; text-transform: uppercase;
    color: #555; margin-bottom: 8px; border-bottom: 1px solid #222; padding-bottom: 8px; flex-shrink: 0;
  }
  #chart-svg { width: 100%; flex: 1; display: block; }
  #chart-empty { color: #333; font-size: 0.72rem; text-align: center; padding-top: 60px; }
  .countdown { color: #fb923c; font-size: 0.7rem; }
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

      <main>
        <table>
          <thead>
            <tr>
              <th>ID</th>
              <th>Cat</th>
              <th>Support</th>
              <th>Pieces</th>
              <th>Deadline</th>
              <th>Est. Gain</th>
              <th>Status</th>
              <th>Claimed by</th>
              <th>Cuts at</th>
            </tr>
          </thead>
          <tbody id="orders-body">
            <tr id="empty-state">
              <td colspan="10" style="text-align:center;padding:40px;color:#333">
                Waiting for data…
              </td>
            </tr>
          </tbody>
        </table>
      </main>

      <aside>
        <h2>Earnings Curves</h2>
        <svg id="chart-svg"></svg>
        <div id="chart-empty">No transactions yet</div>
      </aside>

      <script src="/js/dashboard.js"></script>
    `,
  });
}
