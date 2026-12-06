import { describe, expect, it } from 'vitest'
import {
  calcular,
  clasificacionGeneral,
  clasificados,
  confirmarHantei,
  cortesValidos,
  nombreRondaKata,
  siguienteRonda,
  confirmarNotas,
  confirmarNotasDesempate,
  competidorEnDesempate,
  iniciarKata,
  presentado,
  puestos,
  validarNotas,
  autoPunto,
} from './kata'
import type { Jueces, KataEstado } from '../types'

function correr(orden: string[], notas: number[][], jueces: Jueces, inicio?: KataEstado): KataEstado {
  let e = inicio ?? iniciarKata(orden)
  for (const n of notas) {
    e = presentado(e)
    e = confirmarNotas(e, n, jueces)
  }
  return e
}

/** Juega exactamente una ronda de desempate del segmento activo. */
function desempate(e: KataEstado, notasPorId: Record<string, number[]>, jueces: Jueces): KataEstado {
  expect(e.fase).toBe('desempate_presenta')
  const cantidad = e.segmentos[0].miembros.length
  for (let i = 0; i < cantidad; i++) {
    e = presentado(e)
    const id = competidorEnDesempate(e)!
    e = confirmarNotasDesempate(e, notasPorId[id], jueces)
  }
  return e
}

describe('cálculo', () => {
  it('3 jueces descarta solo la más alta', () => {
    const c = calcular([8, 9, 7], 3)
    expect(c.final).toBe(15)
    expect(c.descartadas).toEqual([1])
    expect(c.minValida).toBe(7)
    expect(c.maxValida).toBe(8)
  })
  it('5 jueces descarta la más alta y la más baja', () => {
    const c = calcular([8, 9, 7, 8.5, 6], 5)
    expect(c.final).toBe(23.5)
    expect(c.descartadas.sort()).toEqual([1, 4])
  })
  it('valida notas', () => {
    expect(validarNotas([8, 9], 3)).toMatch(/juez 3/)
    expect(validarNotas([8, 11, 7], 3)).toMatch(/Juez 2/)
    expect(validarNotas([8, 9, 7], 3)).toBeNull()
  })
})

describe('competencia sin empates', () => {
  it('termina en podio', () => {
    const e = correr(['a', 'b', 'c'], [[8, 8, 8], [9, 9, 9], [7, 7, 7]], 3)
    expect(e.fase).toBe('podio')
    expect(puestos(e.resultados).map((p) => p.r.competidorId)).toEqual(['b', 'a', 'c'])
  })
})

describe('desempate por criterios', () => {
  it('la nota válida más baja define antes de la ronda extra (5 jueces)', () => {
    // a: válidas 8, 8, 8 = 24 ; b: válidas 7.5, 8, 8.5 = 24 → gana a por mínima válida
    const e = correr(['a', 'b'], [[8, 8, 8, 9, 7], [7.5, 8, 8.5, 9, 7]], 5)
    expect(e.fase).toBe('podio')
    expect(puestos(e.resultados)[0].r.competidorId).toBe('a')
  })
})

describe('3 jueces: solo se desempata el podio', () => {
  it('un empate en el 4.º puesto queda sin resolver', () => {
    const e = correr(
      ['a', 'b', 'c', 'd', 'e'],
      [[9, 9, 9], [8.5, 8.5, 8.5], [8, 8, 8], [7, 7, 7], [7, 7, 7]],
      3,
    )
    expect(e.fase).toBe('podio')
    const p = puestos(e.resultados)
    expect(p[3].puesto).toBe(4)
    expect(p[4].puesto).toBe(4)
  })
  it('un empate en el 3.º puesto va a ronda extra', () => {
    const e = correr(['a', 'b', 'c', 'd'], [[9, 9, 9], [8.5, 8.5, 8.5], [8, 8, 8], [8, 8, 8]], 3)
    expect(e.fase).toBe('desempate_presenta')
    expect(e.segmentos[0].offset).toBe(2)
  })
})

describe('5 jueces: se desempatan todos los puestos', () => {
  it('un empate en el 4.º puesto va a ronda extra', () => {
    const e = correr(
      ['a', 'b', 'c', 'd', 'e'],
      [[9, 9, 9, 9, 9], [8.5, 8.5, 8.5, 8.5, 8.5], [8, 8, 8, 8, 8], [7, 7, 7, 7, 7], [7, 7, 7, 7, 7]],
      5,
    )
    expect(e.fase).toBe('desempate_presenta')
    expect(e.segmentos[0].offset).toBe(3)
  })
})

