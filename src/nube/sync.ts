/**
 * Sincronización con la nube (Supabase), sin dejar de funcionar sin internet.
 *
 * - Todo se escribe primero en la notebook (IndexedDB). Cada cambio queda en la cola
 *   (`salida.ts`) y se sube en cuanto hay conexión.
 * - Al conectarse se baja todo el torneo y después llegan los cambios en vivo.
 * - Gana la versión más reciente de cada fila (`actualizado`). Como cada categoría
 *   tiene un solo tatami dueño, en la práctica dos mesas no editan lo mismo.
 * - Lo que todavía no se subió nunca se pisa con lo que viene de la nube.
 */
import { liveQuery, type Subscription } from 'dexie'
import type { RealtimeChannel } from '@supabase/supabase-js'
import { db, marcarRemota } from '../db'
import { marcarDesbloqueado } from '../logic/clave'
import type { Categoria, Competidor, Pantalla, Torneo } from '../types'
import { asegurarSesion, supabase } from './cliente'
import {
  activarEnNube,
  alCambiarCola,
  anotar,
  desactivarEnNube,
  estaEnNube,
  hayPendiente,
  pendientes,
  quitar,
  torneosEnNube,
  type Pendiente,
  type TablaSync,
} from './salida'

/* ───────── Estado visible en la app ───────── */

export type FaseNube = 'conectando' | 'sincronizado' | 'subiendo' | 'sin_conexion' | 'error'
export interface EstadoNube {
  fase: FaseNube
  pendientes: number
  error?: string
  ultima?: number // última sincronización completa
}

const estados = new Map<string, EstadoNube>()
const oyentes = new Set<() => void>()

export function estadoNube(torneoId: string): EstadoNube | undefined {
  return estados.get(torneoId)
}

export function alCambiarEstado(f: () => void): () => void {
  oyentes.add(f)
  return () => oyentes.delete(f)
}

function setEstado(torneoId: string, cambios: Partial<EstadoNube>) {
  const prev = estados.get(torneoId) ?? { fase: 'conectando', pendientes: 0 }
  estados.set(torneoId, { ...prev, ...cambios, pendientes: pendientes(torneoId).length })
  oyentes.forEach((f) => f())
}

const esErrorDeRed = (e: unknown) =>
  !navigator.onLine || (e instanceof Error && /fetch|network|Failed to|Load failed/i.test(e.message))

function fallo(torneoId: string, e: unknown) {
  if (esErrorDeRed(e)) setEstado(torneoId, { fase: 'sin_conexion', error: undefined })
  else setEstado(torneoId, { fase: 'error', error: e instanceof Error ? e.message : String(e) })
}

/* ───────── Reglas de fusión ───────── */

interface FilaNube {
  id: string
  actualizado: number
  datos: Torneo | Categoria | Competidor
}

/** ¿Hay que guardar en la notebook la versión que vino de la nube? */
export function debeAplicar(localActualizado: number | undefined, remotoActualizado: number, pendienteLocal: boolean): boolean {
  if (pendienteLocal) return false // lo local todavía no se subió: manda lo local
  return localActualizado === undefined || localActualizado < remotoActualizado
}

const tablaLocal = (t: TablaSync) => db.table(t)

async function aplicarFilas(tabla: TablaSync, filas: FilaNube[]) {
  if (filas.length === 0) return
  await db.transaction('rw', tablaLocal(tabla), async () => {
    marcarRemota()
    for (const f of filas) {
      const local = (await tablaLocal(tabla).get(f.id)) as { actualizado?: number } | undefined
      if (debeAplicar(local?.actualizado, f.actualizado, hayPendiente(tabla, f.id))) {
        await tablaLocal(tabla).put({ ...f.datos, actualizado: f.actualizado })
      }
    }
  })
}

async function borrarLocal(tabla: TablaSync, ids: string[]) {
  const sinPendiente = ids.filter((id) => !hayPendiente(tabla, id))
  if (sinPendiente.length === 0) return
  await db.transaction('rw', tablaLocal(tabla), async () => {
    marcarRemota()
    await tablaLocal(tabla).bulkDelete(sinPendiente)
  })
}

/* ───────── Bajar ───────── */

async function leerTodo(tabla: 'categorias' | 'competidores', torneoId: string): Promise<FilaNube[]> {
  const out: FilaNube[] = []
  for (let desde = 0; ; desde += 1000) {
    const { data, error } = await supabase!.from(tabla).select('id, actualizado, datos').eq('torneo_id', torneoId).range(desde, desde + 999)
    if (error) throw new Error(error.message)
    out.push(...(data as FilaNube[]))
    if (data.length < 1000) return out
  }
}

