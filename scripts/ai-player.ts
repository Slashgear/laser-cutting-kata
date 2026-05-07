/**
 * AI player script — spins up N bots that autonomously claim and cut orders.
 * Bots play at "average" level with occasional trap behaviour (out-of-bounds,
 * overlapping pieces, late submission, or cancellation).
 *
 * Usage:
 *   bun run scripts/ai-player.ts                         # 3 bots on localhost:3000
 *   bun run scripts/ai-player.ts http://myserver:3000 5  # 5 bots on custom URL
 *   ADMIN_TOKEN=secret bun run scripts/ai-player.ts
 */

const BASE_URL = process.argv[2] ?? "http://localhost:3000";
const BOT_COUNT = parseInt(process.argv[3] ?? "3", 10);

const BOT_ROSTER = [
  { id: "robo-slice",    name: "RoboSlice" },
  { id: "laser-bot",     name: "LaserBot" },
  { id: "auto-cutter",   name: "AutoCutter" },
  { id: "grid-master",   name: "GridMaster" },
  { id: "servo-fab",     name: "ServoFab" },
  { id: "nano-cut",      name: "NanoCut" },
  { id: "stepper-seven", name: "StepperSeven" },
  { id: "arc-weld",      name: "ArcWeld" },
];

// ── helpers ───────────────────────────────────────────────────────────────────

function sleep(ms: number) {
  return new Promise<void>((r) => setTimeout(r, ms));
}

