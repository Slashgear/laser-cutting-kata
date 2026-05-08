import { html } from "hono/html";
import { Layout } from "./Layout";

const CSS = `
  body { font-family: system-ui, sans-serif; background: #f5f5f5; color: #111; }
  .page-content { overflow-y: auto; }

  /* ── Profile bar ─────────────────────────────────────────── */
  #profile-bar {
    background: #111; color: #fff;
    padding: 8px 24px;
    display: flex; align-items: center; gap: 14px;
    font-size: 0.8rem; border-bottom: 1px solid #222;
    flex-wrap: wrap;
  }
  #profile-name { font-weight: 600; }
  .tier-badge {
    padding: 2px 10px; border-radius: 20px;
    font-size: 0.7rem; font-weight: bold; text-transform: uppercase; letter-spacing: 1px;
  }
  .tier-premium  { background: #854d0e; color: #fef08a; }
  .tier-normal   { background: #374151; color: #d1d5db; }
  .tier-low-cost { background: #7f1d1d; color: #fca5a5; }
  #profile-earnings { color: #aaa; }

  /* ── Token strip ─────────────────────────────────────────── */
  #token-strip {
    background: #1a1a1a; border-bottom: 1px solid #2a2a2a;
    padding: 6px 24px;
    display: flex; align-items: center; gap: 10px;
    font-size: 0.72rem; color: #666;
  }
  #token-strip code {
    font-family: monospace; font-size: 0.72rem; color: #e0e0e0;
    background: #111; padding: 3px 8px; border-radius: 4px;
    border: 1px solid #333; flex: 1; word-break: break-all;
  }

  /* ── Tab bar ─────────────────────────────────────────────── */
  #player-tabs {
    background: #fff; border-bottom: 2px solid #e5e5e5;
    padding: 0 24px;
    display: flex; gap: 0;
  }
  .player-tab {
    padding: 10px 18px; cursor: pointer;
    font-size: 0.82rem; font-weight: 500; color: #888;
    border-bottom: 2px solid transparent; margin-bottom: -2px;
    background: none; border-top: none; border-left: none; border-right: none;
    transition: color 0.15s, border-color 0.15s;
  }
  .player-tab:hover { color: #111; }
  .player-tab.active { color: #111; border-bottom-color: #111; }

  /* ── Pages ───────────────────────────────────────────────── */
  .page { display: none; padding: 28px 24px; max-width: 980px; margin: 0 auto; }
  .page.active { display: block; }

  /* ── Generic components ──────────────────────────────────── */
  h2 { font-size: 1.05rem; margin-bottom: 18px; color: #111; }
  h3 { font-size: 0.9rem; margin-bottom: 10px; color: #444; }
  .card {
    background: #fff; border: 1px solid #e5e5e5; border-radius: 8px;
    padding: 22px; margin-bottom: 16px;
  }
  label { display: block; font-size: 0.8rem; color: #555; margin-bottom: 4px; }
  input[type=text], input[type=number], input[type=datetime-local] {
    width: 100%; padding: 8px 12px; border: 1px solid #ddd; border-radius: 6px;
    font-size: 0.9rem; margin-bottom: 12px;
  }
  input:focus { outline: none; border-color: #111; }
  button { padding: 9px 20px; border: none; border-radius: 6px; font-size: 0.85rem; cursor: pointer; font-weight: 600; }
  .btn-primary   { background: #111; color: #fff; }
  .btn-primary:hover   { background: #333; }
  .btn-secondary { background: #e5e5e5; color: #111; }
  .btn-secondary:hover { background: #d4d4d4; }
  .btn-danger    { background: #dc2626; color: #fff; }
  .btn-danger:hover    { background: #b91c1c; }
  .btn-small { padding: 5px 12px; font-size: 0.75rem; }
  .error-msg   { color: #dc2626; font-size: 0.8rem; margin-top: 4px; }
  .success-msg { color: #16a34a; font-size: 0.8rem; margin-top: 4px; }

  /* ── Orders table ────────────────────────────────────────── */
  table { width: 100%; border-collapse: collapse; font-size: 0.8rem; }
  th {
    text-align: left; padding: 8px 12px; border-bottom: 2px solid #e5e5e5;
    color: #888; font-size: 0.7rem; text-transform: uppercase; letter-spacing: 1px;
  }
  td { padding: 10px 12px; border-bottom: 1px solid #f0f0f0; vertical-align: middle; }
  tr:hover td { background: #fafafa; }
  .tag { display: inline-block; padding: 2px 8px; border-radius: 4px; font-size: 0.68rem; font-weight: bold; text-transform: uppercase; }
  .tag-premium { background: #fef9c3; color: #854d0e; }
  .tag-normal  { background: #f0f0f0; color: #555; }
  #no-orders { text-align: center; padding: 32px; color: #aaa; font-size: 0.85rem; }
  .live-dot {
    display: inline-block; width: 8px; height: 8px; border-radius: 50%;
    background: #22c55e; box-shadow: 0 0 6px #22c55e; margin-right: 6px;
    animation: pulse 1.5s infinite;
  }
  @keyframes pulse { 0%, 100% { opacity: 1; } 50% { opacity: 0.4; } }
  .new-order-row { animation: highlight 2s ease-out; }
  @keyframes highlight { 0% { background: #fef9c3; } 100% { background: transparent; } }

  /* ── Leaderboard chart ───────────────────────────────────── */
  #chart-svg { width: 100%; height: auto; display: block; overflow: visible; }
  .chart-legend { display: flex; gap: 20px; font-size: 0.75rem; color: #888; margin-top: 10px; }
  .chart-legend span { display: flex; align-items: center; gap: 6px; }
  .leg-self  { display: inline-block; width: 24px; height: 3px; background: #ef4444; border-radius: 2px; }
  .leg-other { display: inline-block; width: 24px; height: 2px; background: #9ca3af; border-radius: 2px; }

  /* ── History table ───────────────────────────────────────── */
  .hist-badge {
    display: inline-block; padding: 2px 7px; border-radius: 3px;
    font-size: 0.65rem; font-weight: bold; text-transform: uppercase; letter-spacing: 0.5px;
  }
  .hist-ok      { background: #f0fdf4; color: #16a34a; border: 1px solid #bbf7d0; }
  .hist-err     { background: #fef2f2; color: #dc2626; border: 1px solid #fecaca; }
  .hist-late    { background: #fffbeb; color: #b45309; border: 1px solid #fde68a; }
  .hist-cancel  { background: #f5f5f5; color: #888;    border: 1px solid #e5e5e5; }
  .hist-net-pos { color: #16a34a; font-weight: 600; }
  .hist-net-neg { color: #dc2626; font-weight: 600; }

  /* ── Cutting plan ────────────────────────────────────────── */
  #viz-container { border: 1px solid #e5e5e5; border-radius: 8px; overflow: hidden; margin-bottom: 16px; background: #fafafa; }
  #viz-svg { display: block; width: 100%; height: auto; }
  .info-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin-bottom: 16px; }
  .info-item { font-size: 0.78rem; }
  .info-item .label { color: #888; margin-bottom: 2px; }
  .info-item .value { font-weight: 600; }
  #pieces-inputs { margin-bottom: 14px; }
  .piece-placement-row {
    display: grid; grid-template-columns: 10px 1fr auto auto 50px;
    align-items: center; gap: 10px;
    padding: 8px 12px; border: 1px solid #e5e5e5; border-radius: 6px;
    margin-bottom: 6px; background: #fafafa;
  }
  .piece-color-dot { width: 10px; height: 10px; border-radius: 2px; }
  .piece-info { font-size: 0.75rem; color: #444; }
  .piece-coord { display: flex; align-items: center; gap: 4px; font-size: 0.75rem; white-space: nowrap; }
  .piece-coord input { width: 64px; padding: 4px 8px; margin-bottom: 0; font-size: 0.8rem; }
  .piece-valid-indicator { font-size: 0.72rem; font-weight: 600; text-align: right; }
  .pv-ok  { color: #16a34a; }
  .pv-err { color: #dc2626; }

  /* ── Upgrades ───────────────────────────────────────────── */
  .upgrade-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 14px; margin-top: 4px; }
  .upgrade-card {
    border: 2px solid #e5e5e5; border-radius: 10px; padding: 18px 16px;
    text-align: center; transition: border-color 0.2s, box-shadow 0.2s;
  }
  .upgrade-card.current { border-color: #16a34a; background: #f0fdf4; }
  .upgrade-card.affordable { border-color: #2563eb; cursor: pointer; }
  .upgrade-card.affordable:hover { box-shadow: 0 2px 12px rgba(37,99,235,0.15); border-color: #1d4ed8; }
  .upgrade-card.locked { opacity: 0.45; }
  .upgrade-icon { font-size: 2rem; margin-bottom: 6px; }
  .upgrade-name { font-weight: 700; font-size: 1rem; margin-bottom: 4px; }
  .upgrade-mult { font-size: 0.82rem; color: #555; margin-bottom: 10px; }
  .upgrade-price { font-size: 0.8rem; font-weight: 600; }
  .up-bronze .upgrade-icon { color: #92400e; }
  .up-silver .upgrade-icon { color: #475569; }
  .up-gold   .upgrade-icon { color: #b45309; }
  #upgrade-msg { font-size: 0.82rem; margin-top: 14px; min-height: 20px; }

  /* ── Embedded cutting visualizer ───────────────────────── */
  #cut-viz-wrap {
    position: relative; background: #111; border-radius: 8px;
    overflow: hidden; height: 320px; margin-top: 14px;
    display: flex; align-items: center; justify-content: center;
  }
  #cut-canvas { display: block; }
  #cut-beam {
    position: absolute; width: 10px; height: 10px; border-radius: 50%;
    pointer-events: none; display: none;
    background: #3b82f6; box-shadow: 0 0 8px 2px #3b82f6aa;
  }

  /* ── Result ──────────────────────────────────────────────── */
  .result-gain { font-size: 2rem; font-weight: 700; margin: 8px 0; }
  .result-gain.positive { color: #16a34a; }
  .result-gain.negative { color: #dc2626; }
  .neighbours { display: flex; gap: 12px; margin-top: 12px; }
  .neighbour { flex: 1; padding: 10px; border: 1px solid #e5e5e5; border-radius: 6px; font-size: 0.75rem; }
  .neighbour .n-label { color: #888; font-size: 0.65rem; text-transform: uppercase; letter-spacing: 1px; margin-bottom: 4px; }
  #countdown-display {
    font-size: 3rem; font-weight: 700; text-align: center; padding: 24px;
    color: #fb923c; font-variant-numeric: tabular-nums;
  }

  /* ── Token reveal modal ──────────────────────────────────── */
  #token-reveal {
    position: fixed; inset: 0; background: rgba(0,0,0,0.75); z-index: 200;
    align-items: center; justify-content: center;
  }
  .token-box {
    display: flex; align-items: center; gap: 8px;
    background: #f5f5f5; border: 2px solid #dc2626; border-radius: 6px;
    padding: 12px 14px; margin: 12px 0 20px;
  }
  #token-value {
    flex: 1; font-family: monospace; font-size: 0.75rem; word-break: break-all; color: #111;
  }
`;

