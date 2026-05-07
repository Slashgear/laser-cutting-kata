import { describe, it, expect, beforeEach } from "bun:test";
import { Hono } from "hono";
import { swaggerUI } from "@hono/swagger-ui";
import { createInMemoryDb } from "../db/client";
import { franchiseeRoutes } from "../routes/franchisee";
import { orderRoutes } from "../routes/orders";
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
    db.run(
      `INSERT INTO orders (id, category, support_w, support_h, unit, piece_w, piece_h,
        qty_requested, deadline, gain_per_piece, error_penalty, delay_penalty, created_at)
       VALUES ('o1', 'normal', 200, 200, 'mm', 50, 50, 1, ?, 10, 5, 5, ?)`,
      [Date.now() + 60000, Date.now()],
    );
    db.run(
      `INSERT INTO orders (id, category, support_w, support_h, unit, piece_w, piece_h,
        qty_requested, deadline, gain_per_piece, error_penalty, delay_penalty, created_at)
       VALUES ('o2', 'premium', 200, 200, 'mm', 50, 50, 1, ?, 20, 10, 10, ?)`,
      [Date.now() + 60000, Date.now()],
    );

    const res = await app.request("/orders", {
      headers: { Authorization: `Bearer ${normalToken}` },
    });
    const orders = (await res.json()) as Array<{ id: string }>;
    expect(orders.map((o) => o.id)).toEqual(["o1"]);
  });

  it("premium franchisee sees all orders", async () => {
    db.run(
      `INSERT INTO orders (id, category, support_w, support_h, unit, piece_w, piece_h,
        qty_requested, deadline, gain_per_piece, error_penalty, delay_penalty, created_at)
       VALUES ('o1', 'normal', 200, 200, 'mm', 50, 50, 1, ?, 10, 5, 5, ?)`,
      [Date.now() + 60000, Date.now()],
    );
    db.run(
      `INSERT INTO orders (id, category, support_w, support_h, unit, piece_w, piece_h,
        qty_requested, deadline, gain_per_piece, error_penalty, delay_penalty, created_at)
       VALUES ('o2', 'premium', 200, 200, 'mm', 50, 50, 1, ?, 20, 10, 10, ?)`,
      [Date.now() + 60000, Date.now()],
    );

    const res = await app.request("/orders", {
      headers: { Authorization: `Bearer ${premiumToken}` },
    });
    const orders = (await res.json()) as Array<{ id: string }>;
    expect(orders.map((o) => o.id)).toContain("o1");
    expect(orders.map((o) => o.id)).toContain("o2");
  });
});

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

    db.run(
      `INSERT INTO orders (id, category, support_w, support_h, unit, piece_w, piece_h,
        qty_requested, deadline, gain_per_piece, error_penalty, delay_penalty, created_at)
       VALUES ('o1', 'normal', 200, 200, 'mm', 50, 50, 5, ?, 10, 5, 5, ?)`,
      [Date.now() + 300000, Date.now()],
    );
  });

  it("claims an order successfully", async () => {
    const res = await app.request("/orders/o1/claim", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        quantity: 3,
        maxResponseTimestamp: new Date(Date.now() + 30000).toISOString(),
      }),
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
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        quantity: 3,
        maxResponseTimestamp: new Date(Date.now() + 30000).toISOString(),
      }),
    });

    db.run(
      `INSERT INTO orders (id, category, support_w, support_h, unit, piece_w, piece_h,
        qty_requested, deadline, gain_per_piece, error_penalty, delay_penalty, created_at)
       VALUES ('o2', 'normal', 200, 200, 'mm', 50, 50, 2, ?, 10, 5, 5, ?)`,
      [Date.now() + 300000, Date.now()],
    );

    const res = await app.request("/orders/o2/claim", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        quantity: 1,
        maxResponseTimestamp: new Date(Date.now() + 30000).toISOString(),
      }),
    });
    expect(res.status).toBe(400);
  });

  it("rejects premium order for non-premium franchisee", async () => {
    db.run(
      `INSERT INTO orders (id, category, support_w, support_h, unit, piece_w, piece_h,
        qty_requested, deadline, gain_per_piece, error_penalty, delay_penalty, created_at)
       VALUES ('op1', 'premium', 200, 200, 'mm', 50, 50, 2, ?, 20, 10, 10, ?)`,
      [Date.now() + 300000, Date.now()],
    );

    const res = await app.request("/orders/op1/claim", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        quantity: 1,
        maxResponseTimestamp: new Date(Date.now() + 30000).toISOString(),
      }),
    });
    expect(res.status).toBe(403);
  });
});

