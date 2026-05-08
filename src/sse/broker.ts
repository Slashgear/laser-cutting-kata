type Role = "franchisee" | "dashboard";

type Connection = {
  id: string;
  write: (data: string) => void;
  franchiseeId: string | null;
  role: Role;
};

const connections = new Map<string, Connection>();
let heartbeatHandle: ReturnType<typeof setInterval> | null = null;

function startHeartbeat(): void {
  if (heartbeatHandle !== null) return;
  heartbeatHandle = setInterval(() => {
    for (const conn of connections.values()) {
      try {
        conn.write(": heartbeat\n\n");
      } catch {
        connections.delete(conn.id);
      }
    }
  }, 15_000);
}

export function register(
  write: (data: string) => void,
  franchiseeId: string | null,
  role: Role,
): string {
  const id = crypto.randomUUID();
  connections.set(id, { id, write, franchiseeId, role });
  startHeartbeat();
  return id;
}

export function unregister(connectionId: string): void {
  connections.delete(connectionId);
}

export type SseEvent =
  | { type: "order.new"; payload: object }
  | { type: "order.claimed"; payload: object }
  | { type: "order.cutting_started"; payload: object }
  | { type: "order.completed"; payload: object }
  | { type: "order.cancelled"; payload: object }
  | { type: "status.changed"; payload: object };

function encode(event: SseEvent): string {
  return `event: ${event.type}\ndata: ${JSON.stringify(event.payload)}\n\n`;
}

export function emit(event: SseEvent, filter: (conn: Connection) => boolean = () => true): void {
  const message = encode(event);
  for (const conn of connections.values()) {
    if (!filter(conn)) continue;
    try {
      conn.write(message);
    } catch {
      connections.delete(conn.id);
    }
  }
}

export function emitToFranchisee(event: SseEvent, franchiseeId: string): void {
  emit(event, (conn) => conn.franchiseeId === franchiseeId);
}

export function emitToDashboards(event: SseEvent): void {
  emit(event, (conn) => conn.role === "dashboard");
}

export function emitToEligibleFranchisees(event: SseEvent, eligibleIds: Set<string>): void {
  emit(
    event,
    (conn) =>
      conn.role === "franchisee" &&
      conn.franchiseeId !== null &&
      eligibleIds.has(conn.franchiseeId),
  );
}
