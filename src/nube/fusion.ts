/**
 * Fusión de tres vías para cuando dos notebooks editaron la misma fila.
 *
 * `base` es la última versión que esta notebook sabe que estaba en la nube, `local`
 * lo que tiene ahora y `remoto` lo que hay en la nube. Campo por campo:
 * - si solo cambió un lado, gana ese lado (no se pierde nada);
 * - si cambiaron los dos, en la llave de kumite se fusiona combate por combate;
 *   en el resto gana lo local y se anota el choque para poder revisarlo.
 */
import { recalcular } from '../logic/kumite'
import type { Combate, Llave } from '../types'

type Obj = Record<string, unknown>

const IGNORAR = new Set(['actualizado', 'version'])

export function iguales(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (a === undefined || b === undefined || a === null || b === null) return false
  return JSON.stringify(a) === JSON.stringify(b)
}

export interface Fusion<T> {
  valor: T
  /** Campos que cambiaron en las dos notebooks de forma distinta. */
  choques: string[]
}

export function fusionar<T extends Obj>(base: T | undefined, local: T, remoto: T): Fusion<T> {
  const b: Obj = base ?? remoto // sin base conocida: se toma lo local como cambio
  const out: Obj = {}
  const choques: string[] = []
  for (const k of new Set([...Object.keys(local), ...Object.keys(remoto)])) {
    const lv = local[k]
    const rv = remoto[k]
    if (IGNORAR.has(k)) {
      out[k] = lv
      continue
    }
    if (iguales(lv, rv)) out[k] = lv
    else if (iguales(lv, b[k])) out[k] = rv // solo cambió la nube
    else if (iguales(rv, b[k])) out[k] = lv // solo cambió acá
    else if (k === 'llave' && lv && rv) {
      const f = fusionarLlave(b[k] as Llave | undefined, lv as Llave, rv as Llave)
      out[k] = f.valor
      choques.push(...f.choques.map((c) => `llave.${c}`))
    } else {
      out[k] = lv
      choques.push(k)
    }
  }
  for (const k of Object.keys(out)) if (out[k] === undefined) delete out[k]
  return { valor: out as T, choques }
}

/** Gana el combate más avanzado: terminado antes que en curso, y si no, el que tiene más acciones. */
function masAvanzado(a: Combate, b: Combate): Combate {
  const rango = (c: Combate) => (c.estado === 'terminado' ? 2 : c.estado === 'en_curso' ? 1 : 0)
  if (rango(a) !== rango(b)) return rango(a) > rango(b) ? a : b
  return b.acciones.length > a.acciones.length ? b : a
}

export function fusionarLlave(base: Llave | undefined, local: Llave, remoto: Llave): Fusion<Llave> {
  if (local.rondas !== remoto.rondas) return { valor: local, choques: ['rondas'] } // llaves distintas (se volvió a sortear)
  const porId = (ll?: Llave) => new Map((ll?.combates ?? []).map((c) => [c.id, c]))
  const b = porId(base ?? remoto)
  const r = porId(remoto)
  const choques: string[] = []
  // Quiénes pelean en las rondas siguientes se deduce de los ganadores (lo recalcula
  // `recalcular`), así que no cuenta como cambio de nadie.
  const jugado = (c?: Combate) => (c && c.ronda > 0 ? { ...c, shiro: undefined, aka: undefined } : c)
  const igualJugado = (x?: Combate, y?: Combate) => iguales(jugado(x), jugado(y))
  const combates = local.combates.map((lc) => {
    const rc = r.get(lc.id)
    const bc = b.get(lc.id)
    if (!rc || igualJugado(lc, rc)) return lc
    if (igualJugado(lc, bc)) return rc
    if (igualJugado(rc, bc)) return lc
    choques.push(lc.id)
    return masAvanzado(lc, rc)
  })
  return { valor: recalcular({ ...local, combates }), choques }
}
