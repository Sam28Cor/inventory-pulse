# CLAUDE.md — inventory-pulse

## Project Overview

Inventory intelligence application for an operations lead at an $80M consumer products company. The app answers one question every morning: **what needs action today, and why.** Three core surfaces: a ranked priority list, a plain-English question box, and a deterministic reorder recommendation panel.

## Tech Stack & Constraints

- Next.js 14 (App Router, Server Components by default)
- TypeScript in strict mode
- Tailwind CSS only. No CSS modules, no styled-components.
- shadcn/ui for all primitives (Card, Table, Badge, Button, Input, Skeleton)
- Supabase for Auth + Postgres (via `@supabase/ssr`)
- Claude API (Anthropic SDK) with tool use for the question box
- Vitest for unit tests
- Deploy: Vercel

## Design Constraints (non-negotiable)

- **Single accent color** defined as CSS variable `--accent`. No default purple.
- **Two typefaces max.** Display font must NOT be Inter, Roboto, Arial, or system-ui. Use a distinctive serif or geometric sans (e.g., "Instrument Serif" + "Geist Sans").
- **Every data row must display a plain-English reason string.** No badge-only rows.
- **Loading states, empty states, and error states are REQUIRED** on every data surface. Skeletons over spinners.
- **No decorative gradients, no fake 3D.** Whitespace, alignment, and scale create hierarchy first.
- **Buttons and interactive elements must have hover and focus-visible states.**

## Architecture Decisions

- All business logic lives in `/lib`. Components never compute business rules.
- `/lib/inventory.ts` contains pure functions: `calculateDaysOfSupply`, `calculateStockOutRisk`, `calculateReorderQuantity`, `rankProductsByUrgency`.
- Every function that touches money, inventory, or supplier data MUST have a unit test in `/lib/__tests__/`.
- The "Ask the data" feature uses Claude tool use. The model returns a structured filter object, NEVER raw SQL. Our code runs the filter against the database.
- The reorder recommendation is deterministic. It comes from `/lib/inventory.ts`, not from the LLM. The LLM explains. The formula decides.

## Directory Structure

/app
/login — sign-in page
/dashboard — priority view + ask box + recommendation panel
/api/ask — Claude tool-use endpoint
/components
/ui — shadcn primitives only
/dashboard — feature components
/lib
inventory.ts — pure business logic
supabase.ts — client + server helpers
errors.ts — error helpers
/prisma
schema.prisma — database schema
seed.ts — realistic seed data


## Conventions

- **Naming:** Components PascalCase. Utilities camelCase. Files kebab-case.
- **Error handling:** Use `/lib/errors.ts`. Never throw raw strings.
- **Validation:** Use Zod for all external input (API routes, form submissions).
- **Components:** Named exports. One component per file.
- **Tests:** Co-locate in `/lib/__tests__/`. Every business logic function has edge-case tests (zero sales, zero stock, negative inputs).

## Commands

```bash
pnpm install
pnpm dev
NODE_OPTIONS='--require=./vitest-crypto-polyfill.cjs' pnpm vitest run
pnpm tsc --noEmit
pnpm lint
pnpm build
```

## Anti-Patterns

Do not do these without explicit instruction:

- Do not mock the database in integration tests.
- Do not add new dependencies without flagging them first.
- Do not write comments that restate the function name ("// calculates reorder quantity").
- Do not use `any` type.
- Do not skip loading/empty/error states on any data surface.
- Do not let the LLM write SQL. It returns structured filters only.


## Supabase Client Split

`lib/supabase.ts` — browser/client only (`createBrowserClient`). Import from client components.
`lib/supabase-server.ts` — server only (`createServerClient` + `cookies()`). Import from Server Components and Route Handlers only. Never import from client components.

## Current State

- [x] Project scaffolded
- [x] CLAUDE.md created
- [x] MCP servers connected
- [x] Database schema + seed data
- [x] Business logic + tests (88 tests, all passing)
- [x] Auth + login (Supabase Auth, middleware protection)
- [x] Priority view (Server Component, ranked by urgency, filter tabs, loading/empty/error states)
- [x] Ask the data (`query_inventory` tool use, 10 req/min rate limit, 20s timeout, filter + rows in response)
- [x] Recommendation panel (deterministic reorder formula + sparkline + "Copy recommendation" button)
- [x] Dashboard header ("Last updated" timestamp + refresh button + sign out)
- [x] UI polish (Instrument Serif + Geist Sans, blue accent, risk stripe badges)
- [ ] Deployed to Vercel

## Next Steps

Phase 4 — deploy to Vercel.

1. Create a Vercel project linked to this repo.
2. Set all env vars in Vercel dashboard:
   - `NEXT_PUBLIC_SUPABASE_URL`
   - `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`
   - `SUPABASE_SERVICE_ROLE_KEY`
   - `DATABASE_URL` (Supabase Postgres connection pooler URL)
   - `DIRECT_URL` (Supabase Postgres direct URL for migrations)
   - `ANTHROPIC_API_KEY`
3. Run `pnpm tsx prisma/seed-user.ts` against the production Supabase instance to create the demo user (`ops@demo.nine67.com` / `DemoPass123!`).
4. Run `pnpm prisma migrate deploy` or apply the migration SQL directly in Supabase Studio.
5. Run `pnpm prisma db seed` to populate realistic product, supplier, and sales data.
6. **Before allowing public access:** replace the in-memory rate limiter in `app/api/ask/route.ts` with a distributed store (Upstash Redis or a Supabase counter table). The current limiter resets on cold starts and is not shared across serverless instances.