import { Hono } from "hono";
import { zValidator } from "@hono/zod-validator";
import { z } from "zod";
import type { Database } from "bun:sqlite";
import { zodHook } from "../lib/zod-hook";
import type { AppEnv } from "../index";
import { validateRectangle, rectanglesOverlap } from "../domain/geometry";
import { calculateCuttingTime, calculateGain } from "../domain/scoring";
import { recalculateStatuses, getRankedNeighbours } from "../domain/status";
import {
  schedulePlanSubmissionDeadline,
  clearPlanSubmissionTimer,
  scheduleCuttingCompletion,
  clearAllTimers,
} from "../domain/cutting-timer";
import { emitToDashboards, emitToEligibleFranchisees, emitToFranchisee } from "../sse/broker";
import { type OrderRow, fetchOrderById, fetchPieces, mapManyOrders } from "../db/mappers";
import { upgradeMultiplier } from "../domain/upgrades";
import { logger } from "../lib/logger";

// Sliding-window rate limiter for GET /orders — max 10 requests per 10 seconds per franchisee
const RATE_LIMIT_MAX = 10;
const RATE_LIMIT_WINDOW_MS = 10_000;
const rateLimitBuckets = new Map<string, number[]>();

function checkRateLimit(franchiseeId: string): boolean {
  const now = Date.now();
  const cutoff = now - RATE_LIMIT_WINDOW_MS;
  const timestamps = (rateLimitBuckets.get(franchiseeId) ?? []).filter((t) => t > cutoff);
  if (timestamps.length >= RATE_LIMIT_MAX) {
    rateLimitBuckets.set(franchiseeId, timestamps);
    return false;
  }
  timestamps.push(now);
  rateLimitBuckets.set(franchiseeId, timestamps);
  return true;
}

const claimSchema = z.object({});

const cuttingPlanSchema = z.object({
  placements: z
    .array(
      z.object({
        pieceId: z.string().uuid(),
        x: z.number(),
        y: z.number(),
        flipped: z.boolean().default(false),
      }),
    )
    .min(1),
});

