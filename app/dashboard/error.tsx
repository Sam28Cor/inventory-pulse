'use client'

import { Button } from '@/components/ui/button'

export default function DashboardError({
  error,
  reset,
}: {
  error: Error & { digest?: string }
  reset: () => void
}) {
  return (
    <div className="flex h-screen items-center justify-center bg-background">
      <div className="text-center space-y-4 max-w-sm px-4">
        <div className="w-12 h-12 rounded-full bg-destructive/10 flex items-center justify-center mx-auto">
          <span className="text-destructive text-xl">!</span>
        </div>
        <h2 className="text-lg font-semibold tracking-tight">Could not load inventory data.</h2>
        <p className="text-sm text-muted-foreground leading-relaxed">{error.message}</p>
        <Button onClick={reset} variant="outline" size="sm" className="mt-2">
          Retry
        </Button>
      </div>
    </div>
  )
}
