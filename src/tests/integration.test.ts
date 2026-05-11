import { describe, it, expect, beforeEach } from "bun:test";
import { Hono } from "hono";
import { createInMemoryDb } from "../db/client";
import { franchiseeRoutes } from "../routes/franchisee";
import { orderRoutes, completeCutting } from "../routes/orders";
import { adminRoutes } from "../routes/admin";

type AppEnv = {
  Variables: {
    franchisee: { id: string; status: string } | null;
  };
};

function buildApp(db: ReturnType<typeof createInMemoryDb>) {
  const app = new Hono<AppEnv>();

  app.use("*", async (c, next) => {
    const authHeader = c.req.header("Authorization") ?? "";
    const token = authHeader.replace("Bearer ", "").trim();
    if (token) {
      const row = db.query("SELECT id, status FROM franchisees WHERE token = ?").get(token) as {
        id: string;
        status: string;
      } | null;
      c.set("franchisee", row);
    } else {
      c.set("franchisee", null);
    }
    await next();
  });

  app.route("/", franchiseeRoutes(db));
  app.route("/", orderRoutes(db));
  app.route("/", adminRoutes(db));
  return app;
}

function insertOrder(
  db: ReturnType<typeof createInMemoryDb>,
  orderId: string,
  category: "normal" | "premium",
  opts: {
    supportW?: number;
    supportH?: number;
    deadline?: number;
    errorPenalty?: number;
    delayPenalty?: number;
    pieceW?: number;
    pieceH?: number;
    qty?: number;
    gainPerPiece?: number;
  } = {},
): string {
  const {
    supportW = 200,
    supportH = 200,
    deadline = Date.now() + 300000,
    errorPenalty = 5,
    delayPenalty = 5,
    pieceW = 50,
    pieceH = 50,
    qty = 2,
    gainPerPiece = 10,
  } = opts;

  db.run(
    `INSERT INTO orders (id, category, support_w, support_h, unit, deadline, error_penalty, delay_penalty, created_at)
     VALUES (?, ?, ?, ?, 'mm', ?, ?, ?, ?)`,
    [
      orderId,
      category,
      supportW,
      supportH,
      deadline,
      Math.round(errorPenalty * 100),
      Math.round(delayPenalty * 100),
      Date.now(),
    ],
  );

  const pieceId = crypto.randomUUID();
  db.run(
    `INSERT INTO order_pieces (id, order_id, piece_w, piece_h, qty, gain_per_piece, sort_index)
     VALUES (?, ?, ?, ?, ?, ?, 0)`,
    [pieceId, orderId, pieceW, pieceH, qty, Math.round(gainPerPiece * 100)],
  );

  return pieceId;
}

/** Claim an order and place it into 'cutting' status with the given placements. */
async function claimAndSubmitPlan(
  app: ReturnType<typeof buildApp>,
  token: string,
  orderId: string,
  placements: Array<{ pieceId: string; x: number; y: number; flipped?: boolean }>,
) {
  await app.request(`/orders/${orderId}/claim`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({}),
  });
  return app.request(`/orders/${orderId}/cutting-plan`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ placements }),
  });
}

// ─── Franchisee registration ──────────────────────────────────────────────────

describe("Franchisee registration", () => {
  let db: ReturnType<typeof createInMemoryDb>;
  let app: ReturnType<typeof buildApp>;

  beforeEach(() => {
    db = createInMemoryDb();
    app = buildApp(db);
  });

  it("registers a new franchisee and returns a token", async () => {
    const res = await app.request("/franchisees", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: "player1", name: "Alice" }),
    });
    expect(res.status).toBe(201);
    const body = (await res.json()) as {
      token: string;
      franchisee: { id: string; status: string };
    };
    expect(body.token).toBeString();
    expect(body.franchisee.id).toBe("player1");
    expect(body.franchisee.status).toBe("normal");
  });

  it("returns 409 if franchisee ID is already taken", async () => {
    await app.request("/franchisees", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: "player1", name: "Alice" }),
    });
    const res = await app.request("/franchisees", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: "player1", name: "Bob" }),
    });
    expect(res.status).toBe(409);
  });
});

// ─── Order listing and visibility ────────────────────────────────────────────

