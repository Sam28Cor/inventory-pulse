'use client'

import { useState, type FormEvent, useRef, useEffect } from 'react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'

interface AskRow {
  name: string
  sku: string
  reason: string
  stock: number
  daysOfSupply: number | null
}

interface AskResult {
  answer: string
  filter: Record<string, unknown>
  rows: AskRow[]
  refusal: boolean
}

function FilterLabel({ k, v }: { k: string; v: unknown }) {
  const label = k
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase())
  return (
    <span className="inline-flex items-center gap-1 text-xs rounded-md bg-secondary px-2 py-0.5 text-muted-foreground">
      <span className="font-medium text-foreground">{label}:</span> {String(v)}
    </span>
  )
}

export function AskBox() {
  const [question, setQuestion] = useState('')
  const [loading, setLoading] = useState(false)
  const [result, setResult] = useState<AskResult | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [dataOpen, setDataOpen] = useState(false)
  const answerRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (result && answerRef.current) {
      answerRef.current.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
    }
  }, [result])

  async function submitQuestion(q: string) {
    if (!q.trim()) return
    setLoading(true)
    setError(null)
    setResult(null)
    setDataOpen(false)

    try {
      const res = await fetch('/api/ask', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question: q.trim() }),
      })

      if (!res.ok) {
        const data = await res.json().catch(() => ({}))
        throw new Error((data as { error?: string }).error ?? `Request failed (${res.status})`)
      }

      const data = await res.json() as AskResult
      setResult(data)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong')
    } finally {
      setLoading(false)
    }
  }

  function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    submitQuestion(question)
  }

  const suggestions = [
    'Which products will run out in the next 30 days?',
    'Show me products with excess inventory',
    'What has an unreliable supplier?',
  ]

  const activeFilters = result?.filter
    ? Object.entries(result.filter).filter(([, v]) => v !== undefined && v !== null)
    : []

  return (
    <Card className="shadow-sm">
      <CardHeader className="pb-3">
        <CardTitle className="font-display text-lg">Ask the data</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <form onSubmit={handleSubmit} className="flex gap-2">
          <Input
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder="Ask about your inventory, e.g. Which products will run out in the next 30 days?"
            disabled={loading}
            className="flex-1"
          />
          <Button type="submit" disabled={loading || !question.trim()} className="shrink-0">
            {loading ? (
              <span className="flex items-center gap-1.5">
                <span className="w-3 h-3 rounded-full border-2 border-primary-foreground/40 border-t-primary-foreground animate-spin" />
                Asking
              </span>
            ) : (
              'Ask'
            )}
          </Button>
        </form>

        {!result && !error && !loading && (
          <div className="flex flex-wrap gap-1.5">
            {suggestions.map((s) => (
              <button
                key={s}
                onClick={() => { setQuestion(s); submitQuestion(s) }}
                className="text-[11px] px-2.5 py-1 rounded-full border border-border bg-muted/40 text-muted-foreground hover:bg-secondary hover:text-foreground transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {s}
              </button>
            ))}
          </div>
        )}

        {error && (
          <div className="rounded-lg bg-destructive/5 border border-destructive/20 px-3 py-2.5">
            <p className="text-sm text-destructive">{error}</p>
          </div>
        )}

        {result && result.refusal && (
          <div className="rounded-lg bg-muted/50 border border-border px-4 py-3">
            <p className="text-xs text-muted-foreground uppercase tracking-wide font-medium mb-1.5">Out of scope</p>
            <p className="text-sm text-muted-foreground leading-relaxed">{result.answer}</p>
            <button
              onClick={() => { setResult(null); setQuestion('') }}
              className="mt-2 text-xs text-muted-foreground hover:text-foreground underline underline-offset-2 transition-colors"
            >
              Ask another question
            </button>
          </div>
        )}

        {result && !result.refusal && (
          <div ref={answerRef} className="space-y-2">
            <Card className="shadow-none border-primary/20 bg-primary/5">
              <CardContent className="px-4 py-3 space-y-1.5">
                <p className="text-xs text-muted-foreground uppercase tracking-wide font-medium">Answer</p>
                <p className="text-sm leading-relaxed whitespace-pre-wrap">{result.answer}</p>
              </CardContent>
            </Card>

            {result.rows.length > 0 && (
              <div className="rounded-lg border border-border overflow-hidden">
                <button
                  onClick={() => setDataOpen((o) => !o)}
                  className="w-full flex items-center justify-between px-4 py-2.5 bg-secondary/50 hover:bg-secondary transition-colors text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <span className="text-xs font-medium">Data behind this answer</span>
                  <span className="text-xs text-muted-foreground">
                    {dataOpen ? '▲' : '▼'} {result.rows.length} product{result.rows.length !== 1 ? 's' : ''}
                  </span>
                </button>

                {dataOpen && (
                  <div className="border-t border-border">
                    {activeFilters.length > 0 && (
                      <div className="px-4 py-2.5 flex flex-wrap gap-1.5 border-b border-border bg-background">
                        {activeFilters.map(([k, v]) => (
                          <FilterLabel key={k} k={k} v={v} />
                        ))}
                      </div>
                    )}

                    <div className="overflow-x-auto">
                      <table className="w-full text-xs">
                        <thead>
                          <tr className="border-b border-border bg-muted/40">
                            <th className="text-left px-4 py-2 font-medium text-muted-foreground">Product</th>
                            <th className="text-right px-4 py-2 font-medium text-muted-foreground tabular-nums">Stock</th>
                            <th className="text-right px-4 py-2 font-medium text-muted-foreground tabular-nums">Days</th>
                          </tr>
                        </thead>
                        <tbody>
                          {result.rows.map((row) => (
                            <tr key={row.sku} className="border-b border-border last:border-0 hover:bg-muted/30 transition-colors">
                              <td className="px-4 py-2.5">
                                <p className="font-medium">{row.name}</p>
                                <p className="text-muted-foreground">{row.sku}</p>
                                <p className="text-muted-foreground leading-snug mt-0.5 max-w-xs">{row.reason}</p>
                              </td>
                              <td className="px-4 py-2.5 text-right tabular-nums align-top">{row.stock.toLocaleString()}</td>
                              <td className="px-4 py-2.5 text-right tabular-nums align-top">{row.daysOfSupply ?? '∞'}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
              </div>
            )}

            <button
              onClick={() => { setResult(null); setQuestion(''); setDataOpen(false) }}
              className="text-xs text-muted-foreground hover:text-foreground underline underline-offset-2 transition-colors"
            >
              Ask another question
            </button>
          </div>
        )}
      </CardContent>
    </Card>
  )
}
