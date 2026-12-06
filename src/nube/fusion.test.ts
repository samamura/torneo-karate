import { describe, expect, it } from 'vitest'
import { generarLlave, combateActual, actualizarCombate, sumar, terminar } from '../logic/kumite'
import { fusionar, fusionarLlave } from './fusion'

const comps = ['a', 'b', 'c', 'd'].map((id) => ({ id, club: id }))
const fijo = () => 0.3

describe('fusión de tres vías', () => {
  it('cambios en campos distintos: se conservan los dos', () => {
    const base = { id: 'x', tatami: 1, orden: 1, estado: 'pendiente' }
    const local = { ...base, estado: 'en_curso' } // la mesa empezó
    const remoto = { ...base, tatami: 2 } // el organizador la movió de tatami
    const f = fusionar(base, local, remoto)
    expect(f.valor).toEqual({ id: 'x', tatami: 2, orden: 1, estado: 'en_curso' })
    expect(f.choques).toEqual([])
  })

  it('solo cambió la nube: gana la nube', () => {
    const base = { id: 'x', nombre: 'A' }
    expect(fusionar(base, base, { ...base, nombre: 'B' }).valor.nombre).toBe('B')
  })

  it('el mismo campo cambiado distinto en los dos lados: gana lo local y se anota', () => {
    const base = { id: 'x', nombre: 'A' }
    const f = fusionar(base, { ...base, nombre: 'L' }, { ...base, nombre: 'R' })
    expect(f.valor.nombre).toBe('L')
    expect(f.choques).toEqual(['nombre'])
  })

  it('un campo borrado de un lado se respeta', () => {
    const base: { id: string; peso?: number } = { id: 'x', peso: 50 }
    const f = fusionar(base, { id: 'x' }, base)
    expect('peso' in f.valor).toBe(false)
  })

  it('no compara actualizado ni version', () => {
    const base = { id: 'x', actualizado: 1, version: 1 }
    const f = fusionar(base, { ...base, actualizado: 5 }, { ...base, actualizado: 9, version: 4 })
    expect(f.choques).toEqual([])
  })
})

describe('fusión de llaves de kumite', () => {
  it('cada notebook jugó un combate distinto: quedan los dos', () => {
    const base = generarLlave(comps, false, 60, fijo)
    const [c1, c2] = base.combates.filter((c) => c.ronda === 0)
    const local = actualizarCombate(base, terminar(sumar(c1, 'shiro', 1), 'shiro', 'puntos'))
    const remoto = actualizarCombate(base, terminar(sumar(c2, 'aka', 1), 'aka', 'puntos'))
    const f = fusionarLlave(base, local, remoto)
    expect(f.choques).toEqual([])
    const final = f.valor.combates.find((c) => c.ronda === 1)!
    expect(final.shiro).toBe(c1.shiro)
    expect(final.aka).toBe(c2.aka)
  })

  it('el mismo combate en los dos lados: gana el más avanzado', () => {
    const base = generarLlave(comps, false, 60, fijo)
    const c = combateActual(base)!
    const local = actualizarCombate(base, sumar(c, 'shiro', 1)) // en curso
    const remoto = actualizarCombate(base, terminar(sumar(sumar(c, 'aka', 1), 'aka', 1), 'aka', 'puntos'))
    const f = fusionarLlave(base, local, remoto)
    expect(f.valor.combates.find((x) => x.id === c.id)!.estado).toBe('terminado')
    expect(f.choques).toEqual([c.id])
  })

  it('a través de fusionar: organizador mueve de tatami y la mesa juega', () => {
    const llave = generarLlave(comps, false, 60, fijo)
    const base = { id: 'k', tatami: 1, llave }
    const c = combateActual(llave)!
    const local = { ...base, llave: actualizarCombate(llave, sumar(c, 'aka', 1)) }
    const remoto = { ...base, tatami: 2 }
    const f = fusionar(base, local, remoto)
    expect(f.valor.tatami).toBe(2)
    expect(f.valor.llave.combates.find((x) => x.id === c.id)!.puntos.aka).toBe(1)
  })
})
