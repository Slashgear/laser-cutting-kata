import { html, raw } from "hono/html";
import { Layout } from "./Layout";

const CSS = `
  body { font-family: 'Courier New', monospace; background: #0a0a0a; color: #e0e0e0; }
  .page-content { overflow-y: auto; }
  .admin-wrap { max-width: 960px; margin: 0 auto; padding: 20px 24px 60px; }

  .tabs { display: flex; gap: 2px; border-bottom: 1px solid #1e1e1e; margin-bottom: 20px; }
  .tab-btn {
    background: none; border: none; color: #555; cursor: pointer;
    font-family: 'Courier New', monospace; font-size: 0.75rem;
    padding: 8px 16px; letter-spacing: 1px; text-transform: uppercase;
    border-bottom: 2px solid transparent; margin-bottom: -1px;
    transition: color 0.15s;
  }
  .tab-btn:hover { color: #aaa; }
  .tab-btn.active { color: #fff; border-bottom-color: #f97316; }
  .tab-pane { display: none; }
  .tab-pane.active { display: block; }

  h2 { font-size: 0.65rem; letter-spacing: 2px; text-transform: uppercase; color: #555; margin-bottom: 14px; }

  .preset-grid {
    display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
    gap: 10px; margin-bottom: 28px;
  }
  .preset-card {
    background: #111; border: 1px solid #1e1e1e; border-radius: 6px;
    padding: 14px 16px; cursor: pointer; transition: border-color 0.2s, background 0.2s;
    text-align: left;
  }
  .preset-card:hover { border-color: #333; background: #151515; }
  .preset-card:active { background: #1a1a1a; }
  .preset-card .pc-label { font-size: 0.82rem; color: #fff; font-weight: bold; margin-bottom: 4px; }
  .preset-card .pc-desc { font-size: 0.68rem; color: #555; line-height: 1.4; }
  .preset-card.trap { border-color: #7f1d1d; }
  .preset-card.trap:hover { border-color: #ef4444; }

  .section-title {
    font-size: 0.65rem; letter-spacing: 2px; text-transform: uppercase; color: #444;
    margin-bottom: 10px; padding-bottom: 6px; border-bottom: 1px solid #1a1a1a;
  }
  .form-grid {
    display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 10px; margin-bottom: 12px;
  }
  .form-group { display: flex; flex-direction: column; gap: 4px; }
  .form-group label { font-size: 0.65rem; color: #555; letter-spacing: 1px; text-transform: uppercase; }
  .form-group input, .form-group select {
    background: #111; border: 1px solid #222; border-radius: 4px;
    color: #e0e0e0; font-family: monospace; font-size: 0.8rem; padding: 6px 10px;
  }
  .form-group input:focus, .form-group select:focus { outline: none; border-color: #444; }
  .form-actions { display: flex; gap: 10px; margin-top: 14px; }

  button {
    background: #1a1a1a; border: 1px solid #333; border-radius: 4px;
    color: #e0e0e0; cursor: pointer; font-family: 'Courier New', monospace;
    font-size: 0.75rem; padding: 7px 16px; transition: background 0.15s, border-color 0.15s;
  }
  button:hover { background: #222; border-color: #555; }
  button.primary { background: #1c3a1c; border-color: #22c55e40; color: #22c55e; }
  button.primary:hover { background: #1e4a1e; border-color: #22c55e; }
  button.danger { background: #2a0a0a; border-color: #ef444440; color: #ef4444; }
  button.danger:hover { background: #3a0a0a; border-color: #ef4444; }
  button.warn { background: #2a1a00; border-color: #fb923c40; color: #fb923c; }
  button.warn:hover { background: #3a2200; border-color: #fb923c; }

  .toast {
    position: fixed; bottom: 24px; right: 24px;
    background: #111; border: 1px solid #333; border-radius: 6px;
    padding: 12px 18px; font-size: 0.78rem; color: #e0e0e0;
    opacity: 0; transition: opacity 0.25s; pointer-events: none; z-index: 9999;
    max-width: 320px;
  }
  .toast.show { opacity: 1; }
  .toast.success { border-color: #22c55e40; color: #22c55e; }
  .toast.error { border-color: #ef444440; color: #ef4444; }

  .config-form { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
  .sched-section { display: flex; align-items: center; gap: 12px; margin-top: 20px; }
  #sched-status { font-size: 0.75rem; }
  #sched-status.running { color: #22c55e; }
  #sched-status.stopped { color: #555; }

  table { width: 100%; border-collapse: collapse; font-size: 0.73rem; }
  thead th {
    text-align: left; padding: 6px 10px; border-bottom: 1px solid #222;
    color: #555; letter-spacing: 1px; text-transform: uppercase; font-size: 0.62rem;
  }
  tbody tr { border-bottom: 1px solid #111; }
  tbody tr:hover { background: #0d0d0d; }
  tbody td { padding: 7px 10px; }
  .token-cell { font-size: 0.68rem; color: #6c63ff; letter-spacing: 0.5px; }
  .copy-btn {
    background: none; border: none; color: #444; cursor: pointer;
    font-size: 0.7rem; padding: 0 4px;
  }
  .copy-btn:hover { color: #aaa; }
  .kick-btn {
    background: #2a0a0a; border: 1px solid #ef444440; color: #ef4444;
    font-size: 0.65rem; padding: 3px 8px; border-radius: 3px; cursor: pointer;
  }
  .kick-btn:hover { background: #3a0a0a; border-color: #ef4444; }
  .tier-premium { color: #facc15; }
  .tier-normal { color: #888; }
  .tier-lowcost { color: #ef4444; }
  .st-pending { color: #6c63ff; }
  .st-claimed { color: #38bdf8; }
  .st-cutting { color: #fb923c; }
`;

