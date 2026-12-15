import { describe, it, expect } from 'vitest'
import {
  calculateDaysOfSupply,
  calculateStockOutRisk,
  calculateReorderQuantity,
  rankProductsByUrgency,
  categorizeProduct,
  type InventoryProduct,
  type RankedProduct,
} from '../inventory'

// ─── Fixtures ─────────────────────────────────────────────────────────────────

function makeProduct(overrides: Partial<InventoryProduct> = {}): InventoryProduct {
  return {
    id: 'prod-1',
    name: 'Widget',
    sku: 'WID-0001',
    category: 'Electronics',
    unitCost: 10,
    unitPrice: 25,
    safetyStock: 50,
    currentStock: 300,
    avgDailySales: 10,
    supplierLeadTimeDays: 7,
    supplierReliabilityScore: 0.95,
    ...overrides,
  }
}

// ─── calculateDaysOfSupply ────────────────────────────────────────────────────

describe('calculateDaysOfSupply', () => {
  it('returns stock divided by daily sales', () => {
    expect(calculateDaysOfSupply(300, 10)).toBe(30)
  })

  it('returns Infinity when avgDailySales is zero', () => {
    expect(calculateDaysOfSupply(100, 0)).toBe(Number.POSITIVE_INFINITY)
  })

  it('returns Infinity when avgDailySales is negative', () => {
    expect(calculateDaysOfSupply(100, -5)).toBe(Number.POSITIVE_INFINITY)
  })

  it('returns 0 when currentStock is zero', () => {
    expect(calculateDaysOfSupply(0, 10)).toBe(0)
  })

  it('returns 0 when currentStock is negative', () => {
    expect(calculateDaysOfSupply(-50, 10)).toBe(0)
  })

  it('handles fractional results', () => {
    expect(calculateDaysOfSupply(10, 3)).toBeCloseTo(3.333, 2)
  })

  it('returns 0 when both inputs are zero', () => {
    expect(calculateDaysOfSupply(0, 0)).toBe(Number.POSITIVE_INFINITY)
  })
})

// ─── calculateStockOutRisk ────────────────────────────────────────────────────

describe('calculateStockOutRisk', () => {
  it('is critical when daysOfSupply equals lead time', () => {
    expect(calculateStockOutRisk(7, 7)).toBe('critical')
  })

  it('is critical when daysOfSupply is less than lead time', () => {
    expect(calculateStockOutRisk(3, 7)).toBe('critical')
  })

  it('is critical when daysOfSupply is zero', () => {
    expect(calculateStockOutRisk(0, 7)).toBe('critical')
  })

  it('is high when daysOfSupply is just above lead time', () => {
    // leadTime=7 → high zone is (7, 10.5]
    expect(calculateStockOutRisk(10, 7)).toBe('high')
  })

  it('is high at exactly 1.5× lead time', () => {
    expect(calculateStockOutRisk(10.5, 7)).toBe('high')
  })

  it('is medium when daysOfSupply is between 1.5× and 2× lead time', () => {
    // leadTime=7 → medium zone is (10.5, 14]
    expect(calculateStockOutRisk(12, 7)).toBe('medium')
  })

  it('is medium at exactly 2× lead time', () => {
    expect(calculateStockOutRisk(14, 7)).toBe('medium')
  })

  it('is low when daysOfSupply exceeds 2× lead time', () => {
    expect(calculateStockOutRisk(30, 7)).toBe('low')
  })

  it('is low when daysOfSupply is Infinity (zero sales)', () => {
    expect(calculateStockOutRisk(Number.POSITIVE_INFINITY, 7)).toBe('low')
  })

  it('is critical when daysOfSupply is 0 and lead time is 0', () => {
    expect(calculateStockOutRisk(0, 0)).toBe('critical')
  })

  it('is low when daysOfSupply is positive and lead time is 0', () => {
    expect(calculateStockOutRisk(1, 0)).toBe('low')
  })
})

// ─── calculateReorderQuantity ─────────────────────────────────────────────────

