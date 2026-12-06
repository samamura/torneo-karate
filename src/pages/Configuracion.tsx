import { useRef, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { Cargando, Topbar } from '../components/Comunes'
import { db, uid } from '../db'
import { useCategorias, useCompetidores, useTorneo } from '../hooks'
import { CINTURONES, MODALIDADES, VARIABLES, combinaciones, nombreCompleto } from '../logic/categorias'
import { iniciarKata } from '../logic/kata'
import { descargarPlantilla, leerExcel } from '../logic/excel'
import { bloquear, hashClave, marcarDesbloqueado } from '../logic/clave'
import { minutosEstimados } from '../logic/resultados'
import { prepararCategorias, problemasCompetidor, reasignarCompetidores, regenerarCategorias, repartirTatamis } from '../logic/torneo'
import type { Categoria, Competidor, Jueces, Modalidad, Torneo, VariableClave } from '../types'

const PASOS = ['1 · Datos', '2 · Reglamento', '3 · Categorías', '4 · Competidores', '5 · Llaves y tatamis']

export default function Configuracion() {
  const { id } = useParams()
  const torneo = useTorneo(id)
  const cats = useCategorias(id)
  const comps = useCompetidores(id)
  const [paso, setPaso] = useState(0)
  if (!torneo || !cats || !comps) return <Cargando />
  const guardar = (cambios: Partial<Torneo>) => db.torneos.update(torneo.id, cambios)

  return (
    <>
      <Topbar torneo={torneo} titulo="Configurar torneo" sub={torneo.nombre} volver="/" />
      <div className="page">
        <div className="steps" role="tablist">
          {PASOS.map((p, i) => (
            <button key={p} role="tab" aria-selected={i === paso} className={`step${i === paso ? ' activo' : ''}`} onClick={() => setPaso(i)}>
              {p}
            </button>
          ))}
        </div>
        <div style={{ padding: '16px 0', minHeight: 380 }}>
          {paso === 0 && <Datos t={torneo} guardar={guardar} />}
          {paso === 1 && <Reglamento t={torneo} guardar={guardar} />}
          {paso === 2 && <Categorias t={torneo} cats={cats} comps={comps} guardar={guardar} />}
          {paso === 3 && <Competidores t={torneo} cats={cats} comps={comps} />}
          {paso === 4 && <LlavesTatamis t={torneo} cats={cats} comps={comps} guardar={guardar} />}
        </div>
        <div className="between" style={{ borderTop: '1px solid var(--border)', paddingTop: 12 }}>
          <button className="btn" disabled={paso === 0} onClick={() => setPaso(paso - 1)}>
            Anterior
          </button>
          <span className="muted" style={{ fontSize: 12 }}>
            Los cambios se guardan solos.
          </span>
          {paso < 4 ? (
            <button className="btn btn-gold" onClick={() => setPaso(paso + 1)}>
              Siguiente
            </button>
          ) : (
            <Link className="btn btn-gold" to={`/t/${torneo.id}`}>
              Ir al panel del torneo
            </Link>
          )}
        </div>
      </div>
    </>
  )
}

/* ───────────── Paso 1: datos ───────────── */

function achicarImagen(f: File): Promise<string> {
  return new Promise((ok, mal) => {
    const img = new Image()
    img.onload = () => {
      const lado = 400
      const esc = Math.min(1, lado / Math.max(img.width, img.height))
      const cv = document.createElement('canvas')
      cv.width = Math.round(img.width * esc)
      cv.height = Math.round(img.height * esc)
      cv.getContext('2d')!.drawImage(img, 0, 0, cv.width, cv.height)
      ok(cv.toDataURL('image/png'))
      URL.revokeObjectURL(img.src)
    }
    img.onerror = () => mal(new Error('No se pudo leer la imagen.'))
    img.src = URL.createObjectURL(f)
  })
}

function Datos({ t, guardar }: { t: Torneo; guardar: (c: Partial<Torneo>) => void }) {
  return (
    <div className="stack">
      <div className="grid2">
        <label>
          <span className="lbl">Nombre del torneo</span>
          <input className="full" value={t.nombre} onChange={(e) => guardar({ nombre: e.target.value })} />
        </label>
        <label>
          <span className="lbl">Fecha</span>
          <input className="full" type="date" value={t.fecha} onChange={(e) => guardar({ fecha: e.target.value })} />
        </label>
        <label>
          <span className="lbl">Sede</span>
          <input className="full" value={t.sede} onChange={(e) => guardar({ sede: e.target.value })} />
        </label>
        <label>
          <span className="lbl">Cantidad de tatamis</span>
          <input
            className="full"
            type="number"
            min={1}
            max={12}
            value={t.tatamis}
            onChange={(e) => guardar({ tatamis: Math.max(1, Math.min(12, parseInt(e.target.value) || 1)) })}
          />
        </label>
      </div>
      <div className="grid2">
        <SubirLogo titulo="Logo del dojo" valor={t.logoDojo} onCambio={(v) => guardar({ logoDojo: v })} />
        <SubirLogo titulo="Logo del torneo" valor={t.logoTorneo} onCambio={(v) => guardar({ logoTorneo: v })} />
      </div>
      <p className="muted" style={{ fontSize: 13, margin: 0 }}>
        Los logos aparecen en el marcador de kumite (el del torneo, al centro), en la barra superior de kata y en el podio.
      </p>
      <Contrasena t={t} guardar={guardar} />
    </div>
  )
}

function Contrasena({ t, guardar }: { t: Torneo; guardar: (c: Partial<Torneo>) => void }) {
  const [nueva, setNueva] = useState('')
  const [repetir, setRepetir] = useState('')
  const [msg, setMsg] = useState<{ ok: boolean; texto: string }>()
  async function guardarClave() {
    if (nueva.length < 4) return setMsg({ ok: false, texto: 'Usá al menos 4 caracteres.' })
    if (nueva !== repetir) return setMsg({ ok: false, texto: 'Las dos contraseñas no coinciden.' })
    const h = await hashClave(t.id, nueva)
    marcarDesbloqueado(t.id, h) // quien la pone no tiene que escribirla de nuevo
    guardar({ claveHash: h })
    setNueva('')
    setRepetir('')
    setMsg({ ok: true, texto: 'Contraseña guardada.' })
  }
  return (
    <div className="card stack">
      <div className="between">
        <div style={{ fontWeight: 700 }}>Contraseña del torneo</div>
        <span className={`pill ${t.claveHash ? 'pill-ok' : 'pill-muted'}`}>{t.claveHash ? 'Activada' : 'Sin contraseña'}</span>
      </div>
      <div className="muted" style={{ fontSize: 13 }}>
        Se pide al abrir el panel, la configuración y las mesas, en esta notebook y en las que importen el paquete. La pantalla del público no la pide.
        Si se olvida no se puede recuperar: anotala.
      </div>
      <div className="row">
        <input type="password" autoComplete="new-password" aria-label="Contraseña nueva" placeholder={t.claveHash ? 'Nueva contraseña' : 'Contraseña'} value={nueva} onChange={(e) => { setNueva(e.target.value); setMsg(undefined) }} />
        <input type="password" autoComplete="new-password" aria-label="Repetir contraseña" placeholder="Repetir" value={repetir} onChange={(e) => { setRepetir(e.target.value); setMsg(undefined) }} onKeyDown={(e) => e.key === 'Enter' && void guardarClave()} />
        <button className="btn btn-gold" onClick={guardarClave}>{t.claveHash ? 'Cambiar' : 'Guardar'}</button>
        {t.claveHash && (
          <button
            className="btn"
            onClick={() => {
              if (!confirm('¿Quitar la contraseña? Cualquiera podrá abrir el panel y las mesas.')) return
              bloquear(t.id)
              guardar({ claveHash: undefined })
              setMsg({ ok: true, texto: 'Contraseña quitada.' })
            }}
          >
            Quitar
          </button>
        )}
      </div>
      {msg && <div className={msg.ok ? 'ok' : 'err'} style={{ fontSize: 13 }}>{msg.texto}</div>}
    </div>
  )
}

function SubirLogo({ titulo, valor, onCambio }: { titulo: string; valor?: string; onCambio: (v?: string) => void }) {
  const ref = useRef<HTMLInputElement>(null)
  const [error, setError] = useState('')
  return (
    <div className="card row">
      {valor ? <img className="logo" style={{ width: 64, height: 64 }} src={valor} alt="" /> : <div className="logo bb" style={{ width: 64, height: 64, borderStyle: 'dashed' }}>Logo</div>}
      <div>
        <div style={{ fontWeight: 700 }}>{titulo}</div>
        <div className="row" style={{ marginTop: 4 }}>
          <button className="btn btn-sm" onClick={() => ref.current?.click()}>
            Subir imagen
          </button>
          {valor && (
            <button className="btn btn-sm" onClick={() => onCambio(undefined)}>
              Quitar
            </button>
          )}
        </div>
        {error && <div className="err" style={{ fontSize: 13 }}>{error}</div>}
      </div>
      <input
        ref={ref}
        type="file"
        accept="image/*"
        hidden
        onChange={async (e) => {
          const f = e.target.files?.[0]
          e.target.value = ''
          if (!f) return
          try {
            setError('')
            onCambio(await achicarImagen(f))
          } catch (err) {
            setError(err instanceof Error ? err.message : 'Error al leer la imagen.')
          }
        }}
      />
    </div>
  )
}

/* ───────────── Paso 2: reglamento ───────────── */

function Reglamento({ t, guardar }: { t: Torneo; guardar: (c: Partial<Torneo>) => void }) {
  const presets = [60, 90, 120, 180]
  return (
    <div className="grid2">
      <div className="card stack">
        <div className="bb gold" style={{ fontSize: 22 }}>Kumite</div>
        <div>
          <span className="lbl">Duración por defecto</span>
          <div className="row">
            {presets.map((s) => (
              <button key={s} className={`btn${t.kumiteDuracion === s ? ' btn-sel' : ''}`} onClick={() => guardar({ kumiteDuracion: s })}>
                {Math.floor(s / 60)}:{String(s % 60).padStart(2, '0')}
              </button>
            ))}
            <label className="row" style={{ gap: 4 }}>
              <span className="muted" style={{ fontSize: 13 }}>Otra (seg)</span>
              <input
                type="number"
                min={10}
                style={{ width: 80 }}
                value={t.kumiteDuracion}
                onChange={(e) => guardar({ kumiteDuracion: Math.max(10, parseInt(e.target.value) || 60) })}
              />
            </label>
          </div>
        </div>
        <div>
          <span className="lbl">Puntuación</span>Puntos simples: clic suma 1, clic derecho resta 1.
        </div>
        <div>
          <span className="lbl">Penalizaciones</span>
          <span className="chip">Mubobi ×3</span>
          <span className="chip">Jogai ×4</span>
          <span className="chip">Atenai ×3</span>
        </div>
        <div className="muted" style={{ fontSize: 13 }}>La duración se puede cambiar por categoría (paso 3) y desde la mesa.</div>
      </div>
      <div className="card stack">
        <div className="bb gold" style={{ fontSize: 22 }}>Kata</div>
        <div>
          <span className="lbl">Jueces por defecto</span>
          <div className="row">
            {([3, 5] as Jueces[]).map((n) => (
              <button key={n} className={`btn${t.kataJueces === n ? ' btn-sel' : ''}`} onClick={() => guardar({ kataJueces: n })}>
                {n} jueces
              </button>
            ))}
          </div>
        </div>
        <ReglaKata jueces={t.kataJueces} />
        <div className="muted" style={{ fontSize: 13 }}>Los jueces y las rondas se pueden cambiar por categoría en el paso 3.</div>
        <RondasKata t={t} guardar={guardar} />
      </div>
    </div>
  )
}

const CORTES_POR_DEFECTO: Record<number, number[]> = { 1: [], 2: [4], 3: [8, 4] }

function RondasKata({ t, guardar }: { t: Torneo; guardar: (c: Partial<Torneo>) => void }) {
  const cortes = t.kataCortes ?? []
  const rondas = cortes.length + 1
  const setCorte = (i: number, v: number) => guardar({ kataCortes: cortes.map((c, j) => (j === i ? v : c)) })
  return (
    <div className="stack" style={{ gap: 8, borderTop: '1px solid var(--border)', paddingTop: 10 }}>
      <div>
        <span className="lbl">Rondas</span>
        <div className="row">
          {[1, 2, 3].map((n) => (
            <button key={n} className={`btn${rondas === n ? ' btn-sel' : ''}`} onClick={() => guardar({ kataCortes: CORTES_POR_DEFECTO[n] })}>
              {n === 1 ? '1 ronda' : `${n} rondas`}
            </button>
          ))}
        </div>
      </div>
      {cortes.map((c, i) => (
        <label key={i} className="row" style={{ gap: 8 }}>
          <span style={{ fontSize: 14 }}>Pasan a {i + 1 === cortes.length ? 'la final' : `la ronda ${i + 2}`}:</span>
          <input
            type="number"
            min={2}
            max={32}
            style={{ width: 70 }}
            value={c}
            onChange={(e) => setCorte(i, Math.max(2, Math.min(32, parseInt(e.target.value) || 2)))}
          />
          <span className="muted" style={{ fontSize: 13 }}>los mejores</span>
        </label>
      ))}
      {cortes.some((c, i) => i > 0 && c >= cortes[i - 1]) && (
        <div className="warn" style={{ fontSize: 13 }}>⚠ Cada ronda tiene que dejar pasar menos que la anterior.</div>
      )}
      {cortes.length > 0 && (
        <div className="muted" style={{ fontSize: 13, lineHeight: 1.5 }}>
          Cada ronda arranca de cero y sale primero el peor clasificado. En las rondas previas solo se desempata si el empate queda en el corte; la final
          desempata con las reglas de arriba. Si una categoría tiene menos competidores que los que pasan, esa ronda se saltea.
          Si las llaves ya están generadas, usá «Volver a sortear» en el paso 5 para aplicar el cambio.
        </div>
      )}
    </div>
  )
}

export function ReglaKata({ jueces }: { jueces: Jueces }) {
  return (
    <div style={{ fontSize: 14, lineHeight: 1.6 }}>
      {jueces === 3 ? (
        <>
          Se descarta la nota más alta y se suman las otras dos.
          <br />
          Desempate solo si el empate afecta al podio.
          <br />
          Criterio: total, luego nota válida más baja.
        </>
      ) : (
        <>
          Se descartan la nota más alta y la más baja y se suman las otras tres.
          <br />
          Desempate en todos los puestos.
          <br />
          Criterio: total, nota válida más baja, nota válida más alta.
        </>
      )}
      <br />
      Si sigue el empate: ronda extra. Con 3 o más empatados, otra ronda; con 2, hantei.
    </div>
  )
}

/* ───────────── Paso 3: categorías ───────────── */

function Categorias({ t, cats, comps, guardar }: { t: Torneo; cats: Categoria[]; comps: Competidor[]; guardar: (c: Partial<Torneo>) => Promise<unknown> | void }) {
  const [nuevoValor, setNuevoValor] = useState<Partial<Record<VariableClave, string>>>({})
  const [ocupado, setOcupado] = useState(false)
  const cuenta = (catId: string) => comps.filter((c) => c.categoriaIds.includes(catId)).length
  const previstas = combinaciones(t).length

  async function setVar(clave: VariableClave, cambios: Partial<Torneo['variables'][VariableClave]>) {
    await guardar({ variables: { ...t.variables, [clave]: { ...t.variables[clave], ...cambios } } })
  }
  async function generar() {
    setOcupado(true)
    const fresco = (await db.torneos.get(t.id))!
    await regenerarCategorias(fresco)
    setOcupado(false)
  }
  async function agregarManual() {
    const mod: Modalidad = 'Kata'
    const orden = cats.reduce((m, c) => Math.max(m, c.orden), 0) + 1
    await db.categorias.add({ id: uid(), torneoId: t.id, nombre: 'Nueva categoría', modalidad: mod, orden, estado: 'pendiente', manual: true, actualizado: Date.now() })
  }

  return (
    <div className="stack">
      <span className="lbl">Qué variables definen las categorías</span>
      <div className="row">
        <span className="btn btn-sel" title="Siempre se separa por modalidad">✓ Modalidad (obligatoria)</span>
        {VARIABLES.map((v) => (
          <button key={v.clave} className={`btn${t.variables[v.clave].activa ? ' btn-sel' : ''}`} onClick={() => setVar(v.clave, { activa: !t.variables[v.clave].activa })}>
            {t.variables[v.clave].activa ? '✓ ' : ''}
            {v.nombre}
            {v.soloKumite ? ' (solo kumite)' : ''}
          </button>
        ))}
      </div>
      {VARIABLES.filter((v) => t.variables[v.clave].activa).map((v) => (
        <div className="card row" key={v.clave} style={{ padding: '6px 10px' }}>
          <span className="lbl" style={{ margin: 0, minWidth: 90 }}>{v.nombre}</span>
          {t.variables[v.clave].valores.map((val) => (
            <span className="chip" key={val}>
              {val}
              <button
                className="btn btn-sm"
                style={{ border: 0, padding: '0 2px' }}
                aria-label={`Quitar ${val}`}
                onClick={() => setVar(v.clave, { valores: t.variables[v.clave].valores.filter((x) => x !== val) })}
              >
                ×
              </button>
            </span>
          ))}
          <form
            className="row"
            style={{ gap: 4 }}
            onSubmit={(e) => {
              e.preventDefault()
              const val = (nuevoValor[v.clave] ?? '').trim()
              if (!val || t.variables[v.clave].valores.includes(val)) return
              setVar(v.clave, { valores: [...t.variables[v.clave].valores, val] })
              setNuevoValor({ ...nuevoValor, [v.clave]: '' })
            }}
          >
            <input
              style={{ width: 120, padding: '3px 8px' }}
              placeholder={v.clave === 'edad' ? '18-34' : v.clave === 'peso' ? '-75' : 'Agregar'}
              value={nuevoValor[v.clave] ?? ''}
              onChange={(e) => setNuevoValor({ ...nuevoValor, [v.clave]: e.target.value })}
            />
            <button className="btn btn-sm">+</button>
          </form>
        </div>
      ))}
      <div className="muted" style={{ fontSize: 13 }}>
        Edad: rangos como «8-9», «+18» (18 o más) o «-7». Peso: límites como «-50» (hasta 50 kg) y «+70» (más de 70 kg).
      </div>
      <div className="card between">
        <span>
          <span className="bb gold" style={{ fontSize: 28 }}>{previstas}</span> categorías según estas variables · {cats.length} creadas
        </span>
        <div className="row">
          <button className="btn" onClick={agregarManual}>+ Categoría a mano</button>
          <button className="btn btn-gold" disabled={ocupado} onClick={generar}>
            {ocupado ? 'Generando…' : 'Crear / actualizar categorías'}
          </button>
        </div>
      </div>
      {cats.length > 0 && (
        <table className="tbl">
          <thead>
            <tr>
              <th>Categoría</th>
              <th>Modalidad</th>
              <th>Reglas de la categoría</th>
              <th style={{ textAlign: 'right' }}>Competidores</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {cats.map((c) => (
              <FilaCategoria key={c.id} c={c} t={t} n={cuenta(c.id)} />
            ))}
          </tbody>
        </table>
      )}
    </div>
  )
}

function FilaCategoria({ c, t, n }: { c: Categoria; t: Torneo; n: number }) {
  const upd = (cambios: Partial<Categoria>) => db.categorias.update(c.id, { ...cambios, actualizado: Date.now() })
  const sinEmpezar = c.estado === 'pendiente'
  const cortesTorneo = t.kataCortes ?? []
  const cortes = c.kataCortes ?? cortesTorneo
  // Si el orden de salida ya está generado y nadie compitió, se aplica enseguida.
  const setCortes = (kataCortes: number[] | undefined) =>
    upd({ kataCortes, ...(c.kata && c.kata.resultados.length === 0 && (c.kata.ronda ?? 0) === 0 ? { kata: iniciarKata(c.kata.orden, kataCortes ?? cortesTorneo) } : {}) })
  // La duración nueva se aplica a los combates de la llave que todavía no empezaron.
  const setDuracion = (s: number) =>
    upd({
      duracion: s,
      ...(c.llave
        ? { llave: { ...c.llave, combates: c.llave.combates.map((x) => (x.estado === 'pendiente' ? { ...x, reloj: { total: s, restante: s, corriendo: false } } : x)) } }
        : {}),
    })
  return (
    <tr>
      <td>
        {c.manual ? (
          <input value={c.nombre} onChange={(e) => upd({ nombre: e.target.value })} style={{ width: '100%' }} />
        ) : (
          c.nombre
        )}
      </td>
      <td>
        {c.manual ? (
          <select value={c.modalidad} onChange={(e) => upd({ modalidad: e.target.value as Modalidad })}>
            {MODALIDADES.map((m) => (
              <option key={m}>{m}</option>
            ))}
          </select>
        ) : (
          c.modalidad
        )}
      </td>
      <td>
        {c.modalidad === 'Kata' ? (
          <div className="row" style={{ gap: 6 }}>
            <select value={c.jueces ?? t.kataJueces} onChange={(e) => upd({ jueces: parseInt(e.target.value) as Jueces })} disabled={!sinEmpezar}>
              <option value={3}>3 jueces</option>
              <option value={5}>5 jueces</option>
            </select>
            <select
              value={c.kataCortes ? String(c.kataCortes.length + 1) : 'torneo'}
              disabled={!sinEmpezar}
              aria-label="Rondas de la categoría"
              onChange={(e) => setCortes(e.target.value === 'torneo' ? undefined : CORTES_POR_DEFECTO[parseInt(e.target.value)])}
            >
              <option value="torneo">Rondas como el torneo ({cortesTorneo.length + 1})</option>
              {[1, 2, 3].map((r) => (
                <option key={r} value={r}>{r === 1 ? '1 ronda' : `${r} rondas`}</option>
              ))}
            </select>
            {c.kataCortes &&
              cortes.map((k, i) => (
                <label key={i} className="row" style={{ gap: 3, fontSize: 13 }} title={`Cuántos pasan a ${i + 1 === cortes.length ? 'la final' : `la ronda ${i + 2}`}`}>
                  {i + 1 === cortes.length ? 'a la final' : `a ronda ${i + 2}`}:
                  <input
                    type="number"
                    min={2}
                    max={32}
                    style={{ width: 52, padding: '2px 4px' }}
                    value={k}
                    disabled={!sinEmpezar}
                    onChange={(e) => setCortes(cortes.map((x, j) => (j === i ? Math.max(2, Math.min(32, parseInt(e.target.value) || 2)) : x)))}
                  />
                </label>
              ))}
          </div>
        ) : (
          <select value={c.duracion ?? t.kumiteDuracion} onChange={(e) => setDuracion(parseInt(e.target.value))} aria-label="Duración de los combates">
            {[...new Set([60, 90, 120, 180, t.kumiteDuracion, c.duracion ?? t.kumiteDuracion])].sort((a, b) => a - b).map((s) => (
              <option key={s} value={s}>
                {Math.floor(s / 60)}:{String(s % 60).padStart(2, '0')}
              </option>
            ))}
          </select>
        )}
      </td>
      <td style={{ textAlign: 'right' }} className={n === 1 ? 'warn' : n === 0 ? 'muted' : ''}>
        {n}
      </td>
      <td style={{ textAlign: 'right' }}>
        {n === 0 && c.estado === 'pendiente' && (
          <button className="btn btn-sm" onClick={() => db.categorias.delete(c.id)}>
            Borrar
          </button>
        )}
      </td>
    </tr>
  )
}

/* ───────────── Paso 4: competidores ───────────── */

function Competidores({ t, cats, comps }: { t: Torneo; cats: Categoria[]; comps: Competidor[] }) {
  const ref = useRef<HTMLInputElement>(null)
  const [resumen, setResumen] = useState<{ ok: number; dup: number; avisos: string[] } | { error: string }>()
  const [form, setForm] = useState({ nombre: '', apellido: '', club: '', fechaNac: '', sexo: '', peso: '', graduacion: '', kata: true, kumite: false })
  const [verTodos, setVerTodos] = useState(false)
  const catNombre = (id: string) => cats.find((c) => c.id === id)?.nombre ?? '—'

  async function importar(f?: File) {
    if (!f) return
    try {
      const filas = await leerExcel(f)
      const clave = (c: { nombre: string; apellido: string; club: string }) => `${c.nombre}|${c.apellido}|${c.club}`.toLowerCase()
      const existentes = new Set(comps.map(clave))
      let ok = 0
      let dup = 0
      const avisos: string[] = []
      const nuevos: Competidor[] = []
      for (const f of filas) {
        if (existentes.has(clave(f.datos))) {
          dup++
          continue
        }
        existentes.add(clave(f.datos))
        nuevos.push({ ...f.datos, id: uid(), torneoId: t.id, categoriaIds: [] })
        ok++
        f.avisos.forEach((a) => avisos.push(`Fila ${f.fila} (${f.datos.nombre} ${f.datos.apellido}): ${a}`))
      }
      await db.competidores.bulkAdd(nuevos)
      await reasignarCompetidores(t)
      setResumen({ ok, dup, avisos })
    } catch (e) {
      setResumen({ error: e instanceof Error ? e.message : 'No se pudo leer el Excel.' })
    }
  }

  async function agregar(e: React.FormEvent) {
    e.preventDefault()
    if (!form.nombre.trim()) return
    const modalidades: Modalidad[] = [...(form.kata ? ['Kata' as const] : []), ...(form.kumite ? ['Kumite' as const] : [])]
    const peso = parseFloat(form.peso.replace(',', '.'))
    await db.competidores.add({
      id: uid(),
      torneoId: t.id,
      nombre: form.nombre.trim(),
      apellido: form.apellido.trim(),
      club: form.club.trim(),
      fechaNac: form.fechaNac || undefined,
      sexo: form.sexo || undefined,
      peso: Number.isNaN(peso) ? undefined : peso,
      graduacion: form.graduacion || undefined,
      modalidades,
      categoriaIds: [],
    })
    await reasignarCompetidores(t)
    setForm({ ...form, nombre: '', apellido: '', peso: '' })
  }

  const revisar = comps
    .map((c) => ({ c, problemas: problemasCompetidor(c, cats, t) }))
    .filter((x) => x.problemas.length > 0)
  const solitarias = cats.filter((c) => c.estado === 'pendiente' && comps.filter((x) => x.categoriaIds.includes(c.id)).length === 1)

  async function moverA(comp: Competidor, desde: string, hacia: string) {
    const ids = [...comp.categoriaIds.filter((x) => x !== desde), hacia]
    await db.competidores.update(comp.id, { categoriaIds: ids, asignacionManual: [...new Set([...(comp.asignacionManual ?? []), hacia])] })
  }

  return (
    <div className="stack">
      <div className="grid2">
        <div className="card stack">
          <span className="lbl">Importar planillas de los dojos</span>
          <div className="row">
            <button className="btn btn-gold" onClick={() => ref.current?.click()}>
              Cargar Excel
            </button>
            <button className="btn" onClick={descargarPlantilla}>
              Descargar plantilla
            </button>
            <input ref={ref} type="file" accept=".xlsx,.xls" hidden onChange={(e) => (importar(e.target.files?.[0]), (e.target.value = ''))} />
          </div>
          <div className="muted" style={{ fontSize: 12 }}>
            Columnas: Nombre, Apellido, Dojo, Fecha de nacimiento, Sexo, Peso, Graduación, Modalidades («Kata, Kumite»).
          </div>
        </div>
        <div className="card">
          <span className="lbl">Resultado</span>
          {!resumen && (
            <div style={{ fontSize: 14 }}>
              <span className="bb gold" style={{ fontSize: 28 }}>{comps.length}</span> competidores cargados
              {revisar.length > 0 && <span className="warn"> · {revisar.length} a revisar</span>}
            </div>
          )}
          {resumen && 'error' in resumen && <div className="err">{resumen.error}</div>}
          {resumen && 'ok' in resumen && (
            <div style={{ fontSize: 14, lineHeight: 1.7 }}>
              <span className="ok">✓ {resumen.ok} importados</span>
              {resumen.dup > 0 && <span className="muted"> · {resumen.dup} duplicados omitidos</span>}
              {resumen.avisos.map((a) => (
                <div className="warn" key={a}>{a}</div>
              ))}
            </div>
          )}
        </div>
      </div>

      {(revisar.length > 0 || solitarias.length > 0) && (
        <>
          <span className="lbl">A revisar</span>
          <div className="card">
            <table className="tbl">
              <tbody>
                {revisar.map(({ c, problemas }) => (
                  <tr key={c.id}>
                    <td>
                      {nombreCompleto(c)} <span className="muted">· {c.club}</span>
                    </td>
                    <td className="warn">{problemas.join(' · ')}</td>
                    <td style={{ textAlign: 'right' }}>
                      <EditarCompetidor c={c} t={t} />
                    </td>
                  </tr>
                ))}
                {solitarias.map((cat) => {
                  const comp = comps.find((x) => x.categoriaIds.includes(cat.id))!
                  const destinos = cats.filter((x) => x.modalidad === cat.modalidad && x.id !== cat.id && x.estado === 'pendiente')
                  return (
                    <tr key={cat.id}>
                      <td>{cat.nombre}</td>
                      <td className="warn">1 competidor ({nombreCompleto(comp)})</td>
                      <td style={{ textAlign: 'right' }}>
                        <select defaultValue="" onChange={(e) => e.target.value && moverA(comp, cat.id, e.target.value)}>
                          <option value="">Fusionar con…</option>
                          {destinos.map((d) => (
                            <option key={d.id} value={d.id}>
                              {d.nombre}
                            </option>
                          ))}
                        </select>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </>
      )}

      <form className="card stack" onSubmit={agregar}>
        <span className="lbl">Agregar competidor a mano</span>
        <div className="row">
          <input placeholder="Nombre" value={form.nombre} onChange={(e) => setForm({ ...form, nombre: e.target.value })} required />
          <input placeholder="Apellido" value={form.apellido} onChange={(e) => setForm({ ...form, apellido: e.target.value })} />
          <input placeholder="Dojo" value={form.club} onChange={(e) => setForm({ ...form, club: e.target.value })} />
          <input type="date" title="Fecha de nacimiento" value={form.fechaNac} onChange={(e) => setForm({ ...form, fechaNac: e.target.value })} />
          <select value={form.sexo} onChange={(e) => setForm({ ...form, sexo: e.target.value })}>
            <option value="">Sexo</option>
            <option>Femenino</option>
            <option>Masculino</option>
          </select>
          <input placeholder="Peso (kg)" style={{ width: 90 }} value={form.peso} onChange={(e) => setForm({ ...form, peso: e.target.value })} />
          <SelectGraduacion value={form.graduacion} onChange={(graduacion) => setForm({ ...form, graduacion })} />
          <label className="row" style={{ gap: 4 }}>
            <input type="checkbox" checked={form.kata} onChange={(e) => setForm({ ...form, kata: e.target.checked })} /> Kata
          </label>
          <label className="row" style={{ gap: 4 }}>
            <input type="checkbox" checked={form.kumite} onChange={(e) => setForm({ ...form, kumite: e.target.checked })} /> Kumite
          </label>
          <button className="btn btn-gold">+ Agregar</button>
        </div>
      </form>

      <div className="between">
        <span className="lbl" style={{ margin: 0 }}>Lista completa ({comps.length})</span>
        <button className="btn btn-sm" onClick={() => setVerTodos(!verTodos)}>
          {verTodos ? 'Ocultar' : 'Ver lista'}
        </button>
      </div>
      {verTodos && (
        <table className="tbl">
          <thead>
            <tr>
              <th>Competidor</th>
              <th>Dojo</th>
              <th>Categorías</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {[...comps].sort((a, b) => nombreCompleto(a).localeCompare(nombreCompleto(b))).map((c) => (
              <tr key={c.id}>
                <td>{nombreCompleto(c)}</td>
                <td className="muted">{c.club}</td>
                <td style={{ fontSize: 13 }}>{c.categoriaIds.map(catNombre).join(' · ') || <span className="warn">Sin categoría</span>}</td>
                <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                  <EditarCompetidor c={c} t={t} />
                  <button
                    className="btn btn-sm"
                    onClick={() => confirm(`¿Quitar a ${nombreCompleto(c)} del torneo?`) && db.competidores.delete(c.id)}
                  >
                    Quitar
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  )
}

function SelectGraduacion({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  // Si vino del Excel con un valor que no es un color de la lista, se conserva.
  const opciones = value && !CINTURONES.includes(value) ? [...CINTURONES, value] : CINTURONES
  return (
    <select value={value} onChange={(e) => onChange(e.target.value)} aria-label="Graduación">
      <option value="">Graduación</option>
      {opciones.map((g) => (
        <option key={g}>{g}</option>
      ))}
    </select>
  )
}

function EditarCompetidor({ c, t }: { c: Competidor; t: Torneo }) {
  const [abierto, setAbierto] = useState(false)
  const [f, setF] = useState({ fechaNac: c.fechaNac ?? '', sexo: c.sexo ?? '', peso: c.peso?.toString() ?? '', graduacion: c.graduacion ?? '', club: c.club })
  if (!abierto)
    return (
      <button className="btn btn-sm" onClick={() => setAbierto(true)}>
        Corregir
      </button>
    )
  return (
    <span className="row" style={{ justifyContent: 'flex-end', gap: 4 }}>
      <input style={{ width: 120 }} placeholder="Dojo" value={f.club} onChange={(e) => setF({ ...f, club: e.target.value })} />
      <input type="date" value={f.fechaNac} onChange={(e) => setF({ ...f, fechaNac: e.target.value })} />
      <select value={f.sexo} onChange={(e) => setF({ ...f, sexo: e.target.value })}>
        <option value="">Sexo</option>
        <option>Femenino</option>
        <option>Masculino</option>
      </select>
      <input style={{ width: 70 }} placeholder="Peso" value={f.peso} onChange={(e) => setF({ ...f, peso: e.target.value })} />
      <SelectGraduacion value={f.graduacion} onChange={(graduacion) => setF({ ...f, graduacion })} />
      <button
        className="btn btn-sm btn-gold"
        onClick={async () => {
          const peso = parseFloat(f.peso.replace(',', '.'))
          await db.competidores.update(c.id, {
            club: f.club,
            fechaNac: f.fechaNac || undefined,
            sexo: f.sexo || undefined,
            peso: Number.isNaN(peso) ? undefined : peso,
            graduacion: f.graduacion || undefined,
          })
          await reasignarCompetidores(t)
          setAbierto(false)
        }}
      >
        Guardar
      </button>
    </span>
  )
}

/* ───────────── Paso 5: llaves y tatamis ───────────── */

function LlavesTatamis({ t, cats, comps, guardar }: { t: Torneo; cats: Categoria[]; comps: Competidor[]; guardar: (c: Partial<Torneo>) => void }) {
  const [msg, setMsg] = useState('')
  const cuenta = (id: string) => comps.filter((c) => c.categoriaIds.includes(id)).length
  const activas = cats.filter((c) => cuenta(c.id) > 0)
  const sinTatami = activas.filter((c) => !c.tatami || c.tatami > t.tatamis)
  const preparadas = activas.filter((c) => c.llave || c.kata).length
  const tatamis = Array.from({ length: t.tatamis }, (_, i) => i + 1)

  // Competidores en categorías de tatamis distintos: pueden superponerse.
  const conflictos = comps
    .map((c) => ({ c, tats: [...new Set(c.categoriaIds.map((id) => cats.find((x) => x.id === id)?.tatami).filter(Boolean))] }))
    .filter((x) => x.tats.length > 1)

  return (
    <div className="stack">
      <div className="card between">
        <div>
          <div style={{ fontWeight: 700 }}>Separar competidores del mismo dojo</div>
          <div className="muted" style={{ fontSize: 13 }}>En las primeras rondas de kumite, cuando sea posible.</div>
        </div>
        <button className={`btn${t.separarClub ? ' btn-sel' : ''}`} onClick={() => guardar({ separarClub: !t.separarClub })}>
          {t.separarClub ? 'Activado' : 'Desactivado'}
        </button>
      </div>

      <div className="between">
        <span className="lbl" style={{ margin: 0 }}>Asignación a tatamis</span>
        <div className="row">
          <button
            className="btn"
            onClick={async () => {
              await repartirTatamis(t)
              setMsg('Categorías repartidas equilibrando el tiempo estimado.')
            }}
          >
            Repartir automáticamente
          </button>
          <button
            className="btn btn-gold"
            onClick={async () => {
              await prepararCategorias(t)
              setMsg('Llaves y órdenes de salida generados para las categorías que no empezaron.')
            }}
          >
            Generar llaves
          </button>
          {preparadas > 0 && (
            <button
              className="btn"
              onClick={async () => {
                if (!confirm('¿Volver a sortear las llaves de las categorías que no empezaron?')) return
                await prepararCategorias(t, true)
                setMsg('Llaves sorteadas de nuevo.')
              }}
            >
              Volver a sortear
            </button>
          )}
          <Link className="btn" to={`/t/${t.id}/llaves`}>
            Imprimir llaves
          </Link>
        </div>
      </div>
      {msg && <div className="ok">{msg}</div>}

      <div style={{ display: 'grid', gridTemplateColumns: `repeat(${Math.min(t.tatamis, 4)}, minmax(0, 1fr))`, gap: 8 }}>
        {tatamis.map((n) => {
          const delTatami = activas.filter((c) => c.tatami === n)
          const min = delTatami.reduce((s, c) => s + minutosEstimados(c, t, cuenta(c.id)), 0)
          return (
            <div className="card" key={n}>
              <div className="between">
                <span className="bb gold" style={{ fontSize: 20 }}>Tatami {n}</span>
                <span className="muted" style={{ fontSize: 12 }}>≈ {Math.floor(min / 60)} h {min % 60} min</span>
              </div>
              {delTatami.map((c) => (
                <div key={c.id} className="between" style={{ fontSize: 13, border: '1px solid var(--border)', borderRadius: 5, padding: '3px 6px', marginTop: 4 }}>
                  <span>
                    {c.nombre} <span className="muted">({cuenta(c.id)})</span>
                  </span>
                  <SelectTatami c={c} t={t} />
                </div>
              ))}
            </div>
          )
        })}
      </div>

      {sinTatami.length > 0 && (
        <div className="card">
          <span className="lbl">Sin tatami ({sinTatami.length})</span>
          {sinTatami.map((c) => (
            <div key={c.id} className="between" style={{ fontSize: 14, padding: '3px 0' }}>
              <span>
                {c.nombre} <span className="muted">({cuenta(c.id)})</span>
              </span>
              <SelectTatami c={c} t={t} />
            </div>
          ))}
        </div>
      )}

      <div className="muted" style={{ fontSize: 13 }}>
        {preparadas} de {activas.length} categorías con llave u orden de salida.
        {activas.length === 0 && ' Cargá competidores en el paso 4.'}
      </div>
      {conflictos.length > 0 && (
        <div className="warn" style={{ fontSize: 13 }}>
          {conflictos.slice(0, 5).map((x) => (
            <div key={x.c.id}>⚠ {nombreCompleto(x.c)} compite en los tatamis {x.tats.join(' y ')}: revisá que no se superpongan.</div>
          ))}
          {conflictos.length > 5 && <div>…y {conflictos.length - 5} más.</div>}
        </div>
      )}
    </div>
  )
}

function SelectTatami({ c, t }: { c: Categoria; t: Torneo }) {
  return (
    <select
      value={c.tatami ?? ''}
      style={{ padding: '1px 4px', fontSize: 13 }}
      onChange={(e) => db.categorias.update(c.id, { tatami: e.target.value ? parseInt(e.target.value) : undefined, actualizado: Date.now() })}
      aria-label={`Tatami de ${c.nombre}`}
    >
      <option value="">—</option>
      {Array.from({ length: t.tatamis }, (_, i) => (
        <option key={i} value={i + 1}>
          T{i + 1}
        </option>
      ))}
    </select>
  )
}
