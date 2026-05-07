/**
 * Seed script — populates a running server with franchisees and orders to
 * simulate a mid-game state. Useful for local development and demos.
 *
 * Usage:
 *   bun run scripts/seed.ts                      # targets http://localhost:3000
 *   bun run scripts/seed.ts http://myserver:3000  # custom URL
 *   ADMIN_TOKEN=secret bun run scripts/seed.ts
 */

const BASE_URL = process.argv[2] ?? "http://localhost:3000";
const ADMIN_TOKEN = process.env.ADMIN_TOKEN ?? "admin-secret";

// ── helpers ──────────────────────────────────────────────────────────────────

async function api(
  method: string,
  path: string,
  body?: unknown,
  token?: string,
): Promise<Response> {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (token) headers["Authorization"] = `Bearer ${token}`;
  const res = await fetch(`${BASE_URL}${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`${method} ${path} → ${res.status}: ${text}`);
  }
  return res;
}

function deadline(minutesFromNow: number): string {
  return new Date(Date.now() + minutesFromNow * 60_000).toISOString();
}

function maxResponse(secondsFromNow: number): string {
  return new Date(Date.now() + secondsFromNow * 1000).toISOString();
}

// ── franchisees ───────────────────────────────────────────────────────────────

const PLAYERS = [
  { id: "alpha",   name: "Alpha Cutters" },
  { id: "bravo",   name: "Bravo Workshop" },
  { id: "charlie", name: "Charlie Fab" },
  { id: "delta",   name: "Delta Precision" },
  { id: "echo",    name: "Echo Laser" },
];

console.log(`\n🌱 Seeding ${BASE_URL}\n`);
console.log("── Registering franchisees ──────────────────────────────");

const tokens: Record<string, string> = {};
for (const p of PLAYERS) {
  try {
    const res = await api("POST", "/franchisees", p);
    const body = (await res.json()) as { token: string };
    tokens[p.id] = body.token;
    console.log(`  ✓ ${p.name} (${p.id})`);
  } catch (e: unknown) {
    if (e instanceof Error && e.message.includes("409")) {
      // Already registered — fetch token by querying the server isn't possible,
      // but we can skip gracefully.
      console.log(`  ~ ${p.name} already exists, skipping`);
    } else {
      throw e;
    }
  }
}

// ── orders ────────────────────────────────────────────────────────────────────

console.log("\n── Injecting orders ─────────────────────────────────────");

const ORDERS = [
  {
    label: "Easy warm-up",
    body: {
      category: "normal",
      supportW: 300, supportH: 200, unit: "mm",
      pieces: [{ pieceW: 60, pieceH: 40, qty: 3, gainPerPiece: 20 }],
      deadline: deadline(10),
      errorPenalty: 10, delayPenalty: 10,
    },
  },
  {
    label: "Two-piece normal",
    body: {
      category: "normal",
      supportW: 400, supportH: 300, unit: "mm",
      pieces: [
        { pieceW: 80, pieceH: 60, qty: 2, gainPerPiece: 30 },
        { pieceW: 40, pieceH: 40, qty: 4, gainPerPiece: 15 },
      ],
      deadline: deadline(8),
      errorPenalty: 20, delayPenalty: 15,
    },
  },
  {
    label: "Tight deadline",
    body: {
      category: "normal",
      supportW: 250, supportH: 250, unit: "mm",
      pieces: [{ pieceW: 70, pieceH: 70, qty: 4, gainPerPiece: 25 }],
      deadline: deadline(3),
      errorPenalty: 30, delayPenalty: 40,
    },
  },
  {
    label: "Premium — high value",
    body: {
      category: "premium",
      supportW: 500, supportH: 400, unit: "mm",
      pieces: [
        { pieceW: 100, pieceH: 80, qty: 5, gainPerPiece: 60 },
        { pieceW: 50, pieceH: 50, qty: 3, gainPerPiece: 30 },
      ],
      deadline: deadline(12),
      errorPenalty: 50, delayPenalty: 40,
    },
  },
  {
    label: "Trap — piece too large",
    body: {
      category: "normal",
      supportW: 100, supportH: 100, unit: "mm",
      pieces: [{ pieceW: 150, pieceH: 80, qty: 1, gainPerPiece: 50 }],
      deadline: deadline(5),
      errorPenalty: 80, delayPenalty: 20,
    },
  },
  {
    label: "Three piece complex",
    body: {
      category: "normal",
      supportW: 600, supportH: 400, unit: "mm",
      pieces: [
        { pieceW: 120, pieceH: 80, qty: 2, gainPerPiece: 40 },
        { pieceW: 60,  pieceH: 60, qty: 3, gainPerPiece: 20 },
        { pieceW: 30,  pieceH: 30, qty: 6, gainPerPiece: 8  },
      ],
      deadline: deadline(15),
      errorPenalty: 35, delayPenalty: 25,
    },
  },
];

const orderIds: string[] = [];
for (const o of ORDERS) {
  const res = await api("POST", "/admin/orders", [o.body], ADMIN_TOKEN);
  const created = (await res.json()) as Array<{ id: string }>;
  orderIds.push(created[0].id);
  console.log(`  ✓ ${o.label} → ${created[0].id.slice(0, 8)}…`);
}

// ── simulate some claims and a completed order ────────────────────────────────

console.log("\n── Simulating game actions ───────────────────────────────");

// alpha claims the easy order
if (tokens["alpha"] && orderIds[0]) {
  const claimRes = await api(
    "POST",
    `/orders/${orderIds[0]}/claim`,
    { maxResponseTimestamp: maxResponse(120) },
    tokens["alpha"],
  );
  const claimBody = (await claimRes.json()) as { order: { pieces: Array<{ id: string }> } };
  console.log("  ✓ alpha claimed the easy warm-up");

  // alpha submits a (valid) cutting plan
  const pieceId = claimBody.order.pieces[0].id;
  await api(
    "POST",
    `/orders/${orderIds[0]}/cutting-plan`,
    { placements: [{ pieceId, x: 10, y: 10 }] },
    tokens["alpha"],
  );
  console.log("  ✓ alpha submitted cutting plan — laser running");
}

// bravo claims the two-piece order
if (tokens["bravo"] && orderIds[1]) {
  await api(
    "POST",
    `/orders/${orderIds[1]}/claim`,
    { maxResponseTimestamp: maxResponse(120) },
    tokens["bravo"],
  );
  console.log("  ✓ bravo claimed the two-piece order (plan pending)");
}

// charlie claims and immediately cancels (pays penalty)
if (tokens["charlie"] && orderIds[2]) {
  await api(
    "POST",
    `/orders/${orderIds[2]}/claim`,
    { maxResponseTimestamp: maxResponse(120) },
    tokens["charlie"],
  );
  await api("DELETE", `/orders/${orderIds[2]}/claim`, undefined, tokens["charlie"]);
  console.log("  ✓ charlie claimed then cancelled tight-deadline (penalty applied)");
}

console.log(`
── Done ─────────────────────────────────────────────────────
  ${PLAYERS.length} franchisees registered
  ${ORDERS.length} orders injected
  3 game actions simulated

  Dashboard → ${BASE_URL}/dashboard
  Player    → ${BASE_URL}/player
  Admin     → ${BASE_URL}/admin
`);
