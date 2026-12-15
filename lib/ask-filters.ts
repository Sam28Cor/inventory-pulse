import { z } from 'zod'
import type { EnrichedProduct } from '@/lib/inventory'

export const FilterSchema = z.object({
  product_name_contains: z.string().optional(),
  category: z.string().optional(),
  risk_type: z.enum(['stock_out', 'excess', 'late_supplier', 'all']).optional(),
  days_ahead: z.number().optional(),
  sort_by: z.enum(['urgency', 'name', 'stock']).optional(),
})
export type FilterInput = z.infer<typeof FilterSchema>

export function applyFilter(products: EnrichedProduct[], filter: FilterInput): EnrichedProduct[] {
  let results = [...products]

  if (filter.product_name_contains) {
    const q = filter.product_name_contains.toLowerCase()
    results = results.filter((p) => p.name.toLowerCase().includes(q))
  }

  if (filter.category) {
    const q = filter.category.toLowerCase()
    results = results.filter((p) => p.category.toLowerCase().includes(q))
  }

  if (filter.risk_type && filter.risk_type !== 'all') {
    const categoryMap: Record<string, string> = {
      stock_out: 'stock-out',
      excess: 'excess',
      late_supplier: 'late-supplier',
    }
    const target = categoryMap[filter.risk_type]
    results = results.filter((p) => p.category === target)
  }

  if (filter.days_ahead !== undefined) {
    results = results.filter(
      (p) => isFinite(p.daysOfSupply) && p.daysOfSupply <= filter.days_ahead!,
    )
  }

  if (filter.sort_by === 'name') {
    results = results.sort((a, b) => a.name.localeCompare(b.name))
  } else if (filter.sort_by === 'stock') {
    results = results.sort((a, b) => a.currentStock - b.currentStock)
  }

  return results.slice(0, 10)
}

export function summarizeProducts(products: EnrichedProduct[]): string {
  if (products.length === 0) return 'No products matched the filter.'
  return products
    .map(
      (p, i) =>
        `${i + 1}. ${p.name} (${p.sku}): ${isFinite(p.daysOfSupply) ? `${Math.round(p.daysOfSupply)} days` : '∞'} supply, ${p.stockOutRisk} risk, reorder qty ${p.reorderQuantity}. ${p.reason}`,
    )
    .join('\n')
}
