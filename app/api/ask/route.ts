import { NextRequest, NextResponse } from 'next/server'
import Anthropic from '@anthropic-ai/sdk'
import { z } from 'zod'
import { categorizeProduct, type EnrichedProduct } from '@/lib/inventory'
import { fetchRankedProducts, requireDbRecord } from '@/lib/inventory-data'
import { FilterSchema, applyFilter, summarizeProducts, type FilterInput } from '@/lib/ask-filters'
import { toErrorMessage } from '@/lib/errors'
import { createServerSupabaseClient } from '@/lib/supabase-server'

// ─── Rate limit: 10 req / min per IP ──────────────────────────────────────────
// NOTE: in-memory store — not shared across serverless instances and resets on
// cold starts. Effective for single-instance dev; replace with Upstash Redis or
// a Supabase counter before allowing public access in production (Phase 4).
const rateMap = new Map<string, { count: number; resetAt: number }>()
const RATE_LIMIT = 10
const RATE_WINDOW_MS = 60_000

function checkRateLimit(ip: string): boolean {
  const now = Date.now()
  const entry = rateMap.get(ip)
  if (!entry || now > entry.resetAt) {
    rateMap.set(ip, { count: 1, resetAt: now + RATE_WINDOW_MS })
    return true
  }
  if (entry.count >= RATE_LIMIT) return false
  entry.count++
  return true
}

// ─── Request schema ────────────────────────────────────────────────────────────
const BodySchema = z.object({
  question: z.string().min(3).max(500),
})

const TIMEOUT_MS = 20_000
const MODEL = process.env.ANTHROPIC_MODEL ?? 'claude-sonnet-4-6'

// ─── Helpers ───────────────────────────────────────────────────────────────────
async function fetchEnrichedProducts(): Promise<EnrichedProduct[]> {
  const { ranked, dbById } = await fetchRankedProducts()
  return ranked.map((r) => ({
    ...r,
    category: categorizeProduct(r),
    supplierName: requireDbRecord(dbById, r.id).supplier.name,
    dailySales: [],
  }))
}

// ─── Module-level singletons (constructed once, reused across requests) ────────
const client = new Anthropic()

const tools: Anthropic.Tool[] = [
  {
    name: 'query_inventory',
    description:
      'Query the inventory database to answer questions about products, stock levels, and risk. Call this for any inventory-related question.',
    input_schema: {
      type: 'object' as const,
      properties: {
        product_name_contains: {
          type: 'string',
          description: 'Filter by product name (case-insensitive partial match)',
        },
        category: {
          type: 'string',
          description: 'Filter by product category (e.g. Electronics, Apparel)',
        },
        risk_type: {
          type: 'string',
          enum: ['stock_out', 'excess', 'late_supplier', 'all'],
          description: 'Filter by risk category',
        },
        days_ahead: {
          type: 'number',
          description: 'Return only products that will stock out within this many days',
        },
        sort_by: {
          type: 'string',
          enum: ['urgency', 'name', 'stock'],
          description: 'How to sort the results (default: urgency)',
        },
      },
    },
  },
]

const systemPrompt = `You are an inventory intelligence assistant for an operations team.
You MUST answer inventory questions by calling the query_inventory tool — never answer from memory.
If the question is not about inventory, stock levels, products, or suppliers, refuse politely without calling the tool.
When you receive tool results, give a direct, plain-English answer in 2–4 sentences. Cite product names and numbers.`

// ─── Route handler ─────────────────────────────────────────────────────────────
async function runClaude(question: string, signal: AbortSignal): Promise<NextResponse> {
  const step1 = await client.messages.create(
    {
      model: MODEL,
      max_tokens: 512,
      system: systemPrompt,
      tools,
      messages: [{ role: 'user', content: question }],
    },
    { signal },
  )

  if (step1.stop_reason === 'tool_use') {
    const toolUse = step1.content.find((b): b is Anthropic.ToolUseBlock => b.type === 'tool_use')
    if (!toolUse) {
      return NextResponse.json({ error: 'Unexpected API response.' }, { status: 500 })
    }
    const filterResult = FilterSchema.safeParse(toolUse.input)
    const filter: FilterInput = filterResult.success ? filterResult.data : {}

    const allProducts = await fetchEnrichedProducts()
    const filtered = applyFilter(allProducts, filter)
    const baseSum = summarizeProducts(filtered)
    const summary = filterResult.success
      ? baseSum
      : `Note: the requested filter parameters could not be validated; showing top results by urgency instead.\n${baseSum}`

    const step2 = await client.messages.create(
      {
        model: MODEL,
        max_tokens: 512,
        system: systemPrompt,
        tools,
        messages: [
          { role: 'user', content: question },
          { role: 'assistant', content: step1.content },
          {
            role: 'user',
            content: [{ type: 'tool_result', tool_use_id: toolUse.id, content: summary }],
          },
        ],
      },
      { signal },
    )

    const textBlock = step2.content.find((b): b is Anthropic.TextBlock => b.type === 'text')
    const answer = textBlock?.text ?? 'I found the data but could not generate a summary.'

    const rows = filtered.map((p) => ({
      name: p.name,
      sku: p.sku,
      reason: p.reason,
      stock: p.currentStock,
      daysOfSupply: isFinite(p.daysOfSupply) ? Math.round(p.daysOfSupply) : null,
    }))

    return NextResponse.json({ answer, filter, rows, refusal: false })
  }

  // Claude answered without calling the tool — treat as a refusal
  const textBlock = step1.content.find((b): b is Anthropic.TextBlock => b.type === 'text')
  const answer = textBlock?.text ?? 'I can only answer questions about your inventory data.'
  return NextResponse.json({ answer, filter: {}, rows: [], refusal: true })
}

export async function POST(request: NextRequest) {
  const supabase = createServerSupabaseClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  // x-real-ip is set by Vercel's infrastructure and cannot be spoofed by clients.
  // Falling back to the rightmost x-forwarded-for entry (Vercel appends the real
  // client IP there); leftmost is client-controlled and must not be trusted.
  const ip =
    request.headers.get('x-real-ip') ??
    request.headers.get('x-forwarded-for')?.split(',').at(-1)?.trim() ??
    'unknown'
  if (!checkRateLimit(ip)) {
    return NextResponse.json({ error: 'Too many requests. Please wait a minute.' }, { status: 429 })
  }

  let question: string
  try {
    const body = await request.json()
    question = BodySchema.parse(body).question
  } catch {
    return NextResponse.json({ error: 'Invalid request body.' }, { status: 400 })
  }

  const controller = new AbortController()
  const timeoutId = setTimeout(() => controller.abort(), TIMEOUT_MS)
  try {
    const result = await runClaude(question, controller.signal)
    clearTimeout(timeoutId)
    return result
  } catch (err) {
    clearTimeout(timeoutId)
    if (controller.signal.aborted) {
      return NextResponse.json({ error: 'The request timed out. Please try again.' }, { status: 504 })
    }
    return NextResponse.json({ error: toErrorMessage(err) }, { status: 500 })
  }
}
