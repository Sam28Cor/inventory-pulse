export type Rng = () => number

export function makePrng(seed: number): Rng {
  let s = seed
  return function (): number {
    s = (s * 1664525 + 1013904223) & 0xffffffff
    return (s >>> 0) / 0xffffffff
  }
}

export function randBetween(rng: Rng, min: number, max: number): number {
  return min + rng() * (max - min)
}

export function randInt(rng: Rng, min: number, max: number): number {
  return Math.floor(randBetween(rng, min, max + 1))
}

// ─── Suppliers ────────────────────────────────────────────────────────────────

export const SUPPLIER_NAMES = [
  'Northwind Supply Co.',
  'Atlas Components',
  'BlueRiver Logistics',
  'Meridian Trade Group',
  'Cascade Distributors',
  'Summit Source Ltd.',
  'Irongate Wholesale',
  'PineCrest Fulfillment',
  'Orion Global Supply',
  'Redwood Partners',
  'Harbourview Traders',
  'Apex Procurement',
  'Sterling Supply Chain',
  'Vanguard Materials',
  'Keystone Goods Co.',
]

export interface SupplierData {
  name: string
  contactEmail: string
  avgLeadTimeDays: number
  reliabilityScore: number
}

export function buildSuppliers(rng: Rng): SupplierData[] {
  return SUPPLIER_NAMES.map((name, i) => {
    const isLate = i >= 13
    return {
      name,
      contactEmail: `ops@${name.toLowerCase().replace(/[^a-z]/g, '')}.com`,
      avgLeadTimeDays: isLate ? randInt(rng, 15, 21) : randInt(rng, 5, 14),
      // Reliable suppliers start at 0.82 — ensures > 0.8 check always passes
      reliabilityScore: isLate
        ? parseFloat(randBetween(rng, 0.65, 0.69).toFixed(2))
        : parseFloat(randBetween(rng, 0.82, 0.98).toFixed(2)),
    }
  })
}

// ─── Products ─────────────────────────────────────────────────────────────────

export const CATEGORIES = ['Home', 'Electronics', 'Apparel', 'Beauty', 'Outdoor'] as const
export type Category = (typeof CATEGORIES)[number]

