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

---

## 19. Second double space — same file, different string

**When:** Phase 3 second code review — `components/ui/sheet.tsx`

**What was wrong:** After fixing the double space in `SheetOverlay` (entry 18), a second double space was found in the `sheetVariants` CVA definition, in the `right` side variant:

```ts
right: "inset-y-0 right-0 h-full w-3/4  border-l data-[state=closed]:..."
//                                    ^^
```

The first review pass caught `SheetOverlay`. The second pass caught this one. Both were in the same file, generated in the same session.

**What I did instead:** Removed the extra space. One-character fix, zero functional impact.

The lesson: a first-pass nit sweep doesn't guarantee the file is clean. Generated className strings are long enough that a second space is easy to miss on a first read. When a file has one whitespace error, check the rest of its string literals.

---

## 20. `Promise.race` timeout didn't cancel the upstream API request

**When:** Phase 3 second code review — `app/api/ask/route.ts`

**What I asked for:** A 20-second timeout that aborts the Claude API call if it takes too long.

**What I got:**

```ts
const timeoutPromise = new Promise<never>((_, reject) =>
  setTimeout(() => reject(new Error('The request timed out. Please try again.')), TIMEOUT_MS),
)
return await Promise.race([runClaude(question), timeoutPromise])
```

**What was wrong:** `Promise.race` resolves to whichever promise settles first — but it does not cancel the other. When the timeout fires, `timeoutPromise` rejects and the outer `await` throws. The `runClaude` promise, however, keeps running. The in-flight Anthropic API call continues to completion, consuming API credits and holding the HTTP connection open, even though the response is thrown away. Under load, this could accumulate many zombie requests.

The timeout detection also relied on string matching (`msg.toLowerCase().includes('timed out')`), which would silently misclassify any other error that happened to contain those words.

**What I did instead:** Replaced `Promise.race` with `AbortController`:

```ts
const controller = new AbortController()
const timeoutId = setTimeout(() => controller.abort(), TIMEOUT_MS)
try {
  const result = await runClaude(question, controller.signal)
  clearTimeout(timeoutId)
  return result
} catch (err) {
  clearTimeout(timeoutId)
  if (controller.signal.aborted) {
    return NextResponse.json({ error: 'The request timed out. Please try again.' }, { status: 504 })
  }
  return NextResponse.json({ error: toErrorMessage(err) }, { status: 500 })
}
```

`runClaude` now accepts an `AbortSignal` and passes it to both `client.messages.create` calls. When `controller.abort()` fires, the Anthropic SDK throws `APIUserAbortError`, the connection is released, and `controller.signal.aborted` is used to detect the timeout rather than string matching.

The lesson: `Promise.race` is not cancellation. It is a race to observe the first result — the loser keeps running. Any "timeout" that uses `Promise.race` without an `AbortSignal` is a resource leak. Use `AbortController` when you need to actually stop work.

---

## 21. `toLocaleTimeString` on the server used UTC; `suppressHydrationWarning` fixed the SSR mismatch

**When:** Phase 3 second and third code review — `app/dashboard/page.tsx` → `components/dashboard/dashboard-header.tsx`

**What I asked for:** A "Last updated" timestamp in the dashboard header reflecting when the stock data was last refreshed.

**What I got (original):**

```ts
// page.tsx — server component
const lastUpdatedAt = latestStockUpdate
  ? latestStockUpdate.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true })
  : 'Unknown'
```

**What was wrong (first problem):** `toLocaleTimeString` respects the runtime's timezone. On Vercel, the server runs in UTC. A user in New York (UTC-5) who refreshed at 9:00 AM would see "2:00 PM" in the header. The formatted string was computed server-side and passed as a prop — there was no way for the browser to correct it.

**First fix:** Moved formatting to `DashboardHeader`, a client component, by passing the raw ISO string instead:

```ts
// page.tsx
const lastUpdatedAt = latestStockUpdate?.toISOString() ?? null

// dashboard-header.tsx ('use client')
const formattedTime = lastUpdatedAt
  ? new Date(lastUpdatedAt).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit', hour12: true })
  : 'Unknown'
```