function randInt(min: number, max: number) {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

function pick<T>(arr: T[]): T {
  return arr[Math.floor(Math.random() * arr.length)];
}

async function api(
  method: string,
  path: string,
  body?: unknown,
  token?: string,
): Promise<Response> {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (token) headers["Authorization"] = `Bearer ${token}`;
  return fetch(`${BASE_URL}${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
}

// ── placement strategies ──────────────────────────────────────────────────────

type Piece = { id: string; pieceW: number; pieceH: number; qty: number };
type Placement = { pieceId: string; x: number; y: number };

/**
 * Valid row-based packing — never overlaps.
 * Pieces are placed left-to-right; when the row is full a new row starts below.
 * If a piece doesn't fit vertically it overflows the support (error penalty)
 * but can never overlap another piece because Y only increases between rows.
 */
function placementsNormal(pieces: Piece[], supportW: number): Placement[] {
  const result: Placement[] = [];
  let cursorX = 0;
  let rowStartY = 0;
  let rowH = 0;
  const margin = randInt(1, 4);

  for (const piece of pieces) {
    for (let copy = 0; copy < piece.qty; copy++) {
      if (cursorX + piece.pieceW > supportW) {
        // Start a new row — Y is strictly greater than the previous row's bottom
        rowStartY += rowH + margin;
        cursorX = 0;
        rowH = 0;
      }
      result.push({ pieceId: piece.id, x: cursorX, y: rowStartY });
      cursorX += piece.pieceW + margin;
      rowH = Math.max(rowH, piece.pieceH);
    }
  }
  return result;
}

/** Trap: shove 1–2 copies clearly past the right edge (error penalty, no overlap). */
function placementsBadBounds(pieces: Piece[], supportW: number): Placement[] {
  const base = placementsNormal(pieces, supportW);
  const trapCount = randInt(1, Math.min(2, base.length));
  const indices = [...base.keys()].sort(() => Math.random() - 0.5).slice(0, trapCount);
  for (const i of indices) {
    base[i].x = supportW - randInt(1, 10); // overflows right edge
  }
  return base;
}

/** Trap: place all copies near the bottom edge so they overflow vertically. */
function placementsNearEdge(pieces: Piece[], supportW: number, supportH: number): Placement[] {
  const base = placementsNormal(pieces, supportW);
  for (const pl of base) {
    // Shift every piece down so it overflows the bottom boundary
    pl.y = supportH - randInt(1, 10);
  }
  return base;
}

// ── bot behaviour ─────────────────────────────────────────────────────────────

type BotBehaviour = "normal" | "out_of_bounds" | "near_edge" | "late" | "cancels";

function rollBehaviour(): BotBehaviour {
  const r = Math.random();
  if (r < 0.12) return "out_of_bounds"; // 12%
  if (r < 0.22) return "near_edge";     // 10%
  if (r < 0.30) return "late";          //  8%
  if (r < 0.35) return "cancels";       //  5%
  return "normal";                       // 65%
}

const BEHAVIOUR_LABEL: Record<BotBehaviour, string> = {
  normal:        "normal",
  out_of_bounds: "⚠ out-of-bounds (right edge)",
  near_edge:     "⚠ out-of-bounds (bottom edge)",
  late:          "⚠ late submission",
  cancels:       "⚠ will cancel",
};

// ── order tracking ────────────────────────────────────────────────────────────

type Order = {
  id: string;
  category: string;
  supportW: number;
  supportH: number;
  unit: string;
  deadline: string;
  pieces: Piece[];
};

// Global set of order IDs that are already being pursued by some bot,
// so other bots skip them without even trying the HTTP call.
const pursuitSet = new Set<string>();

// ── bot logic ─────────────────────────────────────────────────────────────────

async function runBot(roster: { id: string; name: string }) {
  const tag = `[${roster.name}]`;

  // Register, or retrieve token if already registered
  const regRes = await api("POST", "/franchisees", { id: roster.id, name: roster.name });
  if (!regRes.ok && regRes.status !== 409) {
    console.error(`${tag} registration failed:`, await regRes.text());
    return;
  }

  let token: string;
  if (regRes.ok) {
    token = ((await regRes.json()) as { token: string }).token;
    console.log(`${tag} registered`);
  } else {
    const ADMIN_TOKEN = process.env.ADMIN_TOKEN ?? "admin-secret";
    const listRes = await api("GET", "/admin/franchisees", undefined, ADMIN_TOKEN);
    if (!listRes.ok) {
      console.error(`${tag} already exists but cannot retrieve token — set ADMIN_TOKEN env var`);
      return;
    }
    const list = (await listRes.json()) as Array<{ id: string; token: string }>;
    const found = list.find((f) => f.id === roster.id);
    if (!found) { console.error(`${tag} not found in admin list`); return; }
    token = found.token;
    console.log(`${tag} reconnected (existing franchisee)`);
  }

  let busy = false;

  // ── SSE ──────────────────────────────────────────────────────────────────────

  async function connectSse(): Promise<void> {
    const res = await fetch(`${BASE_URL}/stream/orders?token=${encodeURIComponent(token)}`);
    if (!res.ok || !res.body) {
      await sleep(5000);
      return connectSse();
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buf = "";
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += decoder.decode(value, { stream: true });
        const lines = buf.split("\n");
        buf = lines.pop() ?? "";
        let eventType = "";
        let dataLine = "";
        for (const line of lines) {
          if (line.startsWith("event:")) eventType = line.slice(6).trim();
          if (line.startsWith("data:")) dataLine = line.slice(5).trim();
          if (line === "" && eventType && dataLine) {
            handleEvent(eventType, dataLine);
            eventType = "";
            dataLine = "";
          }
        }
      }
    } catch { /* connection dropped */ }
    await sleep(5000);
    return connectSse();
  }

  function handleEvent(type: string, raw: string) {
    if (type === "snapshot") {
      if (busy) return;
      const orders = JSON.parse(raw) as Order[];
      const available = orders.filter((o) => !pursuitSet.has(o.id));
      if (available.length === 0) return;
      // Pick ONE at random — don't race on all of them
      scheduleClaimAttempt(pick(available));
    }
    if (type === "order.new") {
      if (busy) return;
      const o = JSON.parse(raw) as Order;
      if (pursuitSet.has(o.id)) return;
      // Each bot independently decides whether to bother (50/50)
      if (Math.random() < 0.5) scheduleClaimAttempt(o);
    }
    if (type === "order.completed") {
      busy = false;
    }
  }

  // ── claim & cut ───────────────────────────────────────────────────────────────

  function scheduleClaimAttempt(order: Order) {
    const delay = randInt(2000, 8000);
    setTimeout(() => claimAndCut(order), delay);
  }

  async function claimAndCut(order: Order) {
    if (busy || pursuitSet.has(order.id)) return;
    if (Date.now() > new Date(order.deadline).getTime()) return;

    // Reserve this order so other bots back off
    pursuitSet.add(order.id);
    busy = true;

    const claimRes = await api("POST", `/orders/${order.id}/claim`, {}, token);
    if (!claimRes.ok) {
      // Someone else got there first
      pursuitSet.delete(order.id);
      busy = false;
      return;
    }

    const behaviour = rollBehaviour();
    console.log(`${tag} claimed ${order.id} — behaviour: ${BEHAVIOUR_LABEL[behaviour]}`);

    if (behaviour === "cancels") {
      await sleep(randInt(500, 2000));
      await api("DELETE", `/orders/${order.id}/claim`, undefined, token);
      console.log(`${tag} cancelled order ${order.id}`);
      busy = false;
      // Keep order in pursuitSet so no other bot wastes time on a cancelled order
      return;
    }

    // Planning delay
    await sleep(randInt(1000, 3000));

    // Build placements according to behaviour
    let placements: Placement[];
    if (behaviour === "out_of_bounds") {
      placements = placementsBadBounds(order.pieces, order.supportW);
    } else if (behaviour === "near_edge") {
      placements = placementsNearEdge(order.pieces, order.supportW, order.supportH);
    } else {
      placements = placementsNormal(order.pieces, order.supportW);
    }

    // For "late" behaviour: wait until past the deadline before submitting
    if (behaviour === "late") {
      const deadlineMs = new Date(order.deadline).getTime();
      const overrunMs = deadlineMs - Date.now() + randInt(1000, 5000);
      if (overrunMs > 0) {
        console.log(`${tag} deliberately waiting ${Math.ceil(overrunMs / 1000)}s past deadline…`);
        await sleep(overrunMs);
      }
    }

    const planRes = await api(
      "POST",
      `/orders/${order.id}/cutting-plan`,
      { placements },
      token,
    );
    if (!planRes.ok) {
      console.error(`${tag} plan rejected (${(await planRes.json() as {error:string}).error}), cancelling`);
      await api("DELETE", `/orders/${order.id}/claim`, undefined, token);
      busy = false;
      return;
    }

    const { cuttingEndsAt } = (await planRes.json()) as { cuttingEndsAt: string };
    const waitMs = new Date(cuttingEndsAt).getTime() - Date.now();
    console.log(`${tag} cutting — ends in ${Math.ceil(waitMs / 1000)}s`);
    // busy cleared by order.completed SSE
  }

  connectSse();
}

// ── main ──────────────────────────────────────────────────────────────────────

const bots = BOT_ROSTER.slice(0, BOT_COUNT);
if (bots.length < BOT_COUNT) {
  console.warn(`Only ${bots.length} bot names available, running ${bots.length} bots.`);
}

console.log(`\n🤖  Starting ${bots.length} AI player(s) on ${BASE_URL}\n`);
for (const bot of bots) {
  runBot(bot);
  await sleep(randInt(200, 800));
}

await new Promise(() => {});
