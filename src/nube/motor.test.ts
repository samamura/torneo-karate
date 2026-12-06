/**
 * Escenarios de sincronización con dos (o más) notebooks simuladas y una nube en
 * memoria que sigue las mismas reglas que `guardar` / `borrar` de supabase/schema.sql.
 */
import { describe, expect, it } from 'vitest'
import { actualizarCombate, combateActual, generarLlave, sumar, terminar } from '../logic/kumite'
import type { Llave } from '../types'
import { Motor, type AlmacenLocal, type Cola, type Fila, type FilaServidor, type Pendiente, type Resultado, type Servidor, type TablaSync } from './motor'

/* ───────── Nube en memoria ───────── */

class NubeFalsa {
  filas = new Map<string, { version: number; torneoId: string; datos: Fila }>()
  k = (t: TablaSync, id: string) => `${t}/${id}`

  guardar(tabla: TablaSync, filas: { id: string; torneoId: string; base: number; datos: Fila }[]): Resultado[] {
    return filas.map((f) => {
      const actual = this.filas.get(this.k(tabla, f.id))
      if (actual ? actual.version === f.base : f.base === 0) {
        const version = (actual?.version ?? 0) + 1
        this.filas.set(this.k(tabla, f.id), { version, torneoId: f.torneoId, datos: structuredClone(f.datos) })
        return { id: f.id, ok: true, version }
      }
      return { id: f.id, ok: false, version: actual?.version ?? null, datos: actual ? structuredClone(actual.datos) : null }
    })
  }

  borrar(tabla: TablaSync, items: { id: string; base: number }[]): Resultado[] {
    return items.map((it) => {
      const actual = this.filas.get(this.k(tabla, it.id))
      if (!actual || actual.version === it.base) {
        this.filas.delete(this.k(tabla, it.id))
        return { id: it.id, ok: true, version: 0 }
      }
      return { id: it.id, ok: false, version: actual.version, datos: structuredClone(actual.datos) }
    })
  }

  leer(tabla: TablaSync, torneoId: string): FilaServidor[] {
    return [...this.filas.entries()]
      .filter(([k, v]) => k.startsWith(`${tabla}/`) && (tabla === 'torneos' ? k === `torneos/${torneoId}` : v.torneoId === torneoId))
      .map(([k, v]) => ({ id: k.split('/')[1], version: v.version, datos: structuredClone(v.datos) }))
  }

  datos(tabla: TablaSync, id: string) {
    return this.filas.get(this.k(tabla, id))?.datos
  }
}

/* ───────── Notebook simulada ───────── */

class Notebook implements AlmacenLocal, Cola {
  filas = new Map<string, Fila>()
  bases = new Map<string, Fila>()
  cola: Pendiente[] = []
  choques: string[] = []
  enLinea = true
  motor: Motor

  nombre: string
  desfaseReloj: number // ms: el reloj de esta notebook está adelantado o atrasado

  constructor(nombre: string, nube: NubeFalsa, desfaseReloj = 0) {
    this.nombre = nombre
    this.desfaseReloj = desfaseReloj
    const self = this
    const red = <T>(f: () => T): Promise<T> => (self.enLinea ? Promise.resolve(f()) : Promise.reject(new TypeError('Failed to fetch')))
    const servidor: Servidor = {
      guardar: (t, f) => red(() => nube.guardar(t, f)),
      borrar: (t, i) => red(() => nube.borrar(t, i)),
      leer: (t, id) => red(() => nube.leer(t, id)),
    }
    this.motor = new Motor(this, servidor, this)
  }

  /** Simula recargar la página: el motor se crea de nuevo, lo guardado (datos y cola) sigue. */
  recargar() {
    const s = this.motor as unknown as { servidor: Servidor }
    this.motor = new Motor(this, s.servidor, this)
  }

  private k = (t: TablaSync, id: string) => `${t}/${id}`
  ahora = () => Date.now() + this.desfaseReloj

  // Cola (como salida.ts: una entrada por fila; un cambio nuevo reemplaza la entrada)
  anotar(p: Pendiente) {
    this.cola = [...this.cola.filter((x) => !(x.tabla === p.tabla && x.id === p.id)), p]
  }
  pendientes = (_torneoId: string) => [...this.cola]
  hayPendiente = (t: TablaSync, id: string) => this.cola.some((p) => p.tabla === t && p.id === id)
  quitar(items: Pendiente[]) {
    const s = new Set(items)
    this.cola = this.cola.filter((p) => !s.has(p))
  }

