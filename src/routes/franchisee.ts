import { Hono } from "hono";
import { zValidator } from "@hono/zod-validator";
import { z } from "zod";
import { zodHook } from "../lib/zod-hook";
import type { Database } from "bun:sqlite";
import type { AppEnv } from "../index";
import { UPGRADES, nextUpgrade, upgradeMultiplier } from "../domain/upgrades";

const registerSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
});

export function franchiseeRoutes(db: Database) {
  const app = new Hono<AppEnv>();

  app.post("/franchisees", zValidator("json", registerSchema, zodHook), (c) => {
    const { id, name } = c.req.valid("json");

    const existing = db.query("SELECT id FROM franchisees WHERE id = ?").get(id);
    if (existing) {
      return c.json({ error: "Franchisee ID already taken" }, 409);
    }

    const token = crypto.randomUUID();
    db.run("INSERT INTO franchisees (id, name, token) VALUES (?, ?, ?)", [id, name, token]);

    return c.json(
      {
        token,
        franchisee: {
          id,
          name,
          status: "normal",
          totalEarnings: 0,
          currentOrderId: null,
        },
      },
      201,
    );
  });

  app.get("/me/history", (c) => {
    const franchisee = c.get("franchisee");
    if (!franchisee) return c.json({ error: "Unauthorized" }, 401);

    const rows = db
      .query(
        `SELECT
          o.id            AS order_id,
          o.support_w, o.support_h, o.unit,
          o.error_penalty, o.delay_penalty,
          o.status, o.deadline, o.cutting_ends_at,
          SUM(t.amount)   AS net,
          MAX(CASE WHEN t.type = 'error_penalty' THEN 1 ELSE 0 END) AS had_error,
          MAX(CASE WHEN t.type = 'delay_penalty' THEN 1 ELSE 0 END) AS had_cancel_penalty,
          MAX(t.created_at) AS completed_at
         FROM orders o
         JOIN transactions t ON t.order_id = o.id AND t.franchisee_id = ?
         WHERE o.claimed_by = ?
         GROUP BY o.id
         ORDER BY completed_at DESC
         LIMIT 100`,
      )
      .all(franchisee.id, franchisee.id) as Array<{
      order_id: string;
      support_w: number;
      support_h: number;
      unit: string;
      error_penalty: number;
      delay_penalty: number;
      status: string;
      deadline: number;
      cutting_ends_at: number | null;
      net: number;
      had_error: number;
      had_cancel_penalty: number;
      completed_at: number;
    }>;

    // Fetch pieces for all returned orders in one query
    const orderIds = rows.map((r) => r.order_id);
    const piecesAll =
      orderIds.length > 0
        ? (db
            .query(
              `SELECT order_id, piece_w, piece_h, qty, gain_per_piece FROM order_pieces
               WHERE order_id IN (${orderIds.map(() => "?").join(",")}) ORDER BY sort_index`,
            )
            .all(...orderIds) as Array<{
            order_id: string;
            piece_w: number;
            piece_h: number;
            qty: number;
            gain_per_piece: number;
          }>)
        : [];

    const piecesByOrder = new Map<string, typeof piecesAll>();
    for (const p of piecesAll) {
      if (!piecesByOrder.has(p.order_id)) piecesByOrder.set(p.order_id, []);
      piecesByOrder.get(p.order_id)!.push(p);
    }

    return c.json(
      rows.map((r) => ({
        orderId: r.order_id,
        supportW: r.support_w,
        supportH: r.support_h,
        unit: r.unit,
        pieces: (piecesByOrder.get(r.order_id) ?? []).map((p) => ({
          pieceW: p.piece_w,
          pieceH: p.piece_h,
          qty: p.qty,
          gainPerPiece: p.gain_per_piece / 100,
        })),
        net: r.net / 100,
        hadError: r.had_error === 1,
        wasLate:
          r.had_cancel_penalty === 0 &&
          r.cutting_ends_at !== null &&
          r.cutting_ends_at > r.deadline,
        wasCancelled: r.status === "cancelled",
        completedAt: new Date(r.completed_at).toISOString(),
      })),
    );
  });

  app.get("/me", (c) => {
    const franchisee = c.get("franchisee");
    if (!franchisee) return c.json({ error: "Unauthorized" }, 401);

    const row = db
      .query(
        "SELECT id, name, status, total_earnings, current_order_id, laser_upgrade FROM franchisees WHERE id = ?",
      )
      .get(franchisee.id) as {
      id: string;
      name: string;
      status: string;
      total_earnings: number;
      current_order_id: string | null;
      laser_upgrade: number;
    } | null;

    if (!row) return c.json({ error: "Not found" }, 404);

    const { laser_speed } = db.query("SELECT laser_speed FROM admin_config WHERE id = 1").get() as {
      laser_speed: number;
    };
    const multiplier = upgradeMultiplier(row.laser_upgrade);

    return c.json({
      id: row.id,
      name: row.name,
      status: row.status,
      totalEarnings: row.total_earnings / 100,
      currentOrderId: row.current_order_id,
      laserUpgrade: row.laser_upgrade,
      laserMultiplier: multiplier,
      laserSpeed: laser_speed,
      effectiveLaserSpeed: laser_speed * multiplier,
    });
  });

  app.post("/me/upgrade", (c) => {
    const franchisee = c.get("franchisee");
    if (!franchisee) return c.json({ error: "Unauthorized" }, 401);

    const row = db
      .query("SELECT total_earnings, laser_upgrade FROM franchisees WHERE id = ?")
      .get(franchisee.id) as { total_earnings: number; laser_upgrade: number } | null;

    if (!row) return c.json({ error: "Not found" }, 404);

    const next = nextUpgrade(row.laser_upgrade);
    if (!next) return c.json({ error: "Already at maximum upgrade level" }, 400);

    const earningsDollars = row.total_earnings / 100;
    if (earningsDollars < next.price) {
      return c.json(
        {
          error: `Insufficient funds — need $${next.price}, you have $${earningsDollars.toFixed(2)}`,
        },
        400,
      );
    }

    const priceCents = next.price * 100;
    db.run(
      "UPDATE franchisees SET laser_upgrade = ?, total_earnings = total_earnings - ? WHERE id = ?",
      [next.level, priceCents, franchisee.id],
    );
    db.run(
      "INSERT INTO transactions (id, franchisee_id, order_id, amount, type, created_at) VALUES (?, ?, NULL, ?, 'upgrade', ?)",
      [crypto.randomUUID(), franchisee.id, -priceCents, Date.now()],
    );

    const updated = db
      .query("SELECT total_earnings, laser_upgrade FROM franchisees WHERE id = ?")
      .get(franchisee.id) as { total_earnings: number; laser_upgrade: number };

    return c.json({
      laserUpgrade: updated.laser_upgrade,
      upgradeName: next.name,
      laserMultiplier: upgradeMultiplier(updated.laser_upgrade),
      totalEarnings: updated.total_earnings / 100,
      upgrades: UPGRADES,
    });
  });

  return app;
}
