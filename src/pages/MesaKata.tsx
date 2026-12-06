import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Anuncio, Podio, desglose } from '../components/KataPantallas'
import { Logo } from '../components/Comunes'
import { nombreCompleto } from '../logic/categorias'
import {
  calcular,
  clasificados,
  competidorEnDesempate,
  confirmarHantei,
  confirmarNotas,
  confirmarNotasDesempate,
  nombreRondaKata,
  pasanEnRonda,
  presentado,
  puestos,
  siguienteRonda,
  validarNotas, autoPunto } from '../logic/kata'
import { log, mutarCategoria, mutarKata, setPantalla } from '../logic/mesa'
import type { Calculo, Categoria, Competidor, Jueces, KataEstado, Torneo } from '../types'

interface Props {
  torneo: Torneo
  cat: Categoria
  comps: Map<string, Competidor>
  tatami: number
  siguiente?: Categoria
  onSiguiente: () => void
}

export default function MesaKata({ torneo, cat, comps, tatami, siguiente, onSiguiente }: Props) {
  const k = cat.kata!
  const jueces: Jueces = cat.jueces ?? torneo.kataJueces
  const [historial, setHistorial] = useState<KataEstado[]>([])
  const nombre = (id?: string) => nombreCompleto(id ? comps.get(id) : undefined)
  const registrarEv = (tipo: string, detalle: string) => log(torneo.id, tatami, cat.id, tipo, detalle)

  async function aplicar(fn: (e: KataEstado) => KataEstado, detalle?: string) {
    const previo = k
    await mutarKata(cat.id, fn)
    setHistorial((h) => [...h.slice(-20), previo])
    if (detalle) registrarEv('kata', detalle)
  }

  async function deshacerUltimo() {
    const previo = historial[historial.length - 1]
    if (!previo || !confirm('¿Deshacer la última confirmación? Se vuelve al paso anterior.')) return
    await mutarCategoria(cat.id, (c) => ({ ...c, kata: previo, estado: previo.fase === 'podio' ? 'terminada' : 'en_curso' }))
    setHistorial((h) => h.slice(0, -1))
    registrarEv('deshacer', 'Se deshizo la última confirmación de kata')
  }

  const enDesempate = k.fase.startsWith('desempate')
  const rr = nombreRondaKata(k) // «Ronda 1», «Final» o vacío si hay una sola ronda
  const conRonda = (s: string) => (rr ? `${rr} · ${s}` : s)
  const idActual = enDesempate ? competidorEnDesempate(k) : k.orden[k.actual]
  const seg = k.segmentos[0]
  const idSiguiente = enDesempate
    ? (seg && k.rondaActual ? seg.miembros[k.rondaActual.idx + 1] : undefined)
    : k.orden[k.actual + 1]

  const barra = (etiqueta: string, nombreCentro: string, progreso?: string) => (
    <div className="topbar">
      <Logo src={torneo.logoDojo} alt="Dojo" />
      <div className="topbar-title">
        <div className="lbl" style={{ margin: 0 }}>{etiqueta}</div>
        <div className="bb gold" style={{ fontSize: '3.5vh' }}>{nombreCentro.toUpperCase()}</div>
        {progreso && <div className="muted" style={{ fontSize: 12, letterSpacing: '0.1em' }}>{progreso}</div>}
      </div>
      <Logo src={torneo.logoTorneo} alt="Torneo" />
    </div>
  )

  const deshacerBtn = historial.length > 0 && (
    <button className="btn btn-sm" onClick={deshacerUltimo}>Deshacer última confirmación</button>
  )

  if (k.fase === 'presenta' || k.fase === 'desempate_presenta') {
    return (
      <PantallaAnuncio
        etiqueta={enDesempate ? 'Por desempate se presenta' : conRonda('Se presenta')}
        nombre={nombre(idActual)}
        siguiente={idSiguiente ? nombre(idSiguiente) : null}
        onContinuar={() => aplicar(presentado)}
        extra={deshacerBtn}
      />
    )
  }

  if (k.fase === 'puntuar' || k.fase === 'desempate_puntuar') {
    const progreso = enDesempate
      ? conRonda(`Desempate: competidor ${(k.rondaActual?.idx ?? 0) + 1} de ${seg?.miembros.length ?? 0} · ${cat.nombre}`)
      : conRonda(`Competidor ${k.actual + 1} de ${k.orden.length} · ${cat.nombre}`)
    return (
      <div>
        {barra(enDesempate ? 'Ronda de desempate' : 'Competidor en turno', nombre(idActual), progreso)}
        <CargaNotas
          key={`${k.fase}-${idActual}-${k.actual}-${k.rondaActual?.idx}`}
          jueces={jueces}
          onPreview={(notas, calc) => setPantalla(tatami, torneo.id, { kataPreview: notas && calc ? { competidorId: idActual!, notas, calc } : undefined })}
          onConfirmar={(notas) => {
            void setPantalla(tatami, torneo.id, { kataPreview: undefined })
            const calc = calcular(notas, jueces)
            return aplicar(
              (e) => (enDesempate ? confirmarNotasDesempate(e, notas, jueces) : confirmarNotas(e, notas, jueces)),
              `${enDesempate ? 'Desempate · ' : ''}${nombre(idActual)}: ${calc.final.toFixed(2)} (${notas.join(' / ')})`,
            )
          }}
          extra={deshacerBtn}
        />
        <RankingParcial k={k} nombre={nombre} />
      </div>
    )
  }

  if (k.fase === 'hantei' && seg) {
    return (
      <div>
        {barra('Hantei', `${nombre(seg.miembros[0])} vs ${nombre(seg.miembros[1])}`, cat.nombre)}
        <Hantei
          jueces={jueces}
          rojo={nombre(seg.miembros[0])}
          blanco={nombre(seg.miembros[1])}
          onVotos={(v) => setPantalla(tatami, torneo.id, { hanteiVotos: v })}
          onConfirmar={(r, b) => {
            void setPantalla(tatami, torneo.id, { hanteiVotos: undefined })
            return aplicar((e) => confirmarHantei(e, r, b), `Hantei ${nombre(seg.miembros[0])} ${r} - ${b} ${nombre(seg.miembros[1])}`)
          }}
        />
        <div className="page">{deshacerBtn}</div>
      </div>
    )
  }

  if (k.fase === 'clasificados') {
    const pasan = pasanEnRonda(k)!
    const proxima = nombreRondaKata(k, (k.ronda ?? 0) + 1)
    return (
      <div>
        {barra(`Clasificados a la ${proxima.toLowerCase()}`, cat.nombre, `${rr} terminada · pasan ${pasan}`)}
        <Clasificados
          k={k}
          nombre={nombre}
          proxima={proxima}
          onEmpezar={() => aplicar(siguienteRonda, `${cat.nombre}: empieza la ${proxima.toLowerCase()} (${clasificados(k).map((r) => nombre(r.competidorId)).join(', ')})`)}
          extra={deshacerBtn}
        />
      </div>
    )
  }

  // Podio
  const lista = puestos(k.resultados)
  return (
    <div>
      {barra('Resultado final', cat.nombre)}
      <Podio
        filas={lista.map((p) => ({
          puesto: p.puesto,
          competidor: comps.get(p.r.competidorId),
          detalle: p.r.calc.final.toFixed(2) + (p.r.metodo !== 'Directo' ? ` · ${p.r.metodo.toLowerCase()}` : ''),
        }))}
      />
      <div className="row" style={{ justifyContent: 'center', paddingBottom: 30 }}>
        {deshacerBtn}
        {siguiente && <button className="btn btn-gold" onClick={onSiguiente}>Siguiente categoría: {siguiente.nombre}</button>}
      </div>
    </div>
  )
}

