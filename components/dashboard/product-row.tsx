import { cn } from '@/lib/utils'
import type { EnrichedProduct, StockOutRisk, ProductCategory } from '@/lib/inventory'

const riskStripe: Record<StockOutRisk, string> = {
  critical: 'border-l-red-500',
  high: 'border-l-orange-400',
  medium: 'border-l-amber-400',
  low: 'border-l-emerald-400',
}

const categoryBadge: Record<ProductCategory, string> = {
  'stock-out': 'bg-red-50 text-red-700 ring-1 ring-red-200',
  excess: 'bg-amber-50 text-amber-700 ring-1 ring-amber-200',
  'late-supplier': 'bg-orange-50 text-orange-700 ring-1 ring-orange-200',
  healthy: 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200',
}

const categoryLabel: Record<ProductCategory, string> = {
  'stock-out': 'Stock Out',
  excess: 'Excess',
  'late-supplier': 'Late Supplier',
  healthy: 'Healthy',
}

interface ProductRowProps {
  product: EnrichedProduct
  selected: boolean
  onClick: () => void
}

export function ProductRow({ product, selected, onClick }: ProductRowProps) {
  const days = isFinite(product.daysOfSupply) ? Math.round(product.daysOfSupply) : '∞'

  return (
    <button
      onClick={onClick}
      className={cn(
        'w-full text-left rounded-lg border-l-4 border border-border bg-card px-4 py-3 space-y-1.5 transition-colors',
        'hover:bg-secondary/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1',
        riskStripe[product.stockOutRisk],
        selected && 'bg-secondary ring-1 ring-primary/20',
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="font-display text-sm font-medium leading-tight truncate">{product.name}</p>
          <p className="text-xs text-muted-foreground tabular-nums mt-0.5">
            {product.sku} &middot; {days}d supply
          </p>
        </div>
        <span
          className={cn(
            'flex-shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide',
            categoryBadge[product.category],
          )}
        >
          {categoryLabel[product.category]}
        </span>
      </div>
      <p className="text-xs text-muted-foreground leading-snug line-clamp-2">{product.reason}</p>
    </button>
  )
}
