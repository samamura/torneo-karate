/**
 * Reglas de kata, portadas de las herramientas actuales ("3 Jueces Kata OK.html"
 * y "5 Jueces Kata OK.html"):
 *
 * 3 jueces: se descarta la nota más alta y se suman las otras dos.
 *           Solo se desempata si el grupo empatado arranca en el podio (puestos 1 a 3).
 * 5 jueces: se descartan la más alta y la más baja y se suman las otras tres.
 *           Se desempatan todos los puestos.
 *
 * Criterio de orden: puntaje final, luego final + nota válida más baja,
 * luego final + válida más baja + válida más alta.
 * Si sigue el empate: ronda extra con los empatados. Tras la ronda, si quedan
 * 2 empatados va a hantei; si quedan 3 o más, otra ronda extra.
 */
import type { Calculo, Jueces, KataEstado, ResultadoKata, SegmentoEmpate } from '../types'

const r3 = (n: number) => parseFloat(n.toFixed(3))
const r6 = (n: number) => parseFloat(n.toFixed(6))

export const NOTA_MIN = 0
export const NOTA_MAX = 10

export function validarNotas(notas: (number | undefined)[], jueces: Jueces): string | null {
  for (let i = 0; i < jueces; i++) {
    const v = notas[i]
    if (v === undefined || Number.isNaN(v)) return `Falta el puntaje del juez ${i + 1}.`
    if (v < NOTA_MIN || v > NOTA_MAX) return `Juez ${i + 1}: valor entre ${NOTA_MIN} y ${NOTA_MAX}.`
  }
  return null
}

export function calcular(notas: number[], jueces: Jueces): Calculo {
  const ordenadas = notas.map((v, i) => ({ v, i })).sort((a, b) => a.v - b.v)
  const maxIdx = ordenadas[ordenadas.length - 1].i
  const descartadas = jueces === 5 ? [ordenadas[0].i, maxIdx] : [maxIdx]
  const validas = notas.filter((_, i) => !descartadas.includes(i))
  return {
    final: r3(validas.reduce((a, b) => a + b, 0)),
    minValida: r3(Math.min(...validas)),
    maxValida: r3(Math.max(...validas)),
    descartadas,
  }
}

/** Negativo si a va antes que b (orden descendente por puntaje). */
export function compararCalc(a: Calculo, b: Calculo): number {
  const d0 = r6(b.final - a.final)
  if (d0 !== 0) return d0
  const d1 = r6(b.final + b.minValida - (a.final + a.minValida))
  if (d1 !== 0) return d1
  return r6(b.final + b.minValida + b.maxValida - (a.final + a.minValida + a.maxValida))
}

export function compararResultados(a: ResultadoKata, b: ResultadoKata): number {
  const d0 = r6(b.calc.final - a.calc.final)
  if (d0 !== 0) return d0
  const aTiene = a.posDesempate !== undefined
  const bTiene = b.posDesempate !== undefined
  if (aTiene && bTiene) return a.posDesempate! - b.posDesempate!
  if (aTiene) return -1
  if (bTiene) return 1
  return compararCalc(a.calc, b.calc)
}

function empatados(a: ResultadoKata, b: ResultadoKata): boolean {
  if (a.posDesempate !== undefined || b.posDesempate !== undefined) return false
  return compararResultados(a, b) === 0
}

export function ranking(resultados: ResultadoKata[]): ResultadoKata[] {
  return [...resultados].sort(compararResultados)
}

/** Grupos empatados que corresponde desempatar según la cantidad de jueces. */
export function gruposEmpatados(ordenados: ResultadoKata[], jueces: Jueces): { inicio: number; miembros: ResultadoKata[] }[] {
  const grupos: { inicio: number; miembros: ResultadoKata[] }[] = []
  let i = 0
  while (i < ordenados.length) {
    let j = i + 1
    while (j < ordenados.length && empatados(ordenados[i], ordenados[j])) j++
    if (j - i > 1 && (jueces === 5 || i < 3)) grupos.push({ inicio: i, miembros: ordenados.slice(i, j) })
    i = j
  }
  return grupos
}

/** Puesto de cada resultado (los empates sin resolver comparten puesto). */
export function puestos(resultados: ResultadoKata[]): { r: ResultadoKata; puesto: number }[] {
  const ord = ranking(resultados)
  const out: { r: ResultadoKata; puesto: number }[] = []
  ord.forEach((r, i) => {
    const puesto = i > 0 && empatados(ord[i - 1], r) ? out[i - 1].puesto : i + 1
    out.push({ r, puesto })
  })
  return out
}

/* ───────────── Máquina de estados de la competencia ───────────── */

export function iniciarKata(orden: string[]): KataEstado {
  return { fase: 'presenta', orden, actual: 0, resultados: [], segmentos: [] }
}

/** Pasa de la pantalla "Se presenta" a la carga de notas. */
export function presentado(e: KataEstado): KataEstado {
  if (e.fase === 'presenta') return { ...e, fase: 'puntuar' }
  if (e.fase === 'desempate_presenta') return { ...e, fase: 'desempate_puntuar' }
  return e
}

