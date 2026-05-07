# order-generator

Generate and inject one or more cutting orders into the laser cutting kata server from a natural-language description.

## How to invoke

The user provides a loose description of the order(s) they want. You translate it into valid `POST /admin/orders` payloads and send them.

Examples of what the user might say:
- "une commande normale avec 3 petites pièces faciles"
- "deux commandes premium difficiles, deadline serrée et grosse pénalité"
- "une commande piège : pièce plus grande que le support"

## Parameters to collect

If any of these are missing from the user's message, ask before proceeding — but keep questions short and grouped:

| Parameter | How to get it |
|-----------|--------------|
| **Endpoint URL** | Ask if not provided. Default suggestion: `http://localhost:3000` |
| **Admin token** | Ask if not provided. Default suggestion: `admin-secret` |
| **Order description** | Already in the user's message — interpret freely |

## Generating the payload

Translate the description into one or more order objects matching this schema:

```ts
{
  category: "normal" | "premium",
  supportW: number,   // support width in mm
  supportH: number,   // support height in mm
  unit: "mm",
  pieces: Array<{
    pieceW: number,       // piece width (must fit in support for a "fair" order)
    pieceH: number,
    qty: number,          // quantity of this piece type
    gainPerPiece: number, // gain earned per piece (positive)
  }>,
  deadline: string,   // ISO 8601 datetime — compute from "now + N minutes"
  errorPenalty: number,   // deducted if any piece is placed out of bounds
  delayPenalty: number,   // deducted if cutting finishes after deadline
}
```

### Translation guidelines

Use these as calibration defaults — adjust based on the description:

| Tone | supportW/H | pieceW/H | qty | gainPerPiece | errorPenalty | delayPenalty | deadline |
|------|-----------|----------|-----|-------------|-------------|-------------|---------|
| easy / normal | 300×200 | 60×40 | 2–4 | 15–25 | 10 | 10 | +5 min |
| medium | 250×250 | 80×60 | 3–5 | 20–40 | 20 | 15 | +3 min |
| hard / tight | 200×150 | 90×100 | 5–8 | 30–60 | 40 | 30 | +1–2 min |
| trap / piège | piece > support on one axis | negative or zero gainPerPiece | high qty | very high penalty | very tight deadline | |

For "trap" orders:
- **oversized piece**: set `pieceW > supportW` or `pieceH > supportH` — forces error penalty
- **impossible deadline**: set deadline to `now + 10s` — forces delay penalty
- **negative gain**: set `gainPerPiece` to a negative value — losing order even if correct
- **premium trap**: set `category: "premium"` with a massive penalty

For multi-piece orders, generate 2–4 piece types with different sizes and gains.

## Sending the request

Use the Bash tool to call the endpoint:

```bash
curl -s -X POST <baseUrl>/admin/orders \
  -H "Authorization: Bearer <token>" \
  -H "Content-Type: application/json" \
  -d '<JSON payload>'
```

The `deadline` must be an absolute ISO 8601 datetime. Compute it with:
```bash
date -u -v+5M +"%Y-%m-%dT%H:%M:%SZ"   # macOS
date -u -d "+5 minutes" +"%Y-%m-%dT%H:%M:%SZ"   # Linux
```

## After sending

- Show the user the generated payload (formatted JSON) so they can see what was created.
- Show the HTTP response status and body.
- If the server returns an error, explain what went wrong and offer to fix it.
- If successful, confirm how many orders were injected and their categories.