export const PRODUCT_TEMPLATES: Record<Category, string[]> = {
  Home: [
    'Bamboo Cutting Board', 'Ceramic Mug Set', 'Linen Throw Pillow', 'Cast Iron Skillet',
    'Glass Storage Jars', 'Wooden Salad Bowl', 'Silicone Baking Mat', 'Cotton Dish Towels',
    'Stainless Steel Kettle', 'Marble Coasters', 'Wicker Storage Basket', 'Scented Soy Candle',
    'Recycled Glass Vase', 'Handwoven Placemat', 'Copper Measuring Cups', 'Linen Napkin Set',
    'Walnut Cheese Board', 'Ceramic Soap Dispenser', 'Jute Table Runner', 'Steel Spice Rack',
    'Acacia Serving Tray', 'Cotton Oven Mitt', 'Bamboo Toothbrush Holder', 'Terracotta Planter',
    'Wool Felt Coasters', 'Rattan Fruit Bowl', 'Recycled Paper Towel Holder', 'Ceramic Butter Dish',
    'Cotton Shower Curtain', 'Linen Storage Bin', 'Steel Compost Bin', 'Bamboo Drawer Organizer',
    'Glass Carafe', 'Cork Trivet Set', 'Ceramic Spoon Rest', 'Linen Bread Bag',
    'Steel Measuring Spoons', 'Wooden Pepper Mill', 'Silicone Ice Cube Tray', 'Cotton Apron',
  ],
  Electronics: [
    'USB-C Hub 7-Port', 'Wireless Charging Pad', 'Bluetooth Earbuds', 'LED Desk Lamp',
    'Portable Power Bank', 'Smart Plug 4-Pack', 'Webcam 1080p', 'Mechanical Keyboard',
    'Laptop Stand Aluminum', 'Monitor Light Bar', 'Wireless Mouse', 'Cable Management Box',
    'USB Wall Charger', 'Screen Cleaning Kit', 'Ergonomic Wrist Rest', 'Noise-Cancelling Headphones',
    'Digital Timer', 'Smart LED Bulb', 'Mini Projector', 'Portable Speaker',
    'Surge Protector 6-Outlet', 'HDMI Switch', 'USB-C Docking Station', 'Trackpad Pro',
    'Standing Desk Mat', 'Monitor Arm', 'Laptop Cooling Pad', 'Cable Clips Pack',
    'Wireless Numpad', 'Screen Privacy Filter', 'Desk Cable Organizer', 'Phone Stand Adjustable',
    'Fingerprint Drive 128GB', 'Portable SSD 1TB', 'Ethernet Adapter', 'USB-A Hub 4-Port',
    'Microphone Cardioid', 'Ring Light 10in', 'Battery Charger AA', 'Smart Power Strip',
  ],
  Apparel: [
    'Merino Wool Beanie', 'Organic Cotton Tee', 'Recycled Fleece Hoodie', 'Hemp Canvas Cap',
    'Bamboo Crew Socks', 'Linen Button-Down', 'Denim Utility Jacket', 'Wool Blend Scarf',
    'Cotton Athletic Shorts', 'Recycled Nylon Tote', 'Fleece-Lined Leggings', 'Cotton Crewneck',
    'Hemp Work Pants', 'Merino Long Sleeve', 'Canvas Sneakers', 'Quilted Vest',
    'Organic Sweatshirt', 'Linen Trousers', 'Wool Fedora', 'Bamboo Tank Top',
    'Recycled Down Jacket', 'Cotton Cardigan', 'Technical Rain Shell', 'Sherpa Zip Pullover',
    'Denim Shorts', 'Linen Blazer', 'Merino Gloves', 'Cotton Polo',
    'Stretch Chino Pants', 'Recycled Fleece Vest', 'Hemp Drawstring Bag', 'Organic Denim Jeans',
    'Wool Blazer Slim', 'Bamboo Compression Socks', 'Linen Camp Shirt', 'Organic Hoodie Zip',
    'Canvas Bucket Hat', 'Merino Running Socks', 'Cotton Puffer Vest', 'Technical Base Layer',
  ],
  Beauty: [
    'Rosehip Face Oil', 'Vitamin C Serum', 'Hyaluronic Acid Toner', 'Niacinamide Cream',
    'Bamboo Face Brush', 'Reef-Safe Sunscreen SPF50', 'Retinol Night Cream', 'AHA Exfoliant',
    'Jojoba Cleansing Oil', 'Aloe Vera Gel', 'Mineral Foundation', 'Natural Lip Balm',
    'Argan Hair Oil', 'Sulfate-Free Shampoo', 'Deep Conditioner Mask', 'Micellar Water',
    'BHA Spot Treatment', 'Eye Cream Peptide', 'Zinc Sunscreen Stick', 'Vegan Mascara',
    'Glycerin Face Wash', 'Sheet Mask 10-Pack', 'Brightening Eye Patches', 'Lip Plumper',
    'Natural Deodorant', 'Collagen Booster Serum', 'Ceramide Moisturiser', 'Biotin Hair Serum',
    'Charcoal Face Mask', 'Caffeine Eye Serum', 'Peptide Neck Cream', 'Fruit Enzyme Mask',
    'Bakuchiol Face Oil', 'Niacinamide Serum 10%', 'Green Tea Toner', 'Vitamin E Body Lotion',
    'Oat Milk Cleanser', 'Probiotic Moisturiser', 'Turmeric Face Scrub', 'Snail Repair Cream',
  ],
  Outdoor: [
    'Titanium Spork', 'Ultralight Sleeping Pad', 'Merino Base Layer', 'Waterproof Stuff Sack',
    'Trekking Pole Pair', 'Headlamp 300 Lumen', 'Lightweight Tarp 2P', 'Collapsible Water Bottle',
    'Fire Starter Kit', 'Compression Pack Liner', 'Microfibre Towel L', 'Bear Canister 700cu',
    'Solar Charger 10W', 'First Aid Kit Compact', 'Paracord 50ft', 'Carabiner Set',
    'Trail Running Vest', 'Insulated Flask 32oz', 'Windproof Lighter', 'Emergency Bivvy',
    'Map & Compass Kit', 'Silicone Camp Cup', 'Packable Rain Jacket', 'Trekking Hat UPF50',
    'Sandals Amphibious', 'Gaiters Trail Low', 'Bivy Sack Ultralight', 'Camp Towel Quick-Dry',
    'Water Filter Straw', 'Bug Net Head', 'Tarp Stakes Titanium', 'Daypack 20L',
    'Freeze-Dried Meal 6-Pack', 'Electrolyte Tablets', 'Blister Prevention Sticks', 'Trekking Gaiters',
    'Pocket Knife Multi', 'Rope Bag Dry', 'Sleeping Bag Liner', 'Hammock Lightweight',
  ],
}