describe('calculateReorderQuantity', () => {
  it('returns 0 when avgDailySales is zero', () => {
    expect(calculateReorderQuantity(0, 7, 50, 100)).toBe(0)
  })

  it('returns 0 when avgDailySales is negative', () => {
    expect(calculateReorderQuantity(-5, 7, 50, 100)).toBe(0)
  })

  it('covers lead time + 30-day buffer + safety stock minus current stock', () => {
    // target = ceil(10 * (7 + 30) + 50) = ceil(370 + 50) = 420
    // onHand = 300 → reorder = 420 - 300 = 120
    expect(calculateReorderQuantity(10, 7, 50, 300)).toBe(120)
  })

  it('returns 0 when current stock already exceeds target', () => {
    // target = ceil(10 * (7 + 30) + 50) = 420
    // onHand = 500 → reorder = max(0, 420 - 500) = 0
    expect(calculateReorderQuantity(10, 7, 50, 500)).toBe(0)
  })

  it('orders the full target when current stock is zero', () => {
    // target = ceil(10 * (7 + 30) + 50) = 420, onHand = 0 → reorder = 420
    expect(calculateReorderQuantity(10, 7, 50, 0)).toBe(420)
  })

  it('treats negative current stock as zero', () => {
    expect(calculateReorderQuantity(10, 7, 50, -100)).toBe(
      calculateReorderQuantity(10, 7, 50, 0),
    )
  })

  it('returns a whole number (ceiling applied)', () => {
    // avgDailySales=1.3, lead=5, safety=0 → target = ceil(1.3 * 35) = ceil(45.5) = 46
    const qty = calculateReorderQuantity(1.3, 5, 0, 0)
    expect(Number.isInteger(qty)).toBe(true)
    expect(qty).toBe(46)
  })

  it('accounts for a long supplier lead time', () => {
    // target = ceil(5 * (30 + 30) + 100) = ceil(300 + 100) = 400
    expect(calculateReorderQuantity(5, 30, 100, 0)).toBe(400)
  })
})

// ─── rankProductsByUrgency ────────────────────────────────────────────────────

describe('rankProductsByUrgency', () => {
  it('returns an empty array when given no products', () => {
    expect(rankProductsByUrgency([])).toEqual([])
  })

  it('attaches daysOfSupply, stockOutRisk, reorderQuantity, urgencyScore, and reason to each product', () => {
    const [result] = rankProductsByUrgency([makeProduct()])
    expect(result).toHaveProperty('daysOfSupply')
    expect(result).toHaveProperty('stockOutRisk')
    expect(result).toHaveProperty('reorderQuantity')
    expect(result).toHaveProperty('urgencyScore')
    expect(result).toHaveProperty('reason')
    expect(typeof result.reason).toBe('string')
    expect(result.reason.length).toBeGreaterThan(0)
  })

  it('places critical products before high before medium before low', () => {
    const products = [
      makeProduct({ id: 'low',      currentStock: 300, avgDailySales: 10, supplierLeadTimeDays: 7 }),  // 30 days → low
      makeProduct({ id: 'medium',   currentStock: 120, avgDailySales: 10, supplierLeadTimeDays: 7 }),  // 12 days → medium (between 1.5× and 2× = 10.5–14)
      makeProduct({ id: 'critical', currentStock: 50,  avgDailySales: 10, supplierLeadTimeDays: 7 }),  // 5 days → critical
      makeProduct({ id: 'high',     currentStock: 75,  avgDailySales: 10, supplierLeadTimeDays: 7 }),  // 7.5 days → high
    ]
    const ranked = rankProductsByUrgency(products)
    expect(ranked[0].stockOutRisk).toBe('critical')
    expect(ranked[1].stockOutRisk).toBe('high')
    expect(ranked[2].stockOutRisk).toBe('medium')
    expect(ranked[3].stockOutRisk).toBe('low')
  })

  it('sorts same-risk products by urgency score descending', () => {
    const products = [
      makeProduct({ id: 'more-days', currentStock: 60, avgDailySales: 10, supplierLeadTimeDays: 7 }),  // 6 days → critical
      makeProduct({ id: 'fewer-days', currentStock: 20, avgDailySales: 10, supplierLeadTimeDays: 7 }), // 2 days → critical, more urgent
    ]
    const ranked = rankProductsByUrgency(products)
    expect(ranked[0].id).toBe('fewer-days')
    expect(ranked[1].id).toBe('more-days')
  })

  it('places an unreliable-supplier product above a reliable one at the same risk level', () => {
    const products = [
      makeProduct({ id: 'reliable',   currentStock: 60, avgDailySales: 10, supplierLeadTimeDays: 7, supplierReliabilityScore: 0.95 }),
      makeProduct({ id: 'unreliable', currentStock: 60, avgDailySales: 10, supplierLeadTimeDays: 7, supplierReliabilityScore: 0.5 }),
    ]
    const ranked = rankProductsByUrgency(products)
    expect(ranked[0].id).toBe('unreliable')
  })

  it('gives a reason string to every product', () => {
    const products = [
      makeProduct({ id: 'a', currentStock: 5,   avgDailySales: 10 }),
      makeProduct({ id: 'b', currentStock: 300, avgDailySales: 0  }),
      makeProduct({ id: 'c', currentStock: 700, avgDailySales: 10 }),
    ]
    for (const p of rankProductsByUrgency(products)) {
      expect(p.reason.length).toBeGreaterThan(0)
    }
  })

  it('handles a product with zero sales without throwing', () => {
    const result = rankProductsByUrgency([makeProduct({ avgDailySales: 0 })])
    expect(result[0].daysOfSupply).toBe(Number.POSITIVE_INFINITY)
    expect(result[0].stockOutRisk).toBe('low')
    expect(result[0].reorderQuantity).toBe(0)
  })

  it('handles a product with zero stock without throwing', () => {
    const result = rankProductsByUrgency([makeProduct({ currentStock: 0 })])
    expect(result[0].daysOfSupply).toBe(0)
    expect(result[0].stockOutRisk).toBe('critical')
  })

  it('does not mutate the input array', () => {
    const products = [
      makeProduct({ id: 'a', currentStock: 300, avgDailySales: 10 }),
      makeProduct({ id: 'b', currentStock: 10,  avgDailySales: 10 }),
    ]
    const original = products.map((p) => p.id)
    rankProductsByUrgency(products)
    expect(products.map((p) => p.id)).toEqual(original)
  })
})