describe("Order listing and visibility", () => {
  let db: ReturnType<typeof createInMemoryDb>;
  let app: ReturnType<typeof buildApp>;
  let normalToken: string;
  let premiumToken: string;

  beforeEach(async () => {
    db = createInMemoryDb();
    app = buildApp(db);

    const r1 = await app.request("/franchisees", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: "normal1", name: "Normal" }),
    });
    normalToken = ((await r1.json()) as { token: string }).token;

    const r2 = await app.request("/franchisees", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: "premium1", name: "Premium" }),
    });
    premiumToken = ((await r2.json()) as { token: string }).token;
    db.run("UPDATE franchisees SET status = 'premium' WHERE id = 'premium1'");
  });

  it("normal franchisee only sees normal orders", async () => {
    insertOrder(db, "o1", "normal");
    insertOrder(db, "o2", "premium");

    const res = await app.request("/orders", {
      headers: { Authorization: `Bearer ${normalToken}` },
    });
    const orders = (await res.json()) as Array<{ id: string }>;
    expect(orders.map((o) => o.id)).toEqual(["o1"]);
  });

  it("premium franchisee sees all orders", async () => {
    insertOrder(db, "o1", "normal");
    insertOrder(db, "o2", "premium");

    const res = await app.request("/orders", {
      headers: { Authorization: `Bearer ${premiumToken}` },
    });
    const orders = (await res.json()) as Array<{ id: string }>;
    expect(orders.map((o) => o.id)).toContain("o1");
    expect(orders.map((o) => o.id)).toContain("o2");
  });
});

// ─── Claim flow ───────────────────────────────────────────────────────────────

describe("Claim flow", () => {
  let db: ReturnType<typeof createInMemoryDb>;
  let app: ReturnType<typeof buildApp>;
  let token: string;

  beforeEach(async () => {
    db = createInMemoryDb();
    app = buildApp(db);

    const r = await app.request("/franchisees", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: "p1", name: "Player 1" }),
    });
    token = ((await r.json()) as { token: string }).token;

    insertOrder(db, "o1", "normal");
  });

  it("claims an order successfully", async () => {
    const res = await app.request("/orders/o1/claim", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { order: { status: string } };
    expect(body.order.status).toBe("claimed");

    const franchisee = db
      .query("SELECT current_order_id FROM franchisees WHERE id = 'p1'")
      .get() as { current_order_id: string };
    expect(franchisee.current_order_id).toBe("o1");
  });

  it("rejects a second claim when already active", async () => {
    await app.request("/orders/o1/claim", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });

    insertOrder(db, "o2", "normal");

    const res = await app.request("/orders/o2/claim", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    expect(res.status).toBe(400);
  });

  it("rejects premium order for non-premium franchisee", async () => {
    insertOrder(db, "op1", "premium");

    const res = await app.request("/orders/op1/claim", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    expect(res.status).toBe(403);
  });
});

// ─── Cutting plan — valid submissions ─────────────────────────────────────────

describe("Cutting plan — valid submissions", () => {
  let db: ReturnType<typeof createInMemoryDb>;
  let app: ReturnType<typeof buildApp>;
  let token: string;
  let pieceId: string;

  beforeEach(async () => {
    db = createInMemoryDb();
    app = buildApp(db);

    const r = await app.request("/franchisees", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: "p1", name: "Player 1" }),
    });
    token = ((await r.json()) as { token: string }).token;
    pieceId = insertOrder(db, "o1", "normal"); // 2 copies of 50×50 on 200×200
  });

  it("accepts non-overlapping placements side by side", async () => {
    const res = await claimAndSubmitPlan(app, token, "o1", [
      { pieceId, x: 0, y: 0 },
      { pieceId, x: 50, y: 0 }, // touching edge, not overlapping
    ]);
    expect(res.status).toBe(200);
    const order = db.query("SELECT status FROM orders WHERE id = 'o1'").get() as { status: string };
    expect(order.status).toBe("cutting");
  });

  it("accepts placements stacked vertically", async () => {
    const res = await claimAndSubmitPlan(app, token, "o1", [
      { pieceId, x: 0, y: 0 },
      { pieceId, x: 0, y: 50 }, // touching edge, not overlapping
    ]);
    expect(res.status).toBe(200);
  });

  it("accepts placements far apart", async () => {
    const res = await claimAndSubmitPlan(app, token, "o1", [
      { pieceId, x: 0, y: 0 },
      { pieceId, x: 100, y: 100 },
    ]);
    expect(res.status).toBe(200);
  });
});

// ─── Cutting plan — out-of-bounds rejection ──────────────────────────────────