export function orderRoutes(db: Database) {
  const app = new Hono<AppEnv>();

  app.get("/orders/:id", (c) => {
    const franchisee = c.get("franchisee");
    if (!franchisee) return c.json({ error: "Unauthorized" }, 401);
    const order = fetchOrderById(db, c.req.param("id"));
    if (!order) return c.json({ error: "Order not found" }, 404);
    if (order.status !== "pending" && order.claimedBy !== franchisee.id) {
      return c.json({ error: "Forbidden" }, 403);
    }
    return c.json(order);
  });

  app.get("/orders/:id/cutting-plan", (c) => {
    const orderId = c.req.param("id");
    const plan = db
      .query("SELECT order_id, franchisee_id, submitted_at FROM cutting_plans WHERE order_id = ?")
      .get(orderId) as { order_id: string; franchisee_id: string; submitted_at: number } | null;

    if (!plan) return c.json({ error: "Cutting plan not found" }, 404);

    const placements = db
      .query(
        `SELECT cpp.piece_id, cpp.copy_index, cpp.rect_x, cpp.rect_y, cpp.flipped,
                op.piece_w, op.piece_h
         FROM cutting_plan_placements cpp
         JOIN order_pieces op ON op.id = cpp.piece_id
         WHERE cpp.order_id = ?
         ORDER BY op.sort_index, cpp.copy_index`,
      )
      .all(orderId) as Array<{
      piece_id: string;
      copy_index: number;
      rect_x: number;
      rect_y: number;
      flipped: number;
      piece_w: number;
      piece_h: number;
    }>;

    const franchiseeUpgrade = db
      .query("SELECT laser_upgrade FROM franchisees WHERE id = ?")
      .get(plan.franchisee_id) as { laser_upgrade: number } | null;

    return c.json({
      orderId: plan.order_id,
      franchiseeId: plan.franchisee_id,
      submittedAt: new Date(plan.submitted_at).toISOString(),
      laserUpgrade: franchiseeUpgrade?.laser_upgrade ?? 0,
      placements: placements.map((p) => {
        const flipped = p.flipped === 1;
        return {
          pieceId: p.piece_id,
          copyIndex: p.copy_index,
          x: p.rect_x,
          y: p.rect_y,
          flipped,
          pieceW: flipped ? p.piece_h : p.piece_w,
          pieceH: flipped ? p.piece_w : p.piece_h,
        };
      }),
    });
  });

  app.get("/orders", (c) => {
    const franchisee = c.get("franchisee");
    if (!franchisee) return c.json({ error: "Unauthorized" }, 401);

    if (!checkRateLimit(franchisee.id)) {
      return c.json({ error: "Too many requests — use the SSE stream instead of polling" }, 429);
    }

    const rows =
      franchisee.status === "premium"
        ? (db
            .query(
              "SELECT * FROM orders WHERE status = 'pending' AND category IN ('normal', 'premium') ORDER BY created_at ASC",
            )
            .all() as OrderRow[])
        : franchisee.status === "low-cost"
          ? (db
              .query(
                "SELECT * FROM orders WHERE status = 'pending' AND category IN ('normal', 'low-cost') ORDER BY created_at ASC",
              )
              .all() as OrderRow[])
          : (db
              .query(
                "SELECT * FROM orders WHERE status = 'pending' AND category = 'normal' ORDER BY created_at ASC",
              )
              .all() as OrderRow[]);

    return c.json(mapManyOrders(db, rows));
  });

  app.post("/orders/:id/claim", zValidator("json", claimSchema, zodHook), (c) => {
    const franchisee = c.get("franchisee");
    if (!franchisee) return c.json({ error: "Unauthorized" }, 401);

    const orderId = c.req.param("id");

    const freshFranchisee = db
      .query("SELECT id, status, current_order_id FROM franchisees WHERE id = ?")
      .get(franchisee.id) as {
      id: string;
      status: string;
      current_order_id: string | null;
    } | null;

    if (!freshFranchisee) return c.json({ error: "Unauthorized" }, 401);

    const order = db.query("SELECT * FROM orders WHERE id = ?").get(orderId) as OrderRow | null;
    if (!order) return c.json({ error: "Order not found" }, 404);
    if (order.status !== "pending") {
      return c.json({ error: "Order is not available" }, 400);
    }
    if (order.category === "premium" && freshFranchisee.status !== "premium") {
      return c.json({ error: "Premium orders are only accessible to premium franchisees" }, 403);
    }
    if (order.category === "low-cost" && freshFranchisee.status !== "low-cost") {
      return c.json({ error: "Low-cost orders are only accessible to low-cost franchisees" }, 403);
    }

    const { claim_timeout_secs } = db
      .query("SELECT claim_timeout_secs FROM admin_config WHERE id = 1")
      .get() as { claim_timeout_secs: number };
    const maxResponseTs = Date.now() + claim_timeout_secs * 1000;

    // Atomic claim: both conditions in WHERE guard against concurrent claims.
    // franchisee side: current_order_id IS NULL prevents double-claiming
    // order side: status = 'pending' prevents two players taking the same order
    const franchiseeUpdate = db.run(
      "UPDATE franchisees SET current_order_id = ? WHERE id = ? AND current_order_id IS NULL",
      [orderId, franchisee.id],
    );
    if (franchiseeUpdate.changes === 0) {
      return c.json({ error: "You already have an active order" }, 400);
    }

    const orderUpdate = db.run(
      `UPDATE orders SET status = 'claimed', claimed_by = ?, max_response_ts = ? WHERE id = ? AND status = 'pending'`,
      [franchisee.id, maxResponseTs, orderId],
    );
    if (orderUpdate.changes === 0) {
      // Order was claimed by another player between our read and write — roll back franchisee update
      db.run("UPDATE franchisees SET current_order_id = NULL WHERE id = ?", [franchisee.id]);
      return c.json({ error: "Order is no longer available" }, 409);
    }

    schedulePlanSubmissionDeadline(orderId, maxResponseTs, () => {
      const stillClaimed = db
        .query("SELECT status, claimed_by FROM orders WHERE id = ? AND status = 'claimed'")
        .get(orderId) as { status: string; claimed_by: string } | null;

      if (!stillClaimed) return;

      const penalty = order.delay_penalty;
      db.run("UPDATE orders SET status = 'cancelled', claimed_by = NULL WHERE id = ?", [orderId]);
      db.run(
        "UPDATE franchisees SET current_order_id = NULL, total_earnings = total_earnings - ? WHERE id = ?",
        [penalty, stillClaimed.claimed_by],
      );
      db.run(
        "INSERT INTO transactions (id, franchisee_id, order_id, amount, type, created_at) VALUES (?, ?, ?, ?, 'delay_penalty', ?)",
        [crypto.randomUUID(), stillClaimed.claimed_by, orderId, -penalty, Date.now()],
      );

      applyStatusRecalculation(db);
      emitToDashboards({ type: "order.cancelled", payload: { orderId } });
    });

    const updated = fetchOrderById(db, orderId)!;
    emitToDashboards({
      type: "order.claimed",
      payload: { orderId, franchiseeId: franchisee.id },
    });

    return c.json({ order: updated });
  });

  app.post("/orders/:id/cutting-plan", zValidator("json", cuttingPlanSchema, zodHook), (c) => {
    const franchisee = c.get("franchisee");
    if (!franchisee) return c.json({ error: "Unauthorized" }, 401);

    const orderId = c.req.param("id");
    const { placements } = c.req.valid("json");

    const order = db.query("SELECT * FROM orders WHERE id = ?").get(orderId) as OrderRow | null;
    if (!order) return c.json({ error: "Order not found" }, 404);
    if (order.status !== "claimed") {
      return c.json({ error: "Order is not in claimed state" }, 400);
    }
    if (order.claimed_by !== franchisee.id) {
      return c.json({ error: "This order belongs to another franchisee" }, 400);
    }

    // Verify all pieces are covered with exactly qty placements each
    const pieces = fetchPieces(db, orderId);
    const pieceIds = new Set(pieces.map((p) => p.id));

    // Group incoming placements by pieceId
    const placementsByPiece = new Map<string, Array<{ x: number; y: number; flipped: boolean }>>();
    for (const p of placements) {
      if (!pieceIds.has(p.pieceId)) {
        return c.json({ error: `Unknown piece id ${p.pieceId}` }, 400);
      }
      if (!placementsByPiece.has(p.pieceId)) placementsByPiece.set(p.pieceId, []);
      placementsByPiece.get(p.pieceId)!.push({ x: p.x, y: p.y, flipped: p.flipped });
    }
    for (const piece of pieces) {
      const copies = placementsByPiece.get(piece.id) ?? [];
      if (copies.length !== piece.qty) {
        return c.json(
          {
            error: `Expected ${piece.qty} placement(s) for piece ${piece.id}, got ${copies.length}`,
          },
          400,
        );
      }
    }

    // Reject plans where any placement exceeds the support boundaries
    for (const piece of pieces) {
      for (const copy of placementsByPiece.get(piece.id)!) {
        const w = copy.flipped ? piece.piece_h : piece.piece_w;
        const h = copy.flipped ? piece.piece_w : piece.piece_h;
        if (!validateRectangle(copy.x, copy.y, w, h, order.support_w, order.support_h)) {
          return c.json({ error: "Placement exceeds support boundaries" }, 400);
        }
      }
    }

    // Reject plans with overlapping placements — cuts cannot intersect
    const submittedRects: Array<{ x: number; y: number; w: number; h: number }> = [];
    for (const piece of pieces) {
      for (const copy of placementsByPiece.get(piece.id)!) {
        const w = copy.flipped ? piece.piece_h : piece.piece_w;
        const h = copy.flipped ? piece.piece_w : piece.piece_h;
        const r = { x: copy.x, y: copy.y, w, h };
        for (const existing of submittedRects) {
          if (
            rectanglesOverlap(r.x, r.y, r.w, r.h, existing.x, existing.y, existing.w, existing.h)
          ) {
            return c.json({ error: "Placements overlap — cuts cannot intersect" }, 400);
          }
        }
        submittedRects.push(r);
      }
    }

    const config = db.query("SELECT laser_speed FROM admin_config WHERE id = 1").get() as {
      laser_speed: number;
    };
    const franchiseeRow = db
      .query("SELECT laser_upgrade FROM franchisees WHERE id = ?")
      .get(franchisee.id) as { laser_upgrade: number };
    const effectiveSpeed = config.laser_speed * upgradeMultiplier(franchiseeRow.laser_upgrade);

    const cuttingTimeSeconds = calculateCuttingTime(
      pieces.map((p) => ({
        pieceW: p.piece_w,
        pieceH: p.piece_h,
        qty: p.qty,
        gainPerPiece: p.gain_per_piece,
      })),
      effectiveSpeed,
    );
    const cuttingEndsAt = Date.now() + Math.ceil(cuttingTimeSeconds * 1000);

    clearPlanSubmissionTimer(orderId);

    const planUpdate = db.run(
      `UPDATE orders SET status = 'cutting', cutting_ends_at = ? WHERE id = ? AND status = 'claimed' AND claimed_by = ?`,
      [cuttingEndsAt, orderId, franchisee.id],
    );
    if (planUpdate.changes === 0) {
      return c.json({ error: "Order is no longer available" }, 409);
    }
    db.run(`INSERT INTO cutting_plans (order_id, franchisee_id, submitted_at) VALUES (?, ?, ?)`, [
      orderId,
      franchisee.id,
      Date.now(),
    ]);
    const insertPlacement = db.prepare(
      `INSERT INTO cutting_plan_placements (order_id, piece_id, copy_index, rect_x, rect_y, flipped) VALUES (?, ?, ?, ?, ?, ?)`,
    );
    for (const piece of pieces) {
      const copies = placementsByPiece.get(piece.id)!;
      copies.forEach((copy, idx) => {
        insertPlacement.run(orderId, piece.id, idx, copy.x, copy.y, copy.flipped ? 1 : 0);
      });
    }

    emitToDashboards({
      type: "order.cutting_started",
      payload: {
        orderId,
        franchiseeId: franchisee.id,
        cuttingEndsAt,
        laserUpgrade: franchiseeRow.laser_upgrade,
      },
    });

    scheduleCuttingCompletion(orderId, cuttingEndsAt, () => {
      completeCutting(db, orderId);
    });

    return c.json({ cuttingEndsAt: new Date(cuttingEndsAt).toISOString() });
  });

  app.delete("/orders/:id/claim", (c) => {
    const franchisee = c.get("franchisee");
    if (!franchisee) return c.json({ error: "Unauthorized" }, 401);

    const orderId = c.req.param("id");
    const order = db.query("SELECT * FROM orders WHERE id = ?").get(orderId) as OrderRow | null;
    if (!order) return c.json({ error: "Order not found" }, 404);
    if (order.claimed_by !== franchisee.id) {
      return c.json({ error: "This order is not owned by you" }, 400);
    }
    if (order.status === "cutting") {
      return c.json(
        { error: "Cutting has started — no commands accepted until it completes" },
        400,
      );
    }
    if (order.status !== "claimed") {
      return c.json({ error: "Order cannot be cancelled in its current state" }, 400);
    }

    clearAllTimers(orderId);

    const penalty = order.delay_penalty;
    db.run(
      "UPDATE orders SET status = 'cancelled', claimed_by = NULL, cutting_ends_at = NULL WHERE id = ?",
      [orderId],
    );
    db.run(
      "UPDATE franchisees SET current_order_id = NULL, total_earnings = total_earnings - ? WHERE id = ?",
      [penalty, franchisee.id],
    );
    db.run(
      "INSERT INTO transactions (id, franchisee_id, order_id, amount, type, created_at) VALUES (?, ?, ?, ?, 'delay_penalty', ?)",
      [crypto.randomUUID(), franchisee.id, orderId, -penalty, Date.now()],
    );

    applyStatusRecalculation(db);
    emitToDashboards({ type: "order.cancelled", payload: { orderId } });

    const updatedFranchisee = db
      .query("SELECT total_earnings FROM franchisees WHERE id = ?")
      .get(franchisee.id) as { total_earnings: number };

    return c.json({
      penaltyApplied: penalty / 100,
      totalEarnings: updatedFranchisee.total_earnings / 100,
    });
  });

  return app;
}

