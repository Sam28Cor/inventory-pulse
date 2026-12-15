# AI Journal

A record of AI output I rejected or rewrote, and why. Each entry names the specific problem so future-me can spot the pattern faster.

---

## 1. Division-by-zero in days-of-supply calculation

**When:** Planning phase for `lib/inventory.ts`

**What I asked for:** A `calculateDaysOfSupply` function that takes current stock and average daily sales and returns how many days of runway the product has.

**What I got:**

```ts
export function calculateDaysOfSupply(currentStock: number, avgDailySales: number): number {
  return currentStock / avgDailySales
}
```

**What was wrong:** When `avgDailySales` is zero — a new product, a discontinued SKU, a data gap — this returns `Infinity`. That `Infinity` propagates into `rankProductsByUrgency`, where the urgency score formula divides by days-of-supply to weight low-runway products higher. A dead SKU with no sales history would rank as the single most urgent item on the dashboard every morning and trigger a reorder recommendation. That is the opposite of what should happen.

The model generated the happy path only. It didn't ask what `avgDailySales === 0` means in this domain.

**What I did instead:** Guard before dividing, and return `null` to let callers decide the semantics. A product with no sales data is not a stockout risk; it is an unknown. The ranking function treats `null` days-of-supply as low urgency, not infinite urgency.

```ts
export function calculateDaysOfSupply(
  currentStock: number,
  avgDailySales: number,
): number | null {
  if (avgDailySales <= 0) return null
  return currentStock / avgDailySales
}
```

The corresponding test covers zero, negative, and normal inputs — none of which the original output had.

---

## 2. `vite-tsconfig-paths` broke CI with an ESM/CJS conflict

**When:** Setting up the vitest config (commit `17cd673` → `30f1857`)

**What I asked for:** A `vitest.config.ts` that resolves `@/` path aliases so test imports like `import { foo } from '@/lib/foo'` work without relative paths.

**What I got:**

```ts
import { defineConfig } from 'vitest/config'
import tsconfigPaths from 'vite-tsconfig-paths'

export default defineConfig({
  plugins: [tsconfigPaths()],
  test: {
    environment: 'node',
  },
})
```

**What was wrong:** `vite-tsconfig-paths@6` requires Vite as a peer dependency and ships as ESM. When vitest loaded it inside a Node 20 CI environment with strict module resolution, the plugin's internal dependency `tsconfck` was flagged as deprecated and threw a resolution warning that broke the job. More critically, the plugin resolved paths using Vite's module graph, which isn't fully initialised when vitest runs in `environment: 'node'` mode — so `@/` imports still failed in the test runner even though the config looked correct.

The model reached for a third-party plugin to solve a problem the standard Vite API solves directly. I didn't catch it until CI failed.

**What I did instead:** Removed the package and wired the alias manually. No plugin, no peer dependency chain, no deprecated transitive dep.

```ts
import { defineConfig } from 'vitest/config'
import path from 'path'

export default defineConfig({
  resolve: {
    alias: {
      '@': path.resolve(__dirname, '.'),
    },
  },
  test: {
    environment: 'node',
  },
})
```

Three lines. Works. `vite-tsconfig-paths` dropped from `package.json`.

---

## 3. Typed commitlint config imported a transitive dependency

**When:** Setting up husky and commitlint (commit `9f97041` → `2b1b5d8`)

**What I asked for:** A `commitlint.config.ts` that enforces conventional commits.

**What I got:**

```ts
import type { UserConfig } from "@commitlint/types";

const config: UserConfig = {
  extends: ["@commitlint/config-conventional"],
};

export default config;
```

**What was wrong:** `@commitlint/types` is not a direct dependency. It is a transitive dependency of `@commitlint/cli`, and TypeScript cannot resolve transitive types unless they are explicitly listed in `package.json`. Running `pnpm tsc --noEmit` in CI produced:

```
error TS2307: Cannot find module '@commitlint/types' or its corresponding type declarations.
```