describe("Cutting plan — out-of-bounds rejection", () => {
  let db: ReturnType<typeof createInMemoryDb>;
  let app: ReturnType<typeof buildApp>;
  let token: string;
  let pieceId: string;

  beforeEach(async () => {
    db = createInMemoryDb();
    app = buildApp(db);

    const r = await app.request("/franchisees", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: "p1", name: "Player 1" }),
    });
    token = ((await r.json()) as { token: string }).token;
    pieceId = insertOrder(db, "o1", "normal"); // 2 copies of 50×50 on 200×200
  });

  it("rejects negative x", async () => {
    const res = await claimAndSubmitPlan(app, token, "o1", [
      { pieceId, x: -1, y: 0 },
      { pieceId, x: 60, y: 0 },
    ]);
    expect(res.status).toBe(400);
    const body = (await res.json()) as { error: string };
    expect(body.error).toInclude("boundaries");
  });

  it("rejects negative y", async () => {
    const res = await claimAndSubmitPlan(app, token, "o1", [
      { pieceId, x: 0, y: -1 },
      { pieceId, x: 60, y: 0 },
    ]);
    expect(res.status).toBe(400);
  });

  it("rejects overflow on the right edge (x + pieceW > supportW)", async () => {
    // support=200, pieceW=50 → x=151 makes 151+50=201 > 200
    const res = await claimAndSubmitPlan(app, token, "o1", [
      { pieceId, x: 0, y: 0 },
      { pieceId, x: 151, y: 0 },
    ]);
    expect(res.status).toBe(400);
  });

  it("rejects overflow on the bottom edge (y + pieceH > supportH)", async () => {
    const res = await claimAndSubmitPlan(app, token, "o1", [
      { pieceId, x: 0, y: 0 },
      { pieceId, x: 60, y: 151 },
    ]);
    expect(res.status).toBe(400);
  });

  it("accepts placement exactly touching the right and bottom edges", async () => {
    // x=150, pieceW=50 → 150+50=200 == supportW ✓
    const res = await claimAndSubmitPlan(app, token, "o1", [
      { pieceId, x: 0, y: 0 },
      { pieceId, x: 150, y: 150 },
    ]);
    expect(res.status).toBe(200);
  });
});

// ─── Cutting plan — overlap rejection ────────────────────────────────────────

describe("Cutting plan — overlap rejection", () => {
  let db: ReturnType<typeof createInMemoryDb>;
  let app: ReturnType<typeof buildApp>;
  let token: string;
  let pieceId: string;

  beforeEach(async () => {
    db = createInMemoryDb();
    app = buildApp(db);

    const r = await app.request("/franchisees", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: "p1", name: "Player 1" }),
    });
    token = ((await r.json()) as { token: string }).token;
    pieceId = insertOrder(db, "o1", "normal"); // 2 copies of 50×50 on 200×200
  });

  it("rejects two copies at the exact same position", async () => {
    const res = await claimAndSubmitPlan(app, token, "o1", [
      { pieceId, x: 0, y: 0 },
      { pieceId, x: 0, y: 0 },
    ]);
    expect(res.status).toBe(400);
    const body = (await res.json()) as { error: string };
    expect(body.error).toInclude("overlap");
  });

  it("rejects partial overlap (shifted by 1 unit)", async () => {
    const res = await claimAndSubmitPlan(app, token, "o1", [
      { pieceId, x: 0, y: 0 },
      { pieceId, x: 1, y: 1 }, // overlaps with [0,0,50,50]
    ]);
    expect(res.status).toBe(400);
  });

  it("rejects overlap between different piece types", async () => {
    // Insert a second piece type on the same order
    const pieceId2 = crypto.randomUUID();
    db.run(
      `INSERT INTO order_pieces (id, order_id, piece_w, piece_h, qty, gain_per_piece, sort_index)
       VALUES (?, 'o1', 30, 30, 1, 500, 1)`,
      [pieceId2],
    );

    await app.request("/orders/o1/claim", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });

    const res = await app.request("/orders/o1/cutting-plan", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        placements: [
          { pieceId, x: 0, y: 0 }, // 50×50 at origin
          { pieceId, x: 60, y: 0 }, // 50×50, no overlap with first
          { pieceId2, x: 10, y: 10 }, // 30×30 overlaps with first 50×50
        ],
      }),
    });
    expect(res.status).toBe(400);
  });
});

// ─── Cutting plan — schema rejection ─────────────────────────────────────────

describe("Cutting plan — schema rejection", () => {
  let db: ReturnType<typeof createInMemoryDb>;
  let app: ReturnType<typeof buildApp>;
  let token: string;
  let pieceId: string;

  beforeEach(async () => {
    db = createInMemoryDb();
    app = buildApp(db);

    const r = await app.request("/franchisees", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: "p1", name: "Player 1" }),
    });
    token = ((await r.json()) as { token: string }).token;
    pieceId = insertOrder(db, "o1", "normal"); // qty = 2

    await app.request("/orders/o1/claim", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
  });

  it("rejects unknown piece id", async () => {
    const res = await app.request("/orders/o1/cutting-plan", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        placements: [
          { pieceId, x: 0, y: 0 },
          { pieceId: crypto.randomUUID(), x: 50, y: 0 },
        ],
      }),
    });
    expect(res.status).toBe(400);
  });

  it("rejects too few placements for a piece", async () => {
    const res = await app.request("/orders/o1/cutting-plan", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        placements: [{ pieceId, x: 0, y: 0 }], // qty=2 but only 1 placement
      }),
    });
    expect(res.status).toBe(400);
  });

  it("rejects too many placements for a piece", async () => {
    const res = await app.request("/orders/o1/cutting-plan", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        placements: [
          { pieceId, x: 0, y: 0 },
          { pieceId, x: 60, y: 0 },
          { pieceId, x: 0, y: 60 }, // qty=2 but 3 placements
        ],
      }),
    });
    expect(res.status).toBe(400);
  });
});

