import type { Database } from "bun:sqlite";

export function applySchema(db: Database): void {
  db.run("PRAGMA journal_mode = WAL");
  db.run("PRAGMA foreign_keys = ON");
  db.run("PRAGMA synchronous = NORMAL");
  db.run("PRAGMA cache_size = -32000");
  db.run("PRAGMA mmap_size = 268435456");
  db.run("PRAGMA temp_store = MEMORY");

  db.run(`
    CREATE TABLE IF NOT EXISTS franchisees (
      id               TEXT PRIMARY KEY,
      name             TEXT NOT NULL,
      token            TEXT NOT NULL UNIQUE,
      status           TEXT NOT NULL DEFAULT 'normal',
      total_earnings   INTEGER NOT NULL DEFAULT 0,
      current_order_id TEXT REFERENCES orders(id) ON DELETE SET NULL,
      laser_upgrade    INTEGER NOT NULL DEFAULT 0
    )
  `);

  db.run(`
    CREATE TABLE IF NOT EXISTS orders (
      id              TEXT PRIMARY KEY,
      category        TEXT NOT NULL,
      support_w       REAL NOT NULL,
      support_h       REAL NOT NULL,
      unit            TEXT NOT NULL,
      deadline        INTEGER NOT NULL,
      error_penalty   INTEGER NOT NULL,
      delay_penalty   INTEGER NOT NULL,
      status          TEXT NOT NULL DEFAULT 'pending',
      claimed_by      TEXT,
      max_response_ts INTEGER,
      cutting_ends_at INTEGER,
      created_at      INTEGER NOT NULL,
      FOREIGN KEY (claimed_by) REFERENCES franchisees(id)
    )
  `);

  // One row per piece type within an order
  db.run(`
    CREATE TABLE IF NOT EXISTS order_pieces (
      id             TEXT PRIMARY KEY,
      order_id       TEXT NOT NULL,
      piece_w        REAL NOT NULL,
      piece_h        REAL NOT NULL,
      qty            INTEGER NOT NULL,
      gain_per_piece INTEGER NOT NULL,
      sort_index     INTEGER NOT NULL DEFAULT 0,
      FOREIGN KEY (order_id) REFERENCES orders(id)
    )
  `);

  db.run(`
    CREATE TABLE IF NOT EXISTS cutting_plans (
      order_id      TEXT PRIMARY KEY,
      franchisee_id TEXT NOT NULL,
      submitted_at  INTEGER NOT NULL,
      FOREIGN KEY (order_id) REFERENCES orders(id),
      FOREIGN KEY (franchisee_id) REFERENCES franchisees(id)
    )
  `);

  // One placement (x, y) per piece type per cutting plan
  db.run(`
    CREATE TABLE IF NOT EXISTS cutting_plan_placements (
      order_id   TEXT NOT NULL,
      piece_id   TEXT NOT NULL,
      copy_index INTEGER NOT NULL DEFAULT 0,
      rect_x     REAL NOT NULL,
      rect_y     REAL NOT NULL,
      flipped    INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (order_id, piece_id, copy_index),
      FOREIGN KEY (order_id) REFERENCES cutting_plans(order_id),
      FOREIGN KEY (piece_id) REFERENCES order_pieces(id)
    )
  `);

  db.run(`
    CREATE TABLE IF NOT EXISTS transactions (
      id             TEXT PRIMARY KEY,
      franchisee_id  TEXT NOT NULL,
      order_id       TEXT,
      amount         INTEGER NOT NULL,
      type           TEXT NOT NULL,
      created_at     INTEGER NOT NULL,
      FOREIGN KEY (franchisee_id) REFERENCES franchisees(id),
      FOREIGN KEY (order_id) REFERENCES orders(id)
    )
  `);

  db.run(`
    CREATE TABLE IF NOT EXISTS admin_config (
      id               INTEGER PRIMARY KEY DEFAULT 1,
      laser_speed      REAL NOT NULL DEFAULT 10,
      cron_schedule    TEXT NOT NULL DEFAULT '*/30 * * * * *',
      premium_pct      REAL NOT NULL DEFAULT 20,
      lowcost_pct      REAL NOT NULL DEFAULT 20,
      order_volume_min  INTEGER NOT NULL DEFAULT 1,
      order_volume_max  INTEGER NOT NULL DEFAULT 3,
      claim_timeout_secs INTEGER NOT NULL DEFAULT 300,
      admin_token       TEXT NOT NULL DEFAULT 'admin-secret',
      scheduler_running INTEGER NOT NULL DEFAULT 0
    )
  `);

  db.run("CREATE INDEX IF NOT EXISTS idx_orders_status          ON orders(status)");
  db.run("CREATE INDEX IF NOT EXISTS idx_orders_category_status ON orders(category, status)");
  db.run("CREATE INDEX IF NOT EXISTS idx_franchisees_status     ON franchisees(status)");
  db.run("CREATE INDEX IF NOT EXISTS idx_transactions_franchisee ON transactions(franchisee_id)");
  db.run("CREATE INDEX IF NOT EXISTS idx_order_pieces_order     ON order_pieces(order_id)");

  const adminToken = process.env.ADMIN_TOKEN ?? "admin-secret";
  db.run(`INSERT OR IGNORE INTO admin_config (id, admin_token) VALUES (1, ?)`, [adminToken]);
}
