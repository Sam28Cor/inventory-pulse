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
