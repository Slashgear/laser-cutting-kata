/**
 * AI player script — spins up N bots that autonomously claim and cut orders.
 *
 * Usage:
 *   bun run scripts/ai-player.ts                              # 3 bots, easy, localhost:3000
 *   bun run scripts/ai-player.ts http://myserver:3000 5 hard  # 5 bots, hard difficulty
 *
 * Difficulty levels:
 *   easy   (default) — slow to claim, frequent mistakes, low aggression
 *   medium — balanced, occasional mistakes
 *   hard   — fast to claim, almost always valid, highly aggressive
 */

const BASE_URL  = process.argv[2] ?? "http://localhost:3000";
const BOT_COUNT = parseInt(process.argv[3] ?? "3", 10);
const DIFFICULTY = (process.argv[4] ?? "easy") as "easy" | "medium" | "hard";

type DifficultyConfig = {
  /** Delay range (ms) before attempting to claim an order */
  claimDelayMs: [number, number];
  /** Delay range (ms) between claiming and submitting the plan */
  planDelayMs: [number, number];
  /** Probability of reacting to an order.new event */
  newOrderReactProb: number;
  /** Trap probabilities — must sum to ≤ 1, remainder is "normal" */
  traps: { out_of_bounds: number; near_edge: number; late: number; cancels: number };
};

const DIFFICULTY_CONFIG: Record<"easy" | "medium" | "hard", DifficultyConfig> = {
  easy: {
    claimDelayMs:      [6_000, 15_000],
    planDelayMs:       [3_000,  8_000],
    newOrderReactProb: 0.30,
    traps: { out_of_bounds: 0.25, near_edge: 0.18, late: 0.12, cancels: 0.10 },
  },
  medium: {
    claimDelayMs:      [2_000, 8_000],
    planDelayMs:       [1_000, 3_000],
    newOrderReactProb: 0.50,
    traps: { out_of_bounds: 0.12, near_edge: 0.10, late: 0.08, cancels: 0.05 },
  },
  hard: {
    claimDelayMs:      [200, 1_500],
    planDelayMs:       [100,   500],
    newOrderReactProb: 0.85,
    traps: { out_of_bounds: 0.02, near_edge: 0.01, late: 0.01, cancels: 0.01 },
  },
};

const cfg = DIFFICULTY_CONFIG[DIFFICULTY];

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
  const t = cfg.traps;
  const p1 = t.out_of_bounds;
  const p2 = p1 + t.near_edge;
  const p3 = p2 + t.late;
  const p4 = p3 + t.cancels;
  if (r < p1) return "out_of_bounds";
  if (r < p2) return "near_edge";
  if (r < p3) return "late";
  if (r < p4) return "cancels";
  return "normal";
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
      if (available.length > 0) scheduleClaimAttempt(pick(available));
    }
    if (type === "order.new") {
      if (busy) return;
      const o = JSON.parse(raw) as Order;
      if (pursuitSet.has(o.id)) return;
      if (Math.random() < cfg.newOrderReactProb) scheduleClaimAttempt(o);
    }
    if (type === "order.completed" || type === "status.changed") {
      busy = false;
      // Proactively check backlog — orders may have arrived while we were busy
      checkBacklog();
    }
  }

  async function checkBacklog() {
    try {
      const res = await api("GET", "/orders", undefined, token);
      if (!res.ok) return;
      const orders = (await res.json()) as Order[];
      const available = orders.filter((o) => !pursuitSet.has(o.id));
      if (available.length > 0) scheduleClaimAttempt(pick(available));
    } catch { /* ignore */ }
  }

  // ── claim & cut ───────────────────────────────────────────────────────────────

  function scheduleClaimAttempt(order: Order) {
    // Reserve immediately so other bots skip this order during the claim delay
    pursuitSet.add(order.id);
    busy = true;
    const [min, max] = cfg.claimDelayMs;
    setTimeout(() => claimAndCut(order), randInt(min, max));
  }

  function release(orderId: string, deleteFromPursuit = true) {
    if (deleteFromPursuit) pursuitSet.delete(orderId);
    busy = false;
    checkBacklog();
  }

  async function claimAndCut(order: Order) {
    if (Date.now() > new Date(order.deadline).getTime()) {
      release(order.id);
      return;
    }

    const claimRes = await api("POST", `/orders/${order.id}/claim`, {}, token);
    if (!claimRes.ok) {
      // Someone else (human or other bot) got there first — release
      release(order.id);
      return;
    }

    const behaviour = rollBehaviour();
    console.log(`${tag} claimed ${order.id} — behaviour: ${BEHAVIOUR_LABEL[behaviour]}`);

    if (behaviour === "cancels") {
      await sleep(randInt(500, 2000));
      await api("DELETE", `/orders/${order.id}/claim`, undefined, token);
      console.log(`${tag} cancelled order ${order.id}`);
      // Keep order in pursuitSet so no other bot wastes time on a cancelled order
      release(order.id, false);
      return;
    }

    // Planning delay
    await sleep(randInt(...cfg.planDelayMs));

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
      release(order.id, false);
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

console.log(`\n🤖  Starting ${bots.length} AI player(s) on ${BASE_URL} [difficulty: ${DIFFICULTY}]\n`);
for (const bot of bots) {
  runBot(bot);
  await sleep(randInt(200, 800));
}

await new Promise(() => {});
