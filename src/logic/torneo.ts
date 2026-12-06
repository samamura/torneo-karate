import { db, registrar, uid } from '../db'
import type { Categoria, Competidor, Torneo } from '../types'
import { asignar, combinaciones, nombreCategoria, variablesPorDefecto } from './categorias'
import { iniciarKata } from './kata'
import { generarLlave } from './kumite'
import { avance, minutosEstimados } from './resultados'

export async function crearTorneo(): Promise<string> {
  const t: Torneo = {
    id: uid(),
    nombre: 'Nuevo torneo',
    fecha: new Date().toISOString().slice(0, 10),
    sede: '',
    tatamis: 2,
    kumiteDuracion: 60,
    kataJueces: 5,
    separarClub: true,
    variables: variablesPorDefecto(),
    creado: Date.now(),
  }
  await db.torneos.add(t)
  return t.id
}

/** Crea las categorías que falten según las variables; borra las vacías que ya no correspondan. */
export async function regenerarCategorias(t: Torneo) {
  const existentes = await db.categorias.where('torneoId').equals(t.id).toArray()
  const combos = combinaciones(t)
  const nombres = new Set(combos.map((c) => nombreCategoria(c)))
  const porNombre = new Map(existentes.map((c) => [c.nombre, c]))
  let orden = existentes.reduce((m, c) => Math.max(m, c.orden), 0)
  const nuevas: Categoria[] = []
  for (const combo of combos) {
    const nombre = nombreCategoria(combo)
    if (porNombre.has(nombre)) continue
    nuevas.push({ ...combo, id: uid(), torneoId: t.id, nombre, orden: ++orden, estado: 'pendiente', actualizado: Date.now() })
  }
  const borrar = existentes.filter((c) => !nombres.has(c.nombre) && c.estado === 'pendiente' && !c.manual)
  await db.transaction('rw', db.categorias, async () => {
    await db.categorias.bulkAdd(nuevas)
    await db.categorias.bulkDelete(borrar.map((c) => c.id))
  })
  await reasignarCompetidores(t)
}

/** Quiénes están en la llave o en el orden de salida ya generados de una categoría. */
export function participantesPreparados(c: Categoria): string[] | undefined {
  if (c.llave) return c.llave.combates.filter((x) => x.ronda === 0).flatMap((x) => [x.shiro, x.aka]).filter((x): x is string => !!x)
  if (c.kata) return c.kata.orden
  return undefined
}

export async function reasignarCompetidores(t: Torneo) {
  const cats = await db.categorias.where('torneoId').equals(t.id).toArray()
  const comps = await db.competidores.where('torneoId').equals(t.id).toArray()
  // Solo las categorías que ya empezaron conservan sus competidores. Las que tienen la
  // llave generada pero no empezaron siguen recibiendo competidores (y se re-sortean).
  const fijas = new Set(cats.filter((c) => c.estado !== 'pendiente').map((c) => c.id))
  const libres = cats.filter((c) => !fijas.has(c.id))
  const nuevos = comps.map((c) => {
    const conservadas = c.categoriaIds.filter((id) => fijas.has(id) || (c.asignacionManual ?? []).includes(id))
    const mods = new Set(conservadas.map((id) => cats.find((x) => x.id === id)?.modalidad))
    const auto = asignar({ ...c, modalidades: c.modalidades.filter((m) => !mods.has(m)) }, libres, t).categoriaIds
    return { ...c, categoriaIds: [...new Set([...conservadas, ...auto])] }
  })
  // Solo se guardan los que cambiaron (para no subir todo a la nube cada vez).
  const cambiados = nuevos.filter((c, i) => c.categoriaIds.join() !== comps[i].categoriaIds.join())
  if (cambiados.length) await db.competidores.bulkPut(cambiados)

  // Categorías sin empezar cuya llave ya no coincide con sus competidores: se vuelven a sortear.
  for (const c of libres) {
    const antes = participantesPreparados(c)
    if (!antes) continue
    const ahora = nuevos.filter((x) => x.categoriaIds.includes(c.id))
    if ([...antes].sort().join() === ahora.map((x) => x.id).sort().join()) continue
    await db.categorias.update(c.id, { ...prepararUna(c, ahora, t), actualizado: Date.now() })
  }
}

/** Llave (kumite) u orden de salida (kata) nuevos para una categoría que no empezó. */
export function prepararUna(c: Categoria, comps: Competidor[], t: Torneo): Pick<Categoria, 'llave' | 'kata'> {
  if (comps.length < 1) return { llave: undefined, kata: undefined }
  if (c.modalidad === 'Kumite') return { llave: generarLlave(comps, t.separarClub, c.duracion ?? t.kumiteDuracion) }
  const orden = comps.map((x) => x.id).sort(() => Math.random() - 0.5)
  return { kata: iniciarKata(orden, c.kataCortes ?? t.kataCortes ?? []) }
}

export function problemasCompetidor(c: Competidor, cats: Categoria[], t: Torneo): string[] {
  const r = asignar(c, cats, t)
  const asignadas = c.categoriaIds.map((id) => cats.find((x) => x.id === id)?.modalidad)
  return r.problemas.filter((p) => !(p.includes('kumite') && asignadas.includes('Kumite')) && !(p.includes('kata') && asignadas.includes('Kata')))
}