export function confirmarNotas(e: KataEstado, notas: number[], jueces: Jueces): KataEstado {
  if (e.fase !== 'puntuar') throw new Error('No se están cargando notas.')
  const error = validarNotas(notas, jueces)
  if (error) throw new Error(error)
  const competidorId = e.orden[e.actual]
  const resultados = [
    ...e.resultados.filter((r) => r.competidorId !== competidorId),
    { competidorId, notas, calc: calcular(notas, jueces), rondasExtra: [], metodo: 'Directo' as const },
  ]
  const actual = e.actual + 1
  if (actual < e.orden.length) return { ...e, resultados, actual, fase: 'presenta' }
  return finalizarRondaPrincipal({ ...e, resultados, actual }, jueces)
}

function finalizarRondaPrincipal(e: KataEstado, jueces: Jueces): KataEstado {
  const grupos = gruposEmpatados(ranking(e.resultados), jueces)
  const segmentos: SegmentoEmpate[] = grupos.map((g) => ({
    tipo: 'ronda',
    miembros: g.miembros.map((m) => m.competidorId),
    offset: g.inicio,
  }))
  return avanzar({ ...e, segmentos })
}

function avanzar(e: KataEstado): KataEstado {
  const seg = e.segmentos[0]
  if (!seg) return { ...e, fase: 'podio', rondaActual: undefined }
  if (seg.tipo === 'hantei') return { ...e, fase: 'hantei', rondaActual: undefined }
  return { ...e, fase: 'desempate_presenta', rondaActual: { idx: 0, notas: {} } }
}

export function competidorEnDesempate(e: KataEstado): string | undefined {
  const seg = e.segmentos[0]
  if (!seg || !e.rondaActual) return undefined
  return seg.miembros[e.rondaActual.idx]
}

export function confirmarNotasDesempate(e: KataEstado, notas: number[], jueces: Jueces): KataEstado {
  if (e.fase !== 'desempate_puntuar' || !e.rondaActual) throw new Error('No hay ronda de desempate en curso.')
  const error = validarNotas(notas, jueces)
  if (error) throw new Error(error)
  const seg = e.segmentos[0]
  const id = seg.miembros[e.rondaActual.idx]
  const rondaActual = { idx: e.rondaActual.idx + 1, notas: { ...e.rondaActual.notas, [id]: notas } }
  if (rondaActual.idx < seg.miembros.length) return { ...e, rondaActual, fase: 'desempate_presenta' }
  return resolverRonda({ ...e, rondaActual }, jueces)
}

function resolverRonda(e: KataEstado, jueces: Jueces): KataEstado {
  const seg = e.segmentos[0]
  const notas = e.rondaActual!.notas
  const calcs = seg.miembros.map((id) => ({ id, calc: calcular(notas[id], jueces) }))
  calcs.sort((a, b) => compararCalc(a.calc, b.calc))

  const resultados = e.resultados.map((r) =>
    notas[r.competidorId] ? { ...r, rondasExtra: [...r.rondasExtra, notas[r.competidorId]] } : r,
  )
  const asignar = (id: string, pos: number) => {
    const r = resultados.find((x) => x.competidorId === id)!
    r.posDesempate = pos
    r.metodo = 'Ronda extra'
  }

  const nuevos: SegmentoEmpate[] = []
  let i = 0
  while (i < calcs.length) {
    let j = i + 1
    while (j < calcs.length && compararCalc(calcs[i].calc, calcs[j].calc) === 0) j++
    const sub = calcs.slice(i, j).map((c) => c.id)
    if (sub.length === 1) asignar(sub[0], seg.offset + i)
    else nuevos.push({ tipo: sub.length === 2 ? 'hantei' : 'ronda', miembros: sub, offset: seg.offset + i })
    i = j
  }
  return avanzar({ ...e, resultados, segmentos: [...nuevos, ...e.segmentos.slice(1)], rondaActual: undefined })
}

/** Hantei: rojo es el primero del segmento, blanco el segundo. */
export function confirmarHantei(e: KataEstado, votosRojo: number, votosBlanco: number): KataEstado {
  if (e.fase !== 'hantei') throw new Error('No hay hantei en curso.')
  if (votosRojo === votosBlanco) throw new Error('Empate en el hantei: todos los jueces deben votar.')
  const seg = e.segmentos[0]
  const [rojo, blanco] = seg.miembros
  const gana = votosRojo > votosBlanco ? rojo : blanco
  const pierde = gana === rojo ? blanco : rojo
  const total = votosRojo + votosBlanco
  const resultados = e.resultados.map((r) => {
    if (r.competidorId === gana)
      return { ...r, posDesempate: seg.offset, metodo: 'Hantei' as const, hantei: { votos: Math.max(votosRojo, votosBlanco), total } }
    if (r.competidorId === pierde)
      return { ...r, posDesempate: seg.offset + 1, metodo: 'Hantei' as const, hantei: { votos: Math.min(votosRojo, votosBlanco), total } }
    return r
  })
  return avanzar({ ...e, resultados, segmentos: e.segmentos.slice(1) })
}
