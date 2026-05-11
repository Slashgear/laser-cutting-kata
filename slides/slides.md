---
theme: default
title: "⚡ Laser Cutting Kata"
highlighter: shiki
lineNumbers: false
transition: slide-left
layout: cover
background: "#0a0a0a"
class: "text-white"
fonts:
  mono: "JetBrains Mono"
controls: false
---

<h1 style="color:#f97316;font-size:3rem">⚡ Laser Cutting Kata</h1>

<p style="color:#aaa;font-size:1.2rem;margin-top:1rem">
  Code your franchise. Climb the leaderboard.
</p>

<div style="position:absolute;bottom:2rem;right:2rem;color:#555;font-size:0.9rem">
  {{ $env.startTime }} → {{ $env.endTime }}
</div>

---
layout: default
---

# 🏭 The big picture

<div style="display:grid;grid-template-columns:1fr 1fr;gap:2rem;margin-top:1.5rem">

<div>

**The server** continuously publishes **cutting orders**.

Each order contains:
- a **support board** (width × height)
- a list of **pieces** to cut from it
- a **deadline** and **penalties**

</div>

<div>

**Your program** must:
1. Spot an interesting order
2. Claim it before anyone else
3. Compute where to place every piece
4. Submit the cutting plan in time
5. Collect the earnings

</div>

</div>

<div style="margin-top:2rem;padding:0.8rem;background:#111;border:1px solid #f97316;border-radius:6px;font-size:0.95rem">
🏆 All teams share the same server — it's a live competition. Every second counts.
</div>

---
layout: default
---

# 🏭 The game

You run a **laser cutting franchise**.

The server continuously publishes **orders** — each order describes a **support board** to cut and the **pieces** that must fit on it.

Your program must:

- 📋 **List** available orders
- ✋ **Claim** one order at a time
- 📐 **Submit a cutting plan** — the coordinates of every piece on the support
- 💰 **Collect** your earnings (and avoid penalties)
- 🏆 **Climb** the leaderboard

---
layout: default
---

# 🔌 Connecting to the API

**Base URL:** <code style="color:#f97316">{{ $env.baseUrl }}</code>

**Option A — Web interface (quickest start)**

Open <code style="color:#f97316">{{ $env.baseUrl }}/player</code> in your browser — register your team, browse orders, and submit plans visually.

**Option B — HTTP API**

```http
POST /franchisees
Content-Type: application/json

{ "id": "my-team", "name": "The Cutters" }
```

→ You receive a `token`. Use it on every request:

```http
Authorization: Bearer <your-token>
```

📖 Interactive docs: <code style="color:#f97316">{{ $env.baseUrl }}/docs</code>

---
layout: default
---

# 📦 Order anatomy

```json
{
  "id": "...",
  "category": "normal",
  "supportW": 400,
  "supportH": 300,
  "unit": "mm",
  "deadline": "2026-05-11T15:30:00.000Z",
  "pieces": [
    { "id": "...", "pieceW": 80, "pieceH": 60, "qty": 3, "gainPerPiece": 12.5 },
    { "id": "...", "pieceW": 50, "pieceH": 40, "qty": 5, "gainPerPiece": 8.0 }
  ],
  "errorPenalty": 25,
  "delayPenalty": 40
}
```

- `supportW × supportH` → the available cutting surface
- `qty` copies of each piece must be placed
- `gainPerPiece` → earnings per correctly placed piece
- `errorPenalty` / `delayPenalty` → the two penalties

---
layout: default
---

# 📐 The cutting plan

Place **every piece** on the support and submit.

```json
POST /orders/{id}/cutting-plan
{
  "placements": [
    { "pieceId": "...", "x": 0,   "y": 0,  "flipped": false },
    { "pieceId": "...", "x": 80,  "y": 0,  "flipped": false },
    { "pieceId": "...", "x": 160, "y": 0,  "flipped": true  }
  ]
}
```

**Rules:**
- ✅ `x ≥ 0`, `y ≥ 0`
- ✅ `x + w ≤ supportW` and `y + h ≤ supportH`
- ✅ No two pieces may overlap
- 🔄 `flipped: true` → width and height are swapped

---
layout: default
---

# 💰 Earnings & penalties

Each piece placed correctly earns you `gainPerPiece`.

**`errorPenalty`** — deducted if any piece exceeds the support bounds

**`delayPenalty`** — deducted if cutting finishes after the deadline

**`delayPenalty`** — also deducted if you **cancel** an order you already claimed

<div style="margin-top:1rem;padding:0.8rem;background:#1a0a0a;border:1px solid #7f1d1d;border-radius:6px">
⚠️ <strong>Premium traps</strong> — very attractive gain, but cancellation penalty is <em>ruinous</em>.
Only claim if you're confident you can fit all the pieces.
</div>

---
layout: default
---

# 🏅 Status tiers

Your status updates automatically after every validation based on your rank.

<div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:1rem;margin-top:1.5rem">

