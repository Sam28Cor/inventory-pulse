'use client'

import { useState, useEffect } from 'react'
import { DashboardHeader } from './dashboard-header'
import { PriorityList } from './priority-list'
import { RecommendationPanel } from './recommendation-panel'
import { AskBox } from './ask-box'
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import type { EnrichedProduct } from '@/lib/inventory'

interface DashboardShellProps {
  products: EnrichedProduct[]
  userEmail: string
  lastUpdatedAt: string | null
}

export function DashboardShell({ products, userEmail, lastUpdatedAt }: DashboardShellProps) {
  const [selected, setSelected] = useState<EnrichedProduct | null>(products[0] ?? null)
  const [sheetOpen, setSheetOpen] = useState(false)
  const [isMobile, setIsMobile] = useState(false)

  useEffect(() => {
    setSelected(prev =>
      prev
        ? (products.find(p => p.id === prev.id) ?? products[0] ?? null)
        : (products[0] ?? null),
    )
  }, [products])

  useEffect(() => {
    const mq = window.matchMedia('(max-width: 1023px)')
    setIsMobile(mq.matches)
    const handler = (e: MediaQueryListEvent) => setIsMobile(e.matches)
    mq.addEventListener('change', handler)
    return () => mq.removeEventListener('change', handler)
  }, [])

  function handleSelect(product: EnrichedProduct) {
    setSelected(product)
    if (isMobile) {
      setSheetOpen(true)
    }
  }

  return (
    <div className="min-h-screen flex flex-col bg-background">
      <DashboardHeader userEmail={userEmail} lastUpdatedAt={lastUpdatedAt} />
      <div className="flex-1 w-full max-w-screen-xl mx-auto px-4 lg:px-8 py-6 space-y-6">
        <AskBox />
        <div className="grid grid-cols-1 lg:grid-cols-[3fr_2fr] gap-8 items-start">
          <PriorityList
            products={products}
            selectedId={selected?.id ?? null}
            onSelect={handleSelect}
          />
          <div className="hidden lg:block lg:sticky lg:top-6">
            <RecommendationPanel product={selected} />
          </div>
        </div>
      </div>

      <Sheet open={sheetOpen} onOpenChange={setSheetOpen}>
        <SheetContent side="bottom" className="h-[85vh] overflow-y-auto rounded-t-2xl px-6 py-6">
          <SheetHeader className="mb-5">
            <SheetTitle className="font-display text-2xl text-left leading-tight">
              {selected?.name ?? 'Product Detail'}
            </SheetTitle>
          </SheetHeader>
          <RecommendationPanel product={selected} />
        </SheetContent>
      </Sheet>
    </div>
  )
}
