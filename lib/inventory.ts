export type StockOutRisk = 'critical' | 'high' | 'medium' | 'low'

export interface InventoryProduct {
  id: string
  name: string
  sku: string
  category: string
  unitCost: number
  unitPrice: number
  safetyStock: number
  currentStock: number
  avgDailySales: number
  supplierLeadTimeDays: number
  supplierReliabilityScore: number
}

export interface RankedProduct extends InventoryProduct {
  daysOfSupply: number
  stockOutRisk: StockOutRisk
  reorderQuantity: number
  urgencyScore: number
  reason: string
}

export function calculateDaysOfSupply(currentStock: number, avgDailySales: number): number {
  if (avgDailySales <= 0) return Number.POSITIVE_INFINITY
  return Math.max(0, currentStock) / avgDailySales
}

export function calculateStockOutRisk(daysOfSupply: number, supplierLeadTimeDays: number): StockOutRisk {
  if (daysOfSupply <= supplierLeadTimeDays) return 'critical'
  if (daysOfSupply <= supplierLeadTimeDays * 1.5) return 'high'
  if (daysOfSupply <= supplierLeadTimeDays * 2) return 'medium'
  return 'low'
}

export function calculateReorderQuantity(
  avgDailySales: number,
  supplierLeadTimeDays: number,
  safetyStock: number,
  currentStock: number,
): number {
  if (avgDailySales <= 0) return 0
  // Cover lead time + 30-day forward buffer + safety stock, net of current stock on hand.
  const target = Math.ceil(avgDailySales * (supplierLeadTimeDays + 30) + safetyStock)
  return Math.max(0, target - Math.max(0, currentStock))
}

function computeUrgencyScore(
  risk: StockOutRisk,
  daysOfSupply: number,
  reliabilityScore: number,
): number {
  const riskBase = { critical: 10000, high: 1000, medium: 100, low: 10 }[risk]
  const daysUrgency = isFinite(daysOfSupply) ? 1 / Math.max(daysOfSupply, 0.001) : 0
  const reliabilityPenalty = 1 - Math.max(0, Math.min(1, reliabilityScore))
  return riskBase + daysUrgency * 10 + reliabilityPenalty * 5
}

function pluralDays(n: number): string {
  return n === 1 ? '1 day' : `${n} days`
}

function buildReason(
  risk: StockOutRisk,
  daysOfSupply: number,
  supplierLeadTimeDays: number,
  reliabilityScore: number,
): string {
  const d = isFinite(daysOfSupply) ? pluralDays(Math.round(daysOfSupply)) : '∞ days'
  const unreliable = reliabilityScore < 0.7

  switch (risk) {
    case 'critical':
      return `${d} of supply left — will stock out before the ${supplierLeadTimeDays}-day supplier delivery arrives`
    case 'high':
      return `${d} of supply; dangerously close to the ${supplierLeadTimeDays}-day lead time${unreliable ? ' with an unreliable supplier' : ''}`
    case 'medium':
      return `${d} of supply; monitor — supplier lead time is ${supplierLeadTimeDays} days${unreliable ? ' and reliability is low' : ''}`
    case 'low':
      if (!isFinite(daysOfSupply)) return 'No sales recorded — stock level cannot be evaluated'
      if (daysOfSupply > 60) return `${d} of supply — excess stock may be tying up capital`
      return `${d} of supply; healthy buffer above the ${supplierLeadTimeDays}-day lead time`
  }
}

export type ProductCategory = 'stock-out' | 'excess' | 'late-supplier' | 'healthy'

export function categorizeProduct(p: RankedProduct): ProductCategory {
  if (p.stockOutRisk === 'critical' || p.stockOutRisk === 'high') return 'stock-out'
  if (p.daysOfSupply > 60) return 'excess'
  if (p.supplierReliabilityScore < 0.7 && p.supplierLeadTimeDays > 14) return 'late-supplier'
  return 'healthy'
}

export interface EnrichedProduct extends RankedProduct {
  category: ProductCategory
  supplierName: string
  dailySales: number[]
}

export function rankProductsByUrgency(products: InventoryProduct[]): RankedProduct[] {
  return products
    .map((p) => {
      const daysOfSupply = calculateDaysOfSupply(p.currentStock, p.avgDailySales)
      const stockOutRisk = calculateStockOutRisk(daysOfSupply, p.supplierLeadTimeDays)
      const reorderQuantity = calculateReorderQuantity(
        p.avgDailySales,
        p.supplierLeadTimeDays,
        p.safetyStock,
        p.currentStock,
      )
      const urgencyScore = computeUrgencyScore(stockOutRisk, daysOfSupply, p.supplierReliabilityScore)
      const reason = buildReason(stockOutRisk, daysOfSupply, p.supplierLeadTimeDays, p.supplierReliabilityScore)
      return { ...p, daysOfSupply, stockOutRisk, reorderQuantity, urgencyScore, reason }
    })
    .sort((a, b) => b.urgencyScore - a.urgencyScore)
}
