/**
 * Qué mesas están abiertas en este momento, en qué notebooks y con qué categoría.
 * Sirve para avisar si el mismo tatami (o la misma categoría) está abierto en dos
 * lugares a la vez: si dos notebooks cargan los mismos combates, los resultados se
 * pueden mezclar.
 *
 * Usa la «presencia» del tiempo real de Supabase: cada ventana anuncia lo que tiene
 * abierto y desaparece sola cuando se cierra o pierde la conexión. Sin internet no
 * hay avisos (cada notebook sigue funcionando igual).
 */
import { useSyncExternalStore } from 'react'
import type { RealtimeChannel } from '@supabase/supabase-js'
import { supabase } from './cliente'
import type { Presente } from './avisos'

export { avisosMesa, abiertasPorTatami, type Aviso, type Presente } from './avisos'

const CLAVE_NOTEBOOK = 'torneo-karate:notebook'
export const miNotebook: string = (() => {
  let id = localStorage.getItem(CLAVE_NOTEBOOK)
  if (!id) {
    id = crypto.randomUUID()
    localStorage.setItem(CLAVE_NOTEBOOK, id)
  }
  return id
})()
export const miVentana = crypto.randomUUID()

/* ───────── Canal por torneo ───────── */

interface Sala {
  canal: RealtimeChannel
  usuarios: number
  presentes: Presente[]
  mio?: Presente
  unido: boolean
}

const salas = new Map<string, Sala>()
const desdeMesa = new Map<string, number>() // desde cuándo esta ventana tiene abierta cada mesa
const oyentes = new Set<() => void>()
const avisar = () => oyentes.forEach((f) => f())
const VACIO: Presente[] = []

function abrirSala(torneoId: string): Sala | undefined {
  if (!supabase) return undefined
  let s = salas.get(torneoId)
  if (s) {
    s.usuarios++
    return s
  }
  const canal = supabase.channel(`presencia:${torneoId}`, { config: { presence: { key: miVentana } } })
  const sala: Sala = { canal, usuarios: 1, presentes: VACIO, unido: false }
  const leer = () => {
    const estado = canal.presenceState<Presente>()
    sala.presentes = Object.values(estado).flatMap((metas) => metas.slice(0, 1).map(({ presence_ref: _r, ...p }) => p as Presente))
    avisar()
  }
  canal
    .on('presence', { event: 'sync' }, leer)
    .subscribe((estado) => {
      sala.unido = estado === 'SUBSCRIBED'
      // Al reconectarse hay que volver a anunciarse.
      if (sala.unido && sala.mio) void canal.track(sala.mio)
      if (!sala.unido) {
        sala.presentes = VACIO
        avisar()
      }
    })
  salas.set(torneoId, sala)
  return sala
}

function cerrarSala(torneoId: string) {
  const s = salas.get(torneoId)
  if (!s) return
  if (--s.usuarios > 0) return
  salas.delete(torneoId)
  void supabase?.removeChannel(s.canal)
  avisar()
}

/** Escuchar quién está (el panel). Devuelve la función para dejar de escuchar. */
export function escuchar(torneoId: string): () => void {
  if (!abrirSala(torneoId)) return () => {}
  return () => cerrarSala(torneoId)
}

/** Anunciar que esta ventana tiene abierta una mesa (y qué categoría). */
export function anunciar(torneoId: string, tatami: number, categoriaId?: string, emergencia?: number): () => void {
  const s = abrirSala(torneoId)
  if (!s) return () => {}
  const desde = desdeMesa.get(`${torneoId}:${tatami}`) ?? Date.now()
  desdeMesa.set(`${torneoId}:${tatami}`, desde)
  s.mio = { ventana: miVentana, notebook: miNotebook, tatami, categoriaId, desde, emergencia }
  if (s.unido) void s.canal.track(s.mio)
  return () => {
    if (s.mio?.tatami === tatami && s.mio.categoriaId === categoriaId) {
      s.mio = undefined
      if (s.unido) void s.canal.untrack()
    }
    cerrarSala(torneoId)
  }
}

export function presentes(torneoId: string): Presente[] {
  return salas.get(torneoId)?.presentes ?? VACIO
}

const suscribir = (f: () => void) => {
  oyentes.add(f)
  return () => oyentes.delete(f)
}

/** Ventanas con algo abierto en el torneo (incluye esta). Vacío sin nube o sin conexión. */
export function usePresentes(torneoId?: string): Presente[] {
  return useSyncExternalStore(suscribir, () => (torneoId ? presentes(torneoId) : VACIO))
}
