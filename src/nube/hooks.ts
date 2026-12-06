import { useSyncExternalStore } from 'react'
import { alCambiarCola, estaEnNube } from './salida'
import { alCambiarEstado, estadoNube, type EstadoNube } from './sync'

const suscribir = (f: () => void) => {
  const a = alCambiarEstado(f)
  const b = alCambiarCola(f)
  return () => {
    a()
    b()
  }
}

/** Estado de sincronización de un torneo, o undefined si no usa la nube en esta notebook. */
export function useEstadoNube(torneoId?: string): EstadoNube | undefined {
  return useSyncExternalStore(suscribir, () => (torneoId && estaEnNube(torneoId) ? (estadoNube(torneoId) ?? CONECTANDO) : undefined))
}

const CONECTANDO: EstadoNube = { fase: 'conectando', pendientes: 0 }
