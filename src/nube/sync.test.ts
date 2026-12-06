import { describe, expect, it } from 'vitest'
import { debeAplicar } from './sync'

describe('fusión con la nube', () => {
  it('se guarda lo de la nube si es más nuevo o no existe acá', () => {
    expect(debeAplicar(undefined, 100, false)).toBe(true)
    expect(debeAplicar(50, 100, false)).toBe(true)
  })
  it('no se pisa lo local más nuevo o igual (el eco de lo que uno mismo subió)', () => {
    expect(debeAplicar(100, 100, false)).toBe(false)
    expect(debeAplicar(200, 100, false)).toBe(false)
  })
  it('lo que todavía no se subió nunca se pisa', () => {
    expect(debeAplicar(50, 100, true)).toBe(false)
  })
})