The model added a type annotation to make the file look well-typed, but the type it reached for was not available in the dependency tree. A typed config that breaks the type checker is worse than an untyped one.

**What I did instead:** Removed the import. commitlint validates the config shape against its own schema at runtime; TypeScript does not need to know the type at compile time for this to work. The plain export satisfies the tool and passes `tsc`.

```ts
export default {
  extends: ["@commitlint/config-conventional"],
};
```

The lesson: when a model adds a type import you didn't ask for, check that the type's package is in `dependencies` or `devDependencies` before accepting the change.

---

## 4. `Promise.all` concurrent queries collapsed Supabase's session pooler

**When:** Debugging `prisma/validate-seed.ts`

**What I asked for:** A validation script that checks seed data integrity — no negative stock, exactly 90 days of sales history per product, and correct scenario counts.

**What I got:**

```ts
const [products, salesByProduct] = await Promise.all([
  prisma.product.findMany({ select: { id: true, sku: true } }),
  prisma.salesHistory.groupBy({ by: ['productId'], _count: { id: true } }),
])

// ...

const allWithStock = await prisma.product.findMany({
  include: {
    stockLevel: true,
    salesHistory: { select: { quantitySold: true } },
    supplier: { select: { avgLeadTimeDays: true, reliabilityScore: true } },
  },
})
```

**What was wrong:** Two problems stacked.

First, the `Promise.all` calls opened multiple simultaneous connections to Supabase's session-mode pooler (port 5432). Session mode keeps one real database connection per client connection. Opening several at once overloaded the pool, and the server dropped connections mid-query with P1001 and P1017 errors.

Second, the large `findMany` with `include` pulled all 200 products together with 90 days of sales history each — 18,000 rows in a single response. The server closed the connection before the payload finished transferring.

**What I did instead:** Made every query sequential and replaced the large `findMany` with three small targeted queries joined in memory:

```ts
const products = await prisma.product.findMany({ select: { id: true, sku: true } })
const salesByProduct = await prisma.salesHistory.groupBy({ by: ['productId'], _count: { id: true } })

// ...

const salesSums = await prisma.salesHistory.groupBy({ by: ['productId'], _sum: { quantitySold: true } })
const stockLevels = await prisma.stockLevel.findMany({ select: { productId: true, currentQuantity: true } })
const productsWithSuppliers = await prisma.product.findMany({
  select: {
    id: true,
    supplier: { select: { avgLeadTimeDays: true, reliabilityScore: true } },
  },
})
```

No concurrent connections, no oversized payload. The lesson: `Promise.all` is an optimisation for latency. When the bottleneck is connection count rather than round-trip time — as it is with PgBouncer in session mode — it is actively harmful.

---

## 5. `sslmode=require` means opposite things in psql and Prisma

**When:** Debugging `prisma/validate-seed.ts` — same session as entry 4

**What I asked for:** A working `DATABASE_URL` for Supabase.

**What I got:**

```
DATABASE_URL="postgresql://...@aws-0-us-west-2.pooler.supabase.com:5432/postgres?sslmode=require"
```

**What was wrong:** `sslmode=require` has different semantics depending on who reads it.

In psql (libpq): *require SSL, but do not verify the certificate.* The connection is encrypted; the cert is not checked.

In Prisma's Rust query engine: *require SSL and perform full certificate verification.* Prisma's engine uses `rustls`, which is strict about the certificate chain. Supabase's pooler certificate failed that check, so every Prisma query returned P1001 "Can't reach database server" — the same error as a TCP failure — with no hint that SSL was the actual cause. psql connected fine the whole time, which made the database look healthy.

The mismatch is invisible at a glance: the same string, the same intent, opposite outcomes.

**What I did instead:** Changed `sslmode=require` to `sslmode=no-verify` in `.env`. In Prisma's dialect, `no-verify` means *require SSL, skip cert verification* — which is what psql's `require` has always meant.

```
DATABASE_URL="postgresql://...@aws-0-us-west-2.pooler.supabase.com:5432/postgres?sslmode=no-verify"
```