  // Almacén local (como IndexedDB + los hooks de db.ts)
  get = async (t: TablaSync, id: string) => structuredClone(this.filas.get(this.k(t, id)))
  idsDelTorneo = async (t: 'categorias' | 'competidores', torneoId: string) =>
    [...this.filas.entries()].filter(([k, f]) => k.startsWith(`${t}/`) && f.torneoId === torneoId).map(([, f]) => f.id)
  ponerRemota = async (t: TablaSync, f: Fila) => void this.filas.set(this.k(t, f.id), structuredClone(f))
  ponerLocal = async (t: TablaSync, f: Fila) => {
    this.filas.set(this.k(t, f.id), { ...structuredClone(f), actualizado: this.ahora() })
    this.anotar({ tabla: t, id: f.id, torneoId: t === 'torneos' ? f.id : String(f.torneoId) })
  }
  borrarRemota = async (t: TablaSync, ids: string[]) => ids.forEach((id) => this.filas.delete(this.k(t, id)))
  fijarVersion = async (t: TablaSync, id: string, version: number) => {
    const f = this.filas.get(this.k(t, id))
    if (f) f.version = version
  }
  getBase = async (t: TablaSync, id: string) => structuredClone(this.bases.get(this.k(t, id)))
  setBase = async (t: TablaSync, id: string, d?: Fila) => void (d ? this.bases.set(this.k(t, id), structuredClone(d)) : this.bases.delete(this.k(t, id)))
  atomico = <R>(_t: TablaSync, fn: () => Promise<R>) => fn()
  anotarChoque = async (t: TablaSync, id: string, campos: string[]) => void this.choques.push(`${t}/${id}: ${campos.join(', ')}`)

  // Acciones de la app
  async editar(t: TablaSync, id: string, fn: (f: Fila) => Fila) {
    const f = (await this.get(t, id))!
    await this.ponerLocal(t, fn(f))
  }
  async crear(t: TablaSync, f: Fila) {
    await this.ponerLocal(t, f)
  }
  async borrar(t: TablaSync, id: string) {
    const f = this.filas.get(this.k(t, id))!
    this.filas.delete(this.k(t, id))
    this.anotar({ tabla: t, id, torneoId: String(f.torneoId), borrar: true, version: f.version })
  }
  fila = (t: TablaSync, id: string) => this.filas.get(this.k(t, id))

  /** Sube y baja hasta que no quede nada pendiente (como hace la app al tener conexión). */
  async sincronizar() {
    for (let i = 0; i < 10 && this.cola.length; i++) await this.motor.subir(T)
    await this.motor.bajar(T)
    for (let i = 0; i < 10 && this.cola.length; i++) await this.motor.subir(T)
  }
}

const T = 't1'
const sinMeta = (f?: Fila) => {
  if (!f) return f
  const { version: _v, actualizado: _a, ...r } = f
  return r
}

async function escenario(...relojes: number[]) {
  const nube = new NubeFalsa()
  const [org, ...otras] = relojes.map((d, i) => new Notebook(i === 0 ? 'organizador' : `mesa${i}`, nube, d))
  await org.crear('torneos', { id: T, nombre: 'Torneo', claveHash: 'h' })
  await org.crear('categorias', { id: 'k1', torneoId: T, nombre: 'Kumite', tatami: 1, estado: 'pendiente' })
  await org.crear('categorias', { id: 'k2', torneoId: T, nombre: 'Kata', tatami: 2, estado: 'pendiente' })
  await org.crear('competidores', { id: 'c1', torneoId: T, nombre: 'Valentina', club: 'Shotokan' })
  await org.sincronizar()
  for (const n of otras) await n.sincronizar()
  return { nube, org, mesas: otras }
}

/** Todas las notebooks y la nube tienen exactamente lo mismo. */
function convergen(nube: NubeFalsa, ...ns: Notebook[]) {
  for (const t of ['torneos', 'categorias', 'competidores'] as TablaSync[]) {
    const enNube = nube.leer(t, T).map((f) => [f.id, sinMeta(f.datos)]).sort()
    for (const n of ns) {
      const locales = [...n.filas.entries()].filter(([k]) => k.startsWith(`${t}/`)).map(([, f]) => [f.id, sinMeta(f)]).sort()
      expect(locales, `${n.nombre} / ${t}`).toEqual(enNube)
      expect(n.cola, `${n.nombre} sin pendientes`).toEqual([])
    }
  }
}

