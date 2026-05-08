import { html } from "hono/html";
import { Layout } from "./Layout";

const CSS = `
  body { font-family: 'Courier New', monospace; background: #0a0a0a; color: #e0e0e0; }
  .page-content { display: flex; flex-direction: column; overflow: hidden; }

  /* ── Top bar ── */
  #stats-bar {
    background: #111; border-bottom: 1px solid #222;
    padding: 8px 20px; display: flex; align-items: center; gap: 16px; flex-shrink: 0;
  }
  .status-pill { display: flex; align-items: center; gap: 6px; font-size: 0.72rem; color: #888; }
  .status-pill .dot { width: 8px; height: 8px; border-radius: 50%; }
  .dot.connected    { background: #22c55e; box-shadow: 0 0 6px #22c55e; }
  .dot.disconnected { background: #ef4444; }
  #order-counts { margin-left: auto; display: flex; gap: 16px; font-size: 0.72rem; }
  .stat { color: #888; }
  .stat span { color: #fff; font-weight: bold; }

  /* ── Main two-column layout ── */
  main {
    flex: 1; display: grid;
    grid-template-columns: 1fr 300px;
    overflow: hidden;
  }

  /* ── Left column: chart + events ── */
  #left-col { display: flex; flex-direction: column; overflow: hidden; border-right: 1px solid #1a1a1a; }
  #chart-section {
    flex-shrink: 0; padding: 12px 20px;
    border-bottom: 1px solid #1a1a1a; background: #0d0d0d;
  }
  #chart-section h2 {
    font-size: 0.58rem; letter-spacing: 2px; text-transform: uppercase;
    color: #444; margin-bottom: 6px; text-align: center;
  }
  #chart-svg { width: 100%; height: 160px; display: block; }
  #chart-empty { color: #333; font-size: 0.72rem; text-align: center; padding: 40px 0; }
  #events-wrap { flex: 1; overflow-y: auto; padding: 12px; }
  #events-feed { display: flex; flex-direction: column; gap: 5px; }
  #feed-empty { color: #333; font-size: 0.72rem; text-align: center; padding: 40px 0; }

  /* ── Right column: stats + leaderboard ── */
  #right-col { display: flex; flex-direction: column; overflow: hidden; }

  #session-stats {
    flex-shrink: 0; padding: 12px 14px; border-bottom: 1px solid #1a1a1a;
    display: grid; grid-template-columns: 1fr 1fr; gap: 6px;
  }
  .sc {
    background: #0d0d0d; border: 1px solid #1a1a1a; border-radius: 4px;
    padding: 8px 10px;
  }
  .sc-label { font-size: 0.58rem; letter-spacing: 1px; text-transform: uppercase; color: #444; margin-bottom: 3px; }
  .sc-value { font-size: 1.2rem; font-weight: bold; color: #e0e0e0; font-variant-numeric: tabular-nums; }
  .sc-value.green  { color: #22c55e; }
  .sc-value.red    { color: #ef4444; }
  .sc-value.orange { color: #fb923c; }
  .sc-value.blue   { color: #38bdf8; }

  #leaderboard-wrap { flex: 1; overflow-y: auto; }
  #lb-header {
    padding: 8px 14px; font-size: 0.58rem; letter-spacing: 2px;
    text-transform: uppercase; color: #444; border-bottom: 1px solid #1a1a1a;
    position: sticky; top: 0; background: #0a0a0a;
  }
  .lb-row {
    display: grid; grid-template-columns: 24px 1fr auto;
    align-items: center; gap: 8px;
    padding: 7px 14px; border-bottom: 1px solid #111; font-size: 0.72rem;
    transition: background 0.2s;
  }
  .lb-row:hover { background: #0d0d0d; }
  .lb-rank { color: #444; font-size: 0.65rem; text-align: right; }
  .lb-rank.top1 { color: #ffd700; font-weight: bold; font-size: 0.8rem; }
  .lb-rank.top2 { color: #c0c0c0; font-weight: bold; }
  .lb-rank.top3 { color: #cd7f32; font-weight: bold; }
  .lb-name { color: #ccc; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .lb-earnings { font-variant-numeric: tabular-nums; font-weight: bold; white-space: nowrap; }
  .lb-tier { font-size: 0.55rem; letter-spacing: 0.5px; text-transform: uppercase; }
  .tier-premium  { color: #facc15; }
  .tier-normal   { color: #555; }
  .tier-low-cost { color: #ef4444; }
  #lb-empty { color: #333; font-size: 0.72rem; text-align: center; padding: 30px 0; }

  /* ── Event feed ── */
  .ev {
    display: flex; align-items: center; gap: 10px;
    padding: 7px 10px; border-radius: 4px;
    border: 1px solid #1a1a1a; background: #0d0d0d;
    font-size: 0.7rem; animation: ev-in 0.3s ease-out;
  }
  @keyframes ev-in { from { opacity: 0; transform: translateY(-4px); } to { opacity: 1; } }
  .ev-time { color: #333; font-size: 0.62rem; white-space: nowrap; flex-shrink: 0; }
  .ev-badge {
    display: inline-block; padding: 2px 7px; border-radius: 3px;
    font-size: 0.59rem; letter-spacing: 0.5px; text-transform: uppercase;
    font-weight: bold; white-space: nowrap; flex-shrink: 0;
  }
  .ev-new       { background: #1a1a2e; color: #6c63ff; border: 1px solid #6c63ff40; }
  .ev-claimed   { background: #0f2027; color: #38bdf8; border: 1px solid #38bdf840; }
  .ev-cutting   { background: #1c0f00; color: #fb923c; border: 1px solid #fb923c40; }
  .ev-completed { background: #052e16; color: #22c55e; border: 1px solid #22c55e40; }
  .ev-cancelled { background: #1c0505; color: #ef4444; border: 1px solid #ef444440; }
  .ev-status    { background: #1a1500; color: #facc15; border: 1px solid #facc1540; }
  .ev-detail { color: #555; flex: 1; min-width: 0; }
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
        <div id="order-counts">
          <div class="stat">Pending <span id="count-pending">0</span></div>
          <div class="stat">Claimed <span id="count-claimed">0</span></div>
          <div class="stat">Cutting <span id="count-cutting">0</span></div>
          <div class="stat">Done <span id="count-completed">0</span></div>
        </div>
      </div>

      <main>
        <!-- Left: chart + events -->
        <div id="left-col">
          <div id="chart-section">
            <h2>Earnings Curves</h2>
            <svg id="chart-svg"></svg>
            <div id="chart-empty">No transactions yet</div>
          </div>
          <div id="events-wrap">
            <div id="events-feed">
              <div id="feed-empty">Waiting for events…</div>
            </div>
          </div>
        </div>

        <!-- Right: session stats + leaderboard -->
        <div id="right-col">
          <div id="session-stats">
            <div class="sc">
              <div class="sc-label">Validated</div>
              <div class="sc-value green" id="sc-completed">—</div>
            </div>
            <div class="sc">
              <div class="sc-label">Cancelled</div>
              <div class="sc-value red" id="sc-cancelled">—</div>
            </div>
            <div class="sc">
              <div class="sc-label">With errors</div>
              <div class="sc-value orange" id="sc-errored">—</div>
            </div>
            <div class="sc">
              <div class="sc-label">Pieces cut</div>
              <div class="sc-value blue" id="sc-pieces">—</div>
            </div>
          </div>
          <div id="leaderboard-wrap">
            <div id="lb-header">Leaderboard</div>
            <div id="lb-body">
              <div id="lb-empty">No players yet</div>
            </div>
          </div>
        </div>
      </main>

      <script src="/js/dashboard.js"></script>
    `,
  });
}