/** Baja el torneo completo y lo fusiona con lo local (también borra lo que se borró en otra notebook). */
export async function bajar(torneoId: string) {
  const { data: t, error } = await supabase!.from('torneos').select('id, actualizado, datos').eq('id', torneoId).maybeSingle()
  if (error) throw new Error(error.message)
  if (!t) throw new Error('El torneo no está en la nube o esta notebook no tiene acceso.')
  await aplicarFilas('torneos', [t as FilaNube])
  for (const tabla of ['categorias', 'competidores'] as const) {
    const remotas = await leerTodo(tabla, torneoId)
    await aplicarFilas(tabla, remotas)
    const ids = new Set(remotas.map((r) => r.id))
    const locales = (await tablaLocal(tabla).where('torneoId').equals(torneoId).primaryKeys()) as string[]
    await borrarLocal(tabla, locales.filter((id) => !ids.has(id)))
  }
}

/* ───────── Subir ───────── */

function aFila(tabla: TablaSync, o: Torneo | Categoria | Competidor) {
  const actualizado = o.actualizado ?? Date.now()
  if (tabla === 'torneos') {
    const t = o as Torneo
    return { id: t.id, codigo: t.codigoNube, actualizado, datos: t }
  }
  return { id: o.id, torneo_id: (o as Categoria).torneoId, actualizado, datos: o }
}

const subiendo = new Set<string>()

/** Sube todo lo pendiente de un torneo. */
export async function subir(torneoId: string) {
  if (!supabase || subiendo.has(torneoId)) return
  const cola = pendientes(torneoId)
  if (cola.length === 0) return setEstado(torneoId, { fase: 'sincronizado', error: undefined })
  subiendo.add(torneoId)
  setEstado(torneoId, { fase: 'subiendo' })
  try {
    const hechos: Pendiente[] = []
    // Primero el torneo (las demás filas dependen de él), después altas y cambios, al final las bajas.
    for (const tabla of ['torneos', 'competidores', 'categorias'] as const) {
      const grupo = cola.filter((p) => p.tabla === tabla && !p.borrar)
      if (grupo.length === 0) continue
      const filas = []
      for (const p of grupo) {
        const o = await tablaLocal(tabla).get(p.id)
        if (o) filas.push(aFila(tabla, o))
      }
      for (let i = 0; i < filas.length; i += 200) {
        const { error } = await supabase.from(tabla).upsert(filas.slice(i, i + 200))
        if (error) throw new Error(error.message)
      }
      hechos.push(...grupo)
    }
    for (const tabla of ['categorias', 'competidores'] as const) {
      const grupo = cola.filter((p) => p.tabla === tabla && p.borrar)
      if (grupo.length === 0) continue
      const { error } = await supabase.from(tabla).delete().in('id', grupo.map((p) => p.id))
      if (error) throw new Error(error.message)
      hechos.push(...grupo)
    }
    quitar(hechos)
    setEstado(torneoId, { fase: pendientes(torneoId).length ? 'subiendo' : 'sincronizado', error: undefined, ultima: Date.now() })
  } catch (e) {
    fallo(torneoId, e)
  } finally {
    subiendo.delete(torneoId)
  }
  if (pendientes(torneoId).length && navigator.onLine) programarSubida(torneoId)
}

const timers = new Map<string, ReturnType<typeof setTimeout>>()
function programarSubida(torneoId: string, ms = 400) {
  if (timers.has(torneoId)) return
  timers.set(
    torneoId,
    setTimeout(() => {
      timers.delete(torneoId)
      void subir(torneoId)
    }, ms),
  )
}

/* ───────── En vivo ───────── */

const canales = new Map<string, RealtimeChannel>()

async function conectar(torneoId: string) {
  if (!supabase || canales.has(torneoId)) return
  setEstado(torneoId, { fase: navigator.onLine ? 'conectando' : 'sin_conexion' })
  // El canal en vivo tiene que conectarse con la sesión de esta notebook: sin ella las
  // reglas de acceso no dejan pasar ningún cambio. Al abrir la app la sesión todavía
  // se está leyendo del almacenamiento, así que se espera.
  try {
    await asegurarSesion()
    const { data } = await supabase.auth.getSession()
    if (data.session) await supabase.realtime.setAuth(data.session.access_token)
  } catch (e) {
    fallo(torneoId, e)
    return // se reintenta al volver la conexión
  }
  if (canales.has(torneoId)) return
  const alCambio = (tabla: TablaSync) => (p: { eventType: string; new: Record<string, unknown>; old: Record<string, unknown> }) => {
    if (p.eventType === 'DELETE') void borrarLocal(tabla, [String(p.old.id)])
    else void aplicarFilas(tabla, [p.new as unknown as FilaNube])
  }
  const canal = supabase
    .channel(`torneo:${torneoId}`)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'torneos', filter: `id=eq.${torneoId}` }, alCambio('torneos'))
    .on('postgres_changes', { event: '*', schema: 'public', table: 'categorias', filter: `torneo_id=eq.${torneoId}` }, alCambio('categorias'))
    .on('postgres_changes', { event: '*', schema: 'public', table: 'competidores', filter: `torneo_id=eq.${torneoId}` }, alCambio('competidores'))
    .subscribe((estado) => {
      if (estado === 'SUBSCRIBED') void sincronizar(torneoId)
      else if (estado === 'CHANNEL_ERROR' || estado === 'TIMED_OUT') setEstado(torneoId, { fase: navigator.onLine ? 'error' : 'sin_conexion' })
    })
  canales.set(torneoId, canal)
}

