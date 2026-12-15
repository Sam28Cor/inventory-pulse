import { PrismaClient } from '@prisma/client'

const globalForPrisma = globalThis as unknown as { prisma: PrismaClient }

function createPrismaClient() {
  // In development, bypass the Supabase connection pooler (PgBouncer) and connect
  // directly. The pooler enforces connection_limit=1, which causes timeouts when
  // Next.js router.refresh() fires a second request while the first is still open.
  if (process.env.NODE_ENV !== 'production' && process.env.DIRECT_URL) {
    return new PrismaClient({ datasources: { db: { url: process.env.DIRECT_URL } } })
  }
  return new PrismaClient()
}

export const prisma = globalForPrisma.prisma ?? createPrismaClient()

if (process.env.NODE_ENV !== 'production') globalForPrisma.prisma = prisma
