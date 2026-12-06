import { db, registrar } from '../db'
import type { Categoria, Combate, KataEstado, Pantalla } from '../types'
import { actualizarCombate, llaveTerminada } from './kumite'

/** Aplica un cambio sobre la versión más reciente de la categoría (evita pisar clics rápidos). */
export async function mutarCategoria(id: string, fn: (c: Categoria) => Categoria | undefined) {
  return db.transaction('rw', db.categorias, async () => {
    const c = await db.categorias.get(id)
    if (!c) return
    const nueva = fn(c)
    if (nueva) await db.categorias.put({ ...nueva, actualizado: Date.now() })
    return nueva
  })
}

export async function mutarCombate(catId: string, combateId: string, fn: (c: Combate) => Combate) {
  return mutarCategoria(catId, (cat) => {
    if (!cat.llave) return
    const actual = cat.llave.combates.find((x) => x.id === combateId)
    if (!actual) return
    const nuevo = fn(actual)
    if (nuevo === actual) return
    const llave = actualizarCombate(cat.llave, nuevo)
    const estado = llaveTerminada(llave) ? 'terminada' : 'en_curso'
    return { ...cat, llave, estado }
  })
}

export async function mutarKata(catId: string, fn: (k: KataEstado) => KataEstado) {
  return mutarCategoria(catId, (cat) => {
    if (!cat.kata) return
    const kata = fn(cat.kata)
    return { ...cat, kata, estado: kata.fase === 'podio' ? 'terminada' : 'en_curso' }
  })
}

export async function setPantalla(tatami: number, torneoId: string, cambios: Partial<Pantalla>) {
  // En una transacción: si dos partes de la mesa escriben a la vez, la segunda ve lo que guardó la primera.
  await db.transaction('rw', db.pantallas, async () => {
    const actual = await db.pantallas.get(tatami)
    const base: Pantalla = actual && actual.torneoId === torneoId ? actual : { tatami, torneoId, espejo: false, actualizado: 0 }
    await db.pantallas.put({ ...base, ...cambios, actualizado: Date.now() })
  })
}

export function log(torneoId: string, tatami: number, categoriaId: string, tipo: string, detalle: string) {
  void registrar({ torneoId, tatami, categoriaId, tipo, detalle })
}
