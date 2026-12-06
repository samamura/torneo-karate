/**
 * Versiones anteriores guardadas en la nube (tabla `historial`, la llena la base sola).
 * Sirven para recuperar una categoría que quedó mal o algo que se borró sin querer.
 */
import type { Categoria, Competidor } from '../types'
import { supabase } from './cliente'

export interface VersionGuardada<T> {
  id: number
  tabla: 'torneos' | 'categorias' | 'competidores'
  filaId: string
  version: number
  cuando: number
  borrado: boolean
  datos: T
}

interface FilaHistorial {
  id: number
  tabla: VersionGuardada<unknown>['tabla']
  fila_id: string
  version: number
  cuando: string
  borrado: boolean
  datos: unknown
}

const COLUMNAS = 'id, tabla, fila_id, version, cuando, borrado, datos'

function convertir<T>(f: FilaHistorial): VersionGuardada<T> {
  return { id: f.id, tabla: f.tabla, filaId: f.fila_id, version: f.version, cuando: Date.parse(f.cuando), borrado: f.borrado, datos: f.datos as T }
}

/** Versiones anteriores de una fila, de la más nueva a la más vieja. */
export async function versionesDe<T>(tabla: VersionGuardada<T>['tabla'], filaId: string, limite = 40): Promise<VersionGuardada<T>[]> {
  if (!supabase) return []
  const { data, error } = await supabase.from('historial').select(COLUMNAS).eq('tabla', tabla).eq('fila_id', filaId).order('cuando', { ascending: false }).limit(limite)
  if (error) throw new Error(error.message)
  return (data as FilaHistorial[]).map((f) => convertir<T>(f))
}

/** Categorías y competidores borrados del torneo (el más reciente primero, uno por fila). */
export async function borradosDe(torneoId: string, limite = 50): Promise<VersionGuardada<Categoria | Competidor>[]> {
  if (!supabase) return []
  const { data, error } = await supabase.from('historial').select(COLUMNAS).eq('torneo_id', torneoId).eq('borrado', true).order('cuando', { ascending: false }).limit(limite)
  if (error) throw new Error(error.message)
  const vistos = new Set<string>()
  return (data as FilaHistorial[])
    .filter((f) => !vistos.has(f.fila_id) && vistos.add(f.fila_id))
    .map((f) => convertir<Categoria | Competidor>(f))
}
