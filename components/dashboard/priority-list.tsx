'use client'

import { useState } from 'react'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { ProductRow } from './product-row'
import type { EnrichedProduct, ProductCategory } from '@/lib/inventory'

type TabValue = 'all' | ProductCategory

interface PriorityListProps {
  products: EnrichedProduct[]
  selectedId: string | null
  onSelect: (product: EnrichedProduct) => void
}

const tabs: { value: TabValue; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'stock-out', label: 'Stock Out' },
  { value: 'excess', label: 'Excess' },
  { value: 'late-supplier', label: 'Late Supplier' },
  { value: 'healthy', label: 'Healthy' },
]

export function PriorityList({ products, selectedId, onSelect }: PriorityListProps) {
  const [activeTab, setActiveTab] = useState<TabValue>('all')

  const filtered =
    activeTab === 'all' ? products : products.filter((p) => p.category === activeTab)

  const counts = {
    all: products.length,
    'stock-out': products.filter((p) => p.category === 'stock-out').length,
    excess: products.filter((p) => p.category === 'excess').length,
    'late-supplier': products.filter((p) => p.category === 'late-supplier').length,
    healthy: products.filter((p) => p.category === 'healthy').length,
  }

  return (
    <div className="flex flex-col h-full">
      <div className="p-3 border-b bg-background/80 backdrop-blur-sm sticky top-0 z-10">
        <Tabs value={activeTab} onValueChange={(v) => setActiveTab(v as TabValue)}>
          <TabsList className="w-full grid grid-cols-5 h-8">
            {tabs.map((t) => (
              <TabsTrigger key={t.value} value={t.value} className="text-[10px] px-1 relative">
                {t.label}
                {counts[t.value] > 0 && (
                  <span className="ml-1 text-[9px] text-muted-foreground tabular-nums">
                    {counts[t.value]}
                  </span>
                )}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
      </div>

      <div className="flex-1 overflow-y-auto p-3 space-y-1.5">
        {filtered.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-32 text-center gap-2">
            <svg
              xmlns="http://www.w3.org/2000/svg"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="w-8 h-8 text-emerald-500"
              aria-hidden="true"
            >
              <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14" />
              <polyline points="22 4 12 14.01 9 11.01" />
            </svg>
            <p className="text-sm text-muted-foreground">
              {activeTab === 'all'
                ? 'All products healthy — no actions needed today.'
                : 'No products in this category'}
            </p>
          </div>
        ) : (
          filtered.map((product) => (
            <ProductRow
              key={product.id}
              product={product}
              selected={product.id === selectedId}
              onClick={() => onSelect(product)}
            />
          ))
        )}
      </div>

      <div className="p-3 border-t">
        <p className="text-xs text-muted-foreground text-center tabular-nums">
          {filtered.length} of {products.length} products
        </p>
      </div>
    </div>
  )
}