export async function competidoresDe(categoriaId: string) {
  return db.competidores.where('categoriaIds').equals(categoriaId).toArray()
}

/** Genera la llave (kumite) o el orden de salida (kata) de las categorías que aún no empezaron. */
export async function prepararCategorias(t: Torneo, rehacer = false) {
  const cats = await db.categorias.where('torneoId').equals(t.id).toArray()
  for (const c of cats) {
    if (c.estado !== 'pendiente') continue // nunca se toca una categoría que ya empezó
    const comps = await competidoresDe(c.id)
    if (comps.length > 0 && (c.llave || c.kata) && !rehacer) continue
    await db.categorias.update(c.id, { ...prepararUna(c, comps, t), estado: 'pendiente', actualizado: Date.now() })
  }
  await registrar({ torneoId: t.id, tipo: 'llaves', detalle: rehacer ? 'Llaves regeneradas' : 'Llaves generadas' })
}

/** Reparte las categorías con competidores entre los tatamis, equilibrando el tiempo estimado. */
export async function repartirTatamis(t: Torneo) {
  const cats = await db.categorias.where('torneoId').equals(t.id).toArray()
  const carga = Array(t.tatamis).fill(0)
  const conCant = await Promise.all(cats.map(async (c) => ({ c, n: (await competidoresDe(c.id)).length })))
  // Lo que ya empezó se queda en su tatami, pero cuenta para la carga: si no, todo lo
  // pendiente iría a parar al primer tatami y otro quedaría vacío.
  for (const x of conCant) {
    if (x.n === 0 || x.c.estado !== 'en_curso' || !x.c.tatami || x.c.tatami > t.tatamis) continue
    const a = avance(x.c)
    carga[x.c.tatami - 1] += minutosEstimados(x.c, t, x.n) * (a.total ? 1 - a.hechos / a.total : 1)
  }
  const activas = conCant.filter((x) => x.n > 0 && x.c.estado === 'pendiente')
  activas.sort((a, b) => minutosEstimados(b.c, t, b.n) - minutosEstimados(a.c, t, a.n))
  let orden = conCant.filter((x) => x.c.estado !== 'pendiente').reduce((m, x) => Math.max(m, x.c.orden), 0)
  for (const x of activas) {
    const i = carga.indexOf(Math.min(...carga))
    carga[i] += minutosEstimados(x.c, t, x.n)
    await db.categorias.update(x.c.id, { tatami: i + 1, orden: ++orden })
  }
}

/* ───────────── Paquete para pasar datos entre notebooks (sin internet) ───────────── */

export interface Paquete {
  formato: 'torneo-karate'
  version: 1
  exportado: number
  origenTatami?: number
  torneo: Torneo
  categorias: Categoria[]
  competidores: Competidor[]
}

export async function exportarPaquete(torneoId: string, origenTatami?: number) {
  const torneo = (await db.torneos.get(torneoId))!
  const p: Paquete = {
    formato: 'torneo-karate',
    version: 1,
    exportado: Date.now(),
    origenTatami,
    torneo,
    categorias: await db.categorias.where('torneoId').equals(torneoId).toArray(),
    competidores: await db.competidores.where('torneoId').equals(torneoId).toArray(),
  }
  const blob = new Blob([JSON.stringify(p)], { type: 'application/json' })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  const sufijo = origenTatami ? `tatami-${origenTatami}` : 'completo'
  a.download = `${torneo.nombre.replace(/[^\w-]+/g, '_')}-${sufijo}.json`
  a.click()
  URL.revokeObjectURL(a.href)
}

/**
 * Importa un paquete. Si el torneo no existe, lo crea completo. Si existe,
 * toma de cada categoría la versión más reciente (cada categoría tiene un solo
 * tatami dueño, así que no hay conflictos entre mesas).
 */
export async function importarPaquete(archivo: File): Promise<{ torneoId: string; actualizadas: number; nuevo: boolean }> {
  const p = JSON.parse(await archivo.text()) as Paquete
  if (p.formato !== 'torneo-karate') throw new Error('El archivo no es un paquete de torneo.')
  const existente = await db.torneos.get(p.torneo.id)
  let actualizadas = 0
  await db.transaction('rw', db.torneos, db.categorias, db.competidores, async () => {
    if (!existente) {
      await db.torneos.put(p.torneo)
      await db.categorias.bulkPut(p.categorias)
      await db.competidores.bulkPut(p.competidores)
      actualizadas = p.categorias.length
      return
    }
    for (const c of p.categorias) {
      const local = await db.categorias.get(c.id)
      if (!local || c.actualizado > local.actualizado) {
        await db.categorias.put(c)
        actualizadas++
      }
    }
    for (const c of p.competidores) if (!(await db.competidores.get(c.id))) await db.competidores.put(c)
  })
  await registrar({ torneoId: p.torneo.id, tipo: 'importar', detalle: `Paquete importado${p.origenTatami ? ` del tatami ${p.origenTatami}` : ''}: ${actualizadas} categorías` })
  return { torneoId: p.torneo.id, actualizadas, nuevo: !existente }
}
