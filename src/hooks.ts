import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect, useState } from 'react'
import { db } from './db'
import type { Competidor } from './types'

export function useTorneo(id?: string) {
  return useLiveQuery(() => (id ? db.torneos.get(id) : undefined), [id])
}

export function useCategorias(torneoId?: string) {
  return useLiveQuery(
    () => (torneoId ? db.categorias.where('torneoId').equals(torneoId).sortBy('orden') : []),
    [torneoId],
  )
}

export function useCompetidores(torneoId?: string) {
  return useLiveQuery(() => (torneoId ? db.competidores.where('torneoId').equals(torneoId).toArray() : []), [torneoId])
}

export function useMapaCompetidores(torneoId?: string): Map<string, Competidor> {
  const comps = useCompetidores(torneoId)
  return new Map((comps ?? []).map((c) => [c.id, c]))
}

export function useEnLinea() {
  const [enLinea, setEnLinea] = useState(navigator.onLine)
  useEffect(() => {
    const on = () => setEnLinea(true)
    const off = () => setEnLinea(false)
    window.addEventListener('online', on)
    window.addEventListener('offline', off)
    return () => {
      window.removeEventListener('online', on)
      window.removeEventListener('offline', off)
    }
  }, [])
  return enLinea
}

/** Sonidos como en Kumite.html. */
export function beep(freq: number, dur: number, type: OscillatorType = 'square', vol = 0.3) {
  try {
    const ctx = new AudioContext()
    const o = ctx.createOscillator()
    const g = ctx.createGain()
    o.connect(g)
    g.connect(ctx.destination)
    o.type = type
    o.frequency.value = freq
    g.gain.setValueAtTime(vol, ctx.currentTime)
    g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + dur)
    o.start()
    o.stop(ctx.currentTime + dur)
  } catch {
    /* sin audio */
  }
}
export const sonidoSuma = () => beep(1100, 0.07, 'sine', 0.22)
export const sonidoResta = () => beep(280, 0.13, 'sawtooth', 0.2)
export const sonidoFin = () => [0, 150, 300, 450].forEach((t) => setTimeout(() => beep(880, 0.2, 'square', 0.4), t))

export const fmtReloj = (s: number) => `${Math.floor(s / 60)}:${String(Math.max(0, s) % 60).padStart(2, '0')}`