The lesson: when a connection string parameter name is shared between tools, check that both tools assign it the same semantics before assuming the generated config is correct.

---

## 6. API route had no auth check of its own — relied entirely on middleware

**When:** Phase 3 — building `app/api/ask/route.ts`

**What I asked for:** A POST route handler that accepts a natural-language question, calls Claude with tool use, and returns a structured answer.

**What I got:**

```ts
export async function POST(request: NextRequest) {
  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? 'unknown'
  if (!checkRateLimit(ip)) {
    return NextResponse.json({ error: 'Too many requests.' }, { status: 429 })
  }
  // ... parse body, call Claude, return answer
}
```

**What was wrong:** The route had no auth check. The middleware does protect `/api/ask` — but it protects it by redirecting unauthenticated requests to `/login` as a full HTML page. For a browser navigation that is fine. For the `fetch()` call in `AskBox`, the redirect returns a `200 OK` with HTML content. `res.json()` then throws, the error surfaces as a generic "Something went wrong", and there is no 401 anywhere in the chain. A programmatic caller who crafts a request with valid cookies also hits the route with no secondary check.

The model correctly wired middleware for the page routes but assumed that was sufficient for the API route too. It did not ask how the client calls this endpoint, or what the middleware response looks like to a `fetch()`.

**What I did instead:** Added an explicit `supabase.auth.getUser()` check at the top of the handler before any other work, returning a proper `401` if there is no session.

```ts
export async function POST(request: NextRequest) {
  const supabase = createServerSupabaseClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }
  // ... rate limit, parse body, call Claude
}
```

The lesson: middleware auth and route-handler auth solve different problems. Middleware is for navigating browsers; route handlers that are called with `fetch()` need their own check so they can return a machine-readable response.

---

## 7. Business logic duplicated across two files instead of extracted to `/lib`

**When:** Phase 3 — building `app/dashboard/page.tsx` and `app/api/ask/route.ts`

**What I asked for:** A Server Component that fetches and ranks inventory products, and a separate API route that does the same fetch to answer AI queries.

**What I got:** The identical Prisma query and `WINDOW_DAYS = 30` constant copy-pasted into both files:

```ts
// app/dashboard/page.tsx
const WINDOW_DAYS = 30

const dbProducts = await prisma.product.findMany({
  include: { supplier: true, stockLevel: true, salesHistory: { ... } },
})
const inventoryInputs = dbProducts.map((p) => ({
  ...
  avgDailySales: totalSold / WINDOW_DAYS,
}))
const ranked = rankProductsByUrgency(inventoryInputs)
```

```ts
// app/api/ask/route.ts  — identical structure, different variable names
const WINDOW_DAYS = 30

const dbProducts = await prisma.product.findMany({
  include: { supplier: true, stockLevel: true, salesHistory: { ... } },
})
const inputs = dbProducts.map((p) => ({
  ...
  avgDailySales: p.salesHistory.reduce(...) / WINDOW_DAYS,
}))
const ranked = rankProductsByUrgency(inputs)
```

**What was wrong:** This violates the CLAUDE.md rule that says "all business logic lives in `/lib`. Components never compute business rules." The window constant and the fetch-and-rank pipeline are business logic. Having two copies means that changing the sales window, the Prisma include shape, or the mapping logic requires editing two files, and there is no guarantee they stay in sync.

The model generated each file independently from the prompt describing that feature, without asking whether the fetching logic was already implemented elsewhere.

**What I did instead:** Extracted both into `lib/inventory-data.ts`:

```ts
export const WINDOW_DAYS = 30

export async function fetchRankedProducts() {
  const windowStart = new Date(Date.now() - WINDOW_DAYS * 24 * 60 * 60 * 1000)
  const dbProducts = await prisma.product.findMany({ include: { ... } })
  const inputs: InventoryProduct[] = dbProducts.map((p) => ({ ... }))
  const ranked = rankProductsByUrgency(inputs)
  const dbById = new Map(dbProducts.map((p) => [p.id, p]))
  return { ranked, dbById, windowStart }
}
```

