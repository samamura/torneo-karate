import Dexie, { type EntityTable, type Transaction } from 'dexie'
import { anotar, type TablaSync } from './nube/salida'
import type { Categoria, Competidor, Evento, Pantalla, Torneo } from './types'

/**
 * Base local en el navegador (IndexedDB). Todo se guarda en la notebook, así
 * la app funciona sin internet. Si el torneo usa la nube, cada cambio queda
 * anotado para subirlo (ver `nube/`).
 */
export const db = new Dexie('torneo-karate') as Dexie & {
  torneos: EntityTable<Torneo, 'id'>
  categorias: EntityTable<Categoria, 'id'>
  competidores: EntityTable<Competidor, 'id'>
  pantallas: EntityTable<Pantalla, 'tatami'>
  eventos: EntityTable<Evento, 'id'>
  /** Última versión de cada fila que esta notebook sabe que está en la nube (para fusionar). */
  bases: EntityTable<{ tabla: string; id: string; datos: unknown }, 'id'>
}

db.version(1).stores({
  torneos: 'id, creado',
  categorias: 'id, torneoId, tatami, [torneoId+orden]',
  competidores: 'id, torneoId, *categoriaIds',
  pantallas: 'tatami',
  eventos: '++id, torneoId, t',
})
db.version(2).stores({ bases: '[tabla+id]' })

/* ───────── Seguimiento de cambios para la nube ───────── */

/** Las escrituras que vienen de la nube marcan su transacción para no volver a subirse. */
export function esRemota(trans: Transaction): boolean {
  return !!(trans as Transaction & { remota?: boolean }).remota
}

export function marcarRemota() {
  const t = Dexie.currentTransaction as (Transaction & { remota?: boolean }) | null
  if (t) t.remota = true
}

function seguir<T extends { id: string }>(tabla: TablaSync, torneoDe: (o: T) => string) {
  const t = db.table<T, string>(tabla)
  t.hook('creating', function (_k, obj, trans) {
    if (esRemota(trans)) return
    ;(obj as T & { actualizado?: number }).actualizado ??= Date.now()
    anotar({ tabla, id: obj.id, torneoId: torneoDe(obj) })
  })
  t.hook('updating', function (_mods, _k, obj, trans) {
    if (esRemota(trans)) return
    anotar({ tabla, id: obj.id, torneoId: torneoDe(obj) })
    return { actualizado: Date.now() }
  })
  t.hook('deleting', function (_k, obj, trans) {
    if (esRemota(trans)) return
    anotar({ tabla, id: obj.id, torneoId: torneoDe(obj), borrar: true, version: (obj as T & { version?: number }).version })
  })
}

seguir<Torneo>('torneos', (o) => o.id)
seguir<Categoria>('categorias', (o) => o.torneoId)
seguir<Competidor>('competidores', (o) => o.torneoId)

export const uid = () => crypto.randomUUID()

export function registrar(e: Omit<Evento, 'id' | 't'>) {
  return db.eventos.add({ ...e, t: Date.now() })
}

export async function guardarCategoria(c: Categoria) {
  await db.categorias.put({ ...c, actualizado: Date.now() })
}