/** Pantalla "Se presenta": avanza sola a los 10 segundos, o con Espacio / Enter. */
function PantallaAnuncio({ etiqueta, nombre, siguiente, onContinuar, extra }: { etiqueta: string; nombre: string; siguiente: string | null; onContinuar: () => void; extra?: React.ReactNode }) {
  const hecho = useRef(false)
  const seguir = useRef(onContinuar)
  useLayoutEffect(() => {
    seguir.current = onContinuar
  })
  useEffect(() => {
    hecho.current = false
    const go = () => {
      if (hecho.current) return
      hecho.current = true
      seguir.current()
    }
    const t = setTimeout(go, 10000)
    const h = (e: KeyboardEvent) => {
      if (e.code === 'Space' || e.key === 'Enter') {
        e.preventDefault()
        go()
      }
    }
    window.addEventListener('keydown', h)
    return () => {
      clearTimeout(t)
      window.removeEventListener('keydown', h)
    }
  }, [nombre, etiqueta])
  return (
    <div>
      <Anuncio etiqueta={etiqueta} nombre={nombre} siguiente={siguiente} />
      <div className="row no-print" style={{ justifyContent: 'center', paddingBottom: 20 }}>
        <button className="btn btn-gold" onClick={() => { hecho.current = true; onContinuar() }}>Continuar <kbd>Espacio</kbd></button>
        {extra}
      </div>
    </div>
  )
}