/** Sube lo pendiente y baja lo de la nube. */
export async function sincronizar(torneoId: string) {
  if (!supabase || !estaEnNube(torneoId)) return
  try {
    await asegurarSesion()
    await subir(torneoId)
    await bajar(torneoId)
    setEstado(torneoId, { fase: pendientes(torneoId).length ? 'subiendo' : 'sincronizado', error: undefined, ultima: Date.now() })
  } catch (e) {
    fallo(torneoId, e)
  }
}

/* ───────── Pantalla del público por link ───────── */

export interface DatosPantallaPublica {
  pantalla: Pantalla
  categoria?: Categoria
  competidores: Pick<Competidor, 'id' | 'nombre' | 'apellido' | 'club'>[]
}

const ultimaPantalla = new Map<string, string>()
const pantallaEnVuelo = new Set<string>()
const pantallaEnEspera = new Map<string, DatosPantallaPublica>()
const pantallaUltimoDato = new Map<string, DatosPantallaPublica>()

async function publicarPantalla(d: DatosPantallaPublica) {
  const clave = `${d.pantalla.torneoId}:${d.pantalla.tatami}`
  pantallaUltimoDato.set(clave, d)
  if (pantallaEnVuelo.has(clave)) return void pantallaEnEspera.set(clave, d)
  const json = JSON.stringify(d)
  if (ultimaPantalla.get(clave) === json) return
  pantallaEnVuelo.add(clave)
  try {
    await asegurarSesion()
    const { error } = await supabase!
      .from('pantallas_publicas')
      .upsert({ torneo_id: d.pantalla.torneoId, tatami: d.pantalla.tatami, actualizado: Date.now(), datos: d })
    if (error) throw new Error(error.message)
    ultimaPantalla.set(clave, json)
  } catch {
    // Sin conexión, o la sesión todavía no estaba lista al abrir la mesa: se reintenta.
    // Se reintenta con el estado más reciente, nunca con uno viejo.
    setTimeout(() => {
      const ultimo = pantallaUltimoDato.get(clave)
      if (ultimo && navigator.onLine && mesasAbiertas.has(clave)) void publicarPantalla(ultimo)
    }, 3000)
  } finally {
    pantallaEnVuelo.delete(clave)
    const sig = pantallaEnEspera.get(clave)
    pantallaEnEspera.delete(clave)
    if (sig) void publicarPantalla(sig)
  }
}

/**
 * Solo publica la notebook que tiene la mesa abierta: otra notebook puede tener una
 * copia vieja de la pantalla de ese tatami y no debe pisar la de la mesa real.
 */
const mesasAbiertas = new Map<string, number>()
let ultimaLista: DatosPantallaPublica[] = []
const claveMesa = (torneoId: string, tatami: number) => `${torneoId}:${tatami}`

export function abrirMesa(torneoId: string, tatami: number): () => void {
  const k = claveMesa(torneoId, tatami)
  mesasAbiertas.set(k, (mesasAbiertas.get(k) ?? 0) + 1)
  const d = ultimaLista.find((x) => claveMesa(x.pantalla.torneoId, x.pantalla.tatami) === k)
  if (d && supabase && estaEnNube(torneoId) && navigator.onLine) void publicarPantalla(d)
  return () => {
    const n = (mesasAbiertas.get(k) ?? 1) - 1
    if (n <= 0) mesasAbiertas.delete(k)
    else mesasAbiertas.set(k, n)
  }
}