// ─── Cutting completion — penalty application ─────────────────────────────────

describe("Cutting completion — penalty application", () => {
  let db: ReturnType<typeof createInMemoryDb>;
  let app: ReturnType<typeof buildApp>;
  let token: string;
  let franchiseeId: string;

  beforeEach(async () => {
    db = createInMemoryDb();
    app = buildApp(db);

    const r = await app.request("/franchisees", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: "p1", name: "Player 1" }),
    });
    token = ((await r.json()) as { token: string }).token;
    franchiseeId = "p1";
  });

  function earnings() {
    return (
      db.query("SELECT total_earnings FROM franchisees WHERE id = 'p1'").get() as {
        total_earnings: number;
      }
    ).total_earnings;
  }

  function forceCuttingState(
    orderId: string,
    pieceId: string,
    placements: Array<{
      pieceId: string;
      x: number;
      y: number;
      w: number;
      h: number;
      flipped?: boolean;
    }>,
  ) {
    db.run(
      "UPDATE orders SET status = 'cutting', claimed_by = 'p1', cutting_ends_at = ? WHERE id = ?",
      [Date.now() - 1, orderId],
    );
    db.run("UPDATE franchisees SET current_order_id = ? WHERE id = 'p1'", [orderId]);
    db.run(
      "INSERT INTO cutting_plans (order_id, franchisee_id, submitted_at) VALUES (?, 'p1', ?)",
      [orderId, Date.now()],
    );
    const ins = db.prepare(
      "INSERT INTO cutting_plan_placements (order_id, piece_id, copy_index, rect_x, rect_y, flipped) VALUES (?, ?, ?, ?, ?, ?)",
    );
    placements.forEach((pl, idx) =>
      ins.run(orderId, pl.pieceId, idx, pl.x, pl.y, pl.flipped ? 1 : 0),
    );
  }

  it("applies full gain for a valid cut", async () => {
    const pieceId = insertOrder(db, "o1", "normal", {
      qty: 2,
      gainPerPiece: 10,
      errorPenalty: 5,
      delayPenalty: 5,
    });
    forceCuttingState("o1", pieceId, [
      { pieceId, x: 0, y: 0, w: 50, h: 50 },
      { pieceId, x: 60, y: 0, w: 50, h: 50 },
    ]);

    completeCutting(db, "o1");

    // gain = 2 * 10 = 20, no penalties → 2000 cents
    expect(earnings()).toBe(2000);
  });

  it("applies error_penalty when a piece is out of bounds", async () => {
    // supportW=200, pieceW=50 → x=160 makes it overflow (160+50=210 > 200)
    const pieceId = insertOrder(db, "o1", "normal", {
      qty: 2,
      gainPerPiece: 10,
      errorPenalty: 5,
      delayPenalty: 5,
    });
    forceCuttingState("o1", pieceId, [
      { pieceId, x: 0, y: 0, w: 50, h: 50 },
      { pieceId, x: 160, y: 0, w: 50, h: 50 }, // overflows right edge
    ]);

    completeCutting(db, "o1");

    // gain = 2*10 - error(5) = 15 → 1500 cents
    expect(earnings()).toBe(1500);
  });

  it("applies error_penalty when placements overlap in the DB", async () => {
    // We bypass submission validation by writing directly to the DB
    const pieceId = insertOrder(db, "o1", "normal", {
      qty: 2,
      gainPerPiece: 10,
      errorPenalty: 5,
      delayPenalty: 5,
    });
    db.run(
      "UPDATE orders SET status = 'cutting', claimed_by = 'p1', cutting_ends_at = ? WHERE id = 'o1'",
      [Date.now() - 1],
    );
    db.run("UPDATE franchisees SET current_order_id = 'o1' WHERE id = 'p1'");
    db.run(
      "INSERT INTO cutting_plans (order_id, franchisee_id, submitted_at) VALUES ('o1', 'p1', ?)",
      [Date.now()],
    );
    const ins = db.prepare(
      "INSERT INTO cutting_plan_placements (order_id, piece_id, copy_index, rect_x, rect_y) VALUES (?, ?, ?, ?, ?)",
    );
    ins.run("o1", pieceId, 0, 0, 0);
    ins.run("o1", pieceId, 1, 5, 5); // overlaps with first copy

    completeCutting(db, "o1");

    // gain = 2*10 - error(5) = 15 → 1500 cents
    expect(earnings()).toBe(1500);
  });

  it("applies delay_penalty when cut ends after deadline", async () => {
    const pieceId = insertOrder(db, "o1", "normal", {
      qty: 1,
      gainPerPiece: 10,
      errorPenalty: 5,
      delayPenalty: 8,
      deadline: Date.now() - 1, // already expired
    });
    forceCuttingState("o1", pieceId, [{ pieceId, x: 0, y: 0, w: 50, h: 50 }]);

    completeCutting(db, "o1");

    // gain = 1*10 - delay(8) = 2 → 200 cents
    expect(earnings()).toBe(200);
  });

  it("applies both penalties when out of bounds AND late", async () => {
    const pieceId = insertOrder(db, "o1", "normal", {
      qty: 1,
      gainPerPiece: 20,
      errorPenalty: 5,
      delayPenalty: 8,
      deadline: Date.now() - 1,
    });
    forceCuttingState("o1", pieceId, [
      { pieceId, x: 160, y: 0, w: 50, h: 50 }, // overflows
    ]);

    completeCutting(db, "o1");

    // gain = 1*20 - error(5) - delay(8) = 7 → 700 cents
    expect(earnings()).toBe(700);
  });
});