describe('ronda extra y hantei', () => {
  const iguales: number[][] = [[8, 8, 8], [8, 8, 8], [8, 8, 8]]

  it('ronda extra resuelve el orden', () => {
    let e = correr(['a', 'b'], iguales.slice(0, 2), 3)
    e = desempate(e, { a: [7, 7, 7], b: [9, 9, 9] }, 3)
    expect(e.fase).toBe('podio')
    const p = puestos(e.resultados)
    expect(p.map((x) => x.r.competidorId)).toEqual(['b', 'a'])
    expect(p[0].r.metodo).toBe('Ronda extra')
  })

  it('2 empatados tras la ronda extra van a hantei', () => {
    let e = correr(['a', 'b'], iguales.slice(0, 2), 3)
    e = desempate(e, { a: [8, 8, 8], b: [8, 8, 8] }, 3)
    expect(e.fase).toBe('hantei')
    e = confirmarHantei(e, 1, 2) // gana blanco = b
    expect(e.fase).toBe('podio')
    expect(puestos(e.resultados)[0].r.competidorId).toBe('b')
    expect(puestos(e.resultados)[0].r.hantei).toEqual({ votos: 2, total: 3 })
  })

  it('3 o más empatados tras la ronda extra hacen otra ronda', () => {
    let e = correr(['a', 'b', 'c'], iguales, 3)
    e = desempate(e, { a: [8, 8, 8], b: [8, 8, 8], c: [8, 8, 8] }, 3)
    expect(e.fase).toBe('desempate_presenta')
    expect(e.segmentos[0].miembros).toHaveLength(3)
    e = desempate(e, { a: [9, 9, 9], b: [7, 7, 7], c: [8, 8, 8] }, 3)
    expect(e.fase).toBe('podio')
    expect(puestos(e.resultados).map((x) => x.r.competidorId)).toEqual(['a', 'c', 'b'])
  })

  it('subgrupo empatado debajo del primero mantiene las posiciones resueltas', () => {
    let e = correr(['a', 'b', 'c'], iguales, 3)
    e = desempate(e, { a: [9, 9, 9], b: [8, 8, 8], c: [8, 8, 8] }, 3)
    expect(e.fase).toBe('hantei')
    expect(e.segmentos[0].offset).toBe(1)
    e = confirmarHantei(e, 3, 0) // gana rojo
    expect(e.fase).toBe('podio')
    const ids = puestos(e.resultados).map((x) => x.r.competidorId)
    expect(ids[0]).toBe('a')
    expect(ids).toHaveLength(3)
  })

  it('el hantei no acepta empate de votos', () => {
    let e = correr(['a', 'b'], iguales.slice(0, 2), 3)
    e = desempate(e, { a: [8, 8, 8], b: [8, 8, 8] }, 3)
    expect(() => confirmarHantei(e, 1, 1)).toThrow()
  })
})

describe('varias rondas', () => {
  const n = (v: number): number[] => [v, v, v, v, v]
  const ids = ['a', 'b', 'c', 'd', 'e', 'f']

  it('los cortes que no achican el grupo se ignoran', () => {
    expect(cortesValidos(6, [8, 4])).toEqual([4])
    expect(cortesValidos(10, [8, 4])).toEqual([8, 4])
    expect(cortesValidos(3, [8])).toEqual([])
  })

  it('pasan los mejores, la ronda siguiente arranca de cero y sale primero el peor clasificado', () => {
    let e = correr(ids, [n(6), n(7), n(8), n(9), n(5), n(4)], 5, iniciarKata(ids, [3]))
    expect(e.fase).toBe('clasificados')
    expect(nombreRondaKata(e)).toBe('Ronda 1')
    expect(clasificados(e).map((r) => r.competidorId)).toEqual(['d', 'c', 'b'])
    e = siguienteRonda(e)
    expect(nombreRondaKata(e)).toBe('Final')
    expect(e.orden).toEqual(['b', 'c', 'd'])
    expect(e.resultados).toEqual([])
    e = correr(e.orden, [n(9), n(7), n(8)], 5, e)
    expect(e.fase).toBe('podio')
    const g = clasificacionGeneral(e)
    expect(g.map((x) => x.r.competidorId)).toEqual(['b', 'd', 'c', 'a', 'e', 'f'])
    expect(g.map((x) => x.puesto)).toEqual([1, 2, 3, 4, 5, 6])
  })

  it('solo se desempata el empate que cruza el corte, aunque sean 5 jueces', () => {
    // c y d empatan en el corte (puestos 2 y 3, pasan 2); e y f empatan abajo y no se desempatan
    let e = correr(ids, [n(9), n(5), n(8), n(8), n(4), n(4)], 5, iniciarKata(ids, [2]))
    expect(e.segmentos.map((s) => s.miembros)).toEqual([['c', 'd']])
    e = desempate(e, { c: n(7), d: n(7) }, 5) // siguen empatados: hantei
    expect(e.fase).toBe('hantei')
    e = confirmarHantei(e, 1, 4)
    expect(e.fase).toBe('clasificados')
    expect(clasificados(e).map((r) => r.competidorId)).toEqual(['a', 'd'])
  })

  it('sin empate en el corte no hay desempate aunque haya empates arriba', () => {
    const e = correr(ids, [n(9), n(9), n(8), n(5), n(4), n(4)], 5, iniciarKata(ids, [3]))
    expect(e.fase).toBe('clasificados')
  })

  it('con una sola ronda funciona como siempre', () => {
    const e = correr(['a', 'b', 'c'], [n(8), n(9), n(7)], 5, iniciarKata(['a', 'b', 'c'], [8]))
    expect(e.fase).toBe('podio')
    expect(nombreRondaKata(e)).toBe('')
  })
})

describe('punto automático en las notas', () => {
  it('pone el punto al escribir dos números', () => {
    expect(autoPunto('7')).toBe('7')
    expect(autoPunto('75')).toBe('7.5')
    expect(autoPunto('82')).toBe('8.2')
    expect(autoPunto('10')).toBe('10')
    expect(autoPunto('100')).toBe('10.0')
    expect(autoPunto('755')).toBe('7.55')
  })
  it('respeta lo que se escribió con punto o coma', () => {
    expect(autoPunto('7.')).toBe('7.')
    expect(autoPunto('7,5')).toBe('7,5')
    expect(autoPunto('')).toBe('')
  })
})