function seguirPantallas(): Subscription {
  return liveQuery(async () => {
    const ps = await db.pantallas.toArray()
    return Promise.all(
      ps.map(async (pantalla): Promise<DatosPantallaPublica> => {
        const categoria = pantalla.categoriaId ? await db.categorias.get(pantalla.categoriaId) : undefined
        const comps = categoria ? await db.competidores.where('categoriaIds').equals(categoria.id).toArray() : []
        return { pantalla, categoria, competidores: comps.map(({ id, nombre, apellido, club }) => ({ id, nombre, apellido, club })) }
      }),
    )
  }).subscribe((lista) => {
    ultimaLista = lista
    for (const d of lista) {
      const abierta = mesasAbiertas.has(claveMesa(d.pantalla.torneoId, d.pantalla.tatami))
      if (abierta && estaEnNube(d.pantalla.torneoId) && navigator.onLine) void publicarPantalla(d)
    }
  })
}

/* ───────── Arranque y acciones ───────── */

let iniciada = false

/** Se llama una vez al abrir la app. */
export function iniciarNube() {
  if (!supabase || iniciada) return
  iniciada = true
  for (const id of torneosEnNube()) void conectar(id)
  alCambiarCola(() => {
    for (const id of torneosEnNube()) {
      setEstado(id, {})
      if (navigator.onLine) programarSubida(id)
    }
  })
  window.addEventListener('online', () => {
    ultimaPantalla.clear()
    for (const id of torneosEnNube()) {
      void conectar(id)
      void sincronizar(id)
    }
  })
  window.addEventListener('offline', () => {
    for (const id of torneosEnNube()) setEstado(id, { fase: 'sin_conexion' })
  })
  // Reintento por si algo falló sin que cambie la conexión.
  setInterval(() => {
    for (const id of torneosEnNube()) if (navigator.onLine && pendientes(id).length) void subir(id)
  }, 15000)
  seguirPantallas()
}

const LETRAS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789' // sin 0/O ni 1/I
function nuevoCodigo(): string {
  const v = crypto.getRandomValues(new Uint32Array(6))
  return Array.from(v, (n) => LETRAS[n % LETRAS.length]).join('')
}

/** El organizador sube el torneo a la nube y obtiene el código para las mesas. */
export async function activarNube(torneoId: string): Promise<string> {
  if (!supabase) throw new Error('La app no tiene la nube configurada.')
  if (!navigator.onLine) throw new Error('Hace falta internet para activar la nube.')
  const t = await db.torneos.get(torneoId)
  if (!t) throw new Error('No se encontró el torneo.')
  if (!t.claveHash) throw new Error('Primero poné una contraseña al torneo (Configurar → Datos): las mesas la usan para unirse.')
  await asegurarSesion()
  let codigo = t.codigoNube ?? nuevoCodigo()
  for (let intento = 0; ; intento++) {
    const datos: Torneo = { ...t, codigoNube: codigo, actualizado: Date.now() }
    const { error } = await supabase.from('torneos').insert({ id: t.id, codigo, actualizado: datos.actualizado, datos })
    if (!error) break
    if (error.code === '23505' && error.message.includes('torneos_pkey')) break // ya estaba subido (se había activado antes)
    if (error.code === '23505' && intento < 5) {
      codigo = nuevoCodigo()
      continue
    }
    throw new Error(error.message)
  }
  activarEnNube(torneoId)
  await db.torneos.update(torneoId, { codigoNube: codigo })
  const [cats, comps] = await Promise.all([
    db.categorias.where('torneoId').equals(torneoId).primaryKeys(),
    db.competidores.where('torneoId').equals(torneoId).primaryKeys(),
  ])
  for (const id of comps) anotar({ tabla: 'competidores', id: String(id), torneoId })
  for (const id of cats) anotar({ tabla: 'categorias', id: String(id), torneoId })
  void conectar(torneoId)
  await subir(torneoId)
  return codigo
}

/** Una mesa (u otra notebook del organizador) se une con el código y la contraseña. */
export async function unirseConCodigo(codigo: string, clave: string): Promise<string> {
  if (!supabase) throw new Error('La app no tiene la nube configurada.')
  if (!navigator.onLine) throw new Error('Hace falta internet para unirse por primera vez.')
  await asegurarSesion()
  const { data, error } = await supabase.rpc('unirse', { p_codigo: codigo, p_clave: clave })
  if (error) throw new Error(error.message)
  const torneoId = String(data)
  activarEnNube(torneoId)
  await bajar(torneoId)
  const t = await db.torneos.get(torneoId)
  if (t?.claveHash) marcarDesbloqueado(torneoId, t.claveHash)
  void conectar(torneoId)
  setEstado(torneoId, { fase: 'sincronizado', ultima: Date.now() })
  return torneoId
}

/** Deja de sincronizar en esta notebook (los datos quedan guardados acá y en la nube). */
export async function desconectarNube(torneoId: string) {
  desactivarEnNube(torneoId)
  const canal = canales.get(torneoId)
  if (canal) await supabase?.removeChannel(canal)
  canales.delete(torneoId)
  estados.delete(torneoId)
  oyentes.forEach((f) => f())
}