// ─── Flipped placements ───────────────────────────────────────────────────────

describe("Flipped placements", () => {
  let db: ReturnType<typeof createInMemoryDb>;
  let app: ReturnType<typeof buildApp>;
  let token: string;

  beforeEach(async () => {
    db = createInMemoryDb();
    app = buildApp(db);
    const r = await app.request("/franchisees", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: "p1", name: "Player 1" }),
    });
    token = ((await r.json()) as { token: string }).token;
  });

  it("accepts flipped placement that fits only when rotated", async () => {
    // Support 60×200, piece 50×80. Non-flipped: 50+80=130 ≤ 200 on H but fine.
    // Let's use a tight support: 55×200, piece 80×50.
    // Non-flipped: x+80 > 55 → out of bounds. Flipped (50×80): x+50 ≤ 55 → fits.
    const pieceId = insertOrder(db, "o1", "normal", {
      supportW: 55,
      supportH: 200,
      pieceW: 80,
      pieceH: 50,
      qty: 1,
    });
    const res = await claimAndSubmitPlan(app, token, "o1", [
      { pieceId, x: 0, y: 0, flipped: true }, // effective 50×80 → fits in 55-wide support
    ]);
    expect(res.status).toBe(200);
  });

  it("rejects flipped placement that still goes out of bounds", async () => {
    // Support 40×200, piece 80×50. Flipped → 50×80. 50 > 40 → still out of bounds.
    const pieceId = insertOrder(db, "o1", "normal", {
      supportW: 40,
      supportH: 200,
      pieceW: 80,
      pieceH: 50,
      qty: 1,
    });
    const res = await claimAndSubmitPlan(app, token, "o1", [
      { pieceId, x: 0, y: 0, flipped: true },
    ]);
    expect(res.status).toBe(400);
  });

  it("rejects flipped and non-flipped copies that overlap", async () => {
    // 2 copies of 30×60. Copy 0 non-flipped: 30×60 at (0,0). Copy 1 flipped: 60×30 at (10,0) → overlaps.
    const pieceId = insertOrder(db, "o1", "normal", {
      supportW: 200,
      supportH: 200,
      pieceW: 30,
      pieceH: 60,
      qty: 2,
    });
    const res = await claimAndSubmitPlan(app, token, "o1", [
      { pieceId, x: 0, y: 0, flipped: false }, // 30×60
      { pieceId, x: 10, y: 0, flipped: true }, // 60×30 — overlaps with first
    ]);
    expect(res.status).toBe(400);
  });

  it("accepts flipped and non-flipped copies placed without overlap", async () => {
    // 2 copies of 30×60. Copy 0 non-flipped: 30×60 at (0,0). Copy 1 flipped: 60×30 at (0,70) → no overlap.
    const pieceId = insertOrder(db, "o1", "normal", {
      supportW: 200,
      supportH: 200,
      pieceW: 30,
      pieceH: 60,
      qty: 2,
    });
    const res = await claimAndSubmitPlan(app, token, "o1", [
      { pieceId, x: 0, y: 0, flipped: false }, // 30×60, occupies y 0–60
      { pieceId, x: 0, y: 70, flipped: true }, // 60×30, occupies y 70–100
    ]);
    expect(res.status).toBe(200);
  });

  it("completeCutting uses flipped dimensions for bounds check", async () => {
    // piece 80×50 on support 55×200 — flipped → 50×80, which fits
    const pieceId = insertOrder(db, "o1", "normal", {
      supportW: 55,
      supportH: 200,
      pieceW: 80,
      pieceH: 50,
      qty: 1,
      gainPerPiece: 10,
      errorPenalty: 5,
    });
    db.run(
      "UPDATE orders SET status = 'cutting', claimed_by = 'p1', cutting_ends_at = ? WHERE id = 'o1'",
      [Date.now() - 1],
    );
    db.run("UPDATE franchisees SET current_order_id = 'o1' WHERE id = 'p1'");
    db.run(
      "INSERT INTO cutting_plans (order_id, franchisee_id, submitted_at) VALUES ('o1', 'p1', ?)",
      [Date.now()],
    );
    db.prepare(
      "INSERT INTO cutting_plan_placements (order_id, piece_id, copy_index, rect_x, rect_y, flipped) VALUES (?, ?, ?, ?, ?, ?)",
    ).run("o1", pieceId, 0, 0, 0, 1); // flipped

    completeCutting(db, "o1");

    const earnings = (
      db.query("SELECT total_earnings FROM franchisees WHERE id = 'p1'").get() as {
        total_earnings: number;
      }
    ).total_earnings;
    expect(earnings).toBe(1000); // 1 * 10 = $10 → 1000 cents, no penalty
  });
});

