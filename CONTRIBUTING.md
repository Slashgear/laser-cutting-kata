# Contributing

## Prerequisites

- [Bun](https://bun.sh) >= 1.1

## Setup

```bash
bun install
bun run generate   # generate TypeScript types from openapi.yaml
bun run dev        # starts the server with hot reload on :3000
```

## Docker build

```bash
docker build -t laser-cutting-kata .
docker run -p 3000:3000 -v laser-data:/data laser-cutting-kata
```

The `Dockerfile` uses a two-stage build:
1. **Builder** (`oven/bun:1`) — installs dependencies and compiles `index.ts` to a standalone binary via `bun build --compile`.
2. **Runtime** (`debian:bookworm-slim`) — copies the binary, `public/`, and `openapi.yaml`. No Bun runtime is required at run time.

The database lives at `DB_PATH` (default `/data/laser.db`). Mount `/data` as a volume to persist it.

## Project structure

```
openapi.yaml                  # API contract — single source of truth
scenario.example.json         # Example kata scenario
src/
├── generated/
│   └── api.d.ts              # Types generated from openapi.yaml (do not edit)
├── db/
│   ├── schema.ts             # SQLite table creation (all DDL lives here)
│   └── mappers.ts            # Row types, mapManyOrders, fetchOrderById, fetchPieces
├── domain/
│   ├── geometry.ts           # validateRectangle
│   ├── scoring.ts            # calculateCuttingTime, calculateGain
│   ├── status.ts             # recalculateStatuses (ranking-based tier assignment)
│   ├── upgrades.ts           # UPGRADES, upgradeMultiplier, nextUpgrade
│   └── cutting-timer.ts      # setTimeout wrappers for plan deadline + cutting completion
├── sse/
│   └── broker.ts             # SSE connection registry and broadcast helpers
├── scheduler/
│   ├── order-generator.ts    # Configurable internal cron (random orders)
│   └── scenario.ts           # Scenario-file based order injection
├── routes/
│   ├── franchisee.ts         # /franchisees, /me, /me/history, /me/upgrade
│   ├── orders.ts             # /orders, /orders/:id/claim, /orders/:id/cutting-plan
│   ├── sse.ts                # /stream/orders, /stream/dashboard
│   └── admin.ts              # /admin/config, /admin/orders, /admin/scheduler/*
├── views/
│   ├── Layout.tsx            # Shared HTML shell with nav and optional admin auth gate
│   ├── Dashboard.tsx         # /dashboard — order backlog + earnings curves chart
│   ├── DocsView.tsx          # /docs — Swagger UI with shared nav
│   ├── Player.tsx            # /player/:tab — register, claim, plan, upgrades, history, client setup
│   ├── Admin.tsx             # /admin — inject orders, config, franchisee list
│   └── Visualizer.tsx        # /visualizer — canvas view of active cutting plans
├── tests/
│   └── integration.test.ts   # Full-stack tests against in-memory SQLite
└── index.ts                  # Hono app bootstrap, middleware, route mounting
public/
├── js/
│   ├── player.js             # Player UI (SSE client, claim/plan/upgrades flow)
│   ├── dashboard.js          # Dashboard UI (SSE client, chart rendering)
│   ├── admin.js              # Admin UI (presets, config, franchisees)
│   └── visualizer.js         # Visualizer UI (canvas + laser animation)
└── favicon.ico
slides/
├── slides.md                 # Slidev deck (game rules, API walkthrough, schedule)
├── setup/main.ts             # Injects $env global (baseUrl, startTime, endTime)
├── .env.example              # Template — copy to .env and fill in before presenting
└── package.json              # @slidev/cli — run independently of the main project
```

### Running the slides

```bash
cp slides/.env.example slides/.env   # configure VITE_BASE_URL / VITE_START_TIME / VITE_END_TIME
cd slides && bun install && bun run dev
```

The deck is served on `http://localhost:3030`. It has its own `package.json` and is built/run independently of the main Bun project.

## Database schema

| Table | Purpose |
|-------|---------|
| `franchisees` | Players: id, name, token, status, total_earnings, current_order_id, laser_upgrade |
| `orders` | Cutting orders: support dimensions, deadline, penalties, status, claimed_by |
| `order_pieces` | One row per piece type per order: piece_w, piece_h, qty, gain_per_piece |
| `cutting_plans` | One row per submitted plan: order_id, franchisee_id, submitted_at |
| `cutting_plan_placements` | One row per piece per plan: order_id, piece_id, rect_x, rect_y |
| `transactions` | Financial history: gain, error_penalty, delay_penalty, upgrade entries |
| `admin_config` | Single-row runtime config |

## Workflow

### API changes start in `openapi.yaml`

The project is spec-first. Any new endpoint or schema change goes into `openapi.yaml` first, then:

```bash
bun run generate   # regenerate src/generated/api.d.ts
```

Never edit `src/generated/` by hand.

### Implementation order for a new feature

1. Update `openapi.yaml`
2. Run `bun run generate`
3. Add domain logic in `src/domain/` (pure functions, no HTTP/DB)
4. Implement the route in `src/routes/` (thin handler: parse → domain → DB → SSE)
5. Emit SSE events via `broker.ts` if the feature changes shared state

## Key conventions

- **Multi-piece orders** — each order has 1–N piece types in `order_pieces`. The cutting plan contains one `(x, y)` placement per piece type in `cutting_plan_placements`.
- **Laser upgrades** — speed multiplier from `franchisees.laser_upgrade` (0=base, 1=bronze ×1.5, 2=silver ×2.5, 3=gold ×4.0). Applied in cutting time calculation.
- **One cut at a time per franchisee** — enforced via `franchisees.current_order_id`.
- **Status recalculation** happens synchronously after every cut validation and after cancellations.
- **SSE events** are the only push mechanism — no polling endpoints for live state.
- **Rectangle validation** is `x >= 0 && y >= 0 && x + piece_w <= support_w && y + piece_h <= support_h`. Applied per piece. If any piece is invalid, the `error_penalty` is deducted.
- **Admin auth** — the admin token is stored in `admin_config.admin_token` (default: `admin-secret`). Only the `/admin` page requires it via a client-side gate (`localStorage.admin_token`). Dashboard and Visualizer are public.

## SSE events

| Event | Stream | Trigger | Payload |
|-------|--------|---------|---------|
| `order.new` | `/stream/orders` | New order enters backlog | Full order object |
| `status.changed` | `/stream/orders` | Franchisee changes tier | `{ franchiseeId, oldStatus, newStatus }` |
| `order.completed` | `/stream/orders` | Cut validated | `{ orderId, gain, hadError, wasLate, newStatus, totalEarnings, ... }` |
| `order.new` | `/stream/dashboard` | Same as above | Full order object |
| `order.claimed` | `/stream/dashboard` | Franchisee claims | `{ orderId, franchiseeId }` |
| `order.cutting_started` | `/stream/dashboard` | Plan submitted | `{ orderId, franchiseeId, cuttingEndsAt, laserUpgrade }` |
| `order.completed` | `/stream/dashboard` | Cut validated | `{ orderId, franchiseeId, gain }` |
| `order.cancelled` | `/stream/dashboard` | Claim cancelled | `{ orderId }` |
| `status.changed` | `/stream/dashboard` | Franchisee changes tier | `{ franchiseeId, oldStatus, newStatus }` |

## Available scripts

| Script | Description |
|--------|-------------|
| `bun run dev` | Dev server with hot reload |
| `bun run generate` | Regenerate types from `openapi.yaml` |
| `bun run build` | Production build |
| `bun test` | Run tests |
| `bun run lint` | Lint with oxlint |
| `bun run lint:fix` | Lint and auto-fix |
| `bun run fmt` | Format with oxfmt |
| `bun run fmt:check` | Check formatting without writing |

## Testing

Integration tests run against a real SQLite database (in-memory, created fresh per test). Do not mock the database.

```bash
bun test
bun test --watch
```
