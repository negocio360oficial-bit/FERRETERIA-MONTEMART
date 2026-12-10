import { describe, expect, it } from 'vitest'
import { newUuid } from './uuid'

const V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/

describe('newUuid', () => {
  it('genera UUID v4 distintos aunque el navegador no tenga crypto.randomUUID', () => {
    const original = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(globalThis.crypto), 'randomUUID')
    Object.defineProperty(globalThis.crypto, 'randomUUID', { value: undefined, configurable: true })
    try {
      const ids = new Set(Array.from({ length: 500 }, newUuid))
      expect(ids.size).toBe(500)
      for (const id of ids) expect(id).toMatch(V4)
    } finally {
      delete (globalThis.crypto as { randomUUID?: unknown }).randomUUID
    }
    expect(original).toBeDefined()
    expect(newUuid()).toMatch(V4)
  })
})
