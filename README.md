# Inventory-pulse

## What this is

Inventory-pulse is a morning briefing tool for the operations lead at a consumer products company. It scans 200 SKUs against 90 days of sales history and surfaces the products that need attention today, with a plain-English reason for each one.

---

## Screens

**Login**
Email and password sign-in backed by Supabase Auth. The middleware redirects any unauthenticated request here, so the app cannot be reached without credentials.

**Priority view**
A ranked list of every product sorted by urgency. Each row shows the product name, current days of supply, risk level (critical / high / medium / low), and one sentence explaining why it ranked where it did — for example, "8 days of supply; dangerously close to the 14-day lead time with an unreliable supplier." Tabs across the top filter the list by stock-out risk, excess inventory, late supplier, or healthy. The operations lead uses this list to decide what to reorder or escalate before the day starts.

**Ask the data**
A free-text question box. The operations lead types a plain-English question ("which electronics have less than 7 days of stock?"), and the app returns a 2–4 sentence answer that cites product names and numbers. Below the answer, the matching rows from the inventory are shown so the operations lead can verify the response against the underlying data.

**Recommendation panel**
When a product is selected from the priority list, this panel shows the suggested reorder quantity, the supplier name, and the lead time in days. It also shows a 30-day sparkline of daily sales. The reorder quantity comes from a deterministic formula in `lib/inventory.ts`, not from the LLM. A "Copy recommendation" button copies the order details to the clipboard for pasting into an email or ERP.

---

## Business outcome

Conservative estimates for a 200-SKU operation at $80M annual revenue:

| Driver | Calculation | Annual value |
|---|---|---|
| Stock-outs caught earlier | 5 events/year × 2 days earlier × $1,100/day/SKU | $11K |
| Excess inventory reduced | $80K freed × 20% cost of capital | $16K |
| Ops time recovered | 60 min/day × 250 days × $70/hr | $17K |

Total: ~$44K/year on conservative inputs (5 stock-out events only, no customer churn included). Payback period under two months at typical SaaS pricing.

---

## Design

- **Typography:** Instrument Serif (display headings) + Geist Sans (body). No system fonts.
- **Color:** Single accent color defined as a CSS variable. Risk states use a dedicated palette (`--risk-high`, `--risk-medium`, `--risk-low`, `--status-healthy`).
- **Loading states:** Every data surface uses skeleton placeholders that mirror the real layout. No spinners.
- **Empty and error states:** Every list surface has distinct empty-state messaging. The error boundary calls both `router.refresh()` and Next.js's `reset()` so a stale connection and a render error are both recovered in one click.
- **Layout:** Three-column grid on desktop (priority list · ask box · recommendation panel). On mobile the recommendation panel opens as a bottom sheet so the priority list stays visible.
- **Interactivity:** Every button and tab has hover and `focus-visible` ring states. Numeric columns use `tabular-nums` for alignment. Risk indicators combine a colour dot, a badge, and a plain-English reason string — never a badge alone.

---

## Quick start

```bash
pnpm install
cp .env.example .env.local   # fill in all variables before continuing
pnpm prisma migrate dev
pnpm prisma db seed
pnpm seed:user
pnpm dev
```

Test login: `ops@demo.nine67.com` / `DemoPass123!`

The seed script creates 200 products across five categories with 90 days of realistic sales history. It assigns four scenario types: stock-out risk (10 products), excess inventory (15 products), unreliable supplier (5 products), and healthy. The operations lead account is created separately by `seed:user`, which calls the Supabase Admin API and requires `SUPABASE_SERVICE_ROLE_KEY`.

---

## Architecture

Business logic lives entirely in `/lib` as pure TypeScript functions. Pages and API routes in `/app` call those functions to fetch and shape data. Components in `/components` render what they receive. Components never compute business rules.

```
/app
  /login            sign-in page
  /dashboard        priority list, ask box, recommendation panel
  /api/ask          Claude tool-use endpoint (POST)
/components
  /ui               shadcn/ui primitives (Button, Card, Badge, Skeleton, Sheet)
  /dashboard        feature components (DashboardShell, PriorityList, AskBox, RecommendationPanel)
/lib
  inventory.ts      calculateDaysOfSupply, calculateStockOutRisk, calculateReorderQuantity, rankProductsByUrgency
  inventory-data.ts fetchRankedProducts (Prisma query), requireDbRecord helper
  ask-filters.ts    FilterSchema (Zod), applyFilter, summarizeProducts
  errors.ts         toErrorMessage helper
  supabase.ts       browser Supabase client
  supabase-server.ts server Supabase client (cookies)
  prisma.ts         Prisma singleton with dev/prod connection split
/prisma
  schema.prisma     Product, Supplier, StockLevel, SalesHistory, RateLimit models
  seed.ts           realistic seed data (seeded PRNG, deterministic)
  seed-user.ts      creates the demo Supabase Auth user
```

