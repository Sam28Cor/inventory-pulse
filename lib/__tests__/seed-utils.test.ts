import { describe, it, expect } from 'vitest'
import {
  makePrng,
  randBetween,
  randInt,
  buildSuppliers,
  buildProductSpecs,
  avgDailyRate,
  buildSalesHistory,
  buildStockLevel,
  SUPPLIER_NAMES,
  CATEGORIES,
} from '../../prisma/seed-utils'

// ─── makePrng ─────────────────────────────────────────────────────────────────

describe('makePrng', () => {
  it('produces a deterministic sequence for the same seed', () => {
    const rng1 = makePrng(42)
    const rng2 = makePrng(42)
    for (let i = 0; i < 20; i++) {
      expect(rng1()).toBe(rng2())
    }
  })

  it('produces values in [0, 1]', () => {
    const rng = makePrng(42)
    for (let i = 0; i < 1000; i++) {
      const v = rng()
      expect(v).toBeGreaterThanOrEqual(0)
      expect(v).toBeLessThanOrEqual(1)
    }
  })

  it('produces different sequences for different seeds', () => {
    const rng42 = makePrng(42)
    const rng99 = makePrng(99)
    expect(rng42()).not.toBe(rng99())
  })

  it('advances state on each call', () => {
    const rng = makePrng(42)
    const v1 = rng()
    const v2 = rng()
    expect(v1).not.toBe(v2)
  })
})

// ─── randBetween ──────────────────────────────────────────────────────────────

describe('randBetween', () => {
  it('returns values within [min, max]', () => {
    const rng = makePrng(42)
    for (let i = 0; i < 200; i++) {
      const v = randBetween(rng, 5, 10)
      expect(v).toBeGreaterThanOrEqual(5)
      expect(v).toBeLessThanOrEqual(10)
    }
  })

  it('returns exactly min when rng returns 0', () => {
    expect(randBetween(() => 0, 5, 10)).toBe(5)
  })

  it('returns exactly max when rng returns 1', () => {
    expect(randBetween(() => 1, 5, 10)).toBe(10)
  })

  it('honours negative ranges', () => {
    const rng = makePrng(42)
    for (let i = 0; i < 50; i++) {
      const v = randBetween(rng, -10, -1)
      expect(v).toBeGreaterThanOrEqual(-10)
      expect(v).toBeLessThanOrEqual(-1)
    }
  })
})

// ─── randInt ──────────────────────────────────────────────────────────────────

describe('randInt', () => {
  it('returns integer values within [min, max]', () => {
    const rng = makePrng(42)
    for (let i = 0; i < 500; i++) {
      const v = randInt(rng, 0, 5)
      expect(Number.isInteger(v)).toBe(true)
      expect(v).toBeGreaterThanOrEqual(0)
      expect(v).toBeLessThanOrEqual(5)
    }
  })

  it('covers the full range [min, max]', () => {
    const rng = makePrng(42)
    const values = new Set<number>()
    for (let i = 0; i < 2000; i++) {
      values.add(randInt(rng, 0, 5))
    }
    for (let n = 0; n <= 5; n++) {
      expect(values.has(n)).toBe(true)
    }
  })

  it('works with single-value range', () => {
    const rng = makePrng(42)
    expect(randInt(rng, 7, 7)).toBe(7)
  })
})

// ─── buildSuppliers ───────────────────────────────────────────────────────────

describe('buildSuppliers', () => {
  it('returns exactly 15 suppliers matching SUPPLIER_NAMES', () => {
    const rng = makePrng(42)
    const suppliers = buildSuppliers(rng)
    expect(suppliers).toHaveLength(SUPPLIER_NAMES.length)
    expect(suppliers).toHaveLength(15)
  })

  it('suppliers 0–12 are reliable: reliabilityScore > 0.8 and avgLeadTimeDays ≤ 14', () => {
    const rng = makePrng(42)
    const suppliers = buildSuppliers(rng)
    for (let i = 0; i <= 12; i++) {
      expect(suppliers[i].reliabilityScore).toBeGreaterThan(0.8)
      expect(suppliers[i].avgLeadTimeDays).toBeGreaterThanOrEqual(5)
      expect(suppliers[i].avgLeadTimeDays).toBeLessThanOrEqual(14)
    }
  })

  it('suppliers 13–14 are unreliable: reliabilityScore < 0.70 and avgLeadTimeDays > 14', () => {
    const rng = makePrng(42)
    const suppliers = buildSuppliers(rng)
    for (let i = 13; i <= 14; i++) {
      expect(suppliers[i].reliabilityScore).toBeLessThan(0.70)
      expect(suppliers[i].avgLeadTimeDays).toBeGreaterThan(14)
      expect(suppliers[i].avgLeadTimeDays).toBeLessThanOrEqual(21)
    }
  })

  it('generates valid contact email format', () => {
    const rng = makePrng(42)
    const suppliers = buildSuppliers(rng)
    for (const s of suppliers) {
      expect(s.contactEmail).toMatch(/^ops@[a-z]+\.com$/)
    }
  })

  it('output is deterministic across two calls with the same seed', () => {
    const s1 = buildSuppliers(makePrng(42))
    const s2 = buildSuppliers(makePrng(42))
    expect(s1).toEqual(s2)
  })
})

