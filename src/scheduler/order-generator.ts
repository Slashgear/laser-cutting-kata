import type { Database } from "bun:sqlite";
import { emitToDashboards, emitToEligibleFranchisees } from "../sse/broker";
import { loadScenario } from "./scenario";
import type { ScenarioOrder } from "./scenario";
import { fetchOrderById } from "../db/mappers";
import { logger } from "../lib/logger";

const SCENARIO_PATH = "./scenario.json";

type ConfigRow = {
  cron_schedule: string;
  order_volume_min: number;
  order_volume_max: number;
};

function randomBetween(min: number, max: number): number {
  return Math.random() * (max - min) + min;
}

function randomInt(min: number, max: number): number {
  return Math.floor(randomBetween(min, max + 1));
}

type PieceInput = {
  pieceW: number;
  pieceH: number;
  qty: number;
  gainPerPiece: number;
};

function injectOrder(
  db: Database,
  fields: {
    category: string;
    supportW: number;
    supportH: number;
    unit: string;
    pieces: PieceInput[];
    deadlineMs: number;
    errorPenalty: number;
    delayPenalty: number;
  },
): void {
  const id = crypto.randomUUID();
  const now = Date.now();

  db.run(
    `INSERT INTO orders
      (id, category, support_w, support_h, unit, deadline, error_penalty, delay_penalty, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      id,
      fields.category,
      Math.round(fields.supportW),
      Math.round(fields.supportH),
      fields.unit,
      fields.deadlineMs,
      Math.round(fields.errorPenalty * 100),
      Math.round(fields.delayPenalty * 100),
      now,
    ],
  );

  const insertPiece = db.prepare(
    `INSERT INTO order_pieces (id, order_id, piece_w, piece_h, qty, gain_per_piece, sort_index)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  );
  fields.pieces.forEach((p, i) => {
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
    (fields.category === "premium"
      ? (db.query("SELECT id FROM franchisees WHERE status = 'premium'").all() as Array<{
          id: string;
        }>)
      : fields.category === "low-cost"
        ? (db.query("SELECT id FROM franchisees WHERE status = 'low-cost'").all() as Array<{
            id: string;
          }>)
        : (db.query("SELECT id FROM franchisees").all() as Array<{ id: string }>)
    ).map((f) => f.id),
  );

  logger.info("order.injected", {
    orderId: id,
    category: fields.category,
    pieces: fields.pieces.length,
  });
  emitToEligibleFranchisees({ type: "order.new", payload: mapped }, eligibleIds);
  emitToDashboards({ type: "order.new", payload: mapped });
}

// ── Scenario mode ──────────────────────────────────────────────────────────

type ScenarioState = {
  orders: ScenarioOrder[];
  injectedCount: number;
  timers: ReturnType<typeof setTimeout>[];
  startedAt: number;
};

let scenarioState: ScenarioState | null = null;

function startScenarioMode(db: Database, orders: ScenarioOrder[]): void {
  const startedAt = Date.now();
  const timers: ReturnType<typeof setTimeout>[] = [];

  const sorted = [...orders].sort((a, b) => a.at - b.at);

  sorted.forEach((entry) => {
    const delayMs = entry.at * 1000;
    const handle = setTimeout(() => {
      injectOrder(db, {
        category: entry.category,
        supportW: entry.supportW,
        supportH: entry.supportH,
        unit: entry.unit,
        pieces: entry.pieces,
        deadlineMs: Date.now() + entry.deadlineSecs * 1000,
        errorPenalty: entry.errorPenalty,
        delayPenalty: entry.delayPenalty,
      });
      if (scenarioState) scenarioState.injectedCount++;
    }, delayMs);
    timers.push(handle);
  });

  scenarioState = { orders: sorted, injectedCount: 0, timers, startedAt };
}

function stopScenarioMode(): void {
  if (!scenarioState) return;
  scenarioState.timers.forEach(clearTimeout);
  scenarioState = null;
}

export function getScenarioStatus(): {
  active: boolean;
  totalOrders: number;
  injectedCount: number;
  startedAt: string | null;
  orders: ScenarioOrder[];
} {
  if (!scenarioState) {
    const scenario = loadScenario(SCENARIO_PATH);
    return {
      active: false,
      totalOrders: scenario?.length ?? 0,
      injectedCount: 0,
      startedAt: null,
      orders: scenario ?? [],
    };
  }
  return {
    active: true,
    totalOrders: scenarioState.orders.length,
    injectedCount: scenarioState.injectedCount,
    startedAt: new Date(scenarioState.startedAt).toISOString(),
    orders: scenarioState.orders,
  };
}

// ── Random mode ────────────────────────────────────────────────────────────

let schedulerHandle: ReturnType<typeof setInterval> | null = null;

function generateRandom(db: Database, config: ConfigRow): void {
  const count = randomInt(config.order_volume_min, config.order_volume_max);
  for (let i = 0; i < count; i++) {
    const supportW = randomInt(100, 500);
    const supportH = randomInt(100, 500);
    const pieceCount = randomInt(1, 3);
    const pieces = Array.from({ length: pieceCount }, () => ({
      pieceW: randomInt(10, Math.floor(supportW * 0.6)),
      pieceH: randomInt(10, Math.floor(supportH * 0.6)),
      qty: randomInt(1, 10),
      gainPerPiece: Math.round(randomBetween(5, 50) * 100) / 100,
    }));
    injectOrder(db, {
      category: Math.random() < 0.2 ? "premium" : "normal",
      supportW,
      supportH,
      unit: "mm",
      pieces,
      deadlineMs: Date.now() + randomInt(60_000, 600_000),
      errorPenalty: randomBetween(10, 100),
      delayPenalty: randomBetween(5, 50),
    });
  }
}

function parseCronToMs(cronSchedule: string): number {
  const parts = cronSchedule.trim().split(/\s+/);
  if (parts.length === 6) {
    const match = parts[0].match(/^\*\/(\d+)$/);
    if (match) return parseInt(match[1]) * 1000;
  }
  if (parts.length === 5) {
    const match = parts[0].match(/^\*\/(\d+)$/);
    if (match) return parseInt(match[1]) * 60_000;
  }
  return 30_000;
}

// ── Public API ─────────────────────────────────────────────────────────────

export function startScheduler(db: Database): void {
  stopScheduler();

  const scenario = loadScenario(SCENARIO_PATH);

  if (scenario) {
    logger.info("scheduler.started", { mode: "scenario", orders: scenario.length });
    startScenarioMode(db, scenario);
    return;
  }

  // Fallback: random generation
  const config = db
    .query(
      "SELECT cron_schedule, order_volume_min, order_volume_max FROM admin_config WHERE id = 1",
    )
    .get() as ConfigRow;

  const intervalMs = parseCronToMs(config.cron_schedule);
  logger.info("scheduler.started", { mode: "random", intervalMs });
  schedulerHandle = setInterval(() => {
    const freshConfig = db
      .query(
        "SELECT cron_schedule, order_volume_min, order_volume_max FROM admin_config WHERE id = 1",
      )
      .get() as ConfigRow;
    generateRandom(db, freshConfig);
  }, intervalMs);
}

export function stopScheduler(): void {
  stopScenarioMode();
  if (schedulerHandle !== null) {
    clearInterval(schedulerHandle);
    schedulerHandle = null;
    logger.info("scheduler.stopped");
  }
}

export function isScenarioMode(): boolean {
  return scenarioState !== null || loadScenario(SCENARIO_PATH) !== null;
}

export { injectOrder };
