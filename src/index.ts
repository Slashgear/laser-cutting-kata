import { Hono } from "hono";
import { cors } from "hono/cors";
import { serveStatic } from "hono/bun";
import { readFileSync } from "fs";
import { getDb } from "./db/client";
import { franchiseeRoutes } from "./routes/franchisee";
import { orderRoutes } from "./routes/orders";
import { sseRoutes } from "./routes/sse";
import { adminRoutes } from "./routes/admin";
import { DashboardView } from "./views/Dashboard";
import { DocsView } from "./views/DocsView";
import { PlayerView } from "./views/Player";
import { VisualizerView } from "./views/Visualizer";
import { AdminView } from "./views/Admin";
import { logger } from "./lib/logger";

export type AppEnv = {
  Variables: {
    franchisee: { id: string; status: string } | null;
  };
};

const db = getDb();
const BASE_URL: string | null = process.env.BASE_URL ?? null;

const app = new Hono<AppEnv>();

app.use("*", cors());

// Health check
app.get("/health", (c) => c.json({ status: "ok", uptime: Math.floor(process.uptime()) }));

// Request logging
app.use("*", async (c, next) => {
  const start = Date.now();
  await next();
  const ms = Date.now() - start;
  logger.info("http", { method: c.req.method, path: c.req.path, status: c.res.status, ms });
});

// Bearer token auth middleware (sets franchisee context, does not reject)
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

// Docs page with shared nav
app.get("/docs", (c) => {
  const defaultServer = BASE_URL ?? new URL(c.req.url).origin;
  return c.html(DocsView({ defaultServer }));
});

// Dynamic openapi.yaml — injects the ?server= value into the servers list
app.get("/openapi.yaml", (c) => {
  const serverParam = c.req.query("server");
  const serverUrl = serverParam ?? BASE_URL ?? new URL(c.req.url).origin;
  const content = readFileSync("./openapi.yaml", "utf-8");
  const modified = content.replace(/^servers:\n(\s+-.+\n)*/m, `servers:\n  - url: ${serverUrl}\n`);
  return c.text(modified, 200, { "Content-Type": "text/yaml; charset=utf-8" });
});

// Static assets
app.get("/js/*", serveStatic({ root: "./public" }));
app.get("/favicon.svg", serveStatic({ root: "./public" }));

// Web UIs (JSX views with shared navigation)
app.get("/", (c) => c.redirect("/dashboard"));
app.get("/dashboard", (c) => c.html(DashboardView()));
app.get("/player", (c) => c.html(PlayerView({ baseUrl: BASE_URL })));
app.get("/player/:tab", (c) => c.html(PlayerView({ baseUrl: BASE_URL })));
app.get("/visualizer", (c) => c.html(VisualizerView()));
app.get("/admin", (c) => c.html(AdminView()));

// Anonymised earnings curves — self series identified by optional token
app.get("/leaderboard/curves", (c) => {
  let selfId: string | null = null;
  const tok =
    (c.req.header("Authorization") ?? "").replace("Bearer ", "").trim() ||
    (c.req.query("token") ?? "");
  if (tok) {
    const row = db.query("SELECT id FROM franchisees WHERE token = ?").get(tok) as {
      id: string;
    } | null;
    if (row) selfId = row.id;
  }

  const txs = db
    .query("SELECT franchisee_id, amount, created_at FROM transactions ORDER BY created_at ASC")
    .all() as Array<{ franchisee_id: string; amount: number; created_at: number }>;

  const seriesMap = new Map<string, Array<{ t: number; v: number }>>();
  const running = new Map<string, number>();

  for (const tx of txs) {
    if (!seriesMap.has(tx.franchisee_id)) {
      seriesMap.set(tx.franchisee_id, []);
      running.set(tx.franchisee_id, 0);
    }
    const cum = (running.get(tx.franchisee_id) ?? 0) + tx.amount;
    running.set(tx.franchisee_id, cum);
    seriesMap.get(tx.franchisee_id)!.push({ t: tx.created_at, v: cum / 100 });
  }

  const ids = [...seriesMap.keys()].sort();
  return c.json({
    selfIndex: selfId ? ids.indexOf(selfId) : -1,
    gameStart: txs.length > 0 ? txs[0].created_at : null,
    series: ids.map((id) => seriesMap.get(id)!),
  });
});

app.get("/stats", (c) => {
  const { completed } = db
    .query("SELECT COUNT(*) as completed FROM orders WHERE status = 'completed'")
    .get() as { completed: number };
  const { cancelled } = db
    .query("SELECT COUNT(*) as cancelled FROM orders WHERE status = 'cancelled'")
    .get() as { cancelled: number };
  const { errored } = db
    .query(
      "SELECT COUNT(DISTINCT order_id) as errored FROM transactions WHERE type = 'error_penalty'",
    )
    .get() as { errored: number };
  const { pieces } = db
    .query(
      `SELECT COALESCE(SUM(op.qty), 0) as pieces
       FROM order_pieces op JOIN orders o ON o.id = op.order_id
       WHERE o.status = 'completed'`,
    )
    .get() as { pieces: number };
  return c.json({ completed, cancelled, errored, piecesCut: pieces });
});

// Public leaderboard endpoint (for the dashboard UI)
app.get("/leaderboard", (c) => {
  const rows = db
    .query("SELECT id, name, status, total_earnings FROM franchisees ORDER BY total_earnings DESC")
    .all() as Array<{
    id: string;
    name: string;
    status: string;
    total_earnings: number;
  }>;
  return c.json(
    rows.map((f) => ({
      id: f.id,
      name: f.name,
      status: f.status,
      totalEarnings: f.total_earnings / 100,
    })),
  );
});

// Routes
app.route("/", franchiseeRoutes(db));
app.route("/", orderRoutes(db));
app.route("/", sseRoutes(db));
app.route("/", adminRoutes(db));

export default app;