// ─── buildProductSpecs ────────────────────────────────────────────────────────

describe('buildProductSpecs', () => {
  it('returns exactly 200 specs (5 categories × 40 products)', () => {
    expect(buildProductSpecs(makePrng(42))).toHaveLength(200)
  })

  it('has exactly 10 Scenario A products', () => {
    const specs = buildProductSpecs(makePrng(42))
    expect(specs.filter((s) => s.scenario === 'A')).toHaveLength(10)
  })

  it('has exactly 15 Scenario B products', () => {
    const specs = buildProductSpecs(makePrng(42))
    expect(specs.filter((s) => s.scenario === 'B')).toHaveLength(15)
  })

  it('has exactly 5 Scenario C products', () => {
    const specs = buildProductSpecs(makePrng(42))
    expect(specs.filter((s) => s.scenario === 'C')).toHaveLength(5)
  })

  it('has exactly 170 healthy products', () => {
    const specs = buildProductSpecs(makePrng(42))
    expect(specs.filter((s) => s.scenario === 'healthy')).toHaveLength(170)
  })

  it('Scenario A products always have fast velocity', () => {
    const specs = buildProductSpecs(makePrng(42))
    for (const s of specs.filter((s) => s.scenario === 'A')) {
      expect(s.velocity).toBe('fast')
    }
  })

  it('Scenario B products always have slow velocity', () => {
    const specs = buildProductSpecs(makePrng(42))
    for (const s of specs.filter((s) => s.scenario === 'B')) {
      expect(s.velocity).toBe('slow')
    }
  })

  it('Scenario C products use unreliable supplier indices 13 or 14', () => {
    const specs = buildProductSpecs(makePrng(42))
    for (const s of specs.filter((s) => s.scenario === 'C')) {
      expect(s.supplierIndex).toBeGreaterThanOrEqual(13)
      expect(s.supplierIndex).toBeLessThanOrEqual(14)
    }
  })

  it('Scenario C products use BOTH unreliable suppliers (not just one)', () => {
    const specs = buildProductSpecs(makePrng(42))
    const cSuppliers = specs.filter((s) => s.scenario === 'C').map((s) => s.supplierIndex)
    expect(cSuppliers).toContain(13)
    expect(cSuppliers).toContain(14)
  })

  it('non-C products always use reliable supplier indices 0–12', () => {
    const specs = buildProductSpecs(makePrng(42))
    for (const s of specs.filter((s) => s.scenario !== 'C')) {
      expect(s.supplierIndex).toBeGreaterThanOrEqual(0)
      expect(s.supplierIndex).toBeLessThanOrEqual(12)
    }
  })

  it('categoryIndex and productIndex are within bounds', () => {
    const specs = buildProductSpecs(makePrng(42))
    for (const s of specs) {
      expect(s.categoryIndex).toBeGreaterThanOrEqual(0)
      expect(s.categoryIndex).toBeLessThan(CATEGORIES.length)
      expect(s.productIndex).toBeGreaterThanOrEqual(0)
      expect(s.productIndex).toBeLessThan(40)
    }
  })

  it('output is deterministic across two calls with the same seed', () => {
    expect(buildProductSpecs(makePrng(42))).toEqual(buildProductSpecs(makePrng(42)))
  })
})

// ─── avgDailyRate ─────────────────────────────────────────────────────────────

describe('avgDailyRate', () => {
  it('fast velocity returns values in [40, 80]', () => {
    const rng = makePrng(42)
    for (let i = 0; i < 50; i++) {
      const v = avgDailyRate(rng, 'fast')
      expect(v).toBeGreaterThanOrEqual(40)
      expect(v).toBeLessThanOrEqual(80)
    }
  })

  it('medium velocity returns values in [15, 40]', () => {
    const rng = makePrng(42)
    for (let i = 0; i < 50; i++) {
      const v = avgDailyRate(rng, 'medium')
      expect(v).toBeGreaterThanOrEqual(15)
      expect(v).toBeLessThanOrEqual(40)
    }
  })

  it('slow velocity returns values in [2, 15]', () => {
    const rng = makePrng(42)
    for (let i = 0; i < 50; i++) {
      const v = avgDailyRate(rng, 'slow')
      expect(v).toBeGreaterThanOrEqual(2)
      expect(v).toBeLessThanOrEqual(15)
    }
  })

  it('fast average is higher than slow average over many samples', () => {
    const rng1 = makePrng(42)
    const rng2 = makePrng(42)
    const sumFast = Array.from({ length: 100 }, () => avgDailyRate(rng1, 'fast')).reduce((a, b) => a + b, 0)
    const sumSlow = Array.from({ length: 100 }, () => avgDailyRate(rng2, 'slow')).reduce((a, b) => a + b, 0)
    expect(sumFast).toBeGreaterThan(sumSlow)
  })
})

