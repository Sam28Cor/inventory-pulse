import { Skeleton } from '@/components/ui/skeleton'

export default function DashboardLoading() {
  return (
    <div className="min-h-screen flex flex-col bg-background">
      <header className="h-14 border-b bg-card flex items-center px-6 gap-4 flex-shrink-0">
        <Skeleton className="h-5 w-36" />
        <Skeleton className="h-4 w-40" />
        <div className="ml-auto flex items-center gap-3">
          <Skeleton className="h-4 w-28" />
          <Skeleton className="h-8 w-20 rounded-md" />
        </div>
      </header>

      <div className="flex-1 w-full max-w-screen-xl mx-auto px-4 lg:px-8 py-6 space-y-6">
        {/* Ask box skeleton */}
        <div className="space-y-2">
          <Skeleton className="h-3 w-20" />
          <Skeleton className="h-10 w-full rounded-lg" />
        </div>

        {/* Grid skeleton */}
        <div className="grid grid-cols-1 lg:grid-cols-[3fr_2fr] gap-8 items-start">
          {/* Priority list skeleton */}
          <div className="space-y-4">
            <div className="flex gap-1">
              <Skeleton className="h-7 w-12 rounded-md" />
              <Skeleton className="h-7 w-20 rounded-md" />
              <Skeleton className="h-7 w-16 rounded-md" />
              <Skeleton className="h-7 w-24 rounded-md" />
              <Skeleton className="h-7 w-16 rounded-md" />
            </div>
            <div className="rounded-lg border border-border overflow-hidden divide-y divide-border">
              {Array.from({ length: 8 }).map((_, i) => (
                <div key={i} className="px-4 py-3.5 flex gap-3">
                  <Skeleton className="mt-[7px] w-2 h-2 rounded-full flex-shrink-0" />
                  <div className="flex-1 space-y-2">
                    <div className="flex items-baseline justify-between gap-3">
                      <Skeleton className="h-4 w-40" />
                      <Skeleton className="h-3 w-16 flex-shrink-0" />
                    </div>
                    <Skeleton className="h-3 w-24" />
                    <Skeleton className="h-3 w-full" />
                    <Skeleton className="h-3 w-4/5" />
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Recommendation panel skeleton */}
          <div className="space-y-5">
            {/* Heading + SKU */}
            <div className="space-y-1.5">
              <Skeleton className="h-7 w-3/4" />
              <Skeleton className="h-3 w-1/2" />
            </div>

            {/* 3-col stats */}
            <div className="grid grid-cols-3 gap-4">
              {[1, 2, 3].map((i) => (
                <div key={i} className="space-y-1.5">
                  <Skeleton className="h-3 w-16" />
                  <Skeleton className="h-7 w-12" />
                  <Skeleton className="h-3 w-10" />
                </div>
              ))}
            </div>

            {/* Sparkline */}
            <div className="space-y-2">
              <Skeleton className="h-3 w-20" />
              <Skeleton className="h-10 w-full" />
            </div>

            {/* Separator */}
            <div className="h-px bg-border" />

            {/* Reorder recommendation */}
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <Skeleton className="h-3 w-40" />
                <Skeleton className="h-3 w-8" />
              </div>
              <div className="flex items-baseline gap-2">
                <Skeleton className="h-10 w-20" />
                <Skeleton className="h-4 w-36" />
              </div>
              <div className="space-y-1.5">
                <Skeleton className="h-3 w-full" />
                <Skeleton className="h-3 w-4/5" />
              </div>
            </div>

            {/* Separator */}
            <div className="h-px bg-border" />

            {/* Supplier + Economics */}
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <Skeleton className="h-3 w-14" />
                <Skeleton className="h-4 w-28" />
                <Skeleton className="h-3 w-36" />
              </div>
              <div className="space-y-1.5">
                <Skeleton className="h-3 w-16" />
                <Skeleton className="h-4 w-24" />
                <Skeleton className="h-3 w-32" />
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