Both callers import from there. The page builds the full `dailySales` sparkline array from `dbById`; the route skips it. Single source of truth, single Prisma query shape to maintain.

The lesson: when two features both need the same data, the model will generate two independent fetches unless explicitly told that the logic already exists. Describing the full architecture in the prompt, or reviewing the output for duplication before accepting, catches this.

---

## 8. `NaN` in margin calculation — division by zero, same pattern as entry 1

**When:** Phase 3 — building `components/dashboard/recommendation-panel.tsx`

**What I asked for:** A panel that shows unit economics for a selected product, including gross margin.

**What I got:**

```ts
const margin = (((product.unitPrice - product.unitCost) / product.unitPrice) * 100).toFixed(0)
```

```tsx
${product.unitPrice.toFixed(2)} price · {margin}% margin
```

**What was wrong:** When `unitPrice` is zero — an internal-only SKU, a bundle placeholder, a data entry error — the division produces `NaN`. `.toFixed(0)` on `NaN` returns the string `"NaN"`, which renders as `NaN% margin` in the UI. No error is thrown; the component renders silently broken output.

This is the same failure mode as entry 1: the model generated the formula for the normal case without asking what happens at the boundary.

**What I did instead:** Guard before dividing, and handle the display separately so the `%` suffix does not attach to `'N/A'`:

```ts
const margin =
  product.unitPrice > 0
    ? (((product.unitPrice - product.unitCost) / product.unitPrice) * 100).toFixed(0)
    : 'N/A'
```

```tsx
{margin !== 'N/A' ? `${margin}%` : margin} margin
```

The lesson: any formula with a variable in the denominator needs a zero guard. The model will not add one unless the prompt specifically mentions the edge case, or the type system makes the zero case impossible.

---

## 9. Hardcoded model ID that silently breaks on deprecation

**When:** Phase 3 — building `app/api/ask/route.ts`

**What I asked for:** A route that calls Claude via the Anthropic SDK to answer inventory questions.

**What I got:**

```ts
const step1 = await client.messages.create({
  model: 'claude-sonnet-4-20250514',
  ...
})
```

The same string appeared twice — once for the tool-call turn and once for the answer turn.

**What was wrong:** The model pinned to whatever version it knew about at generation time. When Anthropic deprecates that model ID, every call silently routes to whatever fallback the API applies — or returns an error — with no indication in the codebase that the string needs updating. There is also no way to swap the model for testing or cost tuning without editing source code and redeploying.

**What I did instead:** Replaced both occurrences with a module-level constant that reads from an environment variable:

```ts
const MODEL = process.env.ANTHROPIC_MODEL ?? 'claude-sonnet-4-6'
```

The default is the current model; override it in the Vercel env vars without touching code.

The lesson: model IDs are configuration, not code. Any hardcoded model string in generated output should be treated the same way as a hardcoded API base URL — extracted to an env var on the first pass, not after the first deprecation.

---

## 10. "Last updated" timestamp showed page-render time, not data freshness

**When:** Phase 3 — building `app/dashboard/page.tsx` and `components/dashboard/dashboard-header.tsx`

**What I asked for:** A dashboard header that shows when the inventory data was last updated.

**What I got:**

```ts
const lastUpdatedAt = new Date().toLocaleTimeString('en-US', {
  hour: 'numeric',
  minute: '2-digit',
  hour12: true,
})
```

Passed into the header as a prop and displayed as "Last updated: 9:14 AM".

**What was wrong:** `new Date()` captures when Next.js executed the Server Component — not when the underlying stock data was written. If the page is statically cached, or if the user looks at it an hour after the data was seeded, the timestamp will be wrong in both directions: stale pages show a fresh timestamp, and freshly rendered pages show a timestamp that has nothing to do with the data.

The model generated a timestamp that answers "when did this page render?" and labelled it as answering "when was this data updated?" — two different questions with the same surface form.