export type VelocityProfile = 'fast' | 'medium' | 'slow'

export interface ProductSpec {
  categoryIndex: number
  productIndex: number
  velocity: VelocityProfile
  scenario: 'A' | 'B' | 'C' | 'healthy'
  supplierIndex: number
}

export function buildProductSpecs(rng: Rng): ProductSpec[] {
  const specs: ProductSpec[] = []

  CATEGORIES.forEach((_, catIdx) => {
    for (let pIdx = 0; pIdx < 40; pIdx++) {
      let scenario: ProductSpec['scenario']
      let velocity: VelocityProfile
      let supplierIndex: number

      if (pIdx < 2) {
        scenario = 'A'
        velocity = 'fast'
        supplierIndex = randInt(rng, 0, 12)
      } else if (pIdx < 5) {
        scenario = 'B'
        velocity = 'slow'
        supplierIndex = randInt(rng, 0, 12)
      } else if (pIdx === 5) {
        scenario = 'C'
        velocity = 'medium'
        // Alternate between suppliers 13 and 14 by category to use both unreliable suppliers
        supplierIndex = 13 + (catIdx % 2)
      } else {
        supplierIndex = randInt(rng, 0, 12)
        const v = rng()
        velocity = v < 0.2 ? 'fast' : v < 0.6 ? 'medium' : 'slow'
        scenario = 'healthy'
      }

      specs.push({ categoryIndex: catIdx, productIndex: pIdx, velocity, scenario, supplierIndex })
    }
  })

  return specs
}

// ─── Sales history ────────────────────────────────────────────────────────────

export function avgDailyRate(rng: Rng, velocity: VelocityProfile): number {
  if (velocity === 'fast') return randBetween(rng, 40, 80)
  if (velocity === 'medium') return randBetween(rng, 15, 40)
  return randBetween(rng, 2, 15)
}

export interface SalesRecord {
  productId: string
  date: Date
  quantitySold: number
}

export function buildSalesHistory(rng: Rng, productId: string, velocity: VelocityProfile): SalesRecord[] {
  const base = avgDailyRate(rng, velocity)
  const today = new Date()
  today.setHours(0, 0, 0, 0)

  const records: SalesRecord[] = []

  for (let d = 89; d >= 0; d--) {
    const date = new Date(today)
    date.setDate(today.getDate() - d)

    const isWeekend = date.getDay() === 0 || date.getDay() === 6
    const weekendFactor = isWeekend ? 0.65 : 1.0
    const variance = 1 + (rng() * 0.6 - 0.3)
    const quantitySold = Math.max(0, Math.round(base * weekendFactor * variance))

    records.push({ productId, date, quantitySold })
  }

  return records
}

// ─── Stock level ──────────────────────────────────────────────────────────────

export interface StockLevelData {
  productId: string
  currentQuantity: number
  lastUpdated: Date
}

export function buildStockLevel(
  rng: Rng,
  productId: string,
  actualAvg: number,
  scenario: ProductSpec['scenario'],
): StockLevelData {
  let days: number

  if (scenario === 'A') {
    // 1–3 actual days of supply → comfortably below 7-day threshold
    days = randBetween(rng, 1, 3)
  } else if (scenario === 'B') {
    // 70–120 actual days → well above 60-day threshold
    days = randBetween(rng, 70, 120)
  } else if (scenario === 'C') {
    // 8–18 actual days → within late-supplier window
    days = randBetween(rng, 8, 18)
  } else {
    // Healthy: 20–40 actual days — well below the 60-day B threshold
    days = randBetween(rng, 20, 40)
  }

  const currentQuantity = Math.max(1, Math.round(actualAvg * days))
  return { productId, currentQuantity, lastUpdated: new Date() }
}
