/**
 * Motor de sincronización, separado de IndexedDB y de Supabase para poder probarlo
 * con notebooks y una nube simuladas (ver motor.test.ts).
 *
 * Control de versiones: cada fila de la nube tiene un número de versión que solo la
 * nube incrementa. Al subir, la notebook dice de qué versión partió (`base`); si en
 * la nube hay otra más nueva, la escritura se rechaza (conflicto) y la notebook
 * fusiona los dos lados campo por campo antes de volver a subir. Así no importa
 * si los relojes de las notebooks están desfasados, y nada se pisa en silencio.
 */
import { fusionar } from './fusion'

export type TablaSync = 'torneos' | 'categorias' | 'competidores'

export interface Fila {
  id: string
  version?: number // versión de la nube de la que parte esta copia (0 o ausente: nunca subida)
  actualizado?: number
  [k: string]: unknown
}

export interface FilaServidor {
  id: string
  version: number
  datos: Fila
}

export interface FilaParaGuardar {
  id: string
  torneoId: string
  base: number
  actualizado: number
  datos: Fila
}

/** Resultado por fila: ok con la nueva versión, o conflicto con lo que hay en la nube (null si no existe). */
export type Resultado = { id: string; ok: true; version: number } | { id: string; ok: false; version: number | null; datos: Fila | null }

export interface Servidor {
  guardar(tabla: TablaSync, filas: FilaParaGuardar[]): Promise<Resultado[]>
  borrar(tabla: TablaSync, items: { id: string; base: number }[]): Promise<Resultado[]>
  /** torneos: la fila del torneo; el resto: todas las del torneo. */
  leer(tabla: TablaSync, torneoId: string): Promise<FilaServidor[]>
}

export interface Pendiente {
  tabla: TablaSync
  id: string
  torneoId: string
  borrar?: boolean
  version?: number // en bajas: versión de la nube que se quiere borrar
}

export interface Cola {
  pendientes(torneoId: string): Pendiente[]
  hayPendiente(tabla: TablaSync, id: string): boolean
  quitar(items: Pendiente[]): void
}

export interface AlmacenLocal {
  get(tabla: TablaSync, id: string): Promise<Fila | undefined>
  idsDelTorneo(tabla: 'categorias' | 'competidores', torneoId: string): Promise<string[]>
  /** Escritura que viene de la nube: no se vuelve a subir. */
  ponerRemota(tabla: TablaSync, fila: Fila): Promise<void>
  /** Escritura como cambio de esta notebook: queda en la cola para subir. */
  ponerLocal(tabla: TablaSync, fila: Fila): Promise<void>
  borrarRemota(tabla: TablaSync, ids: string[]): Promise<void>
  /** Anota la versión de la nube sin tocar el resto de la fila ni encolar. */
  fijarVersion(tabla: TablaSync, id: string, version: number): Promise<void>
  getBase(tabla: TablaSync, id: string): Promise<Fila | undefined>
  setBase(tabla: TablaSync, id: string, datos: Fila | undefined): Promise<void>
  /**
   * Corre `fn` sin que se mezcle una edición de la app en el medio (en IndexedDB, una
   * transacción): así no se pisa algo que se editó entre leer la fila y guardarla.
   */
  atomico<T>(tabla: TablaSync, fn: () => Promise<T>): Promise<T>
  /** Para revisar después: dos notebooks cambiaron lo mismo. */
  anotarChoque(tabla: TablaSync, id: string, campos: string[], torneoId: string): Promise<void>
}

const ORDEN: TablaSync[] = ['torneos', 'competidores', 'categorias']
const torneoDe = (tabla: TablaSync, f: Fila) => (tabla === 'torneos' ? f.id : String(f.torneoId))
const sinVersion = (f: Fila): Fila => {
  const { version: _v, ...resto } = f
  return resto
}

export class Motor {
  private local: AlmacenLocal
  private servidor: Servidor
  private cola: Cola

  constructor(local: AlmacenLocal, servidor: Servidor, cola: Cola) {
    this.local = local
    this.servidor = servidor
    this.cola = cola
  }