/** Carga de notas con el flujo de hoy: Enter pasa al siguiente juez; en el último, Enter previsualiza y otro Enter confirma. */
function CargaNotas({ jueces, onPreview, onConfirmar, extra }: {
  jueces: Jueces
  onPreview: (notas?: number[], calc?: Calculo) => void
  onConfirmar: (notas: number[]) => Promise<void>
  extra?: React.ReactNode
}) {
  const [valores, setValores] = useState<string[]>(Array(jueces).fill(''))
  const [preview, setPreview] = useState<{ notas: number[]; calc: Calculo }>()
  const [error, setError] = useState('')
  const [enviando, setEnviando] = useState(false)
  const refs = useRef<(HTMLInputElement | null)[]>([])
  useEffect(() => {
    setTimeout(() => refs.current[0]?.focus(), 50)
  }, [])

  const notas = () => valores.map((v) => (v.trim() === '' ? undefined : parseFloat(v.replace(',', '.'))))
  function previsualizar(): boolean {
    const n = notas()
    const err = validarNotas(n, jueces)
    if (err) {
      setError(err)
      const i = n.findIndex((x) => x === undefined || Number.isNaN(x) || x < 0 || x > 10)
      refs.current[i]?.focus()
      return false
    }
    const ok = n as number[]
    const calc = calcular(ok, jueces)
    setPreview({ notas: ok, calc })
    onPreview(ok, calc)
    return true
  }
  async function confirmar() {
    if (enviando) return
    if (!preview && !previsualizar()) return
    const n = notas()
    if (validarNotas(n, jueces)) return
    setEnviando(true)
    try {
      await onConfirmar(n as number[])
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo confirmar.')
      setEnviando(false)
    }
  }
  const max = preview ? (preview.calc.descartadas.length === 2 ? preview.calc.descartadas[1] : preview.calc.descartadas[0]) : undefined
  const min = preview && preview.calc.descartadas.length === 2 ? preview.calc.descartadas[0] : undefined

  return (
    <div className="page stack" style={{ maxWidth: 1300 }}>
      <div className="card">
        <div className="jueces" style={{ gridTemplateColumns: `repeat(${jueces}, minmax(0, 1fr))` }}>
          {valores.map((v, i) => (
            <div className="juez" key={i}>
              <label htmlFor={`juez-${i}`}>JUEZ {i + 1}</label>
              <input
                id={`juez-${i}`}
                ref={(el) => {
                  refs.current[i] = el
                }}
                inputMode="decimal"
                placeholder="0.0"
                value={v}
                className={i === max ? 'xmax' : i === min ? 'xmin' : ''}
                onChange={(e) => {
                  const nv = [...valores]
                  // Al escribir (no al borrar), «75» pasa a «7.5».
                  nv[i] = e.target.value.length > v.length ? autoPunto(e.target.value) : e.target.value
                  setValores(nv)
                  setError('')
                  if (preview) {
                    setPreview(undefined)
                    onPreview()
                  }
                }}
                onKeyDown={(e) => {
                  if (e.key !== 'Enter') return
                  e.preventDefault()
                  if (i < jueces - 1) refs.current[i + 1]?.focus()
                  else if (!preview) previsualizar()
                  else void confirmar()
                }}
              />
            </div>
          ))}
        </div>
        <div className="err" style={{ minHeight: 22, marginTop: 6 }}>{error && `⚠ ${error}`}</div>
      </div>
      <div className="card resultado">
        <span className="lbl">Puntaje final</span>
        <div className="valor">{preview ? preview.calc.final.toFixed(2) : '—'}</div>
        <div className="muted">
          {preview ? `${desglose(preview.notas, preview.calc)} · Enter para confirmar` : 'Escribí la nota y Enter para pasar al siguiente juez.'}
        </div>
      </div>
      <div className="row" style={{ justifyContent: 'flex-end' }}>
        {extra}
        <button className="btn" onClick={previsualizar}>Previsualizar</button>
        <button className="btn btn-gold" disabled={enviando} onClick={confirmar}>Confirmar y siguiente</button>
      </div>
    </div>
  )
}

