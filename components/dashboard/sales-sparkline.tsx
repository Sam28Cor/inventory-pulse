'use client'

import { useId } from 'react'

interface SalesSparklineProps {
  data: number[]
  className?: string
}

export function SalesSparkline({ data, className }: SalesSparklineProps) {
  const uid = useId()
  const gradientId = `spark-fill-${uid}`

  if (data.length === 0) return null

  const H = 48
  const W = 300
  const max = Math.max(...data, 1)
  const pts = data.map((v, i): [number, number] => [
    (i / Math.max(data.length - 1, 1)) * W,
    H - (v / max) * (H - 4),
  ])

  const linePath = pts.map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`).join(' ')
  const areaPath = `${linePath} L${W},${H} L0,${H} Z`

  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      className={className}
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="hsl(var(--primary))" stopOpacity="0.12" />
          <stop offset="100%" stopColor="hsl(var(--primary))" stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={areaPath} fill={`url(#${gradientId})`} />
      <path
        d={linePath}
        fill="none"
        stroke="hsl(var(--primary))"
        strokeWidth="1.5"
        strokeLinejoin="round"
        strokeLinecap="round"
      />
    </svg>
  )
}