  /** Sube lo pendiente de un torneo. Devuelve cuántos conflictos hubo (ya fusionados y re-encolados). */
  async subir(torneoId: string): Promise<{ conflictos: number }> {
    const cola = this.cola.pendientes(torneoId)
    let conflictos = 0
    const vacios: Pendiente[] = []

    for (const tabla of ORDEN) {
      const grupo = cola.filter((p) => p.tabla === tabla && !p.borrar)
      if (grupo.length === 0) continue
      const filas: FilaParaGuardar[] = []
      for (const p of grupo) {
        const f = await this.local.get(tabla, p.id)
        if (!f) vacios.push(p) // se borró después: lo resuelve su baja
        else filas.push({ id: f.id, torneoId: torneoDe(tabla, f), base: f.version ?? 0, actualizado: f.actualizado ?? Date.now(), datos: sinVersion(f) })
      }
      for (let i = 0; i < filas.length; i += 200) {
        const lote = filas.slice(i, i + 200)
        const res = await this.servidor.guardar(tabla, lote)
        for (const r of res) {
          const enviada = lote.find((x) => x.id === r.id)!
          const p = grupo.find((x) => x.id === r.id)!
          if (r.ok) {
            await this.local.fijarVersion(tabla, r.id, r.version)
            await this.local.setBase(tabla, r.id, enviada.datos)
          } else {
            conflictos++
            await this.resolverConflicto(tabla, enviada, r)
          }
          // Se saca de la cola enseguida: así los cambios en vivo de esta fila ya no se saltean.
          this.cola.quitar([p])
        }
      }
    }

    for (const tabla of ['categorias', 'competidores'] as const) {
      const grupo = cola.filter((p) => p.tabla === tabla && p.borrar)
      if (grupo.length === 0) continue
      const res = await this.servidor.borrar(tabla, grupo.map((p) => ({ id: p.id, base: p.version ?? 0 })))
      for (const r of res) {
        if (!r.ok && r.datos) {
          // Alguien la cambió en la nube después de que esta notebook la viera: no se borra.
          conflictos++
          await this.local.ponerRemota(tabla, { ...r.datos, version: r.version ?? undefined })
          await this.local.setBase(tabla, r.id, r.datos)
          await this.local.anotarChoque(tabla, r.id, ['borrado'], torneoId)
        } else await this.local.setBase(tabla, r.id, undefined)
        this.cola.quitar([grupo.find((x) => x.id === r.id)!])
      }
    }

    this.cola.quitar(vacios)
    return { conflictos }
  }

  private async resolverConflicto(tabla: TablaSync, enviada: FilaParaGuardar, r: Extract<Resultado, { ok: false }>) {
    const choques = await this.local.atomico(tabla, async () => {
      const actual = (await this.local.get(tabla, enviada.id)) ?? enviada.datos
      if (!r.datos || r.version === null) {
        // En la nube no está (se borró en otra notebook): se vuelve a crear con lo de acá.
        await this.local.ponerLocal(tabla, { ...actual, version: 0 })
        return []
      }
      const base = await this.local.getBase(tabla, enviada.id)
      const f = fusionar(base, sinVersion(actual), r.datos)
      await this.local.setBase(tabla, enviada.id, r.datos)
      await this.local.ponerLocal(tabla, { ...f.valor, version: r.version })
      return f.choques
    })
    if (choques.length) await this.local.anotarChoque(tabla, enviada.id, choques, torneoDe(tabla, enviada.datos))
  }

  /** Aplica filas que vienen de la nube (bajada o tiempo real). */
  async aplicar(tabla: TablaSync, filas: FilaServidor[]) {
    for (const f of filas) {
      await this.local.atomico(tabla, async () => {
        if (this.cola.hayPendiente(tabla, f.id)) return // lo de acá todavía no se subió: al subir se fusiona
        const local = await this.local.get(tabla, f.id)
        if ((local?.version ?? -1) >= f.version) return // ya la tengo (o es el eco de lo que subí)
        await this.local.ponerRemota(tabla, { ...f.datos, version: f.version })
        await this.local.setBase(tabla, f.id, f.datos)
      })
    }
  }

  /** Una fila se borró en la nube. */
  async borradaEnNube(tabla: TablaSync, id: string) {
    await this.local.atomico(tabla, async () => {
      if (this.cola.hayPendiente(tabla, id)) return
      await this.local.borrarRemota(tabla, [id])
      await this.local.setBase(tabla, id, undefined)
    })
  }

  /** Baja el torneo completo y lo fusiona con lo local. */
  async bajar(torneoId: string) {
    const t = await this.servidor.leer('torneos', torneoId)
    if (t.length === 0) throw new Error('El torneo no está en la nube o esta notebook no tiene acceso.')
    await this.aplicar('torneos', t)
    for (const tabla of ['categorias', 'competidores'] as const) {
      const remotas = await this.servidor.leer(tabla, torneoId)
      await this.aplicar(tabla, remotas)
      const enNube = new Set(remotas.map((r) => r.id))
      for (const id of await this.local.idsDelTorneo(tabla, torneoId)) {
        if (enNube.has(id) || this.cola.hayPendiente(tabla, id)) continue
        const f = await this.local.get(tabla, id)
        // Solo se borra lo que alguna vez estuvo en la nube; lo que nunca se subió se sube.
        if (f && (f.version ?? 0) > 0) await this.borradaEnNube(tabla, id)
        else if (f) await this.local.ponerLocal(tabla, f)
      }
    }
  }
}
