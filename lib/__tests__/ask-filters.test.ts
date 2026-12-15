import { describe, it, expect } from 'vitest'
import { FilterSchema, applyFilter, summarizeProducts } from '../ask-filters'
import type { EnrichedProduct } from '../inventory'

// ─── Fixtures ─────────────────────────────────────────────────────────────────

function makeProduct(overrides: Partial<EnrichedProduct> = {}): EnrichedProduct {
  return {
    id: 'prod-1',
    name: 'Widget',
    sku: 'WID-0001',
    category: 'healthy',
    unitCost: 10,
    unitPrice: 25,
    safetyStock: 50,
    currentStock: 300,
    avgDailySales: 10,
    supplierLeadTimeDays: 7,
    supplierReliabilityScore: 0.95,
    daysOfSupply: 30,
    stockOutRisk: 'low',
    reorderQuantity: 0,
    urgencyScore: 10,
    reason: '30 days of supply; healthy buffer above the 7-day lead time',
    supplierName: 'Acme Corp',
    dailySales: [],
    ...overrides,
  }
}

// ─── FilterSchema ─────────────────────────────────────────────────────────────

describe('FilterSchema', () => {
  it('accepts an empty object', () => {
    expect(FilterSchema.safeParse({}).success).toBe(true)
  })

  it('accepts all valid fields together', () => {
    const result = FilterSchema.safeParse({
      product_name_contains: 'pad',
      category: 'Electronics',
      risk_type: 'stock_out',
      days_ahead: 14,
      sort_by: 'urgency',
    })
    expect(result.success).toBe(true)
  })

  it.each(['stock_out', 'excess', 'late_supplier', 'all'] as const)(
    'accepts risk_type "%s"',
    (value) => {
      expect(FilterSchema.safeParse({ risk_type: value }).success).toBe(true)
    },
  )

  it('rejects an unknown risk_type', () => {
    expect(FilterSchema.safeParse({ risk_type: 'critical' }).success).toBe(false)
  })

  it.each(['urgency', 'name', 'stock'] as const)('accepts sort_by "%s"', (value) => {
    expect(FilterSchema.safeParse({ sort_by: value }).success).toBe(true)
  })

  it('rejects an unknown sort_by', () => {
    expect(FilterSchema.safeParse({ sort_by: 'price' }).success).toBe(false)
  })
})

// ─── applyFilter ──────────────────────────────────────────────────────────────

