import { NextRequest, NextResponse } from 'next/server'
import Anthropic from '@anthropic-ai/sdk'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import {
  rankProductsByUrgency,
  categorizeProduct,
  type EnrichedProduct,
  type InventoryProduct,
} from '@/lib/inventory'
import { toErrorMessage } from '@/lib/errors'

// ─── Rate limit: 10 req / min per IP ──────────────────────────────────────────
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

const WINDOW_DAYS = 30
const TIMEOUT_MS = 20_000

// ─── Helpers ───────────────────────────────────────────────────────────────────
async function fetchEnrichedProducts(): Promise<EnrichedProduct[]> {
  const windowStart = new Date(Date.now() - WINDOW_DAYS * 24 * 60 * 60 * 1000)

  const dbProducts = await prisma.product.findMany({
    include: {
      supplier: true,
      stockLevel: true,
      salesHistory: {
        where: { date: { gte: windowStart } },
        orderBy: { date: 'asc' },
      },
    },
  })

  const inputs: InventoryProduct[] = dbProducts.map((p) => ({
    id: p.id,
    name: p.name,
    sku: p.sku,
    category: p.category,
    unitCost: p.unitCost,
    unitPrice: p.unitPrice,
    safetyStock: p.safetyStock,
    currentStock: p.stockLevel?.currentQuantity ?? 0,
    avgDailySales: p.salesHistory.reduce((s, h) => s + h.quantitySold, 0) / WINDOW_DAYS,
    supplierLeadTimeDays: p.supplier.avgLeadTimeDays,
    supplierReliabilityScore: p.supplier.reliabilityScore,
  }))

  const ranked = rankProductsByUrgency(inputs)
  const dbById = new Map(dbProducts.map((p) => [p.id, p]))

  return ranked.map((r) => {
    const db = dbById.get(r.id)!
    return {
      ...r,
      category: categorizeProduct(r),
      supplierName: db.supplier.name,
      dailySales: [],
    }
  })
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

// ─── Route handler ─────────────────────────────────────────────────────────────
const client = new Anthropic()

export async function POST(request: NextRequest) {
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

  async function runClaude(): Promise<NextResponse> {
    const step1 = await client.messages.create({
      model: 'claude-sonnet-4-20250514',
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
      const summary = summarizeProducts(filtered)

      const step2 = await client.messages.create({
        model: 'claude-sonnet-4-20250514',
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

  try {
    const timeoutPromise = new Promise<never>((_, reject) =>
      setTimeout(
        () => reject(new Error('The request timed out. Please try again.')),
        TIMEOUT_MS,
      ),
    )

    return await Promise.race([runClaude(), timeoutPromise])
  } catch (err) {
    const msg = toErrorMessage(err)
    const isTimeout = msg.toLowerCase().includes('timed out')
    return NextResponse.json({ error: msg }, { status: isTimeout ? 504 : 500 })
  }
}
