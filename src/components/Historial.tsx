import { useState } from 'react'
import { db, registrar } from '../db'
import { nombreCompleto } from '../logic/categorias'
import { mutarCategoria } from '../logic/mesa'
import { borradosDe, versionesDe, type VersionGuardada } from '../nube/historial'
import type { Categoria, Competidor } from '../types'

const cuando = (t: number) =>
  new Date(t).toLocaleString('es-AR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' })

const ESTADOS: Record<string, string> = { pendiente: 'sin empezar', en_curso: 'en curso', terminada: 'terminada' }

/** Resumen corto de cómo estaba una categoría, para reconocer la versión buscada. */
export function resumenCategoria(c: Categoria): string {
  const partes = [ESTADOS[c.estado] ?? c.estado, c.tatami ? `tatami ${c.tatami}` : 'sin tatami']
  if (c.llave) {
    const reales = c.llave.combates.filter((x) => x.metodo !== 'bye')
    partes.push(`${reales.filter((x) => x.estado === 'terminado').length} combates terminados`)
    const enCurso = reales.find((x) => x.estado === 'en_curso')
    if (enCurso) partes.push(`uno en curso (${enCurso.puntos.shiro}-${enCurso.puntos.aka})`)
  }
  if (c.kata) partes.push(`${c.kata.resultados.length} de ${c.kata.orden.length} con notas`)
  return partes.join(' · ')
}

/** Dentro del detalle de una categoría: versiones anteriores guardadas en la nube. */
export function VersionesCategoria({ cat }: { cat: Categoria }) {
  const [lista, setLista] = useState<VersionGuardada<Categoria>[]>()
  const [msg, setMsg] = useState<{ ok: boolean; texto: string }>()
  const [cargando, setCargando] = useState(false)

  async function cargar() {
    setCargando(true)
    setMsg(undefined)
    try {
      setLista(await versionesDe<Categoria>('categorias', cat.id))
    } catch (e) {
      setMsg({ ok: false, texto: e instanceof Error ? e.message : 'No se pudo leer el historial (¿hay internet?).' })
    } finally {
      setCargando(false)
    }
  }

  async function restaurar(v: VersionGuardada<Categoria>) {
    if (!confirm(`¿Volver «${cat.nombre}» a como estaba el ${cuando(v.cuando)}?\n\n${resumenCategoria(v.datos)}\n\nLo de ahora queda guardado en el historial.`)) return
    // Parte de la versión de la nube que tiene esta notebook: se sube como un cambio más.
    await mutarCategoria(cat.id, (x) => ({ ...v.datos, version: x.version }))
    await registrar({ torneoId: cat.torneoId, tatami: cat.tatami, categoriaId: cat.id, tipo: 'correccion', detalle: `${cat.nombre}: restaurada la versión del ${cuando(v.cuando)}` })
    setMsg({ ok: true, texto: `Listo: restaurada la versión del ${cuando(v.cuando)}` })
    setLista(undefined)
  }

  return (
    <div style={{ marginTop: 12 }}>
      <div className="between">
        <span className="lbl" style={{ margin: 0 }}>Versiones anteriores</span>
        <button className="btn btn-sm" disabled={cargando} onClick={() => (lista ? setLista(undefined) : void cargar())}>
          {cargando ? 'Buscando…' : lista ? 'Ocultar' : 'Ver versiones anteriores'}
        </button>
      </div>
      {msg && <div className={msg.ok ? 'ok' : 'err'} style={{ fontSize: 13 }}>{msg.texto}</div>}
      {lista && lista.length === 0 && <div className="muted" style={{ fontSize: 13 }}>Todavía no hay versiones anteriores en la nube.</div>}
      {lista && lista.length > 0 && (
        <table className="tbl" style={{ marginTop: 6 }}>
          <tbody>
            <tr>
              <td className="gold">Ahora</td>
              <td className="muted" style={{ fontSize: 13 }}>{resumenCategoria(cat)}</td>
              <td />
            </tr>
            {lista.map((v) => (
              <tr key={v.id}>
                <td>{cuando(v.cuando)}</td>
                <td className="muted" style={{ fontSize: 13 }}>{resumenCategoria(v.datos)}</td>
                <td style={{ textAlign: 'right' }}>
                  <button className="btn btn-sm" onClick={() => void restaurar(v)}>Restaurar</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  )
}

/** Debajo del panel: categorías y competidores borrados, para recuperarlos. */
export function Borrados({ torneoId }: { torneoId: string }) {
  const [lista, setLista] = useState<VersionGuardada<Categoria | Competidor>[]>()
  const [msg, setMsg] = useState<{ ok: boolean; texto: string }>()
  const [cargando, setCargando] = useState(false)

  async function cargar() {
    setCargando(true)
    setMsg(undefined)
    try {
      const todos = await borradosDe(torneoId)
      // Lo que ya se recuperó (o se volvió a crear) no se muestra.
      const siguen = await Promise.all(todos.map(async (v) => !(await db.table(v.tabla).get(v.filaId))))
      setLista(todos.filter((_, i) => siguen[i]))
    } catch (e) {
      setMsg({ ok: false, texto: e instanceof Error ? e.message : 'No se pudo leer el historial (¿hay internet?).' })
    } finally {
      setCargando(false)
    }
  }

  const nombre = (v: VersionGuardada<Categoria | Competidor>) =>
    v.tabla === 'categorias' ? (v.datos as Categoria).nombre : nombreCompleto(v.datos as Competidor)

  async function recuperar(v: VersionGuardada<Categoria | Competidor>) {
    // Sin versión: se sube como fila nueva.
    await db.table(v.tabla).put({ ...v.datos, version: undefined, actualizado: Date.now() })
    await registrar({ torneoId, tipo: 'correccion', detalle: `Recuperado: ${nombre(v)}` })
    setMsg({ ok: true, texto: `Recuperado: ${nombre(v)}` })
    setLista((l) => l?.filter((x) => x.id !== v.id))
  }

  return (
    <div className="card">
      <div className="between">
        <div>
          <span className="lbl" style={{ margin: 0 }}>Borrados</span>
          <div className="muted" style={{ fontSize: 13 }}>Categorías y competidores que se borraron en cualquier notebook. Se pueden recuperar.</div>
        </div>
        <button className="btn btn-sm" disabled={cargando} onClick={() => (lista ? setLista(undefined) : void cargar())}>
          {cargando ? 'Buscando…' : lista ? 'Ocultar' : 'Ver borrados'}
        </button>
      </div>
      {msg && <div className={msg.ok ? 'ok' : 'err'} style={{ fontSize: 13 }}>{msg.texto}</div>}
      {lista && lista.length === 0 && <div className="muted" style={{ fontSize: 13 }}>No hay nada borrado para recuperar.</div>}
      {lista && lista.length > 0 && (
        <table className="tbl" style={{ marginTop: 6 }}>
          <tbody>
            {lista.map((v) => (
              <tr key={v.id}>
                <td>{cuando(v.cuando)}</td>
                <td className="muted">{v.tabla === 'categorias' ? 'Categoría' : 'Competidor'}</td>
                <td>{nombre(v)}</td>
                <td style={{ textAlign: 'right' }}>
                  <button className="btn btn-sm" onClick={() => void recuperar(v)}>Recuperar</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  )
}