// ─── Cancellation ─────────────────────────────────────────────────────────────

describe("Cancellation", () => {
  let db: ReturnType<typeof createInMemoryDb>;
  let app: ReturnType<typeof buildApp>;
  let token: string;

  beforeEach(async () => {
    db = createInMemoryDb();
    app = buildApp(db);

    const r = await app.request("/franchisees", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: "p1", name: "Player 1" }),
    });
    token = ((await r.json()) as { token: string }).token;

    insertOrder(db, "o1", "normal", { delayPenalty: 25 });

    await app.request("/orders/o1/claim", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
  });

  it("applies delay penalty on cancellation", async () => {
    const res = await app.request("/orders/o1/claim", {
      method: "DELETE",
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { penaltyApplied: number; totalEarnings: number };
    expect(body.penaltyApplied).toBe(25);
    expect(body.totalEarnings).toBe(-25);

    const franchisee = db
      .query("SELECT current_order_id FROM franchisees WHERE id = 'p1'")
      .get() as { current_order_id: string | null };
    expect(franchisee.current_order_id).toBeNull();
  });
});

// ─── Cutting freeze ───────────────────────────────────────────────────────────

describe("Cutting freeze", () => {
  let db: ReturnType<typeof createInMemoryDb>;
  let app: ReturnType<typeof buildApp>;
  let token: string;
  let pieceId: string;

  beforeEach(async () => {
    db = createInMemoryDb();
    app = buildApp(db);

    const r = await app.request("/franchisees", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: "p1", name: "Player 1" }),
    });
    token = ((await r.json()) as { token: string }).token;

    pieceId = insertOrder(db, "o1", "normal", { delayPenalty: 25 });

    await app.request("/orders/o1/claim", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });

    await app.request("/orders/o1/cutting-plan", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        placements: [
          { pieceId, x: 0, y: 0 },
          { pieceId, x: 60, y: 0 },
        ],
      }),
    });
  });

  it("blocks cancellation once cutting has started", async () => {
    const res = await app.request("/orders/o1/claim", {
      method: "DELETE",
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(res.status).toBe(400);
    const body = (await res.json()) as { error: string };
    expect(body.error).toInclude("Cutting has started");
  });

  it("returns the cutting plan for traceability", async () => {
    const res = await app.request("/orders/o1/cutting-plan", {
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      orderId: string;
      placements: Array<{ pieceId: string; x: number; y: number; pieceW: number; pieceH: number }>;
    };
    expect(body.orderId).toBe("o1");
    expect(body.placements).toHaveLength(2);
    expect(body.placements[0].x).toBe(0);
    expect(body.placements[0].y).toBe(0);
    expect(body.placements[0].pieceW).toBe(50);
    expect(body.placements[0].pieceH).toBe(50);
    expect(body.placements[1].x).toBe(60);
    expect(body.placements[1].y).toBe(0);
  });
});


// ─── Concurrency — claim race ─────────────────────────────────────────────────

describe("Concurrency — simultaneous claims on the same order", () => {
  let db: ReturnType<typeof createInMemoryDb>;
  let app: ReturnType<typeof buildApp>;
  let tokenA: string;
  let tokenB: string;

  beforeEach(async () => {
    db = createInMemoryDb();
    app = buildApp(db);

    const rA = await app.request("/franchisees", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: "teamA", name: "Team A" }),
    });
    tokenA = ((await rA.json()) as { token: string }).token;

    const rB = await app.request("/franchisees", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: "teamB", name: "Team B" }),
    });
    tokenB = ((await rB.json()) as { token: string }).token;

    insertOrder(db, "race-order", "normal");
  });

  it("only one player wins when both claim simultaneously", async () => {
    const [resA, resB] = await Promise.all([
      app.request("/orders/race-order/claim", {
        method: "POST",
        headers: { Authorization: `Bearer ${tokenA}`, "Content-Type": "application/json" },
        body: JSON.stringify({}),
      }),
      app.request("/orders/race-order/claim", {
        method: "POST",
        headers: { Authorization: `Bearer ${tokenB}`, "Content-Type": "application/json" },
        body: JSON.stringify({}),
      }),
    ]);

    const statuses = [resA.status, resB.status];
    expect(statuses.filter((s) => s === 200)).toHaveLength(1);
    expect(statuses.filter((s) => s !== 200)).toHaveLength(1);

    const order = db.query("SELECT status, claimed_by FROM orders WHERE id = 'race-order'").get() as {
      status: string;
      claimed_by: string;
    };
    expect(order.status).toBe("claimed");
    expect(["teamA", "teamB"]).toContain(order.claimed_by);
  });

  it("order is claimed by exactly one player — no double assignment", async () => {
    await Promise.all([
      app.request("/orders/race-order/claim", {
        method: "POST",
        headers: { Authorization: `Bearer ${tokenA}`, "Content-Type": "application/json" },
        body: JSON.stringify({}),
      }),
      app.request("/orders/race-order/claim", {
        method: "POST",
        headers: { Authorization: `Bearer ${tokenB}`, "Content-Type": "application/json" },
        body: JSON.stringify({}),
      }),
    ]);

    const teamAOrder = db
      .query("SELECT current_order_id FROM franchisees WHERE id = 'teamA'")
      .get() as { current_order_id: string | null };
    const teamBOrder = db
      .query("SELECT current_order_id FROM franchisees WHERE id = 'teamB'")
      .get() as { current_order_id: string | null };

    const holders = [teamAOrder.current_order_id, teamBOrder.current_order_id].filter(Boolean);
    expect(holders).toHaveLength(1);
  });
});

