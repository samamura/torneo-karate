/**
 * Cola de cambios pendientes de subir a la nube.
 *
 * Se guarda en localStorage (escritura sincrónica): así se puede anotar desde los
 * hooks de Dexie, dentro de la misma escritura, y no se pierde si se cierra la
 * ventana sin internet. Cada entrada es «esta fila cambió»; al subir se lee la
 * versión actual de la fila, así que varias ediciones seguidas suben una sola vez.
 */
export type TablaSync = 'torneos' | 'categorias' | 'competidores'

export interface Pendiente {
  tabla: TablaSync
  id: string
  torneoId: string
  borrar?: boolean
  version?: number // en bajas: versión de la nube que se quiere borrar
}

const CLAVE = 'torneo-karate:salida'
const ACTIVOS = 'torneo-karate:nube-activos'

let cola: Pendiente[] = leer(CLAVE, [])
let activos = new Set<string>(leer(ACTIVOS, []))
const oyentes = new Set<() => void>()

function leer<T>(k: string, porDefecto: T): T {
  try {
    return JSON.parse(localStorage.getItem(k) ?? '') as T
  } catch {
    return porDefecto
  }
}

function guardar() {
  localStorage.setItem(CLAVE, JSON.stringify(cola))
  oyentes.forEach((f) => f())
}

/** Torneos que sincronizan con la nube en esta notebook. */
export const torneosEnNube = () => [...activos]
export const estaEnNube = (torneoId: string) => activos.has(torneoId)

export function activarEnNube(torneoId: string) {
  activos.add(torneoId)
  localStorage.setItem(ACTIVOS, JSON.stringify([...activos]))
}

export function desactivarEnNube(torneoId: string) {
  activos.delete(torneoId)
  localStorage.setItem(ACTIVOS, JSON.stringify([...activos]))
  cola = cola.filter((p) => p.torneoId !== torneoId)
  guardar()
}

export function anotar(p: Pendiente) {
  if (!activos.has(p.torneoId)) return
  cola = [...cola.filter((x) => !(x.tabla === p.tabla && x.id === p.id)), p]
  guardar()
}

export function pendientes(torneoId?: string): Pendiente[] {
  return torneoId ? cola.filter((p) => p.torneoId === torneoId) : [...cola]
}

export function hayPendiente(tabla: TablaSync, id: string) {
  return cola.some((p) => p.tabla === tabla && p.id === id)
}

/** Saca de la cola lo que ya se subió (si no volvió a cambiar mientras tanto). */
export function quitar(subidos: Pendiente[]) {
  const set = new Set(subidos)
  cola = cola.filter((p) => !set.has(p))
  guardar()
}

export function alCambiarCola(f: () => void): () => void {
  oyentes.add(f)
  return () => oyentes.delete(f)
}

/** Para los tests. */
export function reiniciarCola() {
  cola = []
  activos = new Set()
}
