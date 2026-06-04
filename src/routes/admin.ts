import { Hono } from "hono";
import { zValidator } from "@hono/zod-validator";
import { z } from "zod";
import type { Database } from "bun:sqlite";
import { zodHook } from "../lib/zod-hook";
import type { AppEnv } from "../index";
import { emitToDashboards, emitToEligibleFranchisees } from "../sse/broker";
import { clearAllTimers } from "../domain/cutting-timer";
import {
  startScheduler,
  stopScheduler,
  getScenarioStatus,
  isScenarioMode,
} from "../scheduler/order-generator";
import { fetchOrderById } from "../db/mappers";

const configSchema = z.object({
  laserSpeed: z.number().positive(),
  cronSchedule: z.string().min(1),
  premiumPct: z.number().min(0).max(100),
  lowcostPct: z.number().min(0).max(100),
  orderVolumeMin: z.number().int().min(1),
  orderVolumeMax: z.number().int().min(1),
  claimTimeoutSecs: z.number().int().min(1),
});

const pieceSchema = z.object({
  pieceW: z.number().positive(),
  pieceH: z.number().positive(),
  qty: z.number().int().min(1),
  gainPerPiece: z.number(),
});

const createOrdersSchema = z
  .array(
    z.object({
      category: z.enum(["premium", "normal", "low-cost"]),
      supportW: z.number().positive(),
      supportH: z.number().positive(),
      unit: z.string().min(1),
      pieces: z.array(pieceSchema).min(1),
      deadline: z.string().datetime(),
      errorPenalty: z.number(),
      delayPenalty: z.number(),
    }),
  )
  .min(1);