export function completeCutting(db: Database, orderId: string): void {
  const order = db
    .query("SELECT * FROM orders WHERE id = ? AND status = 'cutting'")
    .get(orderId) as OrderRow | null;
  if (!order || !order.claimed_by) return;

  const pieces = fetchPieces(db, orderId);
  const placements = db
    .query(
      "SELECT piece_id, rect_x, rect_y, flipped FROM cutting_plan_placements WHERE order_id = ? ORDER BY piece_id, copy_index",
    )
    .all(orderId) as Array<{
    piece_id: string;
    rect_x: number;
    rect_y: number;
    flipped: number;
  }>;

  const placementsByPiece = new Map<
    string,
    Array<{ rect_x: number; rect_y: number; flipped: number }>
  >();
  for (const pl of placements) {
    if (!placementsByPiece.has(pl.piece_id)) placementsByPiece.set(pl.piece_id, []);
    placementsByPiece.get(pl.piece_id)!.push(pl);
  }

  let anyInvalid = false;
  const allRects: Array<{ x: number; y: number; w: number; h: number }> = [];
  for (const piece of pieces) {
    const copies = placementsByPiece.get(piece.id) ?? [];
    if (copies.length !== piece.qty) {
      anyInvalid = true;
      continue;
    }
    for (const pl of copies) {
      const w = pl.flipped ? piece.piece_h : piece.piece_w;
      const h = pl.flipped ? piece.piece_w : piece.piece_h;
      if (!validateRectangle(pl.rect_x, pl.rect_y, w, h, order.support_w, order.support_h)) {
        anyInvalid = true;
      }
      allRects.push({ x: pl.rect_x, y: pl.rect_y, w, h });
    }
  }
  for (let i = 0; i < allRects.length; i++) {
    for (let j = i + 1; j < allRects.length; j++) {
      if (
        rectanglesOverlap(
          allRects[i].x,
          allRects[i].y,
          allRects[i].w,
          allRects[i].h,
          allRects[j].x,
          allRects[j].y,
          allRects[j].w,
          allRects[j].h,
        )
      ) {
        anyInvalid = true;
      }
    }
  }

  const isLate = Date.now() > order.deadline;

  const gain = calculateGain(
    pieces.map((p) => ({
      pieceW: p.piece_w,
      pieceH: p.piece_h,
      qty: p.qty,
      gainPerPiece: p.gain_per_piece,
    })),
    order.error_penalty,
    order.delay_penalty,
    anyInvalid,
    isLate,
  );

  db.run("UPDATE orders SET status = 'completed' WHERE id = ?", [orderId]);
  db.run(
    "UPDATE franchisees SET current_order_id = NULL, total_earnings = total_earnings + ? WHERE id = ?",
    [gain, order.claimed_by],
  );
  db.run(
    "INSERT INTO transactions (id, franchisee_id, order_id, amount, type, created_at) VALUES (?, ?, ?, ?, 'gain', ?)",
    [crypto.randomUUID(), order.claimed_by, orderId, gain, Date.now()],
  );
  if (anyInvalid) {
    db.run(
      "INSERT INTO transactions (id, franchisee_id, order_id, amount, type, created_at) VALUES (?, ?, ?, ?, 'error_penalty', ?)",
      [crypto.randomUUID(), order.claimed_by, orderId, -order.error_penalty, Date.now()],
    );
  }

  const { changes } = applyStatusRecalculation(db);

  const updatedFranchisee = db
    .query("SELECT id, name, status, total_earnings FROM franchisees WHERE id = ?")
    .get(order.claimed_by) as {
    id: string;
    name: string;
    status: string;
    total_earnings: number;
  };

  const allFranchisees = (
    db.query("SELECT id, name, total_earnings FROM franchisees").all() as Array<{
      id: string;
      name: string;
      total_earnings: number;
    }>
  ).map((f) => ({ id: f.id, name: f.name, totalEarnings: f.total_earnings }));

  const neighbours = getRankedNeighbours(allFranchisees, order.claimed_by);

  const result = {
    orderId,
    gain: gain / 100,
    hadError: anyInvalid,
    wasLate: isLate,
    newStatus: updatedFranchisee.status,
    totalEarnings: updatedFranchisee.total_earnings / 100,
    previousFranchisee: neighbours.previous
      ? {
          id: neighbours.previous.id,
          name: neighbours.previous.name,
          totalEarnings: neighbours.previous.totalEarnings / 100,
        }
      : null,
    nextFranchisee: neighbours.next
      ? {
          id: neighbours.next.id,
          name: neighbours.next.name,
          totalEarnings: neighbours.next.totalEarnings / 100,
        }
      : null,
  };

  logger.info("order.completed", {
    orderId,
    franchiseeId: order.claimed_by,
    gain: gain / 100,
    hadError: anyInvalid,
    wasLate: isLate,
  });
  emitToFranchisee({ type: "order.completed", payload: result }, order.claimed_by);
  emitToDashboards({
    type: "order.completed",
    payload: { orderId, franchiseeId: order.claimed_by, gain: gain / 100 },
  });

  for (const change of changes) {
    emitToDashboards({ type: "status.changed", payload: change });

    const eligibleIds = new Set(
      (
        db.query("SELECT id FROM franchisees WHERE status != 'low-cost'").all() as Array<{
          id: string;
        }>
      ).map((f) => f.id),
    );
    emitToEligibleFranchisees({ type: "status.changed", payload: change }, eligibleIds);
  }
}

function applyStatusRecalculation(db: Database): {
  changes: Array<{ franchiseeId: string; oldStatus: string; newStatus: string }>;
} {
  const franchisees = db
    .query("SELECT id, total_earnings, status FROM franchisees")
    .all() as Array<{
    id: string;
    total_earnings: number;
    status: "premium" | "normal" | "low-cost";
  }>;

  const config = db
    .query("SELECT premium_pct, lowcost_pct FROM admin_config WHERE id = 1")
    .get() as { premium_pct: number; lowcost_pct: number };

  const { statuses, changes } = recalculateStatuses(
    franchisees.map((f) => ({
      id: f.id,
      totalEarnings: f.total_earnings,
      status: f.status,
    })),
    config.premium_pct,
    config.lowcost_pct,
  );

  for (const [id, status] of statuses) {
    db.run("UPDATE franchisees SET status = ? WHERE id = ?", [status, id]);
  }

  return { changes };
}
