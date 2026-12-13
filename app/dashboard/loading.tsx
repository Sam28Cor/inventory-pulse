import { Skeleton } from '@/components/ui/skeleton'

export default function DashboardLoading() {
  return (
    <div className="flex h-screen flex-col bg-background">
      <header className="h-14 border-b px-6 flex items-center gap-4 flex-shrink-0">
        <Skeleton className="h-6 w-40" />
        <div className="ml-auto flex items-center gap-3">
          <Skeleton className="h-4 w-36" />
          <Skeleton className="h-8 w-20 rounded-md" />
        </div>
      </header>

      <div className="flex flex-1 overflow-hidden">
        <aside className="w-[400px] flex-shrink-0 border-r flex flex-col">
          <div className="p-4 border-b">
            <Skeleton className="h-9 w-full rounded-lg" />
          </div>
          <div className="flex-1 p-3 space-y-1.5">
            {Array.from({ length: 8 }).map((_, i) => (
              <div key={i} className="rounded-lg border p-4 space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="space-y-1.5 flex-1">
                    <Skeleton className="h-4 w-44" />
                    <Skeleton className="h-3 w-24" />
                  </div>
                  <Skeleton className="h-5 w-20 rounded-full flex-shrink-0" />
                </div>
                <Skeleton className="h-3 w-full" />
                <Skeleton className="h-3 w-4/5" />
              </div>
            ))}
          </div>
        </aside>

        <main className="flex-1 p-6 space-y-4 overflow-y-auto">
          <Skeleton className="h-72 w-full rounded-xl" />
          <Skeleton className="h-40 w-full rounded-xl" />
        </main>
      </div>
    </div>
  )
}
