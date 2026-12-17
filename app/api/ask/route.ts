import { NextRequest, NextResponse } from 'next/server'
import { GoogleGenerativeAI, SchemaType } from '@google/generative-ai'
import { z } from 'zod'
import { categorizeProduct, type EnrichedProduct } from '@/lib/inventory'
import { fetchRankedProducts, requireDbRecord } from '@/lib/inventory-data'
import { FilterSchema, applyFilter, summarizeProducts, type FilterInput } from '@/lib/ask-filters'
import { toErrorMessage } from '@/lib/errors'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { prisma } from '@/lib/prisma'

// ─── Rate limit: 20 req / min per authenticated user ──────────────────────────
const RATE_LIMIT = 20
const RATE_WINDOW_MS = 60_000

async function checkRateLimit(userId: string): Promise<boolean> {
  const windowStart = new Date(Math.floor(Date.now() / RATE_WINDOW_MS) * RATE_WINDOW_MS)
  const { count } = await prisma.rateLimit.upsert({
    where: { userId_windowStart: { userId, windowStart } },
    create: { userId, windowStart, count: 1 },
    update: { count: { increment: 1 } },
    select: { count: true },
  })
  return count <= RATE_LIMIT
}

// ─── Request schema ────────────────────────────────────────────────────────────
const BodySchema = z.object({
  question: z.string().min(3).max(500),
})

const TIMEOUT_MS = 20_000
const MODEL = process.env.GEMINI_MODEL ?? 'gemini-3.8-flash'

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

// ─── Module-level singletons ───────────────────────────────────────────────────
const client = new GoogleGenerativeAI(process.env.GEMINI_API_KEY!)

const systemPrompt = `You are an inventory intelligence assistant for an operations team.
You MUST answer inventory questions by calling the query_inventory function — never answer from memory.
If the question is not about inventory, stock levels, products, or suppliers, refuse politely without calling the function.
When you receive function results, give a direct, plain-English answer in 2–4 sentences. Cite product names and numbers.`

// ─── Route handler ─────────────────────────────────────────────────────────────
async function runGemini(question: string, signal: AbortSignal): Promise<NextResponse> {
  const model = client.getGenerativeModel({
    model: MODEL,
    systemInstruction: systemPrompt,
    tools: [
      {
        functionDeclarations: [
          {
            name: 'query_inventory',
            description:
              'Query the inventory database to answer questions about products, stock levels, and risk. Call this for any inventory-related question.',
            parameters: {
              type: SchemaType.OBJECT,
              properties: {
                product_name_contains: {
                  type: SchemaType.STRING,
                  description: 'Filter by product name (case-insensitive partial match)',
                },
                category: {
                  type: SchemaType.STRING,
                  description: 'Filter by product category (e.g. Electronics, Apparel)',
                },
                risk_type: {
                  type: SchemaType.STRING,
                  format: 'enum',
                  enum: ['stock_out', 'excess', 'late_supplier', 'all'],
                  description: 'Filter by risk category',
                },
                days_ahead: {
                  type: SchemaType.NUMBER,
                  description: 'Return only products that will stock out within this many days',
                },
                sort_by: {
                  type: SchemaType.STRING,
                  format: 'enum',
                  enum: ['urgency', 'name', 'stock'],
                  description: 'How to sort the results (default: urgency)',
                },
              },
            },
          },
        ],
      },
    ],
  })

  const chat = model.startChat()
  const step1 = await chat.sendMessage(question)

  if (signal.aborted) throw new Error('aborted')

  const functionCalls = step1.response.functionCalls()

  if (functionCalls && functionCalls.length > 0) {
    const fc = functionCalls[0]
    const filterResult = FilterSchema.safeParse(fc.args)
    const filter: FilterInput = filterResult.success ? filterResult.data : {}

    const allProducts = await fetchEnrichedProducts()
    const filtered = applyFilter(allProducts, filter)
    const baseSum = summarizeProducts(filtered)
    const summary = filterResult.success
      ? baseSum
      : `Note: the requested filter parameters could not be validated; showing top results by urgency instead.\n${baseSum}`

    if (signal.aborted) throw new Error('aborted')

    const step2 = await chat.sendMessage([
      { functionResponse: { name: fc.name, response: { output: summary } } },
    ])

    const answer = step2.response.text()

    const rows = filtered.map((p) => ({
      name: p.name,
      sku: p.sku,
      reason: p.reason,
      stock: p.currentStock,
      daysOfSupply: isFinite(p.daysOfSupply) ? Math.round(p.daysOfSupply) : null,
    }))

    return NextResponse.json({ answer, filter, rows, refusal: false })
  }

  // Gemini answered without calling the function — treat as a refusal
  const answer = step1.response.text() || 'I can only answer questions about your inventory data.'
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

  if (!await checkRateLimit(user.id)) {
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
    const result = await runGemini(question, controller.signal)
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