describe('applyFilter', () => {
  it('returns all products when the filter is empty', () => {
    const products = [makeProduct({ id: 'a' }), makeProduct({ id: 'b' })]
    expect(applyFilter(products, {})).toHaveLength(2)
  })

  it('filters by product name (case-insensitive, partial match)', () => {
    const products = [
      makeProduct({ id: 'a', name: 'Wireless Charging Pad' }),
      makeProduct({ id: 'b', name: 'USB Hub' }),
    ]
    const result = applyFilter(products, { product_name_contains: 'wireless' })
    expect(result).toHaveLength(1)
    expect(result[0].id).toBe('a')
  })

  it('filters by category (case-insensitive, partial match)', () => {
    const products = [
      makeProduct({ id: 'a', category: 'stock-out' }),
      makeProduct({ id: 'b', category: 'healthy' }),
    ]
    const result = applyFilter(products, { category: 'stock' })
    expect(result).toHaveLength(1)
    expect(result[0].id).toBe('a')
  })

  it('filters by risk_type stock_out → category stock-out', () => {
    const products = [
      makeProduct({ id: 'a', category: 'stock-out' }),
      makeProduct({ id: 'b', category: 'healthy' }),
      makeProduct({ id: 'c', category: 'excess' }),
    ]
    const result = applyFilter(products, { risk_type: 'stock_out' })
    expect(result).toHaveLength(1)
    expect(result[0].id).toBe('a')
  })

  it('filters by risk_type excess → category excess', () => {
    const products = [
      makeProduct({ id: 'a', category: 'excess' }),
      makeProduct({ id: 'b', category: 'healthy' }),
    ]
    const result = applyFilter(products, { risk_type: 'excess' })
    expect(result).toHaveLength(1)
    expect(result[0].id).toBe('a')
  })

  it('filters by risk_type late_supplier → category late-supplier', () => {
    const products = [
      makeProduct({ id: 'a', category: 'late-supplier' }),
      makeProduct({ id: 'b', category: 'healthy' }),
    ]
    const result = applyFilter(products, { risk_type: 'late_supplier' })
    expect(result).toHaveLength(1)
    expect(result[0].id).toBe('a')
  })

  it('does not filter when risk_type is "all"', () => {
    const products = [
      makeProduct({ id: 'a', category: 'stock-out' }),
      makeProduct({ id: 'b', category: 'healthy' }),
    ]
    expect(applyFilter(products, { risk_type: 'all' })).toHaveLength(2)
  })

  it('filters by days_ahead — includes only finite daysOfSupply <= threshold', () => {
    const products = [
      makeProduct({ id: 'urgent', daysOfSupply: 5 }),
      makeProduct({ id: 'ok', daysOfSupply: 30 }),
      makeProduct({ id: 'no-sales', daysOfSupply: Number.POSITIVE_INFINITY }),
    ]
    const result = applyFilter(products, { days_ahead: 10 })
    expect(result).toHaveLength(1)
    expect(result[0].id).toBe('urgent')
  })

  it('excludes Infinity daysOfSupply when days_ahead is set', () => {
    const products = [makeProduct({ id: 'a', daysOfSupply: Number.POSITIVE_INFINITY })]
    expect(applyFilter(products, { days_ahead: 999 })).toHaveLength(0)
  })

  it('sorts by name alphabetically when sort_by is "name"', () => {
    const products = [
      makeProduct({ id: 'c', name: 'Zippers' }),
      makeProduct({ id: 'a', name: 'Apples' }),
      makeProduct({ id: 'b', name: 'Mangoes' }),
    ]
    const result = applyFilter(products, { sort_by: 'name' })
    expect(result.map((p) => p.name)).toEqual(['Apples', 'Mangoes', 'Zippers'])
  })

  it('sorts by stock ascending when sort_by is "stock"', () => {
    const products = [
      makeProduct({ id: 'high', currentStock: 500 }),
      makeProduct({ id: 'low', currentStock: 10 }),
      makeProduct({ id: 'mid', currentStock: 200 }),
    ]
    const result = applyFilter(products, { sort_by: 'stock' })
    expect(result.map((p) => p.id)).toEqual(['low', 'mid', 'high'])
  })

  it('preserves input order (urgency order) when sort_by is "urgency"', () => {
    const products = [
      makeProduct({ id: 'first' }),
      makeProduct({ id: 'second' }),
      makeProduct({ id: 'third' }),
    ]
    const result = applyFilter(products, { sort_by: 'urgency' })
    expect(result.map((p) => p.id)).toEqual(['first', 'second', 'third'])
  })

  it('caps results at 10 products', () => {
    const products = Array.from({ length: 15 }, (_, i) =>
      makeProduct({ id: `prod-${i}` }),
    )
    expect(applyFilter(products, {})).toHaveLength(10)
  })

  it('does not mutate the input array', () => {
    const products = [
      makeProduct({ id: 'a', name: 'Zed' }),
      makeProduct({ id: 'b', name: 'Alpha' }),
    ]
    const originalOrder = products.map((p) => p.id)
    applyFilter(products, { sort_by: 'name' })
    expect(products.map((p) => p.id)).toEqual(originalOrder)
  })

  it('combines multiple filters (name + risk_type)', () => {
    const products = [
      makeProduct({ id: 'a', name: 'Charging Pad', category: 'stock-out' }),
      makeProduct({ id: 'b', name: 'Charging Cable', category: 'healthy' }),
      makeProduct({ id: 'c', name: 'USB Hub', category: 'stock-out' }),
    ]
    const result = applyFilter(products, {
      product_name_contains: 'charging',
      risk_type: 'stock_out',
    })
    expect(result).toHaveLength(1)
    expect(result[0].id).toBe('a')
  })

  it('returns empty array when no products match', () => {
    const products = [makeProduct({ name: 'Widget' })]
    expect(applyFilter(products, { product_name_contains: 'zzznomatch' })).toHaveLength(0)
  })
})

// ─── summarizeProducts ────────────────────────────────────────────────────────

describe('summarizeProducts', () => {
  it('returns the empty-state string when given no products', () => {
    expect(summarizeProducts([])).toBe('No products matched the filter.')
  })

  it('numbers each product starting from 1', () => {
    const products = [makeProduct({ id: 'a' }), makeProduct({ id: 'b' })]
    const lines = summarizeProducts(products).split('\n')
    expect(lines[0]).toMatch(/^1\./)
    expect(lines[1]).toMatch(/^2\./)
  })

  it('includes name, SKU, days supply, risk, reorder qty, and reason', () => {
    const p = makeProduct({
      name: 'Wireless Charging Pad',
      sku: 'ELE-0042',
      daysOfSupply: 1.7,
      stockOutRisk: 'critical',
      reorderQuantity: 150,
      reason: '1 day of supply left',
    })
    const output = summarizeProducts([p])
    expect(output).toContain('Wireless Charging Pad')
    expect(output).toContain('ELE-0042')
    expect(output).toContain('2 days supply')   // isFinite(1.7) → Math.round(1.7) = 2
    expect(output).toContain('critical risk')
    expect(output).toContain('reorder qty 150')
    expect(output).toContain('1 day of supply left')
  })

  it('rounds daysOfSupply to the nearest integer in the summary', () => {
    const p = makeProduct({ daysOfSupply: 14.6 })
    expect(summarizeProducts([p])).toContain('15 days supply')
  })

  it('renders ∞ supply for products with Infinity daysOfSupply (zero sales)', () => {
    const p = makeProduct({ daysOfSupply: Number.POSITIVE_INFINITY })
    expect(summarizeProducts([p])).toContain('∞ supply')
    expect(summarizeProducts([p])).not.toContain('Infinity')
  })

  it('formats multiple products as separate numbered lines', () => {
    const products = [
      makeProduct({ id: 'a', name: 'Alpha' }),
      makeProduct({ id: 'b', name: 'Beta' }),
      makeProduct({ id: 'c', name: 'Gamma' }),
    ]
    const lines = summarizeProducts(products).split('\n')
    expect(lines).toHaveLength(3)
    expect(lines[2]).toMatch(/^3\./)
  })
})