function Hantei({ jueces, rojo, blanco, onVotos, onConfirmar }: {
  jueces: Jueces
  rojo: string
  blanco: string
  onVotos: (v: ('rojo' | 'blanco' | '')[]) => void
  onConfirmar: (rojo: number, blanco: number) => Promise<void>
}) {
  const [votos, setVotos] = useState<('rojo' | 'blanco' | '')[]>(Array(jueces).fill(''))
  const [error, setError] = useState('')
  const r = votos.filter((v) => v === 'rojo').length
  const b = votos.filter((v) => v === 'blanco').length
  return (
    <div className="page stack" style={{ maxWidth: 1100 }}>
      <div className="grid2">
        <div className="card" style={{ background: 'rgba(192,57,43,0.15)', borderColor: 'var(--red)', textAlign: 'center' }}>
          <div className="lbl" style={{ color: 'var(--red-light)' }}>Rojo</div>
          <div className="bb" style={{ fontSize: 34, color: 'var(--red-light)' }}>{rojo}</div>
        </div>
        <div className="card" style={{ background: 'rgba(240,240,240,0.08)', borderColor: '#ccc', textAlign: 'center' }}>
          <div className="lbl" style={{ color: '#ddd' }}>Blanco</div>
          <div className="bb" style={{ fontSize: 34, color: '#eee' }}>{blanco}</div>
        </div>
      </div>
      <div className="lbl">1 clic: rojo · 2 clics: blanco · 3 clics: anular</div>
      <div style={{ display: 'grid', gridTemplateColumns: `repeat(${jueces}, minmax(0, 1fr))`, gap: 10 }}>
        {votos.map((v, i) => (
          <button
            key={i}
            className={`voto ${v}`}
            onClick={() => {
              const nv = [...votos]
              nv[i] = v === '' ? 'rojo' : v === 'rojo' ? 'blanco' : ''
              setVotos(nv)
              setError('')
              onVotos(nv)
            }}
          >
            Juez {i + 1}
            <br />
            {v === 'rojo' ? 'Rojo' : v === 'blanco' ? 'Blanco' : 'Sin voto'}
          </button>
        ))}
      </div>
      <div className="bb" style={{ textAlign: 'center', fontSize: 26 }}>
        <span style={{ color: 'var(--red-light)' }}>Rojo {r}</span> <span className="muted">vs</span> <span style={{ color: '#eee' }}>Blanco {b}</span>
      </div>
      <div className="err">{error && `⚠ ${error}`}</div>
      <div className="row" style={{ justifyContent: 'flex-end' }}>
        <button
          className="btn btn-gold"
          onClick={() => {
            if (votos.some((v) => v === '')) return setError('Todos los jueces deben votar.')
            void onConfirmar(r, b)
          }}
        >
          Confirmar decisión
        </button>
      </div>
    </div>
  )
}

/** Fin de una ronda previa: quiénes pasan, y botón (o Enter) para arrancar la siguiente. */
function Clasificados({ k, nombre, proxima, onEmpezar, extra }: {
  k: KataEstado
  nombre: (id?: string) => string
  proxima: string
  onEmpezar: () => void
  extra?: React.ReactNode
}) {
  const pasan = pasanEnRonda(k)!
  const ir = useRef(onEmpezar)
  useLayoutEffect(() => {
    ir.current = onEmpezar
  })
  useEffect(() => {
    const desde = Date.now() // un Enter de más al confirmar la última nota no salta esta pantalla
    const h = (e: KeyboardEvent) => {
      if (e.key === 'Enter' && Date.now() - desde > 1200) {
        e.preventDefault()
        ir.current()
      }
    }
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  }, [])
  return (
    <div className="page stack" style={{ maxWidth: 900 }}>
      <table className="tbl">
        <tbody>
          {puestos(k.resultados).map(({ r, puesto }, i) => (
            <tr key={r.competidorId} style={i < pasan ? undefined : { opacity: 0.45 }}>
              <td style={{ width: 50 }} className={i < pasan ? 'gold' : 'muted'}>{puesto}.º</td>
              <td style={{ fontWeight: i < pasan ? 700 : 400 }}>{nombre(r.competidorId)}</td>
              <td className="muted" style={{ fontSize: 13 }}>{r.metodo !== 'Directo' ? r.metodo : ''}</td>
              <td style={{ textAlign: 'right' }} className={i < pasan ? 'gold' : 'muted'}>{r.calc.final.toFixed(2)}</td>
              <td style={{ width: 90 }}>{i < pasan ? <span className="pill pill-ok">Pasa</span> : ''}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="muted" style={{ fontSize: 13 }}>En la {proxima.toLowerCase()} los puntajes arrancan de cero y sale primero el peor clasificado.</div>
      <div className="row" style={{ justifyContent: 'flex-end' }}>
        {extra}
        <button className="btn btn-gold" onClick={onEmpezar}>Empezar la {proxima.toLowerCase()} <kbd>Enter</kbd></button>
      </div>
    </div>
  )
}

function RankingParcial({ k, nombre }: { k: KataEstado; nombre: (id?: string) => string }) {
  const [ver, setVer] = useState(false)
  if (k.resultados.length === 0) return null
  return (
    <div className="page" style={{ paddingTop: 0 }}>
      <button className="btn btn-sm" onClick={() => setVer(!ver)}>{ver ? 'Ocultar ranking parcial' : `Ver ranking parcial (${k.resultados.length})`}</button>
      {ver && (
        <table className="tbl" style={{ marginTop: 8 }}>
          <tbody>
            {puestos(k.resultados).map(({ r, puesto }) => (
              <tr key={r.competidorId}>
                <td style={{ width: 40 }} className="muted">{puesto}.º</td>
                <td>{nombre(r.competidorId)}</td>
                <td className="muted">{r.notas.join(' / ')}</td>
                <td style={{ textAlign: 'right' }} className="gold">{r.calc.final.toFixed(2)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  )
}