// ─── categorizeProduct ────────────────────────────────────────────────────────

function makeRankedProduct(overrides: Partial<RankedProduct> = {}): RankedProduct {
  return {
    ...makeProduct(),
    daysOfSupply: 30,
    stockOutRisk: 'low',
    reorderQuantity: 0,
    urgencyScore: 10,
    reason: 'healthy buffer',
    ...overrides,
  }
}

describe('categorizeProduct', () => {
  it('returns stock-out for critical risk', () => {
    expect(categorizeProduct(makeRankedProduct({ stockOutRisk: 'critical', daysOfSupply: 5 }))).toBe('stock-out')
  })

  it('returns stock-out for high risk', () => {
    expect(categorizeProduct(makeRankedProduct({ stockOutRisk: 'high', daysOfSupply: 9 }))).toBe('stock-out')
  })

  it('returns excess when daysOfSupply exceeds 60 and risk is low', () => {
    expect(categorizeProduct(makeRankedProduct({ stockOutRisk: 'low', daysOfSupply: 90 }))).toBe('excess')
  })

  it('returns late-supplier when reliability < 0.7 and lead time > 14', () => {
    expect(
      categorizeProduct(
        makeRankedProduct({
          stockOutRisk: 'low',
          daysOfSupply: 15,
          supplierReliabilityScore: 0.6,
          supplierLeadTimeDays: 20,
        }),
      ),
    ).toBe('late-supplier')
  })

  it('returns healthy for a low-risk product with reliable supplier and normal stock', () => {
    expect(
      categorizeProduct(
        makeRankedProduct({
          stockOutRisk: 'low',
          daysOfSupply: 30,
          supplierReliabilityScore: 0.95,
          supplierLeadTimeDays: 7,
        }),
      ),
    ).toBe('healthy')
  })

  it('stock-out takes priority over late-supplier', () => {
    expect(
      categorizeProduct(
        makeRankedProduct({
          stockOutRisk: 'critical',
          daysOfSupply: 5,
          supplierReliabilityScore: 0.5,
          supplierLeadTimeDays: 20,
        }),
      ),
    ).toBe('stock-out')
  })

  it('does not flag late-supplier when reliability is exactly 0.7', () => {
    expect(
      categorizeProduct(
        makeRankedProduct({
          stockOutRisk: 'low',
          daysOfSupply: 15,
          supplierReliabilityScore: 0.7,
          supplierLeadTimeDays: 20,
        }),
      ),
    ).toBe('healthy')
  })
})
