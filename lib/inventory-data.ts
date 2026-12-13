import { prisma } from '@/lib/prisma'
import { rankProductsByUrgency, type InventoryProduct } from '@/lib/inventory'

export const WINDOW_DAYS = 30

export async function fetchRankedProducts() {
  const windowStart = new Date(Date.now() - WINDOW_DAYS * 24 * 60 * 60 * 1000)

  const dbProducts = await prisma.product.findMany({
    include: {
      supplier: true,
      stockLevel: true,
      salesHistory: {
        where: { date: { gte: windowStart } },
        orderBy: { date: 'asc' },
      },
    },
  })

  const inputs: InventoryProduct[] = dbProducts.map((p) => ({
    id: p.id,
    name: p.name,
    sku: p.sku,
    category: p.category,
    unitCost: p.unitCost,
    unitPrice: p.unitPrice,
    safetyStock: p.safetyStock,
    currentStock: p.stockLevel?.currentQuantity ?? 0,
    avgDailySales: p.salesHistory.reduce((s, h) => s + h.quantitySold, 0) / WINDOW_DAYS,
    supplierLeadTimeDays: p.supplier.avgLeadTimeDays,
    supplierReliabilityScore: p.supplier.reliabilityScore,
  }))

  const ranked = rankProductsByUrgency(inputs)
  const dbById = new Map(dbProducts.map((p) => [p.id, p]))

  return { ranked, dbById, windowStart }
}
