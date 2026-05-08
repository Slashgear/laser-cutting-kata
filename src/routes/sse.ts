import { Hono } from "hono";
import { streamSSE } from "hono/streaming";
import type { Database } from "bun:sqlite";
import type { AppEnv } from "../index";
import { register, unregister } from "../sse/broker";
import { type OrderRow, mapManyOrders } from "../db/mappers";

export function sseRoutes(db: Database) {
  const app = new Hono<AppEnv>();

  app.get("/stream/orders", async (c) => {
    // EventSource (browser) cannot set Authorization headers — accept token via query param too
    let franchisee = c.get("franchisee");
    if (!franchisee) {
      const queryToken = c.req.query("token");
      if (queryToken) {
        const row = db
          .query("SELECT id, status FROM franchisees WHERE token = ?")
          .get(queryToken) as { id: string; status: string } | null;
        franchisee = row;
      }
    }
    if (!franchisee) return c.json({ error: "Unauthorized" }, 401);

    return streamSSE(c, async (stream) => {
      const write = (raw: string) => stream.write(raw);
      const connId = register(write, franchisee.id, "franchisee");

      // Send visible pending orders as initial snapshot
      const pendingOrders =
        franchisee.status === "premium"
          ? (db
              .query("SELECT * FROM orders WHERE status = 'pending' ORDER BY created_at ASC")
              .all() as OrderRow[])
          : (db
              .query(
                "SELECT * FROM orders WHERE status = 'pending' AND category = 'normal' ORDER BY created_at ASC",
              )
              .all() as OrderRow[]);

      await stream.writeSSE({
        event: "snapshot",
        data: JSON.stringify(mapManyOrders(db, pendingOrders)),
      });

      const hb = setInterval(() => {
        stream.writeSSE({ event: "heartbeat", data: "{}" }).catch(() => clearInterval(hb));
      }, 8_000);

      await new Promise<void>((resolve) => {
        stream.onAbort(() => {
          clearInterval(hb);
          resolve();
        });
      });
      unregister(connId);
    });
  });

  app.get("/stream/dashboard", (c) => {
    return streamSSE(c, async (stream) => {
      const write = (raw: string) => stream.write(raw);
      const connId = register(write, null, "dashboard");

      // Send full backlog as initial snapshot (all non-completed/cancelled orders)
      const activeOrders = db
        .query(
          "SELECT * FROM orders WHERE status NOT IN ('completed', 'cancelled') ORDER BY created_at ASC",
        )
        .all() as OrderRow[];

      await stream.writeSSE({
        event: "snapshot",
        data: JSON.stringify(mapManyOrders(db, activeOrders)),
      });

      const hb = setInterval(() => {
        stream.writeSSE({ event: "heartbeat", data: "{}" }).catch(() => clearInterval(hb));
      }, 8_000);

      await new Promise<void>((resolve) => {
        stream.onAbort(() => {
          clearInterval(hb);
          resolve();
        });
      });
      unregister(connId);
    });
  });

  return app;
}
