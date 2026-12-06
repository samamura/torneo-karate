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
 *
 * Varias rondas (opcional): en cada ronda que no es la final pasan los mejores N.
 * Solo se desempata el grupo que queda partido por el corte. La ronda siguiente
 * arranca de cero (no se arrastran puntajes) y sale primero el peor clasificado.
 * La final usa las reglas de desempate de siempre.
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

function todosLosEmpates(ordenados: ResultadoKata[]): { inicio: number; miembros: ResultadoKata[] }[] {
  const grupos: { inicio: number; miembros: ResultadoKata[] }[] = []
  let i = 0
  while (i < ordenados.length) {
    let j = i + 1
    while (j < ordenados.length && empatados(ordenados[i], ordenados[j])) j++
    if (j - i > 1) grupos.push({ inicio: i, miembros: ordenados.slice(i, j) })
    i = j
  }
  return grupos
}

/** Grupos empatados que corresponde desempatar según la cantidad de jueces. */
export function gruposEmpatados(ordenados: ResultadoKata[], jueces: Jueces): { inicio: number; miembros: ResultadoKata[] }[] {
  return todosLosEmpates(ordenados).filter((g) => jueces === 5 || g.inicio < 3)
}

/** En una ronda con corte, solo el grupo que queda partido por el corte. */
export function empatesEnCorte(ordenados: ResultadoKata[], pasan: number): { inicio: number; miembros: ResultadoKata[] }[] {
  return todosLosEmpates(ordenados).filter((g) => g.inicio < pasan && g.inicio + g.miembros.length > pasan)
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

/** Deja solo los cortes que achican el grupo (si hay 6 competidores, «pasan 8» no tiene sentido). */
export function cortesValidos(cantidad: number, cortes: number[]): number[] {
  const out: number[] = []
  let quedan = cantidad
  for (const c of cortes) {
    if (c >= 2 && c < quedan) {
      out.push(c)
      quedan = c
    }
  }
  return out
}

/**
 * Al escribir una nota sin punto, lo pone solo: «75» → «7.5», «10» → «10», «100» → «10.0».
 * Si la persona escribe el punto (o una coma), se respeta lo que escribió.
 */
export function autoPunto(s: string): string {
  if (!/^\d+$/.test(s) || s.length < 2) return s
  if (s.startsWith('10')) return s.length === 2 ? '10' : `10.${s.slice(2)}`
  return `${s[0]}.${s.slice(1)}`
}

export function iniciarKata(orden: string[], cortes: number[] = []): KataEstado {
  return { fase: 'presenta', orden, actual: 0, resultados: [], segmentos: [], ronda: 0, cortes: cortesValidos(orden.length, cortes), anteriores: [] }
}

export function rondasTotales(e: KataEstado): number {
  return (e.cortes?.length ?? 0) + 1
}

export function esFinal(e: KataEstado): boolean {
  return (e.ronda ?? 0) >= (e.cortes?.length ?? 0)
}

/** «Ronda 1», «Ronda 2», «Final»; vacío si la categoría tiene una sola ronda. */
export function nombreRondaKata(e: KataEstado, ronda = e.ronda ?? 0): string {
  const total = rondasTotales(e)
  if (total === 1) return ''
  return ronda >= total - 1 ? 'Final' : `Ronda ${ronda + 1}`
}

/** Cuántos pasan al terminar la ronda en curso (undefined en la final). */
export function pasanEnRonda(e: KataEstado): number | undefined {
  return esFinal(e) ? undefined : e.cortes![e.ronda ?? 0]
}

/** Clasificados de la ronda en curso, del mejor al peor. */
export function clasificados(e: KataEstado): ResultadoKata[] {
  const pasan = pasanEnRonda(e)
  return pasan === undefined ? [] : ranking(e.resultados).slice(0, pasan)
}

/** Arranca la ronda siguiente con los clasificados; sale primero el peor clasificado. */
export function siguienteRonda(e: KataEstado): KataEstado {
  if (e.fase !== 'clasificados') throw new Error('La ronda todavía no terminó.')
  const pasan = pasanEnRonda(e)!
  const orden = clasificados(e).map((r) => r.competidorId).reverse()
  return {
    ...e,
    fase: 'presenta',
    orden,
    actual: 0,
    resultados: [],
    segmentos: [],
    rondaActual: undefined,
    ronda: (e.ronda ?? 0) + 1,
    anteriores: [...(e.anteriores ?? []), { resultados: e.resultados, pasan }],
  }
}

/**
 * Clasificación general: los de la final por su puesto en la final y, debajo,
 * los eliminados en cada ronda (de la última a la primera) por su puesto en esa ronda.
 */
export function clasificacionGeneral(e: KataEstado): { r: ResultadoKata; puesto: number; ronda: number }[] {
  const out = puestos(e.resultados).map((p) => ({ ...p, ronda: e.ronda ?? 0 }))
  const anteriores = e.anteriores ?? []
  for (let i = anteriores.length - 1; i >= 0; i--) {
    const ya = new Set(out.map((x) => x.r.competidorId))
    for (const p of puestos(anteriores[i].resultados)) if (!ya.has(p.r.competidorId)) out.push({ ...p, ronda: i })
  }
  return out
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
  const pasan = pasanEnRonda(e)
  const ord = ranking(e.resultados)
  const grupos = pasan === undefined ? gruposEmpatados(ord, jueces) : empatesEnCorte(ord, pasan)
  const segmentos: SegmentoEmpate[] = grupos.map((g) => ({
    tipo: 'ronda',
    miembros: g.miembros.map((m) => m.competidorId),
    offset: g.inicio,
  }))
  return avanzar({ ...e, segmentos })
}

function avanzar(e: KataEstado): KataEstado {
  const seg = e.segmentos[0]
  if (!seg) return { ...e, fase: esFinal(e) ? 'podio' : 'clasificados', rondaActual: undefined }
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
