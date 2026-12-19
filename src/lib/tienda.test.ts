import { beforeEach, describe, expect, it } from 'vitest'
import { direccionValida, guardarTienda, leerTienda, urlServidor } from './tienda'

describe('servidor de la tienda recordado en la computadora', () => {
  beforeEach(() => {
    const m = new Map<string, string>()
    globalThis.localStorage = { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) } as unknown as Storage
  })

  it('solo acepta direcciones http de la red del local', () => {
    expect(direccionValida('http://192.168.1.10:8080')).toBe(true)
    expect(direccionValida('http://10.0.0.5:8080')).toBe(true)
    expect(direccionValida('http://172.20.1.2:8080')).toBe(true)
    expect(direccionValida('http://172.32.0.1:8080')).toBe(false)
    expect(direccionValida('https://192.168.1.10:8080')).toBe(false)
    expect(direccionValida('http://evil.example.com:8080')).toBe(false)
    expect(direccionValida('http://192.168.1.10:8080/x')).toBe(false)
    expect(direccionValida('javascript:alert(1)')).toBe(false)
  })

  it('guarda y lee, descartando direcciones que no son de la red local', () => {
    guardarTienda('emp', { activo: true, nombre: 'Caja', direcciones: ['http://8.8.8.8:80', 'http://192.168.1.10:8080'] })
    const t = leerTienda()
    expect(t?.direcciones).toEqual(['http://192.168.1.10:8080'])
    expect(urlServidor(t)).toBe('http://192.168.1.10:8080/')
  })

  it('sin servidor activo no hay a dónde ir', () => {
    guardarTienda('emp', { activo: false })
    expect(leerTienda()?.activo).toBe(false)
    expect(urlServidor(leerTienda())).toBeNull()
    expect(urlServidor(null)).toBeNull()
  })

  it('un valor dañado no rompe nada', () => {
    localStorage.setItem('montemart-servidor-tienda', '{no es json')
    expect(leerTienda()).toBeNull()
  })
})