**What was wrong (second problem, introduced by the first fix):** Client components are still server-side rendered for the initial HTML. On the server, `toLocaleTimeString(undefined, ...)` runs in UTC and produces "2:00 PM". On hydration in the browser, it re-runs in the user's timezone and produces "9:00 AM". React detects the mismatch and logs a hydration warning (error in strict mode).

**Second fix:** Added `suppressHydrationWarning` to the span that displays the timestamp:

```tsx
<span className="hidden sm:inline" suppressHydrationWarning>
  Last updated: {formattedTime}
</span>
```

This is the React-sanctioned escape hatch for values that are intentionally different during SSR — clocks, timestamps, random IDs. The server renders UTC in the initial HTML; the browser corrects it on hydration without React warning.

The lesson: moving formatting to a client component doesn't escape SSR — client components still render on the server for the initial paint. For any value that depends on the user's local context (timezone, locale, random seed), either use `suppressHydrationWarning` or defer the computation to `useEffect` so it never runs during SSR.

---

## 22. Middleware redirected unauthenticated API requests to the login page

**When:** Phase 3 second code review — `middleware.ts`

**What I asked for:** Middleware that protects all dashboard routes, redirecting unauthenticated users to `/login`.

**What I got:**

```ts
const isPublic =
  pathname.startsWith('/login') ||
  pathname.startsWith('/api/health') ||
  pathname.startsWith('/_next') ||
  pathname.startsWith('/favicon')
```

**What was wrong:** `/api/ask` was not in the public list. An unauthenticated `fetch('/api/ask', ...)` from a browser would receive a `302 → /login` redirect from the middleware — returning an HTML login page, not a JSON error response. The route handler's own `401` logic was unreachable. Any client that checked `res.ok` would get `true` (302 is not an error code for `fetch`), then fail trying to parse HTML as JSON.

In practice, the ask-box only runs on the authenticated dashboard, so the scenario never triggered. But the route handler's auth check was misleading — it could never execute — and any non-browser client (curl, test harness) would get a confusing response.

**What I did instead:** Broadened the public path to cover all API routes:

```ts
pathname.startsWith('/api/') ||
```

API routes handle their own authentication and return proper JSON error responses. Middleware should not intercept them.

The lesson: middleware that blanket-redirects unauthenticated requests breaks API routes. API routes speak JSON; a redirect returns HTML. Either mark all `/api/` paths as public and let routes handle auth, or give API routes a separate response path that returns `401` JSON instead of a redirect.

---

## 23. Silent `!` assertions hid an invariant and would give a useless error on failure

**When:** Phase 3 second code review — `app/dashboard/page.tsx` and `app/api/ask/route.ts`

**What I asked for:** After calling `fetchRankedProducts()`, map each ranked product back to its full database record to build the `EnrichedProduct` shape.

**What I got (in two places):**

```ts
// page.tsx
const db = dbById.get(r.id)!

// route.ts
supplierName: dbById.get(r.id)!.supplier.name,
```

**What was wrong:** The `!` asserts that `dbById.get(r.id)` is non-null. The assertion is provably true — `ranked` is derived from the same `dbProducts` array that `dbById` is built from, so every id in `ranked` exists in the map. But:

1. The invariant is invisible to the next reader — they see `!` and have to trace the data flow to understand why it's safe.
2. If the invariant ever breaks (e.g. `fetchRankedProducts` is refactored), `dbById.get(r.id)` returns `undefined`, the `!` suppresses the type error, and the crash is a `TypeError: Cannot read properties of undefined (reading 'supplier')` with no context about which product caused it or why the map lookup failed.
3. The same pattern appeared in two separate files, with no shared enforcement.

**What I did instead:** Added a typed helper to `lib/inventory-data.ts`:

```ts
export function requireDbRecord<T>(map: Map<string, T>, id: string): T {
  const record = map.get(id)
  if (!record) throw new Error(`Invariant violated: ranked product ${id} not found in DB map`)
  return record
}
```