**What I did instead:** Read the actual `lastUpdated` field from `StockLevel` — the timestamp written by the seed script and updated whenever stock is ingested — and reduced across all products to find the most recent one:

```ts
const latestStockUpdate = Array.from(dbById.values())
  .map((p) => p.stockLevel?.lastUpdated)
  .filter((d): d is Date => d != null)
  .reduce<Date | null>((latest, d) => (latest === null || d > latest ? d : latest), null)

const lastUpdatedAt = latestStockUpdate
  ? latestStockUpdate.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true })
  : 'Unknown'
```

The lesson: when a model generates a timestamp for a "last updated" label, verify it is reading from stored data rather than from the clock at render time. The two look identical in the output until the data and the page get out of sync.

---

## 11. `tailwind-merge` collapsed `border-l-4` and `border-l-accent` as competing utilities

**When:** Phase 3 — building `components/dashboard/product-row.tsx`

**What I asked for:** A selected-row indicator: a colored left border that appears on the active product and is absent on others, toggled via a `selected` boolean prop.

**What I got:**

```tsx
<button
  className={cn(
    'w-full text-left border-l-4 px-4 py-3.5',
    selected ? 'border-l-accent' : 'border-l-transparent',
  )}
>
```

**What was wrong:** The selection indicator worked correctly only for the initial/default product. Clicking any other row left the accent border on the first row and showed no border on the newly selected one — as if `selected` never changed.

The root cause was `tailwind-merge` inside `cn()`. Tailwind-merge groups all `border-l-*` utilities — both width variants (`border-l-4`, `border-l-2`) and color variants (`border-l-accent`, `border-l-transparent`) — into the same conflict group. When it saw `border-l-4` and `border-l-accent` together, it treated them as competing utilities for the same slot and silently dropped one, depending on class order and internal resolution rules. The resulting class string was not what the component intended, and because the DOM still had `border-l-4`, the browser painted the border with whatever color it inherited — not transparent.

**What I did instead:** Replaced the border entirely with an absolutely positioned `<span>` that uses `bg-accent` or `bg-transparent`. Background-color utilities have no overlap with border utilities, so tailwind-merge cannot collapse them.

```tsx
<button
  className={cn(
    'relative w-full text-left pl-5 pr-4 py-3.5 transition-colors',
  )}
>
  <span
    className={cn(
      'absolute left-0 inset-y-0 w-1 transition-colors',
      selected ? 'bg-accent' : 'bg-transparent',
    )}
  />
  {/* content */}
</button>
```

`pl-5` (20px) replaces `border-l-4 px-4` (4px border + 16px padding = same 20px offset). The visual result is identical; the reactivity now works because `bg-accent` and `bg-transparent` are unambiguous.

The lesson: when a Tailwind class that encodes two concerns (width + color, or position + size) is combined with another utility of the same namespace via `cn()`, tailwind-merge can silently resolve the conflict incorrectly. Any conditional styling that must be reactive at runtime is safer using utilities from non-overlapping namespaces — or an inline style — rather than two variants of the same prefix.

---

## 12. Business logic left in the route handler instead of extracted to `/lib`

**When:** Phase 3 — building `app/api/ask/route.ts`

**What I asked for:** An API route that accepts a natural-language question, calls Claude with a tool that returns structured filter parameters, runs the filter against inventory data, and returns an answer.

**What I got:** `FilterSchema`, `FilterInput`, `applyFilter`, and `summarizeProducts` defined inline inside the route file:

```ts
// app/api/ask/route.ts
const FilterSchema = z.object({
  product_name_contains: z.string().optional(),
  category: z.string().optional(),
  risk_type: z.enum(['stock_out', 'excess', 'late_supplier', 'all']).optional(),
  days_ahead: z.number().optional(),
  sort_by: z.enum(['urgency', 'name', 'stock']).optional(),
})

function applyFilter(products: EnrichedProduct[], filter: FilterInput): EnrichedProduct[] { ... }

function summarizeProducts(products: EnrichedProduct[]): string { ... }
```

