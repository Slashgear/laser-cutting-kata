import type { Database } from "bun:sqlite";

export type OrderRow = {
  id: string;
  category: string;
  support_w: number;
  support_h: number;
  unit: string;
  deadline: number;
  error_penalty: number;
  delay_penalty: number;
  status: string;
  claimed_by: string | null;
  max_response_ts: number | null;
  cutting_ends_at: number | null;
  created_at: number;
};

export type PieceRow = {
  id: string;
  order_id: string;
  piece_w: number;
  piece_h: number;
  qty: number;
  gain_per_piece: number;
  sort_index: number;
};

export function rowToOrder(row: OrderRow, pieces: PieceRow[]) {
  return {
    id: row.id,
    category: row.category,
    supportW: row.support_w,
    supportH: row.support_h,
    unit: row.unit,
    pieces: pieces.map((p) => ({
      id: p.id,
      pieceW: p.piece_w,
      pieceH: p.piece_h,
      qty: p.qty,
      gainPerPiece: p.gain_per_piece / 100,
    })),
    deadline: new Date(row.deadline).toISOString(),
    errorPenalty: row.error_penalty / 100,
    delayPenalty: row.delay_penalty / 100,
    status: row.status,
    claimedBy: row.claimed_by,
    cuttingEndsAt: row.cutting_ends_at ? new Date(row.cutting_ends_at).toISOString() : null,
    createdAt: new Date(row.created_at).toISOString(),
  };
}

// Batch-fetch pieces for many orders to avoid N+1
export function mapManyOrders(db: Database, rows: OrderRow[]) {
  if (rows.length === 0) return [];
  const placeholders = rows.map(() => "?").join(",");
  const ids = rows.map((r) => r.id);
  const pieces = db
    .query(
      `SELECT * FROM order_pieces WHERE order_id IN (${placeholders}) ORDER BY order_id, sort_index`,
    )
    .all(...ids) as PieceRow[];
  const byOrder = new Map<string, PieceRow[]>();
  for (const p of pieces) {
    if (!byOrder.has(p.order_id)) byOrder.set(p.order_id, []);
    byOrder.get(p.order_id)!.push(p);
  }
  return rows.map((row) => rowToOrder(row, byOrder.get(row.id) ?? []));
}

// Fetch a single order with its pieces
export function fetchOrderById(db: Database, id: string) {
  const row = db.query("SELECT * FROM orders WHERE id = ?").get(id) as OrderRow | null;
  if (!row) return null;
  const pieces = db
    .query("SELECT * FROM order_pieces WHERE order_id = ? ORDER BY sort_index")
    .all(id) as PieceRow[];
  return rowToOrder(row, pieces);
}

// Fetch pieces for a given order (raw rows)
export function fetchPieces(db: Database, orderId: string): PieceRow[] {
  return db
    .query("SELECT * FROM order_pieces WHERE order_id = ? ORDER BY sort_index")
    .all(orderId) as PieceRow[];
}
