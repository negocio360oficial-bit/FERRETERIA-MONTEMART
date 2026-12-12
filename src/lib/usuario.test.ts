import { describe, expect, it } from 'vitest'
import { displayLogin, isUsernameAccount, loginToEmail, USERNAME_RE } from './usuario'

describe('usuarios sin correo', () => {
  it('convierte el nombre de usuario en la dirección interna', () => {
    expect(loginToEmail(' Maria ')).toBe('maria@usuarios.montemart.invalid')
    expect(loginToEmail('Dueno@Gmail.com')).toBe('dueno@gmail.com')
  })
  it('muestra el usuario en lugar de la dirección interna', () => {
    expect(displayLogin('maria@usuarios.montemart.invalid')).toBe('maria')
    expect(displayLogin('dueno@gmail.com')).toBe('dueno@gmail.com')
    expect(isUsernameAccount('dueno@gmail.com')).toBe(false)
  })
  it('valida el nombre de usuario', () => {
    expect(USERNAME_RE.test('maria')).toBe(true)
    expect(USERNAME_RE.test('caja.2')).toBe(true)
    expect(USERNAME_RE.test('ma')).toBe(false)
    expect(USERNAME_RE.test('maría')).toBe(false)
    expect(USERNAME_RE.test('con espacio')).toBe(false)
  })
})
