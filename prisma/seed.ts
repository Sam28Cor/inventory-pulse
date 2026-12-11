import { PrismaClient } from '@prisma/client'
import {
  makePrng,
  randBetween,
  randInt,
  buildSuppliers,
  buildProductSpecs,
  buildSalesHistory,
  buildStockLevel,
  CATEGORIES,
  PRODUCT_TEMPLATES,
} from './seed-utils'

const prisma = new PrismaClient()
const rng = makePrng(42)
const rb = (min: number, max: number) => randBetween(rng, min, max)
const ri = (min: number, max: number) => randInt(rng, min, max)

async function main() {
  console.log('Clearing existing data...')
  await prisma.stockLevel.deleteMany()
  await prisma.salesHistory.deleteMany()
  await prisma.product.deleteMany()
  await prisma.supplier.deleteMany()

  console.log('Seeding suppliers...')
  const supplierData = buildSuppliers(rng)
  const suppliers = await Promise.all(
    supplierData.map((s) => prisma.supplier.create({ data: s })),
  )

  console.log('Seeding products, sales history, and stock levels...')
  const specs = buildProductSpecs(rng)

  for (const spec of specs) {
    const category = CATEGORIES[spec.categoryIndex]
    const templateName = PRODUCT_TEMPLATES[category][spec.productIndex]
    const sku = `${category.slice(0, 3).toUpperCase()}-${String(spec.categoryIndex * 40 + spec.productIndex + 1).padStart(4, '0')}`
    const supplier = suppliers[spec.supplierIndex]

    const unitCost = parseFloat(rb(4, 120).toFixed(2))

    const product = await prisma.product.create({
      data: {
        name: templateName,
        sku,
        category,
        unitCost,
        unitPrice: parseFloat((unitCost * rb(1.4, 2.8)).toFixed(2)),
        safetyStock: ri(20, 200),
        supplierId: supplier.id,
      },
    })

    // Build sales first, compute actual avg from real records to size stock correctly.
    const salesRecords = buildSalesHistory(rng, product.id, spec.velocity)
    await prisma.salesHistory.createMany({ data: salesRecords })

    const totalSold = salesRecords.reduce((sum, r) => sum + r.quantitySold, 0)
    const actualAvg = totalSold / 90

    const stockData = buildStockLevel(rng, product.id, actualAvg, spec.scenario)
    await prisma.stockLevel.create({ data: stockData })
  }

  console.log('Done.')
}

main()
  .catch((e) => {
    console.error(e)
    process.exit(1)
  })
  .finally(() => prisma.$disconnect())