/* ───────── Escenarios ───────── */

describe('sincronización entre notebooks', () => {
  it('la mesa recibe lo que carga el organizador', async () => {
    const { nube, org, mesas } = await escenario(0, 0)
    expect(mesas[0].fila('categorias', 'k1')?.nombre).toBe('Kumite')
    convergen(nube, org, mesas[0])
  })

  it('relojes desfasados: el organizador con el reloj 1 hora adelantado no pisa los puntos de la mesa', async () => {
    const { nube, org, mesas } = await escenario(60 * 60_000, 0)
    const mesa = mesas[0]
    await org.editar('categorias', 'k1', (f) => ({ ...f, tatami: 3 }))
    await org.sincronizar()
    await mesa.editar('categorias', 'k1', (f) => ({ ...f, estado: 'en_curso', puntos: 5 })) // la mesa no bajó todavía el cambio
    await mesa.sincronizar()
    await org.sincronizar()
    expect(nube.datos('categorias', 'k1')).toMatchObject({ tatami: 3, estado: 'en_curso', puntos: 5 })
    expect(mesa.choques).toEqual([])
    convergen(nube, org, mesa)
  })

  it('relojes desfasados al revés: la mesa atrasada tampoco pierde', async () => {
    const { nube, org, mesas } = await escenario(0, -2 * 60 * 60_000)
    await mesas[0].editar('categorias', 'k1', (f) => ({ ...f, puntos: 2 }))
    await org.editar('categorias', 'k1', (f) => ({ ...f, orden: 9 }))
    await org.sincronizar()
    await mesas[0].sincronizar()
    await org.sincronizar()
    expect(nube.datos('categorias', 'k1')).toMatchObject({ puntos: 2, orden: 9 })
    convergen(nube, org, mesas[0])
  })

  it('el mismo dato cambiado distinto en dos notebooks: no se pierde en silencio, queda anotado', async () => {
    const { nube, org, mesas } = await escenario(0, 0)
    await org.editar('competidores', 'c1', (f) => ({ ...f, club: 'Kenshin' }))
    await mesas[0].editar('competidores', 'c1', (f) => ({ ...f, club: 'Goju' }))
    await org.sincronizar()
    await mesas[0].sincronizar()
    await org.sincronizar()
    expect(mesas[0].choques).toEqual(['competidores/c1: club'])
    convergen(nube, org, mesas[0])
  })

  it('sin internet: la mesa sigue trabajando y al volver se sube todo, fusionado con lo del organizador', async () => {
    const { nube, org, mesas } = await escenario(0, 0)
    const mesa = mesas[0]
    mesa.enLinea = false
    for (let p = 1; p <= 3; p++) await mesa.editar('categorias', 'k1', (f) => ({ ...f, puntos: p }))
    await expect(mesa.motor.subir(T)).rejects.toThrow()
    expect(mesa.cola).toHaveLength(1) // varias ediciones de la misma fila: una sola subida
    await org.editar('categorias', 'k1', (f) => ({ ...f, nombre: 'Kumite -63 kg' }))
    await org.sincronizar()
    mesa.enLinea = true
    await mesa.sincronizar()
    await org.sincronizar()
    expect(nube.datos('categorias', 'k1')).toMatchObject({ puntos: 3, nombre: 'Kumite -63 kg' })
    convergen(nube, org, mesa)
  })

  it('se corta internet a mitad de la subida: lo que no llegó queda en la cola', async () => {
    const { nube, org, mesas } = await escenario(0, 0)
    const mesa = mesas[0]
    await mesa.editar('categorias', 'k1', (f) => ({ ...f, puntos: 1 }))
    await mesa.editar('competidores', 'c1', (f) => ({ ...f, peso: 50 }))
    const s = mesa.motor as unknown as { servidor: Servidor }
    const original = s.servidor.guardar
    let llamadas = 0
    s.servidor.guardar = (t, f) => (++llamadas === 1 ? original(t, f) : Promise.reject(new TypeError('Failed to fetch')))
    await expect(mesa.motor.subir(T)).rejects.toThrow()
    expect(mesa.cola.length).toBeGreaterThan(0)
    s.servidor.guardar = original
    await mesa.sincronizar()
    await org.sincronizar()
    expect(nube.datos('categorias', 'k1')).toMatchObject({ puntos: 1 })
    expect(nube.datos('competidores', 'c1')).toMatchObject({ peso: 50 })
    convergen(nube, org, mesa)
  })

  it('se recarga la página con cambios sin subir: no se pierden', async () => {
    const { nube, org, mesas } = await escenario(0, 0)
    const mesa = mesas[0]
    mesa.enLinea = false
    await mesa.editar('categorias', 'k2', (f) => ({ ...f, estado: 'en_curso' }))
    mesa.recargar()
    mesa.enLinea = true
    await mesa.sincronizar()
    await org.sincronizar()
    expect(nube.datos('categorias', 'k2')).toMatchObject({ estado: 'en_curso' })
    convergen(nube, org, mesa)
  })

  it('una notebook borra algo que otra acaba de editar: no se borra', async () => {
    const { nube, org, mesas } = await escenario(0, 0)
    await mesas[0].editar('competidores', 'c1', (f) => ({ ...f, peso: 61 }))
    await mesas[0].sincronizar()
    await org.borrar('competidores', 'c1') // el organizador todavía tenía la versión vieja
    await org.sincronizar()
    expect(nube.datos('competidores', 'c1')).toMatchObject({ peso: 61 })
    expect(org.fila('competidores', 'c1')).toMatchObject({ peso: 61 })
    convergen(nube, org, mesas[0])
  })

  it('se edita algo que otra notebook borró: se vuelve a crear con lo editado', async () => {
    const { nube, org, mesas } = await escenario(0, 0)
    await org.borrar('categorias', 'k2')
    await org.sincronizar()
    await mesas[0].editar('categorias', 'k2', (f) => ({ ...f, estado: 'en_curso' })) // la mesa todavía la tenía
    await mesas[0].sincronizar()
    await org.sincronizar()
    expect(nube.datos('categorias', 'k2')).toMatchObject({ estado: 'en_curso' })
    convergen(nube, org, mesas[0])
  })

  it('un borrado sin conflicto llega a todas las notebooks', async () => {
    const { nube, org, mesas } = await escenario(0, 0)
    await org.borrar('categorias', 'k2')
    await org.sincronizar()
    await mesas[0].sincronizar()
    expect(mesas[0].fila('categorias', 'k2')).toBeUndefined()
    convergen(nube, org, mesas[0])
  })

  it('lo que nunca se subió no se borra al bajar', async () => {
    const { nube, org, mesas } = await escenario(0, 0)
    const mesa = mesas[0]
    await mesa.crear('competidores', { id: 'c9', torneoId: T, nombre: 'Nueva' })
    mesa.cola = [] // como si se hubiera perdido la cola
    await mesa.sincronizar()
    expect(nube.datos('competidores', 'c9')).toMatchObject({ nombre: 'Nueva' })
    await org.sincronizar()
    convergen(nube, org, mesa)
  })

  it('subidas seguidas de la misma mesa no se toman como conflicto', async () => {
    const { mesas } = await escenario(0, 0)
    const mesa = mesas[0]
    for (let i = 1; i <= 3; i++) {
      await mesa.editar('categorias', 'k1', (f) => ({ ...f, puntos: i }))
      expect((await mesa.motor.subir(T)).conflictos).toBe(0)
    }
  })

  it('llega un cambio en vivo mientras la mesa tiene algo sin subir: no lo pisa, se fusiona', async () => {
    const { nube, org, mesas } = await escenario(0, 0)
    const mesa = mesas[0]
    await mesa.editar('categorias', 'k1', (f) => ({ ...f, puntos: 4 })) // todavía en la cola
    await org.editar('categorias', 'k1', (f) => ({ ...f, tatami: 2 }))
    await org.sincronizar()
    await mesa.motor.aplicar('categorias', nube.leer('categorias', T)) // llega por tiempo real antes de subir
    expect(mesa.fila('categorias', 'k1')?.puntos).toBe(4)
    await mesa.sincronizar()
    await org.sincronizar()
    expect(nube.datos('categorias', 'k1')).toMatchObject({ puntos: 4, tatami: 2 })
    convergen(nube, org, mesa)
  })

  it('un cambio viejo que llega tarde por tiempo real no pisa uno nuevo', async () => {
    const { org, mesas } = await escenario(0, 0)
    await org.editar('categorias', 'k1', (f) => ({ ...f, puntos: 1 }))
    await org.sincronizar()
    const vieja = { id: 'k1', version: 1, datos: { ...mesas[0].fila('categorias', 'k1')!, puntos: 0 } }
    await mesas[0].sincronizar()
    await mesas[0].motor.aplicar('categorias', [vieja])
    expect(mesas[0].fila('categorias', 'k1')?.puntos).toBe(1)
  })

  it('dos mesas juegan combates distintos de la misma llave al mismo tiempo: quedan los dos', async () => {
    const { nube, org, mesas } = await escenario(0, 0, 0)
    const llave = generarLlave(['a', 'b', 'c', 'd'].map((id) => ({ id, club: id })), false, 60, () => 0.3)
    await org.editar('categorias', 'k1', (f) => ({ ...f, llave }))
    await org.sincronizar()
    for (const m of mesas) await m.sincronizar()
    const [c1, c2] = llave.combates.filter((c) => c.ronda === 0)
    await mesas[0].editar('categorias', 'k1', (f) => ({ ...f, llave: actualizarCombate(f.llave as Llave, terminar(sumar(c1, 'shiro', 1), 'shiro', 'puntos')) }))
    await mesas[1].editar('categorias', 'k1', (f) => ({ ...f, llave: actualizarCombate(f.llave as Llave, terminar(sumar(c2, 'aka', 1), 'aka', 'puntos')) }))
    await mesas[0].sincronizar()
    await mesas[1].sincronizar()
    await mesas[0].sincronizar()
    await org.sincronizar()
    const final = (nube.datos('categorias', 'k1')!.llave as Llave).combates.find((c) => c.ronda === 1)!
    expect([final.shiro, final.aka]).toEqual([c1.shiro, c2.aka])
    expect(combateActual(nube.datos('categorias', 'k1')!.llave as Llave)?.id).toBe(final.id)
    convergen(nube, org, ...mesas)
  })
})

