import { describe, expect, it } from 'vitest'
import { abiertasPorTatami, avisosMesa, textoAviso, type Presente } from './avisos'

const yo = { ventana: 'v1', notebook: 'n1', tatami: 1, categoriaId: 'k1' }
const p = (x: Partial<Presente>): Presente => ({ ventana: 'v2', notebook: 'n2', desde: 0, ...x })

describe('avisos de mesas abiertas en dos lugares', () => {
  it('sin nadie más, no hay avisos (y no se avisa de uno mismo)', () => {
    expect(avisosMesa(yo, [p({ ...yo })])).toEqual([])
  })

  it('el mismo tatami en otra notebook', () => {
    const a = avisosMesa(yo, [p({ tatami: 1, categoriaId: 'k9' })])
    expect(a).toMatchObject([{ tipo: 'mismo_tatami', otraNotebook: true, tatami: 1 }])
  })

  it('el mismo tatami en otra ventana de esta notebook', () => {
    expect(avisosMesa(yo, [p({ notebook: 'n1', tatami: 1 })])).toMatchObject([{ tipo: 'mismo_tatami', otraNotebook: false }])
  })

  it('la misma categoría abierta en otro tatami', () => {
    expect(avisosMesa(yo, [p({ tatami: 3, categoriaId: 'k1' })])).toMatchObject([{ tipo: 'misma_categoria', tatami: 3 }])
  })

  it('otro tatami con otra categoría, o el panel: nada', () => {
    expect(avisosMesa(yo, [p({ tatami: 2, categoriaId: 'k2' }), p({ ventana: 'v3' })])).toEqual([])
  })

  it('el panel cuenta las ventanas por tatami', () => {
    const m = abiertasPorTatami([p({ tatami: 1 }), p({ ventana: 'v3', tatami: 1 }), p({ ventana: 'v4', tatami: 2 }), p({ ventana: 'v5' })])
    expect(m.get(1)).toHaveLength(2)
    expect(m.get(2)).toHaveLength(1)
    expect(m.size).toBe(2)
  })

  it('los textos dicen dónde está abierta', () => {
    const [a] = avisosMesa(yo, [p({ tatami: 1 })])
    expect(textoAviso(a, 1)).toContain('otra notebook')
    const [b] = avisosMesa(yo, [p({ notebook: 'n1', tatami: 4, categoriaId: 'k1' })])
    expect(textoAviso(b, 1, 'Kata infantil')).toContain('«Kata infantil» también está abierta en el tatami 4 (otra ventana de esta notebook)')
  })
})
