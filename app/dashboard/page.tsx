import { redirect } from 'next/navigation'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { categorizeProduct, type EnrichedProduct } from '@/lib/inventory'
import { fetchRankedProducts, WINDOW_DAYS } from '@/lib/inventory-data'
import { DashboardShell } from '@/components/dashboard/dashboard-shell'

export default async function DashboardPage() {
  const supabase = createServerSupabaseClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) redirect('/login')

  const { ranked, dbById, windowStart } = await fetchRankedProducts()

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

  const latestStockUpdate = Array.from(dbById.values())
    .map((p) => p.stockLevel?.lastUpdated)
    .filter((d): d is Date => d != null)
    .reduce<Date | null>((latest, d) => (latest === null || d > latest ? d : latest), null)

  const lastUpdatedAt = latestStockUpdate
    ? latestStockUpdate.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true })
    : 'Unknown'

  return <DashboardShell products={products} userEmail={user.email ?? ''} lastUpdatedAt={lastUpdatedAt} />
}