// ─── Concurrency — plan submission race ───────────────────────────────────────

describe("Concurrency — simultaneous plan submissions", () => {
  let db: ReturnType<typeof createInMemoryDb>;
  let app: ReturnType<typeof buildApp>;
  let token: string;
  let pieceId: string;

  beforeEach(async () => {
    db = createInMemoryDb();
    app = buildApp(db);

    const r = await app.request("/franchisees", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: "p1", name: "Player 1" }),
    });
    token = ((await r.json()) as { token: string }).token;
    pieceId = insertOrder(db, "o1", "normal");

    await app.request("/orders/o1/claim", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
  });

  it("only one plan submission succeeds when sent simultaneously", async () => {
    const plan = {
      placements: [
        { pieceId, x: 0, y: 0 },
        { pieceId, x: 60, y: 0 },
      ],
    };

    const [res1, res2] = await Promise.all([
      app.request("/orders/o1/cutting-plan", {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify(plan),
      }),
      app.request("/orders/o1/cutting-plan", {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify(plan),
      }),
    ]);

    const statuses = [res1.status, res2.status];
    expect(statuses.filter((s) => s === 200)).toHaveLength(1);
    expect(statuses.filter((s) => s !== 200)).toHaveLength(1);

    const plans = db
      .query("SELECT COUNT(*) as count FROM cutting_plans WHERE order_id = 'o1'")
      .get() as { count: number };
    expect(plans.count).toBe(1);
  });
});

// ─── Geometry domain ──────────────────────────────────────────────────────────

describe("Geometry domain — validateRectangle", () => {
  it("accepts a piece well inside the support", async () => {
    const { validateRectangle } = await import("../domain/geometry");
    expect(validateRectangle(0, 0, 50, 50, 200, 200)).toBe(true);
    expect(validateRectangle(10, 10, 50, 50, 200, 200)).toBe(true);
  });

  it("accepts a piece that exactly fills the support", async () => {
    const { validateRectangle } = await import("../domain/geometry");
    expect(validateRectangle(0, 0, 200, 200, 200, 200)).toBe(true);
  });

  it("accepts a piece touching the right and bottom edges", async () => {
    const { validateRectangle } = await import("../domain/geometry");
    expect(validateRectangle(150, 150, 50, 50, 200, 200)).toBe(true); // 150+50==200 ✓
  });

  it("rejects when piece overflows right edge by 1", async () => {
    const { validateRectangle } = await import("../domain/geometry");
    expect(validateRectangle(151, 0, 50, 50, 200, 200)).toBe(false); // 151+50=201
  });

  it("rejects when piece overflows bottom edge by 1", async () => {
    const { validateRectangle } = await import("../domain/geometry");
    expect(validateRectangle(0, 151, 50, 50, 200, 200)).toBe(false);
  });

  it("rejects negative x", async () => {
    const { validateRectangle } = await import("../domain/geometry");
    expect(validateRectangle(-1, 0, 50, 50, 200, 200)).toBe(false);
  });

  it("rejects negative y", async () => {
    const { validateRectangle } = await import("../domain/geometry");
    expect(validateRectangle(0, -1, 50, 50, 200, 200)).toBe(false);
  });
});