Both call sites now use `requireDbRecord(dbById, r.id)`. If the invariant breaks, the error message names the product ID and the violated assumption — not a generic `TypeError`.

The lesson: `!` is a promise to the type checker, not to future readers. When the safety of a lookup depends on a data-flow invariant (both values come from the same query), extract a helper that makes the invariant explicit and throws a meaningful error on failure. The `!` operator should be reserved for situations where the type system is simply wrong about nullability, not for suppressing a lookup that could genuinely fail.

---

## 24. `router.refresh()` re-fetches server data but does not reset client `useState`

**When:** Post-merge runtime testing — clicking the refresh button in `DashboardHeader`

**What I asked for:** After `router.refresh()`, the recommendation panel should update to show the refreshed product data.

**What I got:** The panel stayed frozen on the originally selected product, even though the priority list updated correctly with fresh data.

**What was wrong:** `router.refresh()` causes Next.js to re-run the Server Component and stream new RSC payload to the client. React reconciles the new `products` prop into `DashboardShell`. But `useState` only initializes once — on mount. The `selected` state still held a reference to the stale `EnrichedProduct` object from before the refresh. The list reflected new data; the panel showed old data.

**What I did instead:** Added a `useEffect` that re-syncs `selected` whenever `products` changes:

```tsx
useEffect(() => {
  setSelected(prev =>
    prev
      ? (products.find(p => p.id === prev.id) ?? products[0] ?? null)
      : (products[0] ?? null),
  )
}, [products])
```

This preserves the user's selection by id across refreshes, falls back to the first product if the previously selected product is no longer in the list, and handles the empty-list case.

The lesson: `router.refresh()` changes props, not state. Any client `useState` derived from a server-provided prop needs a `useEffect([prop])` sync to stay current after refresh.

---

## 25. The error boundary Retry button cleared the error UI but immediately re-triggered it

**When:** Post-merge runtime testing — clicking "Retry" on the dashboard error page

**What I asked for:** An error boundary that lets the user retry after a failed data fetch.

**What I got:**

```tsx
function handleRetry() {
  reset()
}
```

**What was wrong:** `reset()` is Next.js's error boundary reset — it unmounts the error UI and re-mounts the failed subtree. But it does not re-run the Server Component or re-fetch data. The same stale RSC payload is used. If the server data fetch threw an error, the boundary clears and immediately re-throws the same error from the same payload — an infinite loop of clearing and re-triggering.

**What I did instead:**

```tsx
function handleRetry() {
  router.refresh()
  reset()
}
```

`router.refresh()` tells Next.js to re-run the Server Component and produce fresh RSC payload. `reset()` clears the error boundary so the new payload can render. Both calls are needed: `refresh()` alone leaves the error UI in place; `reset()` alone replays the broken payload.

The lesson: `reset()` and `router.refresh()` solve different halves of the error-recovery problem. `reset()` clears the client error state; `router.refresh()` replaces the server payload that caused it. For a data-fetch error boundary to actually recover, both must be called — `refresh()` first to queue new data, then `reset()` to allow it to render.

---

## 26. Prisma used the PgBouncer connection pooler in development, causing concurrent-request timeouts

**When:** Post-merge runtime testing — clicking the refresh button in `DashboardHeader` triggered a second concurrent database request

**What I got (error on screen):**

```
Timed out fetching a new connection from the connection pool.
(Current connection pool timeout: 10, connection limit: 1)
```

**What was wrong:** `DATABASE_URL` pointed to Supabase's PgBouncer transaction-mode pooler (port 6543, `connection_limit=1`). In production, this is correct — serverless functions are short-lived and transaction mode works. In development, Next.js dev server keeps a long-lived Prisma singleton. When `router.refresh()` fires, it opens a second database request while the first is still active. PgBouncer enforces `connection_limit=1` and the second request times out after 10 seconds — landing on the error boundary every time the user clicks refresh.

**What I did instead:** Added a dev-only branch in `createPrismaClient` that uses `DIRECT_URL` (Supabase session-mode pooler, port 5432, no connection limit) instead of `DATABASE_URL`:

