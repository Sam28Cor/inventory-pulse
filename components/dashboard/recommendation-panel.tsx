'use client'

import { useState } from 'react'
import { Separator } from '@/components/ui/separator'
import { SalesSparkline } from './sales-sparkline'
import { cn } from '@/lib/utils'
import type { EnrichedProduct, StockOutRisk } from '@/lib/inventory'

const riskLabel: Record<StockOutRisk, string> = {
  critical: 'Critical',
  high: 'High',
  medium: 'Medium',
  low: 'Low',
}

const riskClass: Record<StockOutRisk, string> = {
  critical: 'text-risk-high',
  high: 'text-risk-medium',
  medium: 'text-risk-low',
  low: 'text-status-healthy',
}

interface RecommendationPanelProps {
  product: EnrichedProduct | null
}

export function RecommendationPanel({ product }: RecommendationPanelProps) {
  const [copied, setCopied] = useState(false)

  if (!product) {
    return (
      <div className="flex flex-col items-center justify-center h-48 rounded-lg border border-dashed border-border">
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
    if (!product) return
    try {
      await navigator.clipboard.writeText(product.reason)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      // Clipboard not available
    }
  }

  return (
    <div className="space-y-5">
      <div>
        <h2 className="font-display text-2xl leading-tight">{product.name}</h2>
        <p className="text-xs text-muted-foreground mt-1 tabular-nums">
          {product.sku} &middot;{' '}
          <span className={cn(riskClass[product.stockOutRisk])}>
            {riskLabel[product.stockOutRisk]} risk
          </span>
        </p>
      </div>

      <div className="grid grid-cols-3 gap-4">
        <div>
          <p className="text-[10px] text-muted-foreground uppercase tracking-wide font-medium">Days supply</p>
          <p className="text-2xl font-semibold tabular-nums mt-0.5 leading-none">{days}</p>
          <p className="text-[11px] text-muted-foreground mt-1">Lead: {product.supplierLeadTimeDays}d</p>
        </div>
        <div>
          <p className="text-[10px] text-muted-foreground uppercase tracking-wide font-medium">In stock</p>
          <p className="text-2xl font-semibold tabular-nums mt-0.5 leading-none">{product.currentStock.toLocaleString()}</p>
          <p className="text-[11px] text-muted-foreground mt-1">units</p>
        </div>
        <div>
          <p className="text-[10px] text-muted-foreground uppercase tracking-wide font-medium">Daily sales</p>
          <p className="text-2xl font-semibold tabular-nums mt-0.5 leading-none">{avgSales}</p>
          <p className="text-[11px] text-muted-foreground mt-1">units/day</p>
        </div>
      </div>

      <div>
        <p className="text-[10px] text-muted-foreground uppercase tracking-wide font-medium mb-2">30-day trend</p>
        <SalesSparkline data={product.dailySales} className="w-full h-10" />
      </div>

      <Separator />

      {product.reorderQuantity > 0 ? (
        <div className="space-y-3">
          <div className="flex items-start justify-between gap-2">
            <p className="text-[10px] text-muted-foreground uppercase tracking-wide font-medium">
              Reorder recommendation
            </p>
            <button
              onClick={handleCopy}
              className="text-[11px] text-accent hover:opacity-70 transition-opacity focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded"
            >
              {copied ? 'Copied' : 'Copy'}
            </button>
          </div>
          <div className="flex items-baseline gap-2">
            <span className="text-4xl font-bold tabular-nums text-accent">
              {product.reorderQuantity.toLocaleString()}
            </span>
            <span className="text-sm text-muted-foreground">units from {product.supplierName}</span>
          </div>
          <p className="text-sm text-muted-foreground leading-relaxed">{product.reason}</p>
        </div>
      ) : (
        <div className="space-y-2">
          <p className="text-[10px] text-muted-foreground uppercase tracking-wide font-medium">
            Reorder recommendation
          </p>
          <p className="text-sm font-medium text-status-healthy">No reorder needed</p>
          <p className="text-sm text-muted-foreground leading-relaxed">{product.reason}</p>
        </div>
      )}

      <Separator />

      <div className="grid grid-cols-2 gap-4">
        <div>
          <p className="text-[10px] text-muted-foreground uppercase tracking-wide font-medium mb-1.5">Supplier</p>
          <p className="text-sm font-medium">{product.supplierName}</p>
          <p className="text-xs text-muted-foreground mt-0.5">
            {Math.round(product.supplierReliabilityScore * 100)}% reliable · {product.supplierLeadTimeDays}d lead
          </p>
        </div>
        <div>
          <p className="text-[10px] text-muted-foreground uppercase tracking-wide font-medium mb-1.5">Economics</p>
          <p className="text-sm font-medium tabular-nums">${product.unitCost.toFixed(2)} cost</p>
          <p className="text-xs text-muted-foreground tabular-nums mt-0.5">
            ${product.unitPrice.toFixed(2)} price · {margin !== 'N/A' ? `${margin}%` : margin} margin
          </p>
        </div>
      </div>
    </div>
  )
}
