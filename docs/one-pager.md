# Inventory-pulse — Approach Note

## The problem and what I built

An operations lead at an $80M consumer products company starts each morning without a clear view of which of their 200 SKUs need action. Stock data lives in ERP exports and spreadsheets; the ops lead spends 60–90 minutes per day deciding what to reorder and what can wait. I built Inventory-pulse: a web app that answers that question in one screen. It ranks every product by urgency, gives a one-sentence reason for each ranking, and lets the ops lead ask plain-English questions about the inventory.

## My AI workflow

I used Claude Code to draft the business logic, seed data, and API route. All output was reviewed and tested. Three examples where the first draft was wrong:

- **Days-of-supply, division-by-zero.** The initial function returned `currentStock / avgDailySales` with no guard. Zero sales returns `Infinity` in JavaScript, and the ranking formula treats the highest number as most urgent — so discontinued SKUs ranked first every morning. Fixed by making the zero-sales case explicit and assigning it zero urgency in the ranker.

- **Seed dates not anchored to midnight.** The seed script used the current timestamp without resetting to midnight. The dashboard queries from midnight boundaries, so records landed in the wrong day bucket depending on when the seed ran. One line fixed it.

- **Reorder quantity ignored current stock.** The first formula computed the full lead-time buffer without subtracting what was in the warehouse. A product with 500 units received the same recommendation as one with zero. Fixed by netting current stock from the target.

## How I tested

126 unit tests cover the four business logic functions and their edge cases: zero sales, zero stock, negative inputs, and risk threshold boundaries. The ask-the-data endpoint was verified manually with three questions: a broad risk query, a filtered category query, and an out-of-scope question ("what's the weather?") to confirm the model refuses without calling the inventory tool.

One bug that tests missed: the refresh button triggered a database connection timeout. The pooler enforces one concurrent connection; `router.refresh()` opened a second request while the first was still live. Code review caught it; unit tests don't cover concurrent load.

## Business outcome and ROI

Conservative estimates for a 200-SKU operation at $80M annual revenue:

- Stock-outs caught earlier: 5 events/year × 2 days earlier × $1,100/day/SKU = **$11K**
- Excess inventory reduced: $80K freed × 20% cost of capital = **$16K**
- Ops time recovered: 60 min/day × 250 days × $70/hr = **$17K**

Total: ~$44K/year on conservative inputs (5 events only, no customer churn). Payback period under two months at typical SaaS pricing.

## What I would build next

A daily Slack or email alert that fires when a product moves from healthy to high risk overnight. The ranking logic already runs on every page load; it needs a scheduled job and a notification destination, not new business logic.
