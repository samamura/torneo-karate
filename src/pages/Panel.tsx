import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect, useRef, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { Cargando, Metrica, Topbar } from '../components/Comunes'
import { db } from '../db'
import { sonidoFin, useCategorias, useCompetidores, useTorneo } from '../hooks'
import { nombreCompleto } from '../logic/categorias'
import { exportarHojas } from '../logic/excel'
import { clasificacionGeneral, nombreRondaKata, puestos, rondasTotales } from '../logic/kata'
import { combateActual, nombreRonda } from '../logic/kumite'
import { log, mutarCategoria } from '../logic/mesa'
import { avance, medallero, minutosEstimados, podioCategoria } from '../logic/resultados'
import { exportarPaquete, importarPaquete } from '../logic/torneo'
import { recalcular } from '../logic/kumite'
import { VistaLlave } from './MesaKumite'
import { TarjetaNube, linkPantalla } from '../components/Nube'
import { estaEnNube } from '../nube/salida'
import { pedirPersistencia, reintentarPersistencia } from '../logic/persistencia'
import { Borrados, VersionesCategoria } from '../components/Historial'
import { abiertasPorTatami, escuchar, usePresentes, type Presente } from '../nube/presencia'
import type { Categoria, Competidor, Torneo } from '../types'

export default function Panel() {
  const { id } = useParams()
  const torneo = useTorneo(id)
  const cats = useCategorias(id)
  const comps = useCompetidores(id)
  const eventos = useLiveQuery(() => (id ? db.eventos.where('torneoId').equals(id).reverse().limit(200).toArray() : []), [id])
  const [sel, setSel] = useState<string>()
  const [detalle, setDetalle] = useState<string>()
  const [msg, setMsg] = useState<{ ok: boolean; texto: string }>()
  const archivo = useRef<HTMLInputElement>(null)
  const [persistente, setPersistente] = useState<boolean>()
  useEffect(() => void pedirPersistencia().then(setPersistente), [])
  const enNube = !!id && estaEnNube(id)
  useEffect(() => (id && enNube ? escuchar(id) : undefined), [id, enNube])
  const presentes = usePresentes(enNube ? id : undefined)
  const abiertas = abiertasPorTatami(presentes)
  // Emergencias médicas: de las mesas de otras notebooks (nube) y de las de esta notebook.
  const pantallasLocales = useLiveQuery(() => db.pantallas.toArray(), [])
  const emergencias = new Map<number, number>()
  for (const p of presentes) if (p.emergencia && p.tatami) emergencias.set(p.tatami, p.emergencia)
  for (const p of pantallasLocales ?? []) if (p.emergencia && p.torneoId === id) emergencias.set(p.tatami, p.emergencia)
  const claveEmergencias = [...emergencias.keys()].sort().join()
  const emergenciasAntes = useRef('')
  useEffect(() => {
    // Suena cuando aparece una emergencia nueva.
    const nuevas = claveEmergencias.split(',').filter((k) => k && !emergenciasAntes.current.split(',').includes(k))
    emergenciasAntes.current = claveEmergencias
    if (nuevas.length) sonidoFin()
  }, [claveEmergencias])
  if (!torneo || !cats || !comps) return <Cargando />

  const porId = new Map(comps.map((c) => [c.id, c]))
  const nombre = (cid?: string) => nombreCompleto(cid ? porId.get(cid) : undefined)
  const cuenta = (catId: string) => comps.filter((c) => c.categoriaIds.includes(catId)).length
  const conComp = cats.filter((c) => cuenta(c.id) > 0)
  const terminadas = conComp.filter((c) => c.estado === 'terminada').length
  const sinAsignar = conComp.filter((c) => !c.tatami || c.tatami > torneo.tatamis)
  const sinCategoria = comps.filter((c) => c.categoriaIds.length === 0)
  const solitarias = conComp.filter((c) => cuenta(c.id) === 1 && c.estado === 'pendiente')
  const sinLlave = conComp.filter((c) => !c.llave && !c.kata)
  const correcciones = (eventos ?? []).filter((e) => e.tipo === 'correccion').slice(0, 3)
  const importaciones = (eventos ?? []).filter((e) => e.tipo === 'importar')
  const conflictos = (eventos ?? []).filter((e) => e.tipo === 'conflicto').slice(0, 3)
  const duplicadas = [...abiertas].filter(([, v]) => v.length > 1).map(([n]) => n)
  const restanteMin = conComp.filter((c) => c.estado !== 'terminada').reduce((s, c) => s + minutosEstimados(c, torneo, cuenta(c.id)), 0)
  const tatamis = Array.from({ length: torneo.tatamis }, (_, i) => i + 1)
  const med = medallero(cats, comps)

  async function importar(f?: File) {
    if (!f) return
    try {
      const r = await importarPaquete(f)
      setMsg({ ok: true, texto: `Resultados importados: ${r.actualizadas} categorías actualizadas.` })
    } catch (e) {
      setMsg({ ok: false, texto: e instanceof Error ? e.message : 'No se pudo importar.' })
    }
  }

  return (
    <>
      <Topbar torneo={torneo} sub={`Panel del organizador · ${torneo.fecha.split('-').reverse().join('/')}${torneo.sede ? ' · ' + torneo.sede : ''}`} volver="/" />
      <div className="page stack">
        {[...emergencias].sort((a, b) => a[0] - b[0]).map(([n, desde]) => (
          <div
            key={n}
            role="alert"
            style={{ padding: '14px 18px', borderRadius: 10, background: 'rgba(220, 38, 38, 0.25)', border: '2px solid #ef4444', color: '#fecaca', fontWeight: 700, fontSize: 20, animation: 'parpadeo 1s step-start 3' }}
          >
            ✚ EMERGENCIA MÉDICA en el tatami {n} ({hora(desde)})
            <div style={{ fontSize: 13, fontWeight: 400 }}>El aviso se va cuando la mesa la marca como resuelta.</div>
          </div>
        ))}
        <div className="between">
          <div className="row">
            <Link className="btn" to={`/t/${torneo.id}/config`}>Configurar</Link>
            <Link className="btn" to={`/t/${torneo.id}/llaves`}>Imprimir llaves</Link>
          </div>
          <div className="row">
            <button className="btn" onClick={() => exportarPaquete(torneo.id)} title="Para cargar el torneo en las notebooks de las mesas">Exportar paquete para mesas</button>
            <button className="btn" onClick={() => archivo.current?.click()}>Importar resultados de una mesa</button>
            <button className="btn btn-gold" onClick={() => exportarResultados(torneo, cats, comps)}>Exportar resultados (Excel)</button>
            <input ref={archivo} type="file" accept=".json" hidden onChange={(e) => (importar(e.target.files?.[0]), (e.target.value = ''))} />
          </div>
        </div>
        {msg && <div className={msg.ok ? 'ok' : 'err'}>{msg.texto}</div>}

        <TarjetaNube torneo={torneo} />

        <div className="grid4">
          <Metrica titulo="Categorías" valor={`${terminadas} / ${conComp.length}`} nota="terminadas" color="var(--gold-light)" />
          <Metrica titulo="Competidores" valor={comps.length} nota={sinCategoria.length ? `${sinCategoria.length} sin categoría` : 'todos con categoría'} />
          <Metrica titulo="Tatamis" valor={torneo.tatamis} nota={importaciones[0] ? `Última importación: ${hora(importaciones[0].t)}` : 'Datos de esta notebook'} />
          <Metrica titulo="Tiempo restante" valor={restanteMin ? `≈ ${Math.floor(restanteMin / 60)} h ${restanteMin % 60} m` : '—'} nota="estimado, repartido entre tatamis" />
        </div>

        <span className="lbl" style={{ marginTop: 6 }}>Tatamis</span>
        <div style={{ display: 'grid', gridTemplateColumns: `repeat(${Math.min(torneo.tatamis, 2)}, minmax(0, 1fr))`, gap: 10 }}>
          {tatamis.map((n) => (
            <TarjetaTatami
              key={n}
              n={n}
              torneo={torneo}
              cats={conComp.filter((c) => c.tatami === n)}
              nombre={nombre}
              importado={importaciones.find((e) => e.detalle.includes(`tatami ${n}:`))?.t}
              abiertas={enNube ? (abiertas.get(n) ?? []) : undefined}
              asignando={sel}
              onAsignar={async () => {
                if (!sel) return
                const max = cats.filter((c) => c.tatami === n).reduce((m, c) => Math.max(m, c.orden), 0)
                await db.categorias.update(sel, { tatami: n, orden: max + 1, actualizado: Date.now() })
                setMsg({ ok: true, texto: `${cats.find((c) => c.id === sel)?.nombre} asignada al tatami ${n}. Si la mesa está en otra notebook, pasale el paquete actualizado.` })
                setSel(undefined)
              }}
            />
          ))}
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1.1fr) minmax(0,1fr)', gap: 10 }}>
          <div className="stack">
            <div className="card">
              <div className="between" style={{ marginBottom: 6 }}>
                <span className="lbl" style={{ margin: 0 }}>Categorías sin asignar</span>
                <span className="muted" style={{ fontSize: 12 }}>{sinAsignar.length}</span>
              </div>
              {sinAsignar.length === 0 && <div className="ok" style={{ fontSize: 14 }}>Todas las categorías tienen tatami.</div>}
              {sinAsignar.map((c) => (
                <button
                  key={c.id}
                  className={`btn${sel === c.id ? ' btn-sel' : ''}`}
                  style={{ width: '100%', justifyContent: 'space-between', marginBottom: 4 }}
                  onClick={() => setSel(sel === c.id ? undefined : c.id)}
                >
                  <span>{c.nombre}</span>
                  <span className="muted">{cuenta(c.id)} comp.</span>
                </button>
              ))}
              {sel && <div className="muted" style={{ fontSize: 13 }}>Ahora tocá «Asignar aquí» en un tatami.</div>}
            </div>
            <div className="card">
              <span className="lbl">Resultados por categoría</span>
              <table className="tbl">
                <tbody>
                  {conComp.map((c) => {
                    const a = avance(c)
                    return (
                      <tr key={c.id}>
                        <td>{c.nombre}</td>
                        <td className="muted" style={{ fontSize: 13 }}>{c.tatami ? `T${c.tatami}` : '—'}</td>
                        <td style={{ fontSize: 13 }}>
                          <span className={`pill ${c.estado === 'terminada' ? 'pill-ok' : c.estado === 'en_curso' ? 'pill-warn' : 'pill-muted'}`}>
                            {c.estado === 'terminada' ? 'Terminada' : c.estado === 'en_curso' ? `${a.hechos}/${a.total}` : 'Pendiente'}
                          </span>
                        </td>
                        <td style={{ textAlign: 'right' }}>
                          <button className="btn btn-sm" onClick={() => setDetalle(detalle === c.id ? undefined : c.id)}>{detalle === c.id ? 'Cerrar' : 'Ver detalle'}</button>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </div>
          <div className="stack">
            <div className="card">
              <span className="lbl">Alertas</span>
              <div className="stack" style={{ gap: 6, fontSize: 14 }}>
                {persistente === false && (
                  <div className="warn">
                    ⚠ El navegador podría borrar los datos de esta notebook si se queda sin espacio en el disco. Instalá la app (botón de instalar en la barra de direcciones) y{' '}
                    <button className="btn btn-sm" onClick={() => void reintentarPersistencia().then(setPersistente)}>volvé a pedir permiso</button>
                    . Mientras tanto, exportá un respaldo de vez en cuando.
                  </div>
                )}
                {sinLlave.length > 0 && <div className="warn">⚠ {sinLlave.length} categorías sin llave: generalas en Configurar → paso 5.</div>}
                {solitarias.map((c) => <div key={c.id} className="muted">● {c.nombre} tiene 1 competidor: conviene fusionarla.</div>)}
                {sinCategoria.length > 0 && <div className="warn">⚠ {sinCategoria.length} competidores sin categoría.</div>}
                {cats.filter((c) => c.kata?.fase === 'hantei' || c.kata?.fase.startsWith('desempate')).map((c) => (
                  <div key={c.id} className="err">● T{c.tatami}: desempate en curso en {c.nombre}.</div>
                ))}
                {correcciones.map((e) => <div key={e.id} className="muted">✎ {hora(e.t)} · {e.detalle}</div>)}
                {conflictos.map((e) => <div key={e.id} className="warn">⇄ {hora(e.t)} · {e.detalle}</div>)}
                {duplicadas.map((n) => <div key={n} className="err">⚠ El tatami {n} está abierto en {abiertas.get(n)!.length} lugares a la vez: los resultados se pueden mezclar.</div>)}
                {sinLlave.length + solitarias.length + sinCategoria.length + correcciones.length + conflictos.length + duplicadas.length === 0 && persistente !== false && <div className="ok">Sin alertas.</div>}
              </div>
            </div>
            <div className="card">
              <span className="lbl">Medallero por dojo</span>
              {med.length === 0 ? (
                <div className="muted" style={{ fontSize: 14 }}>Todavía no hay categorías terminadas.</div>
              ) : (
                <table className="tbl">
                  <thead>
                    <tr><th>Dojo</th><th style={{ textAlign: 'center' }}>Oro</th><th style={{ textAlign: 'center' }}>Plata</th><th style={{ textAlign: 'center' }}>Bronce</th></tr>
                  </thead>
                  <tbody>
                    {med.map((m) => (
                      <tr key={m.club}>
                        <td>{m.club}</td>
                        <td style={{ textAlign: 'center' }} className="gold">{m.oro}</td>
                        <td style={{ textAlign: 'center' }}>{m.plata}</td>
                        <td style={{ textAlign: 'center' }}>{m.bronce}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        </div>

        {detalle && <DetalleCategoria cat={cats.find((c) => c.id === detalle)!} torneo={torneo} nombre={nombre} />}
        {estaEnNube(torneo.id) && <Borrados torneoId={torneo.id} />}
      </div>
    </>
  )
}

const hora = (t: number) => new Date(t).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' })

function TarjetaTatami({ n, torneo, cats, nombre, importado, abiertas, asignando, onAsignar }: {
  n: number
  torneo: Torneo
  cats: Categoria[]
  nombre: (id?: string) => string
  importado?: number
  abiertas?: Presente[] // con nube: ventanas que tienen abierta esta mesa

  asignando?: string
  onAsignar: () => void
}) {
  const ordenadas = [...cats].sort((a, b) => a.orden - b.orden)
  const actual = ordenadas.find((c) => c.estado === 'en_curso') ?? ordenadas.find((c) => c.estado === 'pendiente')
  const despues = ordenadas.filter((c) => c.estado !== 'terminada' && c.id !== actual?.id)
  const a = actual ? avance(actual) : undefined
  let ahora = ''
  if (actual?.llave) {
    const c = combateActual(actual.llave)
    ahora = c ? `${nombreRonda(actual.llave, c.ronda)}: ${nombre(c.shiro)} vs ${nombre(c.aka)}` : 'Llave terminada'
  } else if (actual?.kata) {
    const k = actual.kata
    const rr = nombreRondaKata(k)
    ahora = (rr && k.fase !== 'podio' ? `${rr} · ` : '') +
      (k.fase === 'hantei' ? 'Hantei en curso' : k.fase.startsWith('desempate') ? 'Ronda de desempate' : k.fase === 'clasificados' ? 'Clasificados listos para la ronda siguiente' : k.fase === 'podio' ? 'Terminada' : `En turno: ${nombre(k.orden[k.actual])}`)
  }
  const terminadas = cats.filter((c) => c.estado === 'terminada').length
  return (
    <div className="card">
      <div className="between">
        <span className="bb gold" style={{ fontSize: 24 }}>Tatami {n}</span>
        {abiertas ? (
          <span className={`pill ${abiertas.length > 1 ? 'pill-warn' : abiertas.length ? 'pill-ok' : 'pill-muted'}`}>
            {abiertas.length > 1 ? `⚠ Abierta en ${abiertas.length} lugares` : abiertas.length ? 'Mesa abierta' : 'Mesa cerrada'}
          </span>
        ) : (
          <span className={`pill ${importado ? 'pill-ok' : 'pill-muted'}`}>{importado ? `Importado ${hora(importado)}` : 'En esta notebook'}</span>
        )}
      </div>
      {actual ? (
        <>
          <div style={{ fontWeight: 700, fontSize: 16 }}>{actual.nombre}</div>
          <div className="bar"><i style={{ width: `${a && a.total ? Math.round((a.hechos / a.total) * 100) : 0}%` }} /></div>
          <div className="between" style={{ fontSize: 14 }}>
            <span className={ahora.includes('desempate') || ahora.includes('Hantei') ? 'err' : ''}>{ahora}</span>
            <span className="muted">{a?.hechos}/{a?.total}</span>
          </div>
        </>
      ) : (
        <div className="muted" style={{ fontSize: 14 }}>{cats.length ? 'Todas las categorías terminadas.' : 'Sin categorías asignadas.'}</div>
      )}
      <div className="muted" style={{ fontSize: 13, marginTop: 4 }}>
        Después: {despues.length ? despues.slice(0, 3).map((c) => c.nombre).join(' · ') + (despues.length > 3 ? ` y ${despues.length - 3} más` : '') : '—'}
      </div>
      <div className="between" style={{ marginTop: 8 }}>
        <span className="muted" style={{ fontSize: 12 }}>{terminadas}/{cats.length} categorías terminadas</span>
        <div className="row">
          {asignando ? (
            <button className="btn btn-gold btn-sm" onClick={onAsignar}>Asignar aquí</button>
          ) : (
            <>
              <button className="btn btn-sm" onClick={() => window.open(`/t/${torneo.id}/pantalla/${n}`, `publico-${n}`, 'popup,width=1280,height=720')}>Pantalla</button>
              {estaEnNube(torneo.id) && (
                <button className="btn btn-sm" title="Para abrir la pantalla del público en cualquier TV, tablet o celular con internet" onClick={() => void navigator.clipboard.writeText(linkPantalla(torneo.id, n)).then(() => alert(`Link copiado:\n${linkPantalla(torneo.id, n)}`))}>
                  Copiar link
                </button>
              )}
              <Link className="btn btn-gold btn-sm" to={`/t/${torneo.id}/mesa/${n}`}>Abrir mesa</Link>
            </>
          )}
        </div>
      </div>
    </div>
  )
}

function DetalleCategoria({ cat, torneo, nombre }: { cat: Categoria; torneo: Torneo; nombre: (id?: string) => string }) {
  async function corregir(combateId: string) {
    const c = cat.llave!.combates.find((x) => x.id === combateId)!
    const sig = cat.llave!.combates.find((x) => x.ronda === c.ronda + 1 && x.idx === Math.floor(c.idx / 2))
    if (sig && sig.estado !== 'pendiente') return alert('No se puede corregir: el combate siguiente ya empezó.')
    const motivo = prompt(`Corregir ganador: pasa a ganar ${nombre(c.ganador === c.shiro ? c.aka : c.shiro)}. Motivo:`)
    if (!motivo) return
    await mutarCategoria(cat.id, (x) => {
      const combates = x.llave!.combates.map((y) => (y.id === combateId ? { ...y, ganador: y.ganador === y.shiro ? y.aka : y.shiro } : y))
      return { ...x, llave: recalcular({ ...x.llave!, combates }) }
    })
    log(torneo.id, cat.tatami ?? 0, cat.id, 'correccion', `${cat.nombre}: ganador corregido (${motivo})`)
  }
  return (
    <div className="card">
      <div className="between">
        <span className="bb gold" style={{ fontSize: 22 }}>{cat.nombre}</span>
        <span className="muted" style={{ fontSize: 13 }}>{cat.tatami ? `Tatami ${cat.tatami}` : 'Sin tatami'}</span>
      </div>
      {cat.llave && (
        <>
          <VistaLlave cat={cat} nombre={nombre} />
          <span className="lbl" style={{ marginTop: 12 }}>Corregir un resultado</span>
          <div className="row">
            {cat.llave.combates
              .filter((c) => c.estado === 'terminado' && c.metodo !== 'bye')
              .map((c) => (
                <button key={c.id} className="btn btn-sm" onClick={() => corregir(c.id)}>
                  {nombreRonda(cat.llave!, c.ronda)}: {nombre(c.shiro)} vs {nombre(c.aka)}
                </button>
              ))}
          </div>
        </>
      )}
      {cat.kata && (
        <table className="tbl" style={{ marginTop: 8 }}>
          <thead>
            <tr><th>Puesto</th><th>Competidor</th>{rondasTotales(cat.kata) > 1 && <th>Llegó a</th>}<th>Notas</th><th>Desempate</th><th style={{ textAlign: 'right' }}>Total</th></tr>
          </thead>
          <tbody>
            {clasificacionGeneral(cat.kata).map(({ r, puesto, ronda }) => (
              <tr key={r.competidorId}>
                <td>{puesto}.º</td>
                <td>{nombre(r.competidorId)}</td>
                {rondasTotales(cat.kata!) > 1 && <td className="muted">{nombreRondaKata(cat.kata!, ronda)}</td>}
                <td className="muted">{r.notas.join(' / ')}</td>
                <td className="muted" style={{ fontSize: 13 }}>
                  {r.metodo === 'Directo' ? '—' : r.metodo}
                  {r.rondasExtra.length > 0 && ` (${r.rondasExtra.map((n) => n.join('/')).join(' · ')})`}
                  {r.hantei && ` ${r.hantei.votos}/${r.hantei.total} votos`}
                </td>
                <td style={{ textAlign: 'right' }} className="gold">{r.calc.final.toFixed(2)}</td>
              </tr>
            ))}
            {cat.kata.orden.filter((cid) => !cat.kata!.resultados.some((r) => r.competidorId === cid)).map((cid) => (
              <tr key={cid}><td className="muted">—</td><td>{nombre(cid)}</td><td className="muted" colSpan={rondasTotales(cat.kata!) > 1 ? 4 : 3}>Pendiente</td></tr>
            ))}
          </tbody>
        </table>
      )}
      {estaEnNube(torneo.id) && <VersionesCategoria cat={cat} />}
    </div>
  )
}

function exportarResultados(t: Torneo, cats: Categoria[], comps: Competidor[]) {
  const porId = new Map(comps.map((c) => [c.id, c]))
  const res: (string | number)[][] = [['Categoría', 'Puesto', 'Competidor', 'Dojo', 'Detalle']]
  for (const c of cats) {
    for (const p of podioCategoria(c)) {
      const comp = porId.get(p.competidorId)
      const r = c.kata?.resultados.find((x) => x.competidorId === p.competidorId)
      res.push([c.nombre, p.puesto, nombreCompleto(comp), comp?.club ?? '', r ? r.calc.final.toFixed(2) + (r.metodo !== 'Directo' ? ` (${r.metodo})` : '') : ''])
    }
  }
  const kata: (string | number)[][] = [['Categoría', 'Ronda', 'Puesto', 'Competidor', 'Dojo', 'Notas', 'Total', 'Método', 'Rondas extra']]
  for (const c of cats.filter((x) => x.kata)) {
    const k = c.kata!
    const rondas = [...(k.anteriores ?? []).map((a) => a.resultados), k.resultados]
    rondas.forEach((resultados, i) => {
      for (const { r, puesto } of puestos(resultados)) {
        const comp = porId.get(r.competidorId)
        kata.push([c.nombre, nombreRondaKata(k, i) || 'Única', puesto, nombreCompleto(comp), comp?.club ?? '', r.notas.join(' / '), r.calc.final, r.metodo, r.rondasExtra.map((n) => n.join('/')).join(' · ')])
      }
    })
  }
  const kum: (string | number)[][] = [['Categoría', 'Ronda', 'Shiro', 'Aka', 'Puntos shiro', 'Puntos aka', 'Ganador', 'Método']]
  for (const c of cats.filter((x) => x.llave)) {
    for (const m of c.llave!.combates.filter((x) => x.estado === 'terminado' && x.metodo !== 'bye')) {
      kum.push([c.nombre, nombreRonda(c.llave!, m.ronda), nombreCompleto(porId.get(m.shiro!)), nombreCompleto(porId.get(m.aka!)), m.puntos.shiro, m.puntos.aka, nombreCompleto(porId.get(m.ganador!)), m.metodo ?? ''])
    }
  }
  const med: (string | number)[][] = [['Dojo', 'Oro', 'Plata', 'Bronce'], ...medallero(cats, comps).map((m) => [m.club, m.oro, m.plata, m.bronce])]
  exportarHojas(`${t.nombre.replace(/[^\w-]+/g, '_')}-resultados.xlsx`, [
    { nombre: 'Podios', filas: res },
    { nombre: 'Medallero', filas: med },
    { nombre: 'Kata', filas: kata },
    { nombre: 'Kumite', filas: kum },
  ])
}
