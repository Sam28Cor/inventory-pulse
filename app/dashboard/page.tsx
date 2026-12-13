import { redirect } from 'next/navigation'
import { prisma } from '@/lib/prisma'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import {
  rankProductsByUrgency,
  categorizeProduct,
  type EnrichedProduct,
  type InventoryProduct,
} from '@/lib/inventory'
import { DashboardShell } from '@/components/dashboard/dashboard-shell'

const WINDOW_DAYS = 30

export default async function DashboardPage() {
  const supabase = createServerSupabaseClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) redirect('/login')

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

  const inventoryInputs: InventoryProduct[] = dbProducts.map((p) => {
    const totalSold = p.salesHistory.reduce((sum, s) => sum + s.quantitySold, 0)
    return {
      id: p.id,
      name: p.name,
      sku: p.sku,
      category: p.category,
      unitCost: p.unitCost,
      unitPrice: p.unitPrice,
      safetyStock: p.safetyStock,
      currentStock: p.stockLevel?.currentQuantity ?? 0,
      avgDailySales: totalSold / WINDOW_DAYS,
      supplierLeadTimeDays: p.supplier.avgLeadTimeDays,
      supplierReliabilityScore: p.supplier.reliabilityScore,
    }
  })

  const ranked = rankProductsByUrgency(inventoryInputs)

  const dbById = new Map(dbProducts.map((p) => [p.id, p]))

  const products: EnrichedProduct[] = ranked.map((r) => {
    const db = dbById.get(r.id)!

    // Build sparse sales map → 30-element dense array (oldest first, today last)
    const salesByDate = new Map<string, number>()
    for (const s of db.salesHistory) {
      const key = s.date.toISOString().split('T')[0]
      salesByDate.set(key, (salesByDate.get(key) ?? 0) + s.quantitySold)
    }
    const dailySales: number[] = Array.from({ length: WINDOW_DAYS }, (_, i) => {
      const d = new Date(windowStart.getTime() + i * 24 * 60 * 60 * 1000)
      return salesByDate.get(d.toISOString().split('T')[0]) ?? 0
    })

    return {
      ...r,
      category: categorizeProduct(r),
      supplierName: db.supplier.name,
      dailySales,
    }
  })

  const lastUpdatedAt = new Date().toLocaleTimeString('en-US', {
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  })

  return <DashboardShell products={products} userEmail={user.email ?? ''} lastUpdatedAt={lastUpdatedAt} />
}