/* ───────── Prueba al azar ───────── */

/** Generador pseudoaleatorio con semilla, para que una falla se pueda repetir. */
function azar(semilla: number) {
  let s = semilla
  return () => ((s = (s * 1664525 + 1013904223) % 2 ** 32) / 2 ** 32)
}

describe('prueba al azar: muchas ediciones, cortes y recargas', () => {
  for (const semilla of [1, 2, 3, 4, 5, 6, 7, 8]) {
    it(`semilla ${semilla}: todas convergen y no se pierde ningún dato que cambió una sola notebook`, async () => {
      const r = azar(semilla)
      const { nube, org, mesas } = await escenario(0, 3_600_000, -3_600_000)
      const ns = [org, ...mesas]
      const filas: [TablaSync, string][] = [['categorias', 'k1'], ['categorias', 'k2'], ['competidores', 'c1']]
      // Cada notebook escribe en sus propios campos: lo último que escribió tiene que sobrevivir.
      const esperado = new Map<string, number>()
      for (let paso = 0; paso < 120; paso++) {
        const n = ns[Math.floor(r() * ns.length)]
        const accion = r()
        if (accion < 0.6) {
          const [t, id] = filas[Math.floor(r() * filas.length)]
          const campo = `${n.nombre}_${Math.floor(r() * 3)}`
          const valor = paso
          await n.editar(t, id, (f) => ({ ...f, [campo]: valor }))
          esperado.set(`${t}/${id}/${campo}`, valor)
        } else if (accion < 0.75) n.enLinea = !n.enLinea
        else if (accion < 0.8) n.recargar()
        else await n.sincronizar().catch(() => undefined) // sin internet falla y queda para después
      }
      for (const n of ns) n.enLinea = true
      for (let vuelta = 0; vuelta < 3; vuelta++) for (const n of ns) await n.sincronizar()
      convergen(nube, ...ns)
      for (const [clave, valor] of esperado) {
        const [t, id, campo] = clave.split('/')
        expect(nube.datos(t as TablaSync, id)?.[campo], clave).toBe(valor)
      }
      for (const n of ns) expect(n.choques, n.nombre).toEqual([])
    })
  }
})