// ─── buildSalesHistory ────────────────────────────────────────────────────────

describe('buildSalesHistory', () => {
  it('returns exactly 90 records', () => {
    const records = buildSalesHistory(makePrng(42), 'prod-1', 'fast')
    expect(records).toHaveLength(90)
  })

  it('all quantitySold values are non-negative integers', () => {
    for (const velocity of ['fast', 'medium', 'slow'] as const) {
      const records = buildSalesHistory(makePrng(42), 'prod-1', velocity)
      for (const r of records) {
        expect(r.quantitySold).toBeGreaterThanOrEqual(0)
        expect(Number.isInteger(r.quantitySold)).toBe(true)
      }
    }
  })

  it('records are ordered oldest to newest', () => {
    const records = buildSalesHistory(makePrng(42), 'prod-1', 'medium')
    for (let i = 1; i < records.length; i++) {
      expect(records[i].date.getTime()).toBeGreaterThan(records[i - 1].date.getTime())
    }
  })

  it('all records carry the given productId', () => {
    const records = buildSalesHistory(makePrng(42), 'test-id-123', 'medium')
    for (const r of records) {
      expect(r.productId).toBe('test-id-123')
    }
  })

  it('fast velocity produces higher average sales than slow', () => {
    const fastRecords = buildSalesHistory(makePrng(42), 'prod-1', 'fast')
    const slowRecords = buildSalesHistory(makePrng(42), 'prod-2', 'slow')
    const avgFast = fastRecords.reduce((s, r) => s + r.quantitySold, 0) / 90
    const avgSlow = slowRecords.reduce((s, r) => s + r.quantitySold, 0) / 90
    expect(avgFast).toBeGreaterThan(avgSlow)
  })

  it('output is deterministic for the same seed and productId', () => {
    const r1 = buildSalesHistory(makePrng(42), 'prod-1', 'medium')
    const r2 = buildSalesHistory(makePrng(42), 'prod-1', 'medium')
    expect(r1.map((r) => r.quantitySold)).toEqual(r2.map((r) => r.quantitySold))
  })
})

// ─── buildStockLevel ──────────────────────────────────────────────────────────

describe('buildStockLevel', () => {
  it('always returns a positive currentQuantity', () => {
    const rng = makePrng(42)
    for (const scenario of ['A', 'B', 'C', 'healthy'] as const) {
      const result = buildStockLevel(rng, 'prod-1', 10, scenario)
      expect(result.currentQuantity).toBeGreaterThan(0)
    }
  })

  it('returns at least 1 unit even when actualAvg is 0', () => {
    const rng = makePrng(42)
    for (const scenario of ['A', 'B', 'C', 'healthy'] as const) {
      const result = buildStockLevel(rng, 'prod-1', 0, scenario)
      expect(result.currentQuantity).toBe(1)
    }
  })

  it('Scenario A: daysOfSupply is always < 7 (stock-out risk)', () => {
    const rng = makePrng(1)
    const avg = 50
    for (let i = 0; i < 50; i++) {
      const result = buildStockLevel(rng, 'prod-1', avg, 'A')
      expect(result.currentQuantity / avg).toBeLessThan(7)
    }
  })

  it('Scenario B: daysOfSupply is always > 60 (excess stock)', () => {
    const rng = makePrng(1)
    const avg = 10
    for (let i = 0; i < 50; i++) {
      const result = buildStockLevel(rng, 'prod-1', avg, 'B')
      expect(result.currentQuantity / avg).toBeGreaterThan(60)
    }
  })

  it('Scenario C: daysOfSupply is always in [8, 18] (late-supplier window)', () => {
    const rng = makePrng(1)
    const avg = 20
    for (let i = 0; i < 50; i++) {
      const result = buildStockLevel(rng, 'prod-1', avg, 'C')
      const days = result.currentQuantity / avg
      // Allow ±0.5 for integer rounding
      expect(days).toBeGreaterThanOrEqual(8 - 0.5)
      expect(days).toBeLessThanOrEqual(18 + 0.5)
    }
  })

  it('Scenario healthy: daysOfSupply is always in [20, 40]', () => {
    const rng = makePrng(1)
    const avg = 20
    for (let i = 0; i < 50; i++) {
      const result = buildStockLevel(rng, 'prod-1', avg, 'healthy')
      const days = result.currentQuantity / avg
      // Allow ±0.5 for integer rounding
      expect(days).toBeGreaterThanOrEqual(20 - 0.5)
      expect(days).toBeLessThanOrEqual(40 + 0.5)
    }
  })

  it('carries the given productId through', () => {
    const rng = makePrng(42)
    const result = buildStockLevel(rng, 'my-product', 10, 'healthy')
    expect(result.productId).toBe('my-product')
  })

  it('output is deterministic for the same seed and inputs', () => {
    const r1 = buildStockLevel(makePrng(42), 'prod-1', 10, 'A')
    const r2 = buildStockLevel(makePrng(42), 'prod-1', 10, 'A')
    expect(r1.currentQuantity).toBe(r2.currentQuantity)
  })
})
