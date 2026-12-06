import type { Categoria, Competidor, Torneo } from '../types'
import { puestos } from './kata'
import { podioKumite } from './kumite'

export function podioCategoria(c: Categoria): { puesto: number; competidorId: string }[] {
  if (c.modalidad === 'Kumite') return c.llave ? podioKumite(c.llave) : []
  if (!c.kata || c.kata.fase !== 'podio') return []
  return puestos(c.kata.resultados)
    .filter((p) => p.puesto <= 3)
    .map((p) => ({ puesto: p.puesto, competidorId: p.r.competidorId }))
}

export interface FilaMedallero {
  club: string
  oro: number
  plata: number
  bronce: number
}

export function medallero(categorias: Categoria[], competidores: Competidor[]): FilaMedallero[] {
  const porId = new Map(competidores.map((c) => [c.id, c]))
  const m = new Map<string, FilaMedallero>()
  for (const cat of categorias) {
    for (const p of podioCategoria(cat)) {
      const club = porId.get(p.competidorId)?.club || 'Sin club'
      const f = m.get(club) ?? { club, oro: 0, plata: 0, bronce: 0 }
      if (p.puesto === 1) f.oro++
      else if (p.puesto === 2) f.plata++
      else f.bronce++
      m.set(club, f)
    }
  }
  return [...m.values()].sort((a, b) => b.oro - a.oro || b.plata - a.plata || b.bronce - a.bronce || a.club.localeCompare(b.club))
}

/** Minutos estimados para jugar una categoría. */
export function minutosEstimados(c: Categoria, torneo: Torneo, cantidad: number): number {
  if (c.modalidad === 'Kata') return Math.ceil(cantidad * 2.5)
  const dur = c.duracion ?? torneo.kumiteDuracion
  return Math.ceil(Math.max(cantidad - 1, 0) * (dur / 60 + 1.5))
}

export function avance(c: Categoria): { hechos: number; total: number } {
  if (c.modalidad === 'Kumite') {
    const reales = c.llave?.combates.filter((x) => x.metodo !== 'bye' && (x.shiro || x.aka)) ?? []
    const total = c.llave ? c.llave.combates.filter((x) => x.metodo !== 'bye').length : 0
    return { hechos: reales.filter((x) => x.estado === 'terminado').length, total }
  }
  const total = c.kata?.orden.length ?? 0
  return { hechos: c.kata?.resultados.length ?? 0, total }
}
