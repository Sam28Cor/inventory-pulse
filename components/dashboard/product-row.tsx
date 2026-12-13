import { cn } from '@/lib/utils'
import type { EnrichedProduct, StockOutRisk } from '@/lib/inventory'

const riskDotClass: Record<StockOutRisk, string> = {
  critical: 'bg-risk-high',
  high: 'bg-risk-medium',
  medium: 'bg-risk-low',
  low: 'bg-status-healthy',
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
        'relative w-full text-left pl-5 pr-4 py-3.5 transition-colors',
        'hover:bg-secondary/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset',
      )}
    >
      {/* Selection indicator — independent of border utilities to avoid tailwind-merge conflicts */}
      <span
        className={cn(
          'absolute left-0 inset-y-0 w-1 transition-colors',
          selected ? 'bg-accent' : 'bg-transparent',
        )}
      />
      <div className="flex items-start gap-3">
        <span
          className={cn('mt-[7px] w-2 h-2 rounded-full flex-shrink-0', riskDotClass[product.stockOutRisk])}
          aria-label={`${product.stockOutRisk} risk`}
        />
        <div className="flex-1 min-w-0">
          <div className="flex items-baseline justify-between gap-3">
            <p className="text-sm font-medium leading-tight truncate">{product.name}</p>
            <span className="flex-shrink-0 text-xs tabular-nums text-muted-foreground whitespace-nowrap">
              {product.currentStock.toLocaleString()} · {days}d
            </span>
          </div>
          <p className="text-[11px] text-muted-foreground/60 mt-0.5 tabular-nums">{product.sku}</p>
          <p className="text-xs text-muted-foreground mt-1.5 leading-snug line-clamp-2">{product.reason}</p>
        </div>
      </div>
    </button>
  )
}