```ts
function createPrismaClient() {
  if (process.env.NODE_ENV !== 'production' && process.env.DIRECT_URL) {
    return new PrismaClient({ datasources: { db: { url: process.env.DIRECT_URL } } })
  }
  return new PrismaClient()
}
```

Production continues to use the transaction-mode pooler via `DATABASE_URL`. Development uses the session-mode URL which supports concurrent persistent connections.

---

## 27. Entry 26's fix was wrong — session-mode pooler exhausts the free-tier connection pool

**When:** Debugging a "Could not load inventory data" error that appeared during a live review session

**What Entry 26 concluded:** Use Supabase's session-mode pooler (port 5432) as `DIRECT_URL` for development, because it doesn't enforce `connection_limit=1` and supports concurrent persistent connections.

**What was actually wrong with that conclusion:** Session-mode pooler (port 5432) allocates one dedicated Postgres connection per Prisma client. It does not multiplex. Running a handful of diagnostic scripts — each creating a `PrismaClient` without calling `$disconnect()` before `process.exit()` — saturated the free tier's connection pool in minutes. The dashboard then showed the error boundary on every request, even though the port was reachable via TCP. The error changed from a timeout to "Can't reach database server" because PgBouncer was accepting TCP connections but had no slots to complete the Postgres handshake.

**What I did instead:** Point both `DATABASE_URL` and `DIRECT_URL` at the transaction-mode pooler (port 6543) and add `sslmode=require`. Remove `connection_limit=1` — that parameter throttles Prisma's own connection pool, not PgBouncer's. With transaction-mode, PgBouncer multiplexes many Prisma connections over a small number of actual Postgres connections, so individual scripts opening and not closing a client do not exhaust the pool.

```
DATABASE_URL="...pooler.supabase.com:6543/postgres?pgbouncer=true&sslmode=require"
DIRECT_URL="...pooler.supabase.com:6543/postgres?pgbouncer=true&sslmode=require"
```

The lesson: session-mode and transaction-mode are not interchangeable. Session-mode is "one real connection per client" — fine for a single long-lived server but lethal for anything that creates multiple short-lived clients. Transaction-mode is "share connections across clients per transaction" — the right choice when the client count is not controlled. `sslmode=require` must be explicit; relying on SSL negotiation produces intermittent failures that look like network errors.

---

## 28. AI-generated README had two factual errors that didn't match the code

**When:** Pre-submission audit of README.md against the actual codebase

**What the README said:**

1. "It scans 200 SKUs against **30 days** of sales history" (opening paragraph)
2. "Tabs across the top filter the list by stock-out risk, excess inventory, **unreliable supplier**, or healthy" (Screens section)

**What was wrong:**

1. The seed script generates **90 days** of sales history per product (`seed.ts:60` — `totalSold / 90`). The 30-day figure appears elsewhere in the README correctly (the ranking window uses 30 days of recent sales). The opening paragraph confused the ranking window with the seed data depth.

2. The filter tab is labelled **"Late supplier"** in `priority-list.tsx:14`, and the underlying category value is `late-supplier` throughout the codebase. "Unreliable supplier" is a reasonable description of what the tab means, but it is not what the UI says. A reviewer opening the app would see a discrepancy immediately.

**What I did instead:** Read the actual source (`seed.ts`, `priority-list.tsx`) and corrected both strings. Neither error would have been caught by running tests — they are documentation errors, not logic errors. The fix required a human cross-checking prose against code, not a compiler.

The lesson: AI-generated documentation drifts from the code it describes. Numbers and UI labels are the most common failure points because the model writes from context, not from reading the live file. Any README claim that cites a specific number, label, or file path should be verified against the source before publishing.

The lesson: `connection_limit=1` on a PgBouncer transaction-mode pooler is correct for serverless functions (each invocation is independent) but pathological for a local dev server (concurrent requests share one process). The `DATABASE_URL` / `DIRECT_URL` split in Prisma exists precisely for this: use the pooler in prod, bypass it in dev. If `router.refresh()` causes connection pool errors in development, the fix is a URL split, not a retry loop or longer timeout.