export function PlayerView() {
  return Layout({
    title: "Player",
    currentPath: "/player",
    pageStyle: CSS,
    navLinks: [
      { href: "/player", label: "Player", icon: "◉" },
      { href: "/docs", label: "API Docs", icon: "⊞" },
    ],
    children: html`
      <!-- Profile bar -->
      <div id="profile-bar" style="display:none">
        <span id="profile-name"></span>
        <span id="profile-tier" class="tier-badge"></span>
        <span id="profile-upgrade" style="font-size:0.72rem;color:#888"></span>
        <span id="profile-earnings"></span>
        <button class="btn-secondary btn-small" style="margin-left:auto" onclick="logout()">
          Log out
        </button>
      </div>

      <!-- Token strip (always visible when logged in) -->
      <div id="token-strip" style="display:none">
        <span>API token</span>
        <code id="current-token"></code>
        <button class="btn-secondary btn-small" onclick="copyCurrentToken()">Copy</button>
      </div>

      <!-- Tab bar -->
      <div id="player-tabs" style="display:none">
        <button class="player-tab active" data-tab="orders" onclick="switchTab('orders')">
          Orders
        </button>
        <button class="player-tab" data-tab="upgrades" onclick="switchTab('upgrades')">
          &#9651; Upgrades
        </button>
        <button class="player-tab" data-tab="leaderboard" onclick="switchTab('leaderboard')">
          Leaderboard
        </button>
        <button class="player-tab" data-tab="history" onclick="switchTab('history')">
          My History
        </button>
      </div>

      <!-- ── LOGIN ─────────────────────────────────────────── -->
      <div id="page-login" class="page active">
        <div style="max-width:400px;margin:60px auto">
          <div class="card">
            <h2>Join the game</h2>
            <div style="display:flex;gap:8px;margin-bottom:20px">
              <button class="btn-primary btn-small" onclick="showAuthTab('register')">
                Register
              </button>
              <button class="btn-secondary btn-small" onclick="showAuthTab('login')">
                I have a token
              </button>
            </div>
            <div id="tab-register">
              <label>Franchisee ID</label>
              <input id="reg-id" type="text" placeholder="e.g. team-alpha" />
              <label>Name</label>
              <input id="reg-name" type="text" placeholder="e.g. Alpha Cutters" />
              <button class="btn-primary" onclick="register()">Register</button>
              <div id="reg-error" class="error-msg"></div>
            </div>
            <div id="tab-login" style="display:none">
              <label>Bearer token</label>
              <input id="login-token" type="text" placeholder="paste your token here" />
              <button class="btn-primary" onclick="loginWithToken()">Connect</button>
              <div id="login-error" class="error-msg"></div>
            </div>
          </div>
        </div>
      </div>

      <!-- ── TOKEN REVEAL (once after registration) ─────────── -->
      <div id="token-reveal" style="display:none">
        <div class="card" style="width:460px;max-width:90vw">
          <h2 style="color:#dc2626;margin-bottom:6px">&#9888; Save your token now</h2>
          <p style="font-size:0.85rem;color:#555;margin-bottom:4px">
            This is the only way to reconnect. It will not be shown again.
          </p>
          <div class="token-box">
            <code id="token-value"></code>
            <button id="copy-token-btn" class="btn-secondary btn-small" onclick="copyToken()">
              Copy
            </button>
          </div>
          <button class="btn-primary" style="width:100%" onclick="dismissTokenReveal()">
            I've saved it — enter the game
          </button>
        </div>
      </div>

      <!-- ── ORDERS ─────────────────────────────────────────── -->
      <div id="page-orders" class="page">
        <div class="card">
          <div
            style="display:flex;align-items:center;justify-content:space-between;margin-bottom:16px"
          >
            <h2 style="margin:0">Available Orders <span class="live-dot"></span></h2>
            <span id="orders-count" style="font-size:0.78rem;color:#888"></span>
          </div>
          <div id="no-orders">No orders available right now. Waiting…</div>
          <table id="orders-table" style="display:none">
            <thead>
              <tr>
                <th>Category</th>
                <th>Support</th>
                <th>Pieces</th>
                <th>Deadline</th>
                <th>Est. gain</th>
                <th>Error pen.</th>
                <th>Delay pen.</th>
                <th></th>
              </tr>
            </thead>
            <tbody id="orders-list"></tbody>
          </table>
        </div>
      </div>

      <!-- ── CLAIM MODAL ────────────────────────────────────── -->
      <div
        id="claim-modal"
        style="display:none;position:fixed;inset:0;background:rgba(0,0,0,0.5);z-index:100;align-items:center;justify-content:center"
      >
        <div class="card" style="width:420px">
          <h3>Claim order</h3>
          <div
            id="claim-order-info"
            style="background:#f5f5f5;padding:10px;border-radius:6px;font-size:0.78rem;margin-bottom:16px;color:#555"
          ></div>
          <div style="display:flex;gap:8px;margin-top:4px">
            <button class="btn-primary" onclick="confirmClaim()">Confirm claim</button>
            <button class="btn-secondary" onclick="closeClaim()">Cancel</button>
          </div>
          <div id="claim-error" class="error-msg"></div>
        </div>
      </div>

      <!-- ── UPGRADES ──────────────────────────────────────── -->
      <div id="page-upgrades" class="page">
        <div class="card">
          <h2>Laser Upgrades</h2>
          <p style="font-size:0.82rem;color:#555;margin-bottom:20px">
            Spend your earnings to boost your laser speed. Faster cuts = more orders completed.
          </p>
          <div class="upgrade-grid" id="upgrade-grid"></div>
          <div id="upgrade-msg"></div>
        </div>
      </div>

      <!-- ── LEADERBOARD ────────────────────────────────────── -->
      <div id="page-leaderboard" class="page">
        <div class="card">
          <h2>Earnings race</h2>
          <p style="font-size:0.8rem;color:#888;margin-bottom:16px">
            Each curve is one player. Yours is in red. Scores and names are hidden.
          </p>
          <svg id="chart-svg" viewBox="0 0 800 280" preserveAspectRatio="xMidYMid meet">
            <text
              x="400"
              y="140"
              text-anchor="middle"
              fill="#aaa"
              font-size="14"
              font-family="system-ui"
            >
              Loading…
            </text>
          </svg>
          <div class="chart-legend">
            <span><span class="leg-self"></span> Your earnings</span>
            <span><span class="leg-other"></span> Other players</span>
          </div>
        </div>
      </div>

      <!-- ── HISTORY ────────────────────────────────────────── -->
      <div id="page-history" class="page">
        <div class="card">
          <h2>My cutting history</h2>
          <div
            id="history-empty"
            style="text-align:center;padding:32px;color:#aaa;font-size:0.85rem"
          >
            No cuts yet.
          </div>
          <table id="history-table" style="display:none">
            <thead>
              <tr>
                <th>Date</th>
                <th>Pieces</th>
                <th>Support</th>
                <th>Validity</th>
                <th>Timing</th>
                <th>Net</th>
              </tr>
            </thead>
            <tbody id="history-body"></tbody>
          </table>
        </div>
      </div>

      <!-- ── CUTTING PLAN ───────────────────────────────────── -->
      <div id="page-plan" class="page">
        <div class="card">
          <div
            style="display:flex;align-items:center;justify-content:space-between;margin-bottom:18px"
          >
            <h2 style="margin:0">Submit cutting plan</h2>
            <div style="text-align:right">
              <div
                style="font-size:0.65rem;color:#888;text-transform:uppercase;letter-spacing:1px;margin-bottom:2px"
              >
                Deadline
              </div>
              <div
                id="plan-deadline-countdown"
                style="font-size:1.6rem;font-weight:700;font-variant-numeric:tabular-nums;color:#fb923c"
              >
                --:--
              </div>
            </div>
          </div>
          <div class="info-grid" id="plan-info"></div>
          <h3>Place each piece on the support</h3>
          <div id="viz-container">
            <svg id="viz-svg" xmlns="http://www.w3.org/2000/svg"></svg>
          </div>
          <div id="pieces-inputs"></div>
          <div
            id="viz-status"
            style="font-size:0.8rem;margin-bottom:12px;padding:8px;border-radius:6px;background:#f0fdf4;color:#16a34a;border:1px solid #bbf7d0"
          >
            ✓ All pieces fit within support
          </div>
          <div style="display:flex;gap:8px">
            <button id="btn-submit-plan" class="btn-primary" onclick="submitPlan()">
              Start cutting
            </button>
            <button class="btn-danger btn-small" onclick="cancelClaim()">Cancel claim</button>
          </div>
          <div id="plan-error" class="error-msg"></div>
        </div>
      </div>

      <!-- ── CUTTING IN PROGRESS ────────────────────────────── -->
      <div id="page-cutting" class="page">
        <div class="card">
          <div style="display:flex;align-items:center;justify-content:space-between">
            <h2 style="margin:0">&#9650; Cutting in progress</h2>
            <div
              id="countdown-display"
              style="font-size:2rem;font-weight:700;color:#fb923c;font-variant-numeric:tabular-nums"
            >
              --:--
            </div>
          </div>
          <p style="color:#888;font-size:0.8rem;margin:6px 0 0">
            The laser is running. No commands accepted until it completes.
          </p>
          <div id="cut-viz-wrap">
            <canvas id="cut-canvas"></canvas>
            <div id="cut-beam"></div>
          </div>
        </div>
      </div>

      <!-- ── RESULT ─────────────────────────────────────────── -->
      <div id="page-result" class="page">
        <div class="card">
          <h2>Result</h2>
          <div id="result-gain" class="result-gain"></div>
          <div id="result-detail" style="font-size:0.8rem;color:#555;margin-bottom:16px"></div>
          <div class="neighbours" id="result-neighbours"></div>
          <div style="margin-top:20px">
            <button class="btn-primary" onclick="backToOrders()">Browse next orders</button>
          </div>
        </div>
      </div>

      <script src="/js/player.js"></script>
    `,
  });
}