export function AdminView() {
  return Layout({
    title: "Admin",
    currentPath: "/admin",
    pageStyle: CSS,
    requireAdminAuth: true,
    children: html`
      <div class="admin-wrap">
        <!-- Tabs -->
        <div class="tabs">
          <button class="tab-btn active" onclick="switchTab('orders')">Orders</button>
          <button class="tab-btn" onclick="switchTab('config')">Config</button>
          <button class="tab-btn" onclick="switchTab('franchisees')">Franchisees</button>
        </div>

        <!-- Orders tab -->
        <div class="tab-pane active" id="tab-orders">
          <h2>Quick Presets</h2>
          <div class="preset-grid">
            <button class="preset-card" onclick="runPreset('easy10')">
              <div class="pc-label">10 Easy</div>
              <div class="pc-desc">
                10 simple orders, 1 piece type, qty 1–2, low penalties, 15–30 min deadlines — ideal
                for beginners
              </div>
            </button>
            <button class="preset-card" onclick="runPreset('normal10')">
              <div class="pc-label">10 Normal</div>
              <div class="pc-desc">10 normal orders, realistic sizes, 5–10 min deadlines</div>
            </button>
            <button class="preset-card" onclick="runPreset('premium5')">
              <div class="pc-label">5 Premium</div>
              <div class="pc-desc">5 premium orders, high gain, longer deadlines</div>
            </button>
            <button class="preset-card" onclick="runPreset('bigbatch')">
              <div class="pc-label">Mixed Batch ×20</div>
              <div class="pc-desc">20 orders mixing normal and premium, varied difficulties</div>
            </button>
            <button class="preset-card trap" onclick="runPreset('traps')">
              <div class="pc-label">⚠ Trap Orders ×5</div>
              <div class="pc-desc">
                Oversized pieces, negative gain, impossible deadlines, lethal penalties
              </div>
            </button>
          </div>

          <div
            class="section-title"
            style="display:flex;align-items:center;justify-content:space-between"
          >
            Active Orders
            <button style="font-size:0.65rem;padding:3px 10px" onclick="loadActiveOrders()">
              ↺ Refresh
            </button>
          </div>
          <table style="margin-bottom:24px">
            <thead>
              <tr>
                <th>ID</th>
                <th>Cat</th>
                <th>Support</th>
                <th>Status</th>
                <th>Claimed by</th>
                <th>Deadline</th>
                <th></th>
              </tr>
            </thead>
            <tbody id="ao-tbody">
              <tr>
                <td colspan="7" style="color:#333;padding:16px;text-align:center">Loading…</td>
              </tr>
            </tbody>
          </table>

          <div class="section-title">Add Single Order</div>
          <div class="form-grid">
            <div class="form-group">
              <label>Category</label>
              <select id="f-category">
                <option value="normal">normal</option>
                <option value="premium">premium</option>
              </select>
            </div>
            <div class="form-group">
              <label>Unit</label>
              <input id="f-unit" value="mm" />
            </div>
            <div class="form-group">
              <label>Deadline (min from now)</label>
              <input id="f-deadline" type="number" value="10" min="1" />
            </div>
            <div class="form-group">
              <label>Support W</label>
              <input id="f-sw" type="number" value="300" />
            </div>
            <div class="form-group">
              <label>Support H</label>
              <input id="f-sh" type="number" value="300" />
            </div>
            <div class="form-group">
              <label>Qty requested</label>
              <input id="f-qty" type="number" value="20" min="1" />
            </div>
            <div class="form-group">
              <label>Piece W</label>
              <input id="f-pw" type="number" value="50" />
            </div>
            <div class="form-group">
              <label>Piece H</label>
              <input id="f-ph" type="number" value="50" />
            </div>
            <div class="form-group">
              <label>Gain / piece</label>
              <input id="f-gain" type="number" value="2.5" step="0.1" />
            </div>
            <div class="form-group">
              <label>Error penalty</label>
              <input id="f-error" type="number" value="15" step="0.1" />
            </div>
            <div class="form-group">
              <label>Delay penalty</label>
              <input id="f-delay" type="number" value="8" step="0.1" />
            </div>
          </div>
          <div class="form-actions">
            <button class="primary" onclick="submitOrder()">Inject order</button>
          </div>
        </div>

        <!-- Config tab -->
        <div class="tab-pane" id="tab-config">
          <h2>Server Config</h2>
          <div class="config-form">
            <div class="form-group">
              <label>Laser speed (units/s)</label>
              <input id="c-laser" type="number" step="0.1" />
            </div>
            <div class="form-group">
              <label>Cron schedule</label>
              <input id="c-cron" />
            </div>
            <div class="form-group">
              <label>Premium % (top earners)</label>
              <input id="c-premium" type="number" min="0" max="100" />
            </div>
            <div class="form-group">
              <label>Low-cost % (bottom earners)</label>
              <input id="c-lowcost" type="number" min="0" max="100" />
            </div>
            <div class="form-group">
              <label>Orders per tick (min)</label>
              <input id="c-volmin" type="number" min="1" />
            </div>
            <div class="form-group">
              <label>Orders per tick (max)</label>
              <input id="c-volmax" type="number" min="1" />
            </div>
            <div class="form-group">
              <label>Claim timeout (seconds)</label>
              <input id="c-timeout" type="number" min="1" />
            </div>
          </div>
          <div class="form-actions">
            <button class="primary" onclick="saveConfig()">Save config</button>
          </div>
          <div class="sched-section">
            <span id="sched-status" class="stopped">● Scheduler stopped</span>
            <button class="warn" onclick="startScheduler()">Start scheduler</button>
            <button class="danger" onclick="stopScheduler()">Stop scheduler</button>
          </div>
        </div>

        <!-- Franchisees tab -->
        <div class="tab-pane" id="tab-franchisees">
          <h2>Registered Teams</h2>
          <div style="margin-bottom:10px">
            <button onclick="loadFranchisees()">Refresh</button>
          </div>
          <table>
            <thead>
              <tr>
                <th>ID</th>
                <th>Name</th>
                <th>Status</th>
                <th>Earnings</th>
                <th>Token</th>
                <th></th>
              </tr>
            </thead>
            <tbody id="f-tbody">
              <tr>
                <td colspan="6" style="color:#333;padding:20px;text-align:center">Loading…</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      <div class="toast" id="toast"></div>
      <script src="/js/admin.js"></script>
    `,
  });
}