**What was wrong:** CLAUDE.md says "all business logic lives in `/lib`. Components never compute business rules." A route handler is not exempt. The filtering and summarisation logic are domain operations — testable, reusable, and independent of HTTP — but placing them in the route file made them untestable in isolation and invisible to any other caller that might need the same behaviour.

The model generated a self-contained route because the prompt described a single feature. It did not ask whether filter and summarise were general operations that belonged in the shared lib. No test file was generated for them either, because the model had no test harness to hook into.

**What I did instead:** Extracted all four exports to `lib/ask-filters.ts`:

```ts
// lib/ask-filters.ts
export const FilterSchema = z.object({ ... })
export type FilterInput = z.infer<typeof FilterSchema>

export function applyFilter(products: EnrichedProduct[], filter: FilterInput): EnrichedProduct[] { ... }

export function summarizeProducts(products: EnrichedProduct[]): string { ... }
```

The route now imports from there. `lib/__tests__/ask-filters.test.ts` covers all three with 32 tests — schema validation, filter combinations, sort modes, the 10-product cap, immutability, and the summarise format.

The lesson: when a model writes a route handler that contains more than parsing and dispatching, check each function for domain logic and move it to `/lib`. Route handlers that grow their own business logic become impossible to test and to reuse. The right question after any route generation: "which functions in here belong to the domain, not to HTTP?"

---

## 13. Vitest startup failed — Vite 5 CJS bundle called `require('node:crypto').getRandomValues`

**When:** Phase 3 — running `pnpm vitest run` after adding `lib/__tests__/ask-filters.test.ts`

**What I asked for:** A working test run that covers the new `lib/ask-filters.ts` module.

**What I got:**

```
TypeError: crypto$2.getRandomValues is not a function
    at Object.getRandomValues (node:internal/crypto/webcrypto.js)
    at resolveConfig (file:///.../.pnpm/vite@5.4.21/node_modules/vite/dist/node/chunks/dep-...cjs:...)
```

The error fired before any test file loaded. All 88 existing tests that had been passing stopped passing too.

**What was wrong:** Vite 5.4.x ships a CJS bundle for environments that do not support ESM. That bundle calls `require('node:crypto').getRandomValues(...)` to generate cache-busting nonces during `resolveConfig`. The `require('node:crypto')` module object in Node.js does not have `getRandomValues` — that method lives on `globalThis.crypto` (the Web Crypto API), not on the legacy `crypto` module.

The natural fix — `setupFiles` or `globalSetup` in `vitest.config.ts` — runs too late: Vite loads and calls `resolveConfig` before Vitest initialises the test environment. Any patch applied in a setup file never executes before the crash.

The model's initial suggestion was to add a `globalSetup` file, which failed for this reason. Its second suggestion was to use `--experimental-vm-modules`, which is unrelated to the problem.

**What I did instead:** Created `vitest-crypto-polyfill.cjs` — a CommonJS file that patches the `require` cache directly:

```js
// vitest-crypto-polyfill.cjs
const crypto = require('node:crypto')
if (!crypto.getRandomValues && crypto.webcrypto) {
  crypto.getRandomValues = crypto.webcrypto.getRandomValues.bind(crypto.webcrypto)
}
```

Loaded it before Vite via `NODE_OPTIONS`:

```bash
NODE_OPTIONS='--require=./vitest-crypto-polyfill.cjs' pnpm vitest run
```

Because `--require` runs before any module in the Node process, the patch is in place when Vite's CJS bundle calls `require('node:crypto')` during `resolveConfig`. The test suite started normally.

Updated `CLAUDE.md` to record the full command:

```bash
NODE_OPTIONS='--require=./vitest-crypto-polyfill.cjs' pnpm vitest run
```

The lesson: when a test runner crashes before any test file loads, the failure is in the runner's own startup path — `setupFiles` and `globalSetup` are powerless. Look at the stack trace for which module is crashing, trace it to the point of failure, and patch at the process level (`--require`, `--import`) rather than inside the test framework lifecycle.

