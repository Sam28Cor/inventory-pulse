'use client'

import { useState } from 'react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Separator } from '@/components/ui/separator'
import { SalesSparkline } from './sales-sparkline'
import { cn } from '@/lib/utils'
import type { EnrichedProduct, ProductCategory, StockOutRisk } from '@/lib/inventory'

const riskColor: Record<StockOutRisk, string> = {
  critical: 'text-red-600',
  high: 'text-orange-500',
  medium: 'text-amber-500',
  low: 'text-emerald-600',
}

const categoryColor: Record<ProductCategory, string> = {
  'stock-out': 'bg-red-50 text-red-700 ring-1 ring-red-200',
  excess: 'bg-amber-50 text-amber-700 ring-1 ring-amber-200',
  'late-supplier': 'bg-orange-50 text-orange-700 ring-1 ring-orange-200',
  healthy: 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200',
}

function Stat({ label, value, sub }: { label: string; value: string | number; sub?: string }) {
  return (
    <div className="space-y-0.5">
      <p className="text-xs text-muted-foreground uppercase tracking-wide font-medium">{label}</p>
      <p className="text-2xl font-semibold tabular-nums leading-none">{value}</p>
      {sub && <p className="text-xs text-muted-foreground">{sub}</p>}
    </div>
  )
}

interface RecommendationPanelProps {
  product: EnrichedProduct | null
}

export function RecommendationPanel({ product }: RecommendationPanelProps) {
  const [copied, setCopied] = useState(false)

  if (!product) {
    return (
      <div className="flex flex-col items-center justify-center h-64 rounded-xl border border-dashed border-border bg-muted/20">
        <p className="text-sm text-muted-foreground">Select a product to see recommendations</p>
        <p className="text-xs text-muted-foreground/60 mt-1">Click any row in the priority list</p>
      </div>
    )
  }

  const days = isFinite(product.daysOfSupply) ? Math.round(product.daysOfSupply) : '∞'
  const avgSales = product.avgDailySales.toFixed(1)
  const margin =
    product.unitPrice > 0
      ? (((product.unitPrice - product.unitCost) / product.unitPrice) * 100).toFixed(0)
      : 'N/A'

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(product!.reason)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      // Clipboard not available — silently ignore
    }
  }

  return (
    <Card className="shadow-sm">
      <CardHeader className="pb-3">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <CardTitle className="font-display text-xl leading-tight">{product.name}</CardTitle>
            <p className="text-xs text-muted-foreground mt-1 tabular-nums">
              {product.sku} &middot; {product.category}
            </p>
          </div>
          <span
            className={cn(
              'flex-shrink-0 rounded-full px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wide',
              categoryColor[product.category],
            )}
          >
            {product.category.replace('-', ' ')}
          </span>
        </div>
      </CardHeader>

      <CardContent className="space-y-5">
        <div className="grid grid-cols-3 gap-4">
          <Stat label="Days Supply" value={days} sub={`Lead: ${product.supplierLeadTimeDays}d`} />
          <Stat label="In Stock" value={product.currentStock.toLocaleString()} sub="units" />
          <Stat label="Daily Sales" value={avgSales} sub="units / day" />
        </div>

        <div>
          <div className="flex items-center justify-between mb-2">
            <p className="text-xs text-muted-foreground uppercase tracking-wide font-medium">
              30-Day Sales
            </p>
            <span className={cn('text-xs font-semibold', riskColor[product.stockOutRisk])}>
              {product.stockOutRisk.charAt(0).toUpperCase() + product.stockOutRisk.slice(1)} risk
            </span>
          </div>
          <SalesSparkline data={product.dailySales} className="w-full h-12" />
        </div>

        <Separator />

        {product.reorderQuantity > 0 ? (
          <div className="rounded-lg bg-primary/5 border border-primary/20 p-4 space-y-2">
            <div className="flex items-start justify-between gap-2">
              <p className="text-xs text-muted-foreground uppercase tracking-wide font-medium">
                Reorder Recommendation
              </p>
              <Button
                variant="ghost"
                size="sm"
                onClick={handleCopy}
                className="h-6 px-2 text-[10px] text-muted-foreground hover:text-foreground -mt-0.5 -mr-1"
              >
                {copied ? 'Copied' : 'Copy'}
              </Button>
            </div>
            <div className="flex items-baseline gap-2">
              <span className="text-3xl font-bold tabular-nums text-primary">
                {product.reorderQuantity.toLocaleString()}
              </span>
              <span className="text-sm text-muted-foreground">units from {product.supplierName}</span>
            </div>
            <p className="text-xs text-muted-foreground leading-relaxed">{product.reason}</p>
          </div>
        ) : (
          <div className="rounded-lg bg-muted/40 border border-border p-4 space-y-1">
            <p className="text-xs text-muted-foreground uppercase tracking-wide font-medium">
              Reorder Recommendation
            </p>
            <p className="text-sm font-medium text-emerald-600">No reorder needed</p>
            <p className="text-xs text-muted-foreground leading-relaxed">{product.reason}</p>
          </div>
        )}

        <Separator />

        <div className="grid grid-cols-2 gap-4 text-sm">
          <div>
            <p className="text-xs text-muted-foreground uppercase tracking-wide font-medium mb-1">
              Supplier
            </p>
            <p className="font-medium">{product.supplierName}</p>
            <p className="text-xs text-muted-foreground">
              {Math.round(product.supplierReliabilityScore * 100)}% reliable &middot;{' '}
              {product.supplierLeadTimeDays}d lead
            </p>
          </div>
          <div>
            <p className="text-xs text-muted-foreground uppercase tracking-wide font-medium mb-1">
              Economics
            </p>
            <p className="font-medium tabular-nums">${product.unitCost.toFixed(2)} cost</p>
            <p className="text-xs text-muted-foreground tabular-nums">
              ${product.unitPrice.toFixed(2)} price &middot; {margin !== 'N/A' ? `${margin}%` : margin} margin
            </p>
          </div>
        </div>
      </CardContent>
    </Card>
  )
}