describe("Cutting plan and validation", () => {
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

    db.run(
      `INSERT INTO orders (id, category, support_w, support_h, unit, piece_w, piece_h,
        qty_requested, deadline, gain_per_piece, error_penalty, delay_penalty, created_at)
       VALUES ('o1', 'normal', 200, 200, 'mm', 50, 50, 2, ?, 10, 5, 5, ?)`,
      [Date.now() + 300000, Date.now()],
    );

    await app.request("/orders/o1/claim", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        quantity: 2,
        maxResponseTimestamp: new Date(Date.now() + 30000).toISOString(),
      }),
    });
  });

  it("accepts a valid cutting plan and starts the cut", async () => {
    const res = await app.request("/orders/o1/cutting-plan", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ x: 10, y: 10 }),
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { cuttingEndsAt: string };
    expect(body.cuttingEndsAt).toBeString();

    const order = db.query("SELECT status FROM orders WHERE id = 'o1'").get() as { status: string };
    expect(order.status).toBe("cutting");
  });
});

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

    db.run(
      `INSERT INTO orders (id, category, support_w, support_h, unit, piece_w, piece_h,
        qty_requested, deadline, gain_per_piece, error_penalty, delay_penalty, created_at)
       VALUES ('o1', 'normal', 200, 200, 'mm', 50, 50, 2, ?, 10, 5, 25, ?)`,
      [Date.now() + 300000, Date.now()],
    );

    await app.request("/orders/o1/claim", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        quantity: 2,
        maxResponseTimestamp: new Date(Date.now() + 30000).toISOString(),
      }),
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

describe("Cutting freeze", () => {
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

    db.run(
      `INSERT INTO orders (id, category, support_w, support_h, unit, piece_w, piece_h,
        qty_requested, deadline, gain_per_piece, error_penalty, delay_penalty, created_at)
       VALUES ('o1', 'normal', 200, 200, 'mm', 50, 50, 2, ?, 10, 5, 25, ?)`,
      [Date.now() + 300000, Date.now()],
    );

    await app.request("/orders/o1/claim", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        quantity: 2,
        maxResponseTimestamp: new Date(Date.now() + 30000).toISOString(),
      }),
    });

    // Submit cutting plan → status becomes 'cutting'
    await app.request("/orders/o1/cutting-plan", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ x: 10, y: 10 }),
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
      rectangle: { x: number; y: number; w: number; h: number };
    };
    expect(body.orderId).toBe("o1");
    expect(body.rectangle.x).toBe(10);
    expect(body.rectangle.y).toBe(10);
    expect(body.rectangle.w).toBe(50);
    expect(body.rectangle.h).toBe(50);
  });
});

describe("Geometry domain", () => {
  it("validates rectangle within support", async () => {
    const { validateRectangle } = await import("../domain/geometry");
    expect(validateRectangle(0, 0, 50, 50, 200, 200)).toBe(true);
    expect(validateRectangle(160, 0, 50, 50, 200, 200)).toBe(false);
    expect(validateRectangle(-1, 0, 50, 50, 200, 200)).toBe(false);
  });
});

describe("Scoring domain", () => {
  it("calculates cutting time correctly", async () => {
    const { calculateCuttingTime } = await import("../domain/scoring");
    // 1 piece type: qty=2, 50×50, perimeter=200, laserSpeed=10 → 200*2/10 = 40s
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
});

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
