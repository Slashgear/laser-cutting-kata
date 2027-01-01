# Laser Cutting Kata

A laser cutting competition backend. Players ("franchisee cutters") compete to fulfill metal cutting orders — each order contains multiple piece types, each with its own dimensions and gain. Players earn money, buy laser upgrades, and climb a live ranking.

## Concept

A central server publishes cutting orders into a backlog. Franchisees browse available orders, claim one, submit a cutting plan (x, y placement per piece type), and receive a scored result when the laser finishes. Gains and penalties drive a ranking that updates after every cut.

## Stack

- **Runtime**: [Bun](https://bun.sh)
- **HTTP framework**: [Hono](https://hono.dev) (built-in SSE)
- **Database**: SQLite via `bun:sqlite` — no ORM, raw SQL with prepared statements
- **OpenAPI**: Spec-first — `openapi.yaml` → generated TypeScript types
- **Validation**: Zod

---

## Running the project

### Local (dev)

```bash
bun install
bun run generate   # generate types from openapi.yaml
bun run dev        # dev server with hot reload on :3000
```

The server starts on port `3000` by default. Set `PORT` to override.

### Docker

```bash
docker build -t laser-cutting-kata .
docker run -p 3000:3000 -v laser-data:/data laser-cutting-kata
```

The image uses a two-stage build: Bun compiles `index.ts` into a standalone binary (no Bun runtime needed at run time), then copies it alongside the static assets into a `debian:bookworm-slim` base.

The SQLite database is stored at `/data/laser.db` inside the container. Mount a named volume (or a host path) on `/data` to persist it across restarts.

| Variable | Default | Description |
|----------|---------|-------------|
| `PORT` | `3000` | HTTP port |
| `DB_PATH` | `/data/laser.db` | SQLite database path |
| `ADMIN_TOKEN` | `admin-secret` | Admin bearer token (written to DB on first start) |
| `BASE_URL` | _(request origin)_ | Public base URL of the server — injected into the Swagger UI and player client-setup snippets. Set this when running behind a reverse proxy or when the server IP differs from `localhost`. |

---

## Organizer setup

Everything goes through `/admin/*` endpoints (or the `/admin` web UI). All admin routes require the `admin-secret` bearer token — configurable via `PUT /admin/config`.

### 1. Open the admin UI

```
http://localhost:3000/admin
```

Tabs: **Orders** (inject presets or custom orders), **Config** (tuning, scheduler), **Franchisees** (view tokens).

### 2. Tune the game parameters

```bash
curl -X PUT http://localhost:3000/admin/config \
  -H "Authorization: Bearer admin-secret" \
  -H "Content-Type: application/json" \
  -d '{
    "laserSpeed": 10,
    "cronSchedule": "*/30 * * * * *",
    "premiumPct": 20,
    "lowcostPct": 20,
    "orderVolumeMin": 1,
    "orderVolumeMax": 3,
    "claimTimeoutSecs": 300
  }'
```

| Field | Description |
|-------|-------------|
| `laserSpeed` | Units per second. Controls how long each cut takes. |
| `cronSchedule` | When to auto-generate orders. Supports `*/N * * * * *` (seconds) and `*/N * * * *` (minutes). |
| `premiumPct` | Top X% of franchisees by earnings → premium status. |
| `lowcostPct` | Bottom X% → low-cost status. |
| `orderVolumeMin/Max` | Range of orders generated per cron tick. |
| `claimTimeoutSecs` | Seconds after claiming before the plan deadline expires if no `maxResponseTimestamp` is set. |

### 3. Define the order sequence (optional)

By default the scheduler generates random orders. To run a **controlled kata scenario**, create a `scenario.json` at the project root:

```json
[
  {
    "at": 0,
    "category": "normal",
    "supportW": 300, "supportH": 200, "unit": "mm",
    "pieces": [
      { "pieceW": 80, "pieceH": 60, "qty": 3, "gainPerPiece": 20 },
      { "pieceW": 40, "pieceH": 40, "qty": 2, "gainPerPiece": 10 }
    ],
    "deadlineSecs": 120,
    "errorPenalty": 15, "delayPenalty": 10
  }
]
```

| Field | Description |
|-------|-------------|
| `at` | Seconds from scheduler start when this order is injected |
| `pieces` | Array of piece types, each with `pieceW`, `pieceH`, `qty`, `gainPerPiece` |
| `deadlineSecs` | Order deadline in seconds from injection time |
| `category` | `normal` (visible to all) or `premium` (premium franchisees only) |

A copy with example orders is available in `scenario.example.json`.

### 4. Start the order scheduler

```bash
curl -X POST http://localhost:3000/admin/scheduler/start \
  -H "Authorization: Bearer admin-secret"
```

Stop it with `POST /admin/scheduler/stop`.

### 5. Inject orders manually

```bash
curl -X POST http://localhost:3000/admin/orders \
  -H "Authorization: Bearer admin-secret" \
  -H "Content-Type: application/json" \
  -d '[{
    "category": "normal",
    "supportW": 300, "supportH": 200, "unit": "mm",
    "pieces": [{ "pieceW": 80, "pieceH": 60, "qty": 5, "gainPerPiece": 20 }],
    "deadline": "2026-01-01T12:00:00Z",
    "errorPenalty": 15, "delayPenalty": 10
  }]'
```

### 6. Open the accounting dashboard

```
http://localhost:3000/dashboard
```

Live view — no auth required. Shows:
- **Event feed** — real-time stream of order lifecycle events (new, claimed, cutting, completed, cancelled, tier changes)
- **Earnings curves chart** — cumulative earnings per franchisee over time
- **Session stats** — total orders validated/cancelled, orders with errors, pieces cut
- **Leaderboard** — franchisees ranked by cumulative earnings with tier badges

### 7. Run the intro presentation (optional)

The `slides/` directory contains a [Slidev](https://sli.dev) deck for the kata kickoff — game rules, API walkthrough, scoring, and session schedule.

```bash
cp slides/.env.example slides/.env
# edit slides/.env: set VITE_BASE_URL, VITE_START_TIME, VITE_END_TIME
cd slides && bun install && bun run dev
```

The deck is served on `http://localhost:3030` with hot reload.

| Variable | Example | Description |
|----------|---------|-------------|
| `VITE_BASE_URL` | `http://192.168.1.100:3000` | Game server URL shown on every URL slide |
| `VITE_START_TIME` | `14:00` | Session start time shown on intro and timeline |
| `VITE_END_TIME` | `17:00` | Session end time |

To build a static export for offline use:

```bash
bun run build    # → dist/
bun run export   # → PDF
```

---

## Player guide

### Option A — Web interface

```
http://localhost:3000/player
```

- **Register** with an ID and a name, or paste an existing token to reconnect.
- **Browse orders** — live list updated via SSE. Expired or completed orders are hidden.
- **Claim** an order — set your plan submission deadline (`maxResponseTimestamp`).
- **Submit a cutting plan** — position each piece type (x, y) on the support using the visual editor. Each piece rectangle is shown in a different color; it turns red if out of bounds.
- **Wait** — a countdown shows remaining laser time. The interface is locked while cutting.
- **See the result** — gain or loss, new tier status, and your neighbours in the ranking.
- **Buy laser upgrades** — spend earnings to increase your laser speed (Bronze ×1.5 / Silver ×2.5 / Gold ×4).

### Option B — HTTP API

#### Register

```bash
curl -X POST http://localhost:3000/franchisees \
  -H "Content-Type: application/json" \
  -d '{"id": "team-alpha", "name": "Alpha Cutters"}'
# → { "token": "...", "franchisee": { ... } }
```

Store the token — it authenticates every subsequent request.

#### List available orders

```bash
curl http://localhost:3000/orders \
  -H "Authorization: Bearer <token>"
```

Premium orders are only visible to franchisees with `premium` status. Each order has a `pieces` array with `{ id, pieceW, pieceH, qty, gainPerPiece }`.

#### Stream orders in real time

```
GET /stream/orders?token=<token>
```

Events: `snapshot` (initial list on connect), `order.new`, `status.changed`, `order.completed`.

#### Claim an order

```bash
curl -X POST http://localhost:3000/orders/<id>/claim \
  -H "Authorization: Bearer <token>" \
  -H "Content-Type: application/json" \
  -d '{ "maxResponseTimestamp": "2026-01-01T11:30:00Z" }'
```

`maxResponseTimestamp` is the deadline to submit your cutting plan. Miss it and the claim is auto-cancelled with the delay penalty.

#### Submit the cutting plan

```bash
curl -X POST http://localhost:3000/orders/<id>/cutting-plan \
  -H "Authorization: Bearer <token>" \
  -H "Content-Type: application/json" \
  -d '{
    "placements": [
      { "pieceId": "<uuid>", "x": 10, "y": 10 },
      { "pieceId": "<uuid>", "x": 120, "y": 10 }
    ]
  }'
```

Every piece type in the order must have exactly one placement. `x` and `y` are the top-left corner of the piece rectangle on the support.

Once submitted, the laser starts and no further commands are accepted until it finishes. The result is pushed as an `order.completed` SSE event on `/stream/orders`.

#### Cancel a claim

```bash
curl -X DELETE http://localhost:3000/orders/<id>/claim \
  -H "Authorization: Bearer <token>"
```

Only possible before the cutting plan is submitted. The delay penalty is applied immediately.

#### Buy a laser upgrade

```bash
curl -X POST http://localhost:3000/me/upgrade \
  -H "Authorization: Bearer <token>"
```

Upgrades in order: Base (free, ×1.0) → Bronze ($500, ×1.5) → Silver ($2000, ×2.5) → Gold ($5000, ×4.0).

---

## Business rules

### Cutting time
```
cutting_time_seconds = SUM(qty × 2 × (piece_w + piece_h)) / effective_laser_speed
```

`effective_laser_speed = laser_speed × upgrade_multiplier`

### Final gain
```
gain = SUM(qty × gain_per_piece)
     - error_penalty    (if any piece rectangle exceeds the support bounds)
     - delay_penalty    (if cutting completes after the order deadline)
```

### Rectangle validation
Valid if: `x >= 0 && y >= 0 && x + piece_w <= support_w && y + piece_h <= support_h`

### Status tiers
Recalculated after every cut validation, based on cumulative earnings ranking:

| Tier | Threshold | Benefit |
|------|-----------|---------|
| **Premium** | Top `premiumPct`% | Access to premium orders |
| **Normal** | Middle | Standard orders only |
| **Low-cost** | Bottom `lowcostPct`% | Standard orders only |

### Constraints
- One active order per franchisee at a time.
- Once cutting starts, no commands are accepted until the cut completes.
- Missing the `maxResponseTimestamp` deadline triggers an auto-cancel with the delay penalty.

---

## Web UIs

| URL | Auth | Description |
|-----|------|-------------|
| `/dashboard` | — | Event feed, earnings curves, session stats, leaderboard |
| `/player` | — | Full game flow — register, claim, plan, cutting visualizer, result |
| `/visualizer` | — | Canvas view of active cutting plans with animated laser |
| `/docs` | — | Swagger UI — interactive API documentation |
| `/admin` | admin | Inject orders, configure game, manage franchisees |
| `/openapi.yaml` | — | Raw OpenAPI spec |

### `/visualizer`

- Left sidebar lists active orders. Click one to select.
- The canvas renders the support with each piece type overlaid in a distinct color (green if valid, red if out of bounds).
- The laser beam animates across all pieces for the duration of the cut. **The beam color reflects the franchisee's upgrade level** (blue = base, bronze, silver, gold).
- Zoom in/out and fit controls. Updates live via SSE — no refresh needed.

### `/player`

The player page contains its own embedded cutting visualizer: when a cut is in progress, the canvas and animated laser beam appear directly in the player interface — no need to navigate away.

Each tab has its own URL (`/player/orders`, `/player/leaderboard`, `/player/client`, …) — tabs are deep-linkable and the browser back button works.

---

## Key endpoints

| Method | Path | Auth | Description |
|--------|------|------|-------------|
| `POST` | `/franchisees` | — | Register → bearer token |
| `GET` | `/me` | player | Current profile (earnings, upgrade, active order) |
| `GET` | `/orders` | player | Available orders (filtered by tier) |
| `POST` | `/orders/{id}/claim` | player | Claim an order |
| `POST` | `/orders/{id}/cutting-plan` | player | Submit cutting plan |
| `GET` | `/orders/{id}/cutting-plan` | — | Retrieve plan (traceability) |
| `DELETE` | `/orders/{id}/claim` | player | Cancel claim (penalty applies) |
| `POST` | `/me/upgrade` | player | Buy next laser upgrade |
| `GET` | `/stream/orders` | player | SSE — orders + status changes + results |
| `GET` | `/stream/dashboard` | — | SSE — full backlog state |
| `GET/PUT` | `/admin/config` | admin | Game configuration |
| `POST` | `/admin/orders` | admin | Inject orders manually |
| `POST` | `/admin/scheduler/start` | admin | Start order scheduler |
| `POST` | `/admin/scheduler/stop` | admin | Stop order scheduler |

See `openapi.yaml` or `/docs` for the full contract.

## License

[WTFPL](LICENSE) — do what the fuck you want to.
