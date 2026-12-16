'use client'

import { useRouter } from 'next/navigation'
import { Button } from '@/components/ui/button'
import { createClientSupabaseClient } from '@/lib/supabase'

interface DashboardHeaderProps {
  userEmail: string
  lastUpdatedAt: string | null
}

function RefreshIcon() {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="w-3.5 h-3.5"
      aria-hidden="true"
    >
      <path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
      <path d="M3 3v5h5" />
      <path d="M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16" />
      <path d="M16 16h5v5" />
    </svg>
  )
}

export function DashboardHeader({ userEmail, lastUpdatedAt }: DashboardHeaderProps) {
  const router = useRouter()

  const formattedTime = lastUpdatedAt
    ? new Date(lastUpdatedAt).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit', hour12: true })
    : 'Unknown'

  async function handleSignOut() {
    const supabase = createClientSupabaseClient()
    await supabase.auth.signOut()
    router.push('/login')
  }

  function handleRefresh() {
    router.refresh()
  }

  return (
    <header className="sticky top-0 h-14 border-b bg-card flex items-center px-6 gap-4 flex-shrink-0 z-10">
      <span className="font-display text-xl tracking-tight select-none">Inventory-pulse</span>

      <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
        <span className="hidden sm:inline" suppressHydrationWarning>Last updated: {formattedTime}</span>
        <Button
          variant="ghost"
          size="sm"
          onClick={handleRefresh}
          className="h-6 w-6 p-0 text-muted-foreground hover:text-foreground"
          aria-label="Refresh data"
        >
          <RefreshIcon />
        </Button>
      </div>

      <div className="ml-auto flex items-center gap-4">
        <span className="text-sm text-muted-foreground hidden sm:block">{userEmail}</span>
        <Button
          variant="outline"
          size="sm"
          onClick={handleSignOut}
          className="text-xs font-medium"
        >
          Sign out
        </Button>
      </div>
    </header>
  )
}
