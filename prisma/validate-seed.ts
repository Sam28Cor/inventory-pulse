import { PrismaClient } from '@prisma/client'

const prisma = new PrismaClient()

async function main() {
  let failed = false

  function fail(msg: string) {
    console.error(`  FAIL: ${msg}`)
    failed = true
  }

  function pass(msg: string) {
    console.log(`  PASS: ${msg}`)
  }

  // ── Negative stock ────────────────────────────────────────────────────────
  const negativeStock = await prisma.stockLevel.count({
    where: { currentQuantity: { lt: 0 } },
  })
  if (negativeStock > 0) fail(`${negativeStock} products have negative stock`)
  else pass('No negative stock quantities')

  // ── Negative sales ────────────────────────────────────────────────────────
  const negativeSales = await prisma.salesHistory.count({
    where: { quantitySold: { lt: 0 } },
  })
  if (negativeSales > 0) fail(`${negativeSales} sales records have negative quantity`)
  else pass('No negative sales quantities')

  // ── Exactly 90 days per product ───────────────────────────────────────────
  const products = await prisma.product.findMany({ select: { id: true, sku: true } })
  const salesByProduct = await prisma.salesHistory.groupBy({ by: ['productId'], _count: { id: true } })

  const countMap = new Map(salesByProduct.map((r) => [r.productId, r._count.id]))
  const badHistory: string[] = []
  for (const p of products) {
    const count = countMap.get(p.id) ?? 0
    if (count !== 90) badHistory.push(`${p.sku} has ${count} days`)
  }
  if (badHistory.length > 0) {
    fail(`${badHistory.length} products don't have exactly 90 days of history: ${badHistory.slice(0, 5).join(', ')}`)
  } else {
    pass('All 200 products have exactly 90 days of sales history')
  }

  // ── Scenario counts ───────────────────────────────────────────────────────
  // Sequential small queries — avoids both the 18k-row findMany and concurrent
  // connection pressure on Supabase's session pooler.
  const salesSums = await prisma.salesHistory.groupBy({ by: ['productId'], _sum: { quantitySold: true } })
  const stockLevels = await prisma.stockLevel.findMany({ select: { productId: true, currentQuantity: true } })
  const productsWithSuppliers = await prisma.product.findMany({
    select: {
      id: true,
      supplier: { select: { avgLeadTimeDays: true, reliabilityScore: true } },
    },
  })

  const totalSalesMap = new Map(salesSums.map((r) => [r.productId, r._sum.quantitySold ?? 0]))
  const stockMap = new Map(stockLevels.map((r) => [r.productId, r.currentQuantity]))

  let scenarioA = 0
  let scenarioB = 0
  let scenarioC = 0
  let healthy = 0

  for (const p of productsWithSuppliers) {
    const currentQty = stockMap.get(p.id)
    if (currentQty === undefined) continue

    const totalSales = totalSalesMap.get(p.id) ?? 0
    const avgDailySales = totalSales / 90
    const daysOfSupply = avgDailySales > 0 ? currentQty / avgDailySales : 9999

    const isA = daysOfSupply < 7 && p.supplier.reliabilityScore > 0.8
    const isB = daysOfSupply > 60 && avgDailySales < 20
    const isC =
      p.supplier.reliabilityScore < 0.70 &&
      p.supplier.avgLeadTimeDays > 14 &&
      daysOfSupply >= 8 &&
      daysOfSupply <= 20

    if (isA) scenarioA++
    else if (isB) scenarioB++
    else if (isC) scenarioC++
    else healthy++
  }

  console.log('\nScenario counts:')
  console.log(`  A (stock-out risk):   ${scenarioA}  (expected: 10)`)
  console.log(`  B (excess stock):     ${scenarioB}  (expected: 15)`)
  console.log(`  C (late supplier):    ${scenarioC}  (expected: 5)`)
  console.log(`  Healthy:              ${healthy}  (expected: 170)`)

  if (scenarioA !== 10) fail(`Scenario A: expected exactly 10, got ${scenarioA}`)
  else pass(`Scenario A: ${scenarioA} products`)

  if (scenarioB !== 15) fail(`Scenario B: expected exactly 15, got ${scenarioB}`)
  else pass(`Scenario B: ${scenarioB} products`)

  if (scenarioC !== 5) fail(`Scenario C: expected exactly 5, got ${scenarioC}`)
  else pass(`Scenario C: ${scenarioC} products`)

  if (healthy !== 170) fail(`Healthy: expected exactly 170, got ${healthy}`)
  else pass(`Healthy: ${healthy} products`)

  console.log('\n' + (failed ? '✗ Validation FAILED' : '✓ All checks passed'))

  if (failed) process.exit(1)
}

main()
  .catch((e) => {
    console.error(e)
    process.exit(1)
  })
  .finally(() => prisma.$disconnect())