export function adminRoutes(db: Database) {
  const app = new Hono<AppEnv>();

  // Admin token guard (only applies to /admin/* paths)
  app.use("/admin/*", async (c, next) => {
    const authHeader = c.req.header("Authorization") ?? "";
    const token = authHeader.replace("Bearer ", "");
    const config = db.query("SELECT admin_token FROM admin_config WHERE id = 1").get() as {
      admin_token: string;
    } | null;
    if (!config || token !== config.admin_token) {
      return c.json({ error: "Unauthorized" }, 401);
    }
    await next();
  });

  app.get("/admin/config", (c) => {
    const row = db
      .query(
        "SELECT laser_speed, cron_schedule, premium_pct, lowcost_pct, order_volume_min, order_volume_max, claim_timeout_secs, scheduler_running FROM admin_config WHERE id = 1",
      )
      .get() as {
      laser_speed: number;
      cron_schedule: string;
      premium_pct: number;
      lowcost_pct: number;
      order_volume_min: number;
      order_volume_max: number;
      claim_timeout_secs: number;
      scheduler_running: number;
    };

    return c.json({
      laserSpeed: row.laser_speed,
      cronSchedule: row.cron_schedule,
      premiumPct: row.premium_pct,
      lowcostPct: row.lowcost_pct,
      orderVolumeMin: row.order_volume_min,
      orderVolumeMax: row.order_volume_max,
      claimTimeoutSecs: row.claim_timeout_secs,
      schedulerRunning: row.scheduler_running === 1,
    });
  });

  app.put("/admin/config", zValidator("json", configSchema, zodHook), (c) => {
    const body = c.req.valid("json");
    db.run(
      `UPDATE admin_config SET
        laser_speed = ?,
        cron_schedule = ?,
        premium_pct = ?,
        lowcost_pct = ?,
        order_volume_min = ?,
        order_volume_max = ?,
        claim_timeout_secs = ?
       WHERE id = 1`,
      [
        body.laserSpeed,
        body.cronSchedule,
        body.premiumPct,
        body.lowcostPct,
        body.orderVolumeMin,
        body.orderVolumeMax,
        body.claimTimeoutSecs,
      ],
    );
    const row = db
      .query(
        "SELECT laser_speed, cron_schedule, premium_pct, lowcost_pct, order_volume_min, order_volume_max, claim_timeout_secs, scheduler_running FROM admin_config WHERE id = 1",
      )
      .get() as {
      laser_speed: number;
      cron_schedule: string;
      premium_pct: number;
      lowcost_pct: number;
      order_volume_min: number;
      order_volume_max: number;
      claim_timeout_secs: number;
      scheduler_running: number;
    };
    return c.json({
      laserSpeed: row.laser_speed,
      cronSchedule: row.cron_schedule,
      premiumPct: row.premium_pct,
      lowcostPct: row.lowcost_pct,
      orderVolumeMin: row.order_volume_min,
      orderVolumeMax: row.order_volume_max,
      claimTimeoutSecs: row.claim_timeout_secs,
      schedulerRunning: row.scheduler_running === 1,
    });
  });

  app.post("/admin/orders", zValidator("json", createOrdersSchema, zodHook), (c) => {
    const orders = c.req.valid("json");
    const now = Date.now();
    const insertPiece = db.prepare(
      `INSERT INTO order_pieces (id, order_id, piece_w, piece_h, qty, gain_per_piece, sort_index)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    );

    const created = orders.map((order) => {
      const id = crypto.randomUUID();
      db.run(
        `INSERT INTO orders
          (id, category, support_w, support_h, unit, deadline, error_penalty, delay_penalty, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          id,
          order.category,
          Math.round(order.supportW),
          Math.round(order.supportH),
          order.unit,
          new Date(order.deadline).getTime(),
          Math.round(order.errorPenalty * 100),
          Math.round(order.delayPenalty * 100),
          now,
        ],
      );
      order.pieces.forEach((p, i) => {
        insertPiece.run(
          crypto.randomUUID(),
          id,
          p.pieceW,
          p.pieceH,
          p.qty,
          Math.round(p.gainPerPiece * 100),
          i,
        );
      });

      const mapped = fetchOrderById(db, id)!;

      const eligibleIds = new Set(
        (order.category === "premium"
          ? (db.query("SELECT id FROM franchisees WHERE status = 'premium'").all() as Array<{
              id: string;
            }>)
          : order.category === "low-cost"
            ? (db.query("SELECT id FROM franchisees WHERE status = 'low-cost'").all() as Array<{
                id: string;
              }>)
            : (db.query("SELECT id FROM franchisees WHERE status != 'low-cost'").all() as Array<{
                id: string;
              }>)
        ).map((f) => f.id),
      );
      emitToEligibleFranchisees({ type: "order.new", payload: mapped }, eligibleIds);
      emitToDashboards({ type: "order.new", payload: mapped });

      return mapped;
    });

    return c.json(created, 201);
  });

  app.post("/admin/scheduler/start", (c) => {
    startScheduler(db);
    db.run("UPDATE admin_config SET scheduler_running = 1 WHERE id = 1");
    const scenarioMode = isScenarioMode();
    return c.json({ running: true, mode: scenarioMode ? "scenario" : "random" });
  });

  app.post("/admin/scheduler/stop", (c) => {
    stopScheduler();
    db.run("UPDATE admin_config SET scheduler_running = 0 WHERE id = 1");
    return c.json({ running: false });
  });

  app.get("/admin/scenario", (c) => {
    return c.json(getScenarioStatus());
  });

  app.delete("/admin/orders/:id", (c) => {
    const orderId = c.req.param("id");
    const order = db.query("SELECT id, status FROM orders WHERE id = ?").get(orderId) as {
      id: string;
      status: string;
    } | null;
    if (!order) return c.json({ error: "Order not found" }, 404);
    if (order.status !== "pending") {
      return c.json({ error: "Only pending orders can be deleted" }, 400);
    }
    db.run("DELETE FROM order_pieces WHERE order_id = ?", [orderId]);
    db.run("DELETE FROM orders WHERE id = ?", [orderId]);
    return c.json({ ok: true });
  });

  app.get("/admin/orders", (c) => {
    const rows = db
      .query(
        `SELECT o.id, o.category, o.support_w, o.support_h, o.unit, o.status,
                o.claimed_by, o.deadline, o.created_at, o.error_penalty, o.delay_penalty,
                COUNT(op.id) AS piece_types,
                COALESCE(SUM(op.piece_w * op.piece_h * op.qty), 0) AS total_piece_area,
                COALESCE(SUM(op.qty), 0) AS total_qty
         FROM orders o
         LEFT JOIN order_pieces op ON op.order_id = o.id
         GROUP BY o.id
         ORDER BY o.created_at DESC
         LIMIT 200`,
      )
      .all() as Array<{
      id: string;
      category: string;
      support_w: number;
      support_h: number;
      unit: string;
      status: string;
      claimed_by: string | null;
      deadline: number;
      created_at: number;
      error_penalty: number;
      delay_penalty: number;
      piece_types: number;
      total_piece_area: number;
      total_qty: number;
    }>;
    return c.json(
      rows.map((r) => ({
        id: r.id,
        category: r.category,
        supportW: r.support_w,
        supportH: r.support_h,
        unit: r.unit,
        status: r.status,
        claimedBy: r.claimed_by,
        deadline: new Date(r.deadline).toISOString(),
        errorPenalty: r.error_penalty / 100,
        delayPenalty: r.delay_penalty / 100,
        pieceTypes: r.piece_types,
        totalQty: r.total_qty,
        density: Math.round((r.total_piece_area / (r.support_w * r.support_h)) * 100),
      })),
    );
  });

  app.delete("/admin/franchisees/:id", (c) => {
    const franchiseeId = c.req.param("id");
    const franchisee = db
      .query("SELECT id, current_order_id FROM franchisees WHERE id = ?")
      .get(franchiseeId) as { id: string; current_order_id: string | null } | null;
    if (!franchisee) return c.json({ error: "Franchisee not found" }, 404);

    if (franchisee.current_order_id) {
      const orderId = franchisee.current_order_id;
      clearAllTimers(orderId);
      const order = db.query("SELECT status, category FROM orders WHERE id = ?").get(orderId) as {
        status: string;
        category: string;
      } | null;
      if (order?.status === "claimed") {
        db.run(
          "UPDATE orders SET status = 'pending', claimed_by = NULL, max_response_ts = NULL WHERE id = ?",
          [orderId],
        );
        const released = fetchOrderById(db, orderId);
        if (released) {
          const eligibleIds = new Set(
            (order.category === "premium"
              ? (db
                  .query("SELECT id FROM franchisees WHERE status = 'premium' AND id != ?")
                  .all(franchiseeId) as Array<{ id: string }>)
              : (db.query("SELECT id FROM franchisees WHERE id != ?").all(franchiseeId) as Array<{
                  id: string;
                }>)
            ).map((f) => f.id),
          );
          emitToEligibleFranchisees({ type: "order.new", payload: released }, eligibleIds);
          emitToDashboards({ type: "order.new", payload: released });
        }
      } else if (order?.status === "cutting") {
        db.run(
          "UPDATE orders SET status = 'cancelled', claimed_by = NULL, cutting_ends_at = NULL WHERE id = ?",
          [orderId],
        );
        emitToDashboards({ type: "order.cancelled", payload: { orderId } });
      }
    }

    // Clear claimed_by on any remaining orders (completed/cancelled) referencing this franchisee
    db.run("UPDATE orders SET claimed_by = NULL WHERE claimed_by = ?", [franchiseeId]);
    // Delete cutting plan placements before cutting plans (FK order_id → cutting_plans)
    db.run(
      "DELETE FROM cutting_plan_placements WHERE order_id IN (SELECT order_id FROM cutting_plans WHERE franchisee_id = ?)",
      [franchiseeId],
    );
    db.run("DELETE FROM cutting_plans WHERE franchisee_id = ?", [franchiseeId]);
    db.run("DELETE FROM transactions WHERE franchisee_id = ?", [franchiseeId]);
    db.run("DELETE FROM franchisees WHERE id = ?", [franchiseeId]);
    return c.json({ ok: true });
  });

  app.get("/admin/franchisees", (c) => {
    const rows = db
      .query(
        "SELECT id, name, token, status, total_earnings FROM franchisees ORDER BY total_earnings DESC",
      )
      .all() as Array<{
      id: string;
      name: string;
      token: string;
      status: string;
      total_earnings: number;
    }>;
    return c.json(
      rows.map((f) => ({
        id: f.id,
        name: f.name,
        token: f.token,
        status: f.status,
        totalEarnings: f.total_earnings / 100,
      })),
    );
  });

  return app;
}