---

## 14. `Math.round(Infinity)` produced `"Infinity days supply"` in the LLM context

**When:** Phase 3 code review — `lib/ask-filters.ts`

**What I asked for:** A `summarizeProducts` function that serialises a filtered product list into a plain-English string to pass back to Claude as a tool result.

**What I got:**

```ts
`${i + 1}. ${p.name} (${p.sku}): ${Math.round(p.daysOfSupply)} days supply, ...`
```

**What was wrong:** `daysOfSupply` is `Infinity` for products with zero recorded sales — the formula is `currentStock / avgDailySales`, and dividing by zero gives `Infinity`. `Math.round(Infinity)` returns `Infinity`, so the string sent to Claude contained `"Infinity days supply"` for those products. Claude received nonsense data with no indication that it was a zero-sales edge case.

The model generated the happy-path format without considering what happens when the denominator is zero — the same failure mode as entries 1 and 8.

**What I did instead:** Guarded with `isFinite` before rounding:

```ts
`${isFinite(p.daysOfSupply) ? `${Math.round(p.daysOfSupply)} days` : '∞'} supply`
```

Added a regression test asserting the output contains `'∞ supply'` and does not contain `'Infinity'` for `Number.POSITIVE_INFINITY` inputs.

The lesson: any value derived from a division should be treated as potentially `Infinity` before being stringified. `Math.round` and `.toFixed` both pass `Infinity` through as the string `"Infinity"` — no error is thrown, so the bug is invisible at runtime.

---

## 15. Rate limiter was bypassable via spoofed IP, and silent in serverless

**When:** Phase 3 code review — `app/api/ask/route.ts`

**What I asked for:** A per-IP rate limit of 10 requests per minute on the `/api/ask` route to protect against runaway Claude API spend.

**What I got:**

```ts
const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? 'unknown'
```

**What was wrong:** Two separate problems:

1. **Spoofable key.** `x-forwarded-for` is a client-controlled header. Any caller can set `x-forwarded-for: 1.2.3.4` and effectively rotate their rate-limit identity on every request. The leftmost entry is the one the client supplied; it cannot be trusted.

2. **Ineffective in serverless.** The rate map is a module-level `Map` that lives in the Node.js process. Each Vercel serverless function instance has its own map, and cold starts reset it. Under any real load, requests are distributed across instances and the limit is never actually enforced.

**What I did instead:**