describe("Geometry domain — rectanglesOverlap", () => {
  it("detects partial overlap (shifted diagonally)", async () => {
    const { rectanglesOverlap } = await import("../domain/geometry");
    expect(rectanglesOverlap(0, 0, 50, 50, 25, 25, 50, 50)).toBe(true);
  });

  it("detects full containment (small inside large)", async () => {
    const { rectanglesOverlap } = await import("../domain/geometry");
    expect(rectanglesOverlap(0, 0, 100, 100, 10, 10, 20, 20)).toBe(true);
  });

  it("detects full containment (large around small)", async () => {
    const { rectanglesOverlap } = await import("../domain/geometry");
    expect(rectanglesOverlap(10, 10, 20, 20, 0, 0, 100, 100)).toBe(true);
  });

  it("detects identical rectangles as overlapping", async () => {
    const { rectanglesOverlap } = await import("../domain/geometry");
    expect(rectanglesOverlap(10, 10, 50, 50, 10, 10, 50, 50)).toBe(true);
  });

  it("does NOT flag touching right edges as overlapping", async () => {
    const { rectanglesOverlap } = await import("../domain/geometry");
    // A ends at x=50, B starts at x=50
    expect(rectanglesOverlap(0, 0, 50, 50, 50, 0, 50, 50)).toBe(false);
  });

  it("does NOT flag touching bottom edges as overlapping", async () => {
    const { rectanglesOverlap } = await import("../domain/geometry");
    expect(rectanglesOverlap(0, 0, 50, 50, 0, 50, 50, 50)).toBe(false);
  });

  it("does NOT flag completely separate rectangles", async () => {
    const { rectanglesOverlap } = await import("../domain/geometry");
    expect(rectanglesOverlap(0, 0, 50, 50, 100, 100, 50, 50)).toBe(false);
  });

  it("does NOT flag one-unit gap between rectangles", async () => {
    const { rectanglesOverlap } = await import("../domain/geometry");
    expect(rectanglesOverlap(0, 0, 50, 50, 51, 0, 50, 50)).toBe(false);
  });

  it("detects overlap shifted by just 1 unit (partial)", async () => {
    const { rectanglesOverlap } = await import("../domain/geometry");
    expect(rectanglesOverlap(0, 0, 50, 50, 49, 0, 50, 50)).toBe(true);
  });
});

// ─── Scoring domain ───────────────────────────────────────────────────────────

describe("Scoring domain", () => {
  it("calculates cutting time correctly", async () => {
    const { calculateCuttingTime } = await import("../domain/scoring");
    // qty=2, 50×50, perimeter=200, laserSpeed=10 → 200*2/10 = 40s
    expect(calculateCuttingTime([{ pieceW: 50, pieceH: 50, qty: 2, gainPerPiece: 0 }], 10)).toBe(
      40,
    );
  });

  it("subtracts error penalty for invalid rectangle", async () => {
    const { calculateGain } = await import("../domain/scoring");
    // gross = 2*10 = 20, error = 5 → 15
    expect(
      calculateGain([{ pieceW: 50, pieceH: 50, qty: 2, gainPerPiece: 10 }], 5, 5, true, false),
    ).toBe(15);
  });

  it("subtracts delay penalty when late", async () => {
    const { calculateGain } = await import("../domain/scoring");
    // gross = 2*10 = 20, delay = 5 → 15
    expect(
      calculateGain([{ pieceW: 50, pieceH: 50, qty: 2, gainPerPiece: 10 }], 5, 5, false, true),
    ).toBe(15);
  });

  it("subtracts both penalties when invalid and late", async () => {
    const { calculateGain } = await import("../domain/scoring");
    // gross = 2*10 = 20, error=5, delay=5 → 10
    expect(
      calculateGain([{ pieceW: 50, pieceH: 50, qty: 2, gainPerPiece: 10 }], 5, 5, true, true),
    ).toBe(10);
  });
});

// ─── Status recalculation ─────────────────────────────────────────────────────

describe("Status recalculation", () => {
  it("assigns premium to top tier and low-cost to bottom", async () => {
    const { recalculateStatuses } = await import("../domain/status");
    const franchisees = [
      { id: "a", totalEarnings: 100, status: "normal" as const },
      { id: "b", totalEarnings: 50, status: "normal" as const },
      { id: "c", totalEarnings: 10, status: "normal" as const },
      { id: "d", totalEarnings: 5, status: "normal" as const },
      { id: "e", totalEarnings: 0, status: "normal" as const },
    ];
    const { statuses } = recalculateStatuses(franchisees, 20, 20);
    expect(statuses.get("a")).toBe("premium");
    expect(statuses.get("e")).toBe("low-cost");
    expect(statuses.get("c")).toBe("normal");
  });

  it("assigns normal when only one franchisee", async () => {
    const { recalculateStatuses } = await import("../domain/status");
    const { statuses } = recalculateStatuses(
      [{ id: "a", totalEarnings: 100, status: "normal" as const }],
      20,
      20,
    );
    expect(statuses.get("a")).toBe("normal");
  });
});
