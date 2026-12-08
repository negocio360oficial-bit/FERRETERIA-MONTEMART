import { describe, expect, it } from 'vitest'
import { fitSize } from './images'

describe('fitSize', () => {
  it('reduce el lado mayor a 800 conservando la proporción', () => {
    expect(fitSize(4000, 3000)).toEqual({ w: 800, h: 600 })
    expect(fitSize(1080, 1920)).toEqual({ w: 450, h: 800 })
  })
  it('no agranda imágenes pequeñas', () => {
    expect(fitSize(300, 200)).toEqual({ w: 300, h: 200 })
  })
  it('tolera tamaños inválidos', () => {
    expect(fitSize(0, 100)).toEqual({ w: 0, h: 0 })
  })
})