For the IP issue: replaced the leftmost `x-forwarded-for` read with `x-real-ip` (set by Vercel's infrastructure layer, not reachable by the client), falling back to the rightmost `x-forwarded-for` entry which Vercel appends:

```ts
const ip =
  request.headers.get('x-real-ip') ??
  request.headers.get('x-forwarded-for')?.split(',').at(-1)?.trim() ??
  'unknown'
```

For the serverless gap: added a Phase 4 checklist item in `CLAUDE.md` to replace the in-memory store with Upstash Redis or a Supabase counter before any public access is granted. The in-memory limiter is acceptable for single-instance dev; it must not ship to production without a distributed backend.

The lesson: `x-forwarded-for[0]` is user input. Only the entry injected by your own infrastructure (the rightmost on Vercel, or `x-real-ip`) can be trusted for security decisions. And in-memory rate limiters are only as good as the process boundary — in serverless, that boundary resets constantly.

---

## 16. Non-null assertion on `toolUse` would throw inside the error handler

**When:** Phase 3 code review — `app/api/ask/route.ts`

**What I asked for:** A two-turn Claude conversation: first turn requests a tool call, second turn receives tool results and generates an answer.

**What I got:**

```ts
if (step1.stop_reason === 'tool_use') {
  const toolUse = step1.content.find((b): b is Anthropic.ToolUseBlock => b.type === 'tool_use')!
  const filterResult = FilterSchema.safeParse(toolUse.input)
```

**What was wrong:** `stop_reason === 'tool_use'` does not strictly guarantee that a `ToolUseBlock` is present in `content` — a malformed or unexpected API response could satisfy the condition without including the block. The `!` non-null assertion would then throw a `TypeError: Cannot read properties of undefined` inside the outer `try/catch`, which would return a 500 with a useless stack-trace message rather than a readable error.

**What I did instead:** Removed the assertion and added an explicit guard:

```ts
const toolUse = step1.content.find((b): b is Anthropic.ToolUseBlock => b.type === 'tool_use')
if (!toolUse) {
  return NextResponse.json({ error: 'Unexpected API response.' }, { status: 500 })
}
```

The lesson: non-null assertions on API responses paper over defensive programming. When the value comes from an external service, treat `find()` returning `undefined` as a real possibility and handle it explicitly with a readable error.

---

## 17. `window.innerWidth` was a point-in-time snapshot, not a reactive signal

**When:** Phase 3 code review — `components/dashboard/dashboard-shell.tsx`

**What I asked for:** On narrow viewports, selecting a product row should open a bottom Sheet; on wide viewports, the recommendation panel is visible inline and the Sheet should not open.

**What I got:**

```ts
function handleSelect(product: EnrichedProduct) {
  setSelected(product)
  if (window.innerWidth < 1024) {
    setSheetOpen(true)
  }
}
```

**What was wrong:** `window.innerWidth` is read once at the moment the user clicks. If the user opens the app on a narrow window, selects a product (Sheet opens), resizes to a wide viewport, and then selects another product, `window.innerWidth` is now ≥ 1024 — but the Sheet from the previous selection is still open. Subsequent row clicks in a wide viewport with a stale open Sheet would not re-trigger `setSheetOpen(true)`, leaving the UI in an inconsistent state. Conversely, if a user resized from wide to narrow between selections, the Sheet would not open because `isMobile` was captured as `false`.

**What I did instead:** Replaced the point-in-time read with a `matchMedia` listener that tracks the breakpoint reactively:

```ts
const [isMobile, setIsMobile] = useState(false)

useEffect(() => {
  const mq = window.matchMedia('(max-width: 1023px)')
  setIsMobile(mq.matches)
  const handler = (e: MediaQueryListEvent) => setIsMobile(e.matches)
  mq.addEventListener('change', handler)
  return () => mq.removeEventListener('change', handler)
}, [])

function handleSelect(product: EnrichedProduct) {
  setSelected(product)
  if (isMobile) setSheetOpen(true)
}
```

`isMobile` now updates whenever the viewport crosses the `lg` breakpoint (1023px), so `handleSelect` always reads the current state rather than the state at the time of the previous click.

The lesson: `window.innerWidth` is not reactive. Any conditional behaviour that must respond correctly after a resize should be driven by a `matchMedia` listener (or a hook that wraps one), not a one-time read inside an event handler.

---

## 18. Three cosmetic issues caught in code review

**When:** Phase 3 code review — `components/ui/sheet.tsx`, `app/globals.css`, `components/ui/tabs.tsx`

These were minor nits with no functional impact, bundled here for completeness.

**Double space in `SheetOverlay` class string (`sheet.tsx`):**

```ts
"fixed inset-0 z-50 bg-black/80  data-[state=open]:animate-in ..."
//                             ^^
```

A stray extra space between `bg-black/80` and `data-[state=open]` — harmless to the browser but inconsistent. Removed.

**Two separate `@layer base` blocks in `globals.css`:**

The CSS variables (`:root { ... }`) and the base element styles (`* { @apply border-border }`, `body { ... }`) were in separate `@layer base` declarations. Valid CSS, but needlessly split. Merged into one block.

**Unused `tabs.tsx` primitive:**

`components/ui/tabs.tsx` was scaffolded as a shadcn primitive but never imported. `PriorityList` uses plain `<button>` elements for its filter tabs rather than the Tabs primitive. Confirmed zero importers with `grep`, then deleted the file to remove dead code from the bundle.

The lesson: generated scaffolding sometimes adds components "in case they're needed". Any file that is not imported is dead weight — verify with a grep before shipping.
