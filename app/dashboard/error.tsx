'use client'

import { useRouter } from 'next/navigation'

export default function DashboardError({
  reset,
}: {
  error?: Error & { digest?: string }
  reset: () => void
}) {
  const router = useRouter()

  function handleRetry() {
    router.refresh()
    reset()
  }

  return (
    <div className="min-h-screen flex flex-col items-center justify-center gap-3 bg-background px-4">
      <p className="text-sm text-muted-foreground">Could not load inventory data. Try refreshing.</p>

      <button
        onClick={handleRetry}
        className="text-sm text-accent hover:opacity-70 underline underline-offset-2 transition-opacity focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded"
      >
        Retry
      </button>
    </div>
  )
}
