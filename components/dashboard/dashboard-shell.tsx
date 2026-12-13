'use client'

import { useState } from 'react'
import { DashboardHeader } from './dashboard-header'
import { PriorityList } from './priority-list'
import { RecommendationPanel } from './recommendation-panel'
import { AskBox } from './ask-box'
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import type { EnrichedProduct } from '@/lib/inventory'

interface DashboardShellProps {
  products: EnrichedProduct[]
  userEmail: string
  lastUpdatedAt: string
}

export function DashboardShell({ products, userEmail, lastUpdatedAt }: DashboardShellProps) {
  const [selected, setSelected] = useState<EnrichedProduct | null>(products[0] ?? null)
  const [sheetOpen, setSheetOpen] = useState(false)

  function handleSelect(product: EnrichedProduct) {
    setSelected(product)
    setSheetOpen(true)
  }

  return (
    <div className="flex flex-col h-screen bg-background">
      <DashboardHeader userEmail={userEmail} lastUpdatedAt={lastUpdatedAt} />

      <div className="flex flex-1 overflow-hidden">
        {/* Priority list — full width on mobile, 400px column on desktop */}
        <aside className="w-full lg:w-[400px] flex-shrink-0 border-r flex flex-col overflow-hidden">
          <PriorityList
            products={products}
            selectedId={selected?.id ?? null}
            onSelect={handleSelect}
          />
        </aside>

        {/* Right — recommendation + ask box (desktop only) */}
        <main className="hidden lg:flex flex-1 overflow-y-auto">
          <div className="w-full max-w-2xl mx-auto p-6 space-y-4">
            <RecommendationPanel product={selected} />
            <AskBox />
          </div>
        </main>
      </div>

      {/* Mobile sheet for detail panel */}
      <Sheet open={sheetOpen} onOpenChange={setSheetOpen}>
        <SheetContent side="bottom" className="h-[85vh] overflow-y-auto rounded-t-2xl">
          <SheetHeader className="mb-4">
            <SheetTitle className="font-display text-left">
              {selected?.name ?? 'Product Detail'}
            </SheetTitle>
          </SheetHeader>
          <div className="space-y-4">
            <RecommendationPanel product={selected} />
            <AskBox />
          </div>
        </SheetContent>
      </Sheet>
    </div>
  )
}
