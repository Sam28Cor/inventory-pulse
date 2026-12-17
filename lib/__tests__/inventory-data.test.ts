import { describe, it, expect } from 'vitest'
import { requireDbRecord } from '../inventory-data'

describe('requireDbRecord', () => {
  it('returns the record when id exists in the map', () => {
    const map = new Map([['abc', { name: 'Widget' }]])
    expect(requireDbRecord(map, 'abc')).toEqual({ name: 'Widget' })
  })

  it('throws when id is not in the map', () => {
    const map = new Map([['abc', { name: 'Widget' }]])
    expect(() => requireDbRecord(map, 'xyz')).toThrow(
      'Invariant violated: ranked product xyz not found in DB map',
    )
  })

  it('includes the missing id in the error message', () => {
    const map = new Map<string, object>()
    expect(() => requireDbRecord(map, 'prod-999')).toThrow('prod-999')
  })

  it('works with an empty map', () => {
    const map = new Map<string, number>()
    expect(() => requireDbRecord(map, 'any')).toThrow()
  })

  it('works with numeric values', () => {
    const map = new Map([['k', 42]])
    expect(requireDbRecord(map, 'k')).toBe(42)
  })
})