<div style="padding:1rem;background:#111;border:1px solid #854d0e;border-radius:8px">
  <div style="color:#facc15;font-weight:bold;font-size:1.1rem">👑 Premium</div>
  <div style="color:#aaa;font-size:0.85rem;margin-top:0.5rem">Top of the leaderboard</div>
  <ul style="color:#ccc;font-size:0.8rem;margin-top:0.5rem">
    <li>Access to premium orders</li>
    <li>High earnings</li>
    <li>Heavy penalties</li>
  </ul>
</div>

<div style="padding:1rem;background:#111;border:1px solid #333;border-radius:8px">
  <div style="color:#e0e0e0;font-weight:bold;font-size:1.1rem">⚙️ Normal</div>
  <div style="color:#aaa;font-size:0.85rem;margin-top:0.5rem">Mid-table</div>
  <ul style="color:#ccc;font-size:0.8rem;margin-top:0.5rem">
    <li>Standard orders only</li>
    <li>Balanced risk/reward</li>
    <li>Good starting point</li>
  </ul>
</div>

<div style="padding:1rem;background:#111;border:1px solid #164e63;border-radius:8px">
  <div style="color:#38bdf8;font-weight:bold;font-size:1.1rem">💙 Low-cost</div>
  <div style="color:#aaa;font-size:0.85rem;margin-top:0.5rem">Bottom of the leaderboard</div>
  <ul style="color:#ccc;font-size:0.8rem;margin-top:0.5rem">
    <li>Exclusive low-cost orders</li>
    <li>2–3× normal gain</li>
    <li>Catch-up bonus 🎯</li>
  </ul>
</div>

</div>

---
layout: default
---

# 💡 Practical tips

**Use the SSE stream** instead of polling `GET /orders`

```http
GET /stream/orders          ← new orders pushed in real time
Authorization: Bearer <token>
```

**Calculate before claiming** — you have a limited window to submit your plan after claiming. Miss it and the order is cancelled: you pay the penalty.

**Invest in your laser** — `POST /me/upgrade` for ×1.5 → ×2.5 → ×4. Pays off quickly on large orders.

**Check `GET /me`** — `effectiveLaserSpeed` gives you your exact current speed to use in time calculations.

**Watch out for impossible orders** — if total piece area > support area, it's a trap. Cancelling costs you the `delayPenalty`.

**Generate your HTTP client** from the OpenAPI spec — most languages have a generator:
<code style="color:#f97316">{{ $env.baseUrl }}/openapi.yaml</code>

`openapi-generator`, `oapi-codegen` (Go), `progenitor` (Rust), `kiota` (TS/PHP/…)

---
layout: default
---

# 📅 Session schedule

<div style="display:grid;grid-template-columns:auto 1fr;gap:0.5rem 1.5rem;align-items:start;margin-top:1rem">

<div style="color:#f97316;font-weight:bold">{{ $env.startTime }}</div>
<div>
  <strong>Phase 1 — Discovery</strong><br>
  <span style="color:#aaa;font-size:0.85rem">Easy orders, 1 piece type, low density. Get familiar with the API.</span>
</div>

<div style="color:#f97316;font-weight:bold">{{ $env.phase2Time }}</div>
<div>
  <strong>Phase 2 — Escalation</strong><br>
  <span style="color:#aaa;font-size:0.85rem">50–75% density, first premium and low-cost orders. Time to optimise your placement.</span>
</div>

<div style="color:#f97316;font-weight:bold">{{ $env.phase3Time }}</div>
<div>
  <strong>Phase 3 — Endgame</strong><br>
  <span style="color:#aaa;font-size:0.85rem">80–97% density, hard orders only. A solid algorithm is required.</span>
</div>

<div style="color:#ef4444;font-weight:bold">{{ $env.endTime }}</div>
<div>
  <strong>🏁 End</strong><br>
  <span style="color:#aaa;font-size:0.85rem">Final leaderboard freezes. Best solutions demo.</span>
</div>

</div>

---
layout: cover
background: "#0a0a0a"
class: "text-white text-center"
---

# 🚀 Let's go!

<br>

<div style="font-size:1.4rem;margin-bottom:1rem">
  Server: <code style="color:#f97316;background:#1a1a1a;padding:0.3rem 0.8rem;border-radius:6px">{{ $env.baseUrl }}</code>
</div>

<div style="font-size:1rem;color:#aaa;margin-bottom:2rem">
  Player UI: <code style="color:#888">{{ $env.baseUrl }}/player</code> &nbsp;·&nbsp; API docs: <code style="color:#888">{{ $env.baseUrl }}/docs</code>
</div>

```http
POST {{ $env.baseUrl }}/franchisees
Content-Type: application/json

{ "id": "my-team", "name": "My Team" }
```

<div style="margin-top:2rem;color:#555;font-size:0.85rem">
  {{ $env.startTime }} → {{ $env.endTime }}
</div>
