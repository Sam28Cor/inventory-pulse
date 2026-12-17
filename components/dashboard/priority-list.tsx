'use client'

import { useState } from 'react'
import { ProductRow } from './product-row'
import { cn } from '@/lib/utils'
import type { EnrichedProduct, ProductCategory } from '@/lib/inventory'

type TabValue = 'all' | ProductCategory

const tabs: { value: TabValue; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'stock-out', label: 'Stock out' },
  { value: 'excess', label: 'Excess' },
  { value: 'late-supplier', label: 'Late supplier' },
  { value: 'healthy', label: 'Healthy' },
]

interface PriorityListProps {
  products: EnrichedProduct[]
  selectedId: string | null
  onSelect: (product: EnrichedProduct) => void
}

export function PriorityList({ products, selectedId, onSelect }: PriorityListProps) {
  const [activeTab, setActiveTab] = useState<TabValue>('all')

  const filtered =
    activeTab === 'all' ? products : products.filter((p) => p.category === activeTab)

  const counts = products.reduce(
    (acc, p) => { acc.all++; acc[p.category]++; return acc },
    { all: 0, 'stock-out': 0, excess: 0, 'late-supplier': 0, healthy: 0 } as Record<TabValue, number>,
  )

  return (
    <section>
      <div className="flex items-center gap-1 mb-4 overflow-x-auto">
        {tabs.map((t) => (
          <button
            key={t.value}
            onClick={() => setActiveTab(t.value)}
            className={cn(
              'px-3 py-1.5 text-xs rounded-md whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
              activeTab === t.value
                ? 'bg-secondary text-foreground font-medium'
                : 'text-muted-foreground hover:text-foreground hover:bg-secondary/50',
            )}
          >
            {t.label}
            {counts[t.value] > 0 && (
              <span className="ml-1.5 tabular-nums">{counts[t.value]}</span>
            )}
          </button>
        ))}
      </div>

      {filtered.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-16 text-center gap-3">
          <svg
            xmlns="http://www.w3.org/2000/svg"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="w-8 h-8 text-status-healthy"
            aria-hidden="true"
          >
            <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14" />
            <polyline points="22 4 12 14.01 9 11.01" />
          </svg>
          <p className="text-sm text-muted-foreground">
            {activeTab === 'all'
              ? 'All products healthy — no actions needed today.'
              : 'No products in this category.'}
          </p>
        </div>
      ) : (
        <div className="rounded-lg border border-border overflow-hidden divide-y divide-border">
          {filtered.map((product) => (
            <ProductRow
              key={product.id}
              product={product}
              selected={product.id === selectedId}
              onClick={() => onSelect(product)}
            />
          ))}
        </div>
      )}

      {filtered.length > 0 && (
        <p className="mt-3 text-xs text-muted-foreground tabular-nums text-right">
          {filtered.length} of {products.length} products
        </p>
      )}
    </section>
  )
}