---

## 29. Replaced the Anthropic SDK with Google Gemini due to exhausted API credits

**When:** Post-deploy smoke test — the "Ask the data" feature returned a 400 error in production

**What the error said:**

```
400 Your credit balance is too low to access the Anthropic API.
Please go to Plans & Billing to upgrade or purchase credits.
```

**What was wrong:** The Anthropic free-tier credits from account creation were exhausted. The API key was valid but the account had a zero balance.

**What I did instead:** Swapped the AI provider to Google Gemini, which offers a free tier with no credit card required. The only file that changed was `app/api/ask/route.ts`. The architectural pattern — model returns a structured filter object, deterministic code runs the query, model explains the result — is identical across both SDKs. Changes made:

- Removed `@anthropic-ai/sdk`, added `@google/generative-ai 0.24.1`
- Replaced `Anthropic` client with `GoogleGenerativeAI` client
- Replaced Anthropic `tools[]` schema with Gemini `functionDeclarations[]` schema (same fields, different shape)
- Enum fields in the schema require an explicit `format: 'enum'` property in the Gemini SDK — the TypeScript compiler caught this immediately
- Two-step conversation pattern is identical: send question → receive function call → send function result → receive answer
- Rate limiter, auth, Zod validation, timeout, and all business logic unchanged

The lesson: isolating AI calls to a single route handler (`app/api/ask/route.ts`) makes provider swaps a 50-line change. The rest of the application — UI, DB, auth, business logic — has zero awareness of which model is behind the endpoint.

---

## 30. Assumed Gemini API keys always start with `AIzaSy` — that assumption was wrong

**When:** Setting up the Gemini API key in `.env.local` and Vercel

**What I assumed:** All Google AI Studio API keys start with `AIzaSy`. When the user pasted a key starting with `AQ.`, I told them it was invalid and asked for a new one.

**What was actually wrong:** Newer Google AI Studio keys use an `AQ.` prefix — a different credential format tied to a specific Google Cloud project. Both formats are valid. I compounded the error by prepending `AIzaSy` to the `AQ.` key before storing it, producing a completely invalid value.

**What I did instead:** Read the key directly from the user's screenshot of the API key details page, used the exact value shown, removed the corrupted Vercel secret, and added the correct one.

The lesson: do not validate secret formats against pattern assumptions. Store exactly what the user provides. If the API rejects it, the rejection error will describe the actual problem. Guessing at formats and transforming the value introduces a silent corruption that is harder to debug than the original error.

---

## 31. Available Gemini models had to be discovered by querying the API directly

**When:** Finding the right model name after the provider swap

**What happened:** The model name in `route.ts` was set to `gemini-1.5-flash`. The API returned 404 — not available on `v1beta`. Following the error message's suggestion, I tried `gemini-2.0-flash` — also unavailable ("no longer available, please use `gemini-3.8-flash`"). Switching to `gemini-3.8-flash` returned 503 (high demand). Trying `gemini-3.8-flash-lite` returned 404 (does not exist).

**What I did instead:** Queried the API's model listing endpoint directly to get the authoritative list:

```bash
curl "https://generativelanguage.googleapis.com/v1beta/models?key=$GEMINI_API_KEY" \
  | python3 -c "
import json,sys
data=json.load(sys.stdin)
for m in data.get('models',[]):
    if 'generateContent' in m.get('supportedGenerationMethods',[]):
        print(m['name'])
"
```

This returned the exact set of models that support `generateContent` for this key. The current stable model is `gemini-3.8-flash`. The 503 is a temporary capacity issue on Google's side, not a configuration error. The app stays on `gemini-3.8-flash` and falls back gracefully with a 504 timeout if the model is unavailable.

The lesson: when a provider's model names are uncertain, query the listing endpoint rather than guessing. Error messages from AI APIs often suggest the wrong successor model or lag behind actual availability. The listing endpoint is the only authoritative source.
