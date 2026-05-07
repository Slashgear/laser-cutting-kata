# CLAUDE.md

## Project overview

Laser cutting competition backend. A central server manages cutting orders; players (franchisees) claim orders, submit cutting plans, and receive scored results. Built with Bun + Hono + SQLite.

## Commands

```bash
bun run dev        # start dev server (hot reload)
bun run generate   # regenerate types from openapi.yaml
bun test           # run integration tests
```

## Architecture

**Spec-first OpenAPI**: `openapi.yaml` is the single source of truth for the API contract. Always update it before implementing a route. Run `bun run generate` to sync types.

**SQLite via `bun:sqlite`**: Single file database. Schema in `src/db/schema.ts`. No ORM — use raw SQL with prepared statements.

**SSE broker** (`src/sse/broker.ts`): Maintains a registry of open SSE connections tagged by franchisee ID and role. Use `broker.broadcast()` to push events — never add polling endpoints for live state.

**Domain layer** (`src/domain/`): Pure functions, no HTTP concerns. Routes call domain functions; domain functions call the database.

## Key business rules

### Cutting time
```
cutting_time_seconds = (quantity × 2 × (piece_w + piece_h)) / laser_speed
```
`laser_speed` comes from `admin_config` table.

### Gain calculation (triggered at `cutting_ends_at`)
```
gain = quantity × gain_per_piece
     − error_penalty    (rectangle out of support bounds)
     − delay_penalty    (cutting_ends_at > order.deadline)
```

### Rectangle validation
Valid if: `x >= 0 && y >= 0 && x + piece_w <= support_w && y + piece_h <= support_h`

### Status tiers (recalculated after every validation)
Sort all franchisees by `total_earnings` DESC.  
Top `premium_pct`% → `premium`, bottom `lowcost_pct`% → `low-cost`, rest → `normal`.  
Percentages are stored in `admin_config`.

### Order visibility
- `category = premium` → visible only to `premium` franchisees
- `category = normal` → visible to all

### Concurrency constraint
A franchisee can only hold one active order at a time, enforced via `franchisees.current_order_id`. Set on claim, cleared on completion or cancellation.

## Database tables

| Table | Purpose |
|-------|---------|
| `franchisees` | Players: id, name, token, status, total_earnings, current_order_id |
| `orders` | Cutting orders: dimensions, quantities, deadlines, penalties, status |
| `cutting_plans` | Rectangle submitted per order (one shape per claim) |
| `transactions` | Financial history: gain, error_penalty, delay_penalty entries |
| `admin_config` | Runtime config: laser_speed, cron schedule, status thresholds |

## SSE events

| Event | Stream | Trigger |
|-------|--------|---------|
| `order.new` | `/stream/orders` | New order enters backlog (sent to eligible franchisees by status) |
| `status.changed` | `/stream/orders` | A franchisee changes tier after validation |
| `order.new` | `/stream/dashboard` | Same, but all orders regardless of category |
| `order.claimed` | `/stream/dashboard` | Franchisee claims an order |
| `order.completed` | `/stream/dashboard` | Cut validated |
| `order.cancelled` | `/stream/dashboard` | Franchisee cancels |

## Implementation order

When adding a new feature:
1. `openapi.yaml` → define the contract
2. `bun run generate` → sync types
3. `src/domain/` → pure business logic
4. `src/routes/` → HTTP handler using domain functions
5. `src/sse/broker.ts` → emit events if state changed

## What NOT to do

- Do not edit `src/generated/` manually
- Do not mock the database in tests — use an in-memory SQLite instance
- Do not add polling endpoints for state that is already pushed via SSE
- Do not put business logic in route handlers — keep routes thin