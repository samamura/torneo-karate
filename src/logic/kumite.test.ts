import { describe, expect, it } from 'vitest'
import {
  actualizarCombate,
  combateActual,
  deshacer,
  generarLlave,
  ordenSiembra,
  penalizar,
  podioKumite,
  sembrar,
  sumar,
  terminar,
} from './kumite'
import type { Llave } from '../types'

const fijo = () => 0.42
const comp = (ids: string[], club = (i: number) => `c${i}`) => ids.map((id, i) => ({ id, club: club(i) }))

function jugarTodo(ll: Llave, gana: 'shiro' | 'aka' = 'shiro'): Llave {
  let c = combateActual(ll)
  while (c) {
    ll = actualizarCombate(ll, terminar(sumar(c, gana, 1), gana, 'puntos'))
    c = combateActual(ll)
  }
  return ll
}

describe('siembra', () => {
  it('orden estándar', () => {
    expect(ordenSiembra(4)).toEqual([1, 4, 2, 3])
    expect(ordenSiembra(8)).toEqual([1, 8, 4, 5, 2, 7, 3, 6])
  })
  it('separa competidores del mismo dojo en mitades distintas', () => {
    const c = [
      { id: 'a1', club: 'A' }, { id: 'a2', club: 'A' },
      { id: 'b1', club: 'B' }, { id: 'b2', club: 'B' },
    ]
    const ll = generarLlave(c, true, 60, fijo)
    for (const m of ll.combates.filter((x) => x.ronda === 0)) {
      expect(m.shiro?.[0]).not.toBe(m.aka?.[0])
    }
    expect(sembrar(c, true, fijo)).toHaveLength(4)
  })
})

describe('llave', () => {
  it('con 3 competidores hay un bye que avanza solo', () => {
    const ll = generarLlave(comp(['a', 'b', 'c']), false, 60, fijo)
    expect(ll.rondas).toBe(2)
    const byes = ll.combates.filter((c) => c.metodo === 'bye')
    expect(byes).toHaveLength(1)
    const final = ll.combates.find((c) => c.ronda === 1)!
    expect([final.shiro, final.aka].filter(Boolean)).toHaveLength(1)
  })

  it('jugar toda la llave da un podio con dos terceros', () => {
    const ll = jugarTodo(generarLlave(comp(['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h']), false, 60, fijo))
    const p = podioKumite(ll)
    expect(p.map((x) => x.puesto)).toEqual([1, 2, 3, 3])
    expect(new Set(p.map((x) => x.competidorId)).size).toBe(4)
  })

  it('con 2 competidores hay solo final', () => {
    const ll = jugarTodo(generarLlave(comp(['a', 'b']), false, 60, fijo))
    expect(podioKumite(ll).map((x) => x.puesto)).toEqual([1, 2])
  })

  it('un 3.º por bye en semifinal no suma bronce', () => {
    const ll = jugarTodo(generarLlave(comp(['a', 'b', 'c']), false, 60, fijo))
    expect(podioKumite(ll).map((x) => x.puesto)).toEqual([1, 2, 3])
  })
})

describe('acciones', () => {
  it('sumar, penalizar y deshacer', () => {
    const ll = generarLlave(comp(['a', 'b']), false, 60, fijo)
    let c = combateActual(ll)!
    c = sumar(c, 'aka', 1)
    c = sumar(c, 'aka', 1)
    c = penalizar(c, 'shiro', 'jogai', 0)
    expect(c.puntos.aka).toBe(2)
    expect(c.penal.shiro.jogai[0]).toBe(true)
    c = deshacer(c)
    expect(c.penal.shiro.jogai[0]).toBe(false)
    c = deshacer(c)
    expect(c.puntos.aka).toBe(1)
    expect(sumar(c, 'shiro', -1).puntos.shiro).toBe(0)
  })
})