---

## How the AI is used

Claude Code (Anthropic's coding assistant) drafted the business logic, seed data script, and API route. Every output was reviewed and tested before merging. The full record is in [`AI-JOURNAL.md`](./AI-JOURNAL.md) — 26 entries documenting every AI output that was rejected or rewritten, and why. Four examples:

**1. Division-by-zero in `calculateDaysOfSupply`**
The initial output returned `currentStock / avgDailySales` with no guard. When a product has no sales history, `avgDailySales` is zero, and JavaScript silently returns `Infinity`. The ranking formula divides by days-of-supply to weight low-runway products higher, so a discontinued SKU with zero sales would rank as the most urgent item every morning. The function was rewritten to explicitly return `Number.POSITIVE_INFINITY` as a sentinel for the no-sales case; the urgency score formula guards with `isFinite(daysOfSupply)` and assigns zero urgency to those products instead. (`lib/inventory.ts:25`, `lib/inventory.ts:55`)

**2. Sales dates not anchored to midnight in the seed script**
The seed script generated sales records using `new Date()` without resetting to midnight. The dashboard queries sales from midnight boundaries (e.g., the last 30 days starting at 00:00:00). Records inserted mid-day landed in the wrong position relative to those boundaries depending on what time the seed ran, causing the first or last day of history to be incomplete or missing. Fixed with `today.setHours(0, 0, 0, 0)` before computing date offsets. (`prisma/seed-utils.ts:192`)

**3. Reorder quantity did not subtract current stock on hand**
The first version of `calculateReorderQuantity` computed the lead-time buffer — `avgDailySales × (leadTimeDays + 30) + safetyStock` — but did not subtract what was already in the warehouse. A product with 500 units in stock received the same order recommendation as one with zero. Fixed by netting current stock: `Math.max(0, target - Math.max(0, currentStock))`. (`lib/inventory.ts:46`)

**4. Refresh button caused a database connection timeout**
The dashboard header's refresh button called `router.refresh()`, which triggers a new server-side data fetch. Under Supabase's connection pooler, one concurrent connection is permitted per serverless instance. The refresh opened a second request while the initial page load was still holding the connection, causing the second query to time out. The root cause was code review, not tests — unit tests don't exercise concurrent load. Fixed by ensuring the refresh fires only after the current request resolves.

**What the LLM can and cannot do at runtime**
The ask endpoint uses Claude in a tool-use loop. The model receives the question and a tool definition: `query_inventory`, whose input schema accepts product name, category, risk type, days until stock-out, and sort order. The model calls the tool with a structured filter; our code runs the filter against the in-memory product list. The model never touches the database directly and never writes SQL. The reorder formula is deterministic TypeScript in `/lib/inventory.ts` — the LLM explains the recommendation in the UI but does not compute it.

---

## Testing

126 unit tests cover the four business logic functions in `lib/inventory.ts`, their edge cases (zero sales, zero stock, negative inputs), seed data utilities in `prisma/seed-utils.ts`, and the ask-the-data filter logic in `lib/ask-filters.ts`.

```bash
NODE_OPTIONS='--require=./vitest-crypto-polyfill.cjs' pnpm vitest run
```

The ask-the-data endpoint is verified manually with three questions:
1. A broad query: "which products are at risk of stocking out?"
2. A filtered query: "show me electronics with less than 7 days of stock"
3. An out-of-scope question: "what's the weather today?"

The third confirms the model refuses without calling `query_inventory`, as the system prompt instructs.

---

## Production notes

The ask endpoint rate limiter is backed by a Postgres table (`rate_limits`), shared across serverless instances. It is keyed on the authenticated user ID, so the counter persists across cold starts and cannot be reset by switching IPs. It returns 429 after 20 requests per minute. An in-memory limiter would reset on every cold start and is not acceptable in production.

---

## What I would build next

A daily Slack or email alert that fires when a product moves from healthy to high risk overnight. The ranking logic already runs on every page load; it needs a scheduled job and a notification destination, not new business logic.

---

## Known limitations

- No sign-up flow. One test user: `ops@demo.nine67.com`.
- Seed data is synthetic. A real deployment requires a data pipeline from your ERP or WMS to populate `SalesHistory` and `StockLevel`.
- The ask box supports a fixed set of filter dimensions: product name, category, risk type, days until stock-out, and sort order. Questions outside those dimensions receive a polite refusal.
- No multi-user support. All authenticated users see the same inventory view.
