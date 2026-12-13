import { NextRequest, NextResponse } from 'next/server'
import Anthropic from '@anthropic-ai/sdk'
import { z } from 'zod'
import { categorizeProduct, type EnrichedProduct } from '@/lib/inventory'
import { fetchRankedProducts } from '@/lib/inventory-data'
import { toErrorMessage } from '@/lib/errors'
import { createServerSupabaseClient } from '@/lib/supabase-server'

// ─── Rate limit: 10 req / min per IP ──────────────────────────────────────────
// NOTE: in-memory — resets on cold starts and is not shared across serverless instances.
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

// ─── Filter schema (what Claude may return via tool call) ─────────────────────
const FilterSchema = z.object({
  product_name_contains: z.string().optional(),
  category: z.string().optional(),
  risk_type: z.enum(['stock_out', 'excess', 'late_supplier', 'all']).optional(),
  days_ahead: z.number().optional(),
  sort_by: z.enum(['urgency', 'name', 'stock']).optional(),
})
type FilterInput = z.infer<typeof FilterSchema>

const TIMEOUT_MS = 20_000
const MODEL = process.env.ANTHROPIC_MODEL ?? 'claude-sonnet-4-6'

// ─── Helpers ───────────────────────────────────────────────────────────────────
async function fetchEnrichedProducts(): Promise<EnrichedProduct[]> {
  const { ranked, dbById } = await fetchRankedProducts()
  return ranked.map((r) => ({
    ...r,
    category: categorizeProduct(r),
    supplierName: dbById.get(r.id)!.supplier.name,
    dailySales: [],
  }))
}

function applyFilter(products: EnrichedProduct[], filter: FilterInput): EnrichedProduct[] {
  let results = [...products]

  if (filter.product_name_contains) {
    const q = filter.product_name_contains.toLowerCase()
    results = results.filter((p) => p.name.toLowerCase().includes(q))
  }

  if (filter.category) {
    const q = filter.category.toLowerCase()
    results = results.filter((p) => p.category.toLowerCase().includes(q))
  }

  if (filter.risk_type && filter.risk_type !== 'all') {
    const categoryMap: Record<string, string> = {
      stock_out: 'stock-out',
      excess: 'excess',
      late_supplier: 'late-supplier',
    }
    const target = categoryMap[filter.risk_type]
    results = results.filter((p) => p.category === target)
  }

  if (filter.days_ahead !== undefined) {
    results = results.filter(
      (p) => isFinite(p.daysOfSupply) && p.daysOfSupply <= filter.days_ahead!,
    )
  }

  if (filter.sort_by === 'name') {
    results = results.sort((a, b) => a.name.localeCompare(b.name))
  } else if (filter.sort_by === 'stock') {
    results = results.sort((a, b) => a.currentStock - b.currentStock)
  }
  // 'urgency' is the default — already sorted by rankProductsByUrgency

  return results.slice(0, 10)
}

function summarizeProducts(products: EnrichedProduct[]): string {
  if (products.length === 0) return 'No products matched the filter.'
  return products
    .map(
      (p, i) =>
        `${i + 1}. ${p.name} (${p.sku}): ${Math.round(p.daysOfSupply)} days supply, ${p.stockOutRisk} risk, reorder qty ${p.reorderQuantity}. ${p.reason}`,
    )
    .join('\n')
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
async function runClaude(question: string): Promise<NextResponse> {
  const step1 = await client.messages.create({
    model: MODEL,
    max_tokens: 512,
    system: systemPrompt,
    tools,
    messages: [{ role: 'user', content: question }],
  })

  if (step1.stop_reason === 'tool_use') {
    const toolUse = step1.content.find((b): b is Anthropic.ToolUseBlock => b.type === 'tool_use')!
    const filterResult = FilterSchema.safeParse(toolUse.input)
    const filter: FilterInput = filterResult.success ? filterResult.data : {}

    const allProducts = await fetchEnrichedProducts()
    const filtered = applyFilter(allProducts, filter)
    const baseSum = summarizeProducts(filtered)
    const summary = filterResult.success
      ? baseSum
      : `Note: the requested filter parameters could not be validated; showing top results by urgency instead.\n${baseSum}`

    const step2 = await client.messages.create({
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
    })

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

  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? 'unknown'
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

  try {
    const timeoutPromise = new Promise<never>((_, reject) =>
      setTimeout(
        () => reject(new Error('The request timed out. Please try again.')),
        TIMEOUT_MS,
      ),
    )

    return await Promise.race([runClaude(question), timeoutPromise])
  } catch (err) {
    const msg = toErrorMessage(err)
    const isTimeout = msg.toLowerCase().includes('timed out')
    return NextResponse.json({ error: msg }, { status: isTimeout ? 504 : 500 })
  }
}
