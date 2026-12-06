import Dexie, { type EntityTable } from 'dexie'
import type { Categoria, Competidor, Evento, Pantalla, Torneo } from './types'

/**
 * Base local en el navegador (IndexedDB). Todo se guarda en la notebook, así
 * la app funciona sin internet. La tabla `eventos` registra cada acción y
 * será la base de la sincronización con la nube en la segunda etapa.
 */
export const db = new Dexie('torneo-karate') as Dexie & {
  torneos: EntityTable<Torneo, 'id'>
  categorias: EntityTable<Categoria, 'id'>
  competidores: EntityTable<Competidor, 'id'>
  pantallas: EntityTable<Pantalla, 'tatami'>
  eventos: EntityTable<Evento, 'id'>
}

db.version(1).stores({
  torneos: 'id, creado',
  categorias: 'id, torneoId, tatami, [torneoId+orden]',
  competidores: 'id, torneoId, *categoriaIds',
  pantallas: 'tatami',
  eventos: '++id, torneoId, t',
})

export const uid = () => crypto.randomUUID()

export function registrar(e: Omit<Evento, 'id' | 't'>) {
  return db.eventos.add({ ...e, t: Date.now() })
}

export async function guardarCategoria(c: Categoria) {
  await db.categorias.put({ ...c, actualizado: Date.now() })
}
