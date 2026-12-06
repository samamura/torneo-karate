import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import KumiteBoard from '../components/KumiteBoard'
import { Podio } from '../components/KataPantallas'
import { fmtReloj, sonidoFin, sonidoResta, sonidoSuma } from '../hooks'
import { nombreCompleto } from '../logic/categorias'
import { combateActual, deshacer, ganadorPorPuntos, nombreRonda, penalizar, podioKumite, reiniciar, siguientesCombates, sumar, terminar } from '../logic/kumite'
import { log, mutarCombate, setPantalla } from '../logic/mesa'
import { PENALIZACIONES } from '../types'
import type { Categoria, ClavePenalizacion, Combate, Competidor, Lado, MetodoVictoria, Torneo } from '../types'

interface Props {
  torneo: Torneo
  cat: Categoria
  comps: Map<string, Competidor>
  tatami: number
  espejo: boolean
  emergencia?: number
  /** A quién le llega el aviso de emergencia: a todas las notebooks, solo a esta, o a nadie por ahora. */
  avisoLlega: 'nube' | 'local' | 'sin_conexion'
  siguiente?: Categoria
  onSiguiente: () => void
}

const NOMBRE: Record<Lado, string> = { shiro: 'Shiro', aka: 'Aka' }

export default function MesaKumite({ torneo, cat, comps, tatami, espejo, emergencia, avisoLlega, siguiente, onSiguiente }: Props) {
  const llave = cat.llave!
  const actual = combateActual(llave)
  const [terminado, setTerminado] = useState<Combate>() // último combate terminado, para mostrar el ganador
  const [confirmarReinicio, setConfirmarReinicio] = useState(false)
  const [elegirGanador, setElegirGanador] = useState(false)
  const [flash, setFlash] = useState<{ lado: Lado; tipo: 'mas' | 'menos'; n: number }>()
  const [verLlave, setVerLlave] = useState(false)
  const combate = terminado ?? actual
  const ref = useRef(combate)
  useLayoutEffect(() => {
    ref.current = combate
  })

  const n = (id?: string) => (id ? comps.get(id) : undefined)
  const nombre = (id?: string) => nombreCompleto(n(id))
  const registrarEv = (tipo: string, detalle: string) => log(torneo.id, tatami, cat.id, tipo, detalle)

  useEffect(() => {
    void setPantalla(tatami, torneo.id, { combateId: combate?.id, aviso: terminado ? avisoGanador(terminado) : undefined })
  }, [combate?.id, terminado]) // eslint-disable-line react-hooks/exhaustive-deps

  function avisoGanador(c: Combate) {
    const lado: Lado = c.ganador === c.shiro ? 'shiro' : 'aka'
    const metodo = c.metodo === 'hantei' ? ' · hantei' : c.metodo === 'kiken' ? ' · kiken' : ''
    return `Gana ${NOMBRE[lado]}: ${nombre(c.ganador)}${metodo}`
  }

  const mutar = useCallback(
    (fn: (c: Combate) => Combate) => {
      const c = ref.current
      if (!c || c.estado === 'terminado') return
      return mutarCombate(cat.id, c.id, fn)
    },
    [cat.id],
  )

  /* Reloj: descuenta cada segundo y guarda, así la pantalla del público lo ve. */
  const corriendo = !!combate?.reloj.corriendo && combate.estado !== 'terminado'
  useEffect(() => {
    if (!corriendo) return
    const iv = setInterval(() => {
      void mutar((c) => {
        const restante = Math.max(0, c.reloj.restante - 1)
        if (restante === 0) sonidoFin()
        return { ...c, estado: 'en_curso', reloj: { ...c.reloj, restante, corriendo: restante > 0 } }
      })
    }, 1000)
    return () => clearInterval(iv)
  }, [corriendo, mutar])

  const toggleReloj = useCallback(() => {
    void mutar((c) => (c.reloj.restante <= 0 ? c : { ...c, estado: 'en_curso', reloj: { ...c.reloj, corriendo: !c.reloj.corriendo } }))
  }, [mutar])

  function onSumar(lado: Lado, delta: 1 | -1) {
    const c = ref.current
    if (!c || c.estado === 'terminado' || (delta < 0 && c.puntos[lado] === 0)) return
    if (delta > 0) sonidoSuma()
    else sonidoResta()
    const nf = { lado, tipo: delta > 0 ? ('mas' as const) : ('menos' as const), n: Date.now() }
    setFlash(nf)
    setTimeout(() => setFlash((f) => (f?.n === nf.n ? undefined : f)), 280)
    void mutar((x) => sumar(x, lado, delta))
    registrarEv('punto', `${NOMBRE[lado]} ${delta > 0 ? '+1' : '−1'}`)
  }
  function onPenal(lado: Lado, pen: ClavePenalizacion, idx: number) {
    void mutar((x) => penalizar(x, lado, pen, idx))
    registrarEv('penalizacion', `${NOMBRE[lado]} ${pen} ${idx + 1}`)
  }
  const onDeshacer = useCallback(() => {
    void mutar(deshacer)
    log(torneo.id, tatami, cat.id, 'deshacer', 'Se deshizo la última acción')
  }, [mutar, torneo.id, tatami, cat.id])

  async function finalizar(lado: Lado, metodo: MetodoVictoria) {
    const c = ref.current
    if (!c) return
    const fin = terminar(c, lado, metodo)
    await mutarCombate(cat.id, c.id, () => fin)
    registrarEv('resultado', `${nombreRonda(llave, c.ronda)}: gana ${NOMBRE[lado]} (${nombre(fin.ganador)}) por ${metodo}, ${c.puntos.shiro}-${c.puntos.aka}`)
    setElegirGanador(false)
    setTerminado(fin)
  }

  function pedirFin() {
    const c = ref.current
    if (!c) return
    const g = ganadorPorPuntos(c)
    if (g && confirm(`¿Terminar el combate? Gana ${NOMBRE[g]} (${nombre(g === 'shiro' ? c.shiro : c.aka)}) ${Math.max(c.puntos.shiro, c.puntos.aka)} a ${Math.min(c.puntos.shiro, c.puntos.aka)}.`)) {
      void finalizar(g, 'puntos')
    } else if (!g) setElegirGanador(true)
  }

  /* Teclado: Espacio reloj, Ctrl+Z deshacer, Backspace/Supr pide confirmación para reiniciar, Enter siguiente combate. */
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement).tagName
      if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return
      if (e.code === 'Space') {
        e.preventDefault()
        toggleReloj()
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault()
        onDeshacer()
      } else if (e.key === 'Backspace' || e.key === 'Delete') {
        e.preventDefault()
        if (ref.current?.estado !== 'terminado') setConfirmarReinicio(true)
      } else if (e.key === 'Enter' && terminado) {
        e.preventDefault()
        setTerminado(undefined)
      }
    }
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  }, [toggleReloj, onDeshacer, terminado])

  /* Categoría terminada: podio. */
  if (!combate) {
    const podio = podioKumite(llave)
    return (
      <div className="stack" style={{ padding: 16 }}>
        <Podio titulo={`${cat.nombre} · resultado final`} filas={podio.map((p) => ({ puesto: p.puesto, competidor: n(p.competidorId) }))} />
        <div className="row" style={{ justifyContent: 'center' }}>
          <button className="btn" onClick={() => setVerLlave(!verLlave)}>{verLlave ? 'Ocultar llave' : 'Ver llave'}</button>
          {siguiente && <button className="btn btn-gold" onClick={onSiguiente}>Siguiente categoría: {siguiente.nombre}</button>}
        </div>
        {verLlave && <VistaLlave cat={cat} nombre={nombre} />}
      </div>
    )
  }

  const proximos = siguientesCombates(llave, 2)
  const ultimas = combate.acciones.slice(-4).reverse()
  const tiempos = [...new Set([60, 90, 120, 180, combate.reloj.total])].sort((a, b) => a - b)

  return (
    <div style={{ display: 'flex', flexDirection: 'column', flex: 1 }}>
      <KumiteBoard
        combate={combate}
        shiro={n(combate.shiro)}
        aka={n(combate.aka)}
        logo={torneo.logoTorneo}
        espejo={espejo}
        interactivo={combate.estado !== 'terminado'}
        flash={flash}
        aviso={terminado ? avisoGanador(terminado) : undefined}
        onSumar={onSumar}
        onPenal={onPenal}
        alto="64vh"
      />
      <div className="mesa-ctrl no-print">
        <div className="row">
          {terminado ? (
            <button className="mbtn verde" onClick={() => setTerminado(undefined)}>Siguiente combate <kbd>Enter</kbd></button>
          ) : (
            <>
              <button className={`mbtn${corriendo ? '' : ' verde'}`} onClick={toggleReloj}>{corriendo ? 'Pausar' : 'Iniciar'} <kbd>Espacio</kbd></button>
              <button className="mbtn" onClick={onDeshacer} disabled={combate.acciones.length === 0}>Deshacer <kbd>Ctrl+Z</kbd></button>
              <select
                value={combate.reloj.total}
                disabled={corriendo}
                aria-label="Duración del combate"
                onChange={(e) => {
                  const s = parseInt(e.target.value)
                  void mutar((c) => ({ ...c, reloj: { total: s, restante: s, corriendo: false } }))
                }}
              >
                {tiempos.map((s) => <option key={s} value={s}>Tiempo {fmtReloj(s)}</option>)}
              </select>
              <button className="mbtn" onClick={() => setPantalla(tatami, torneo.id, { espejo: !espejo })}>Espejo</button>
              <button className="mbtn rojo" onClick={pedirFin}>Terminar combate</button>
              {!emergencia && (
                <button
                  className="mbtn"
                  style={{ background: '#7f1d1d', borderColor: '#ef4444' }}
                  title="Pausa el reloj y avisa al organizador que en este tatami hay una emergencia médica"
                  onClick={() => {
                    if (corriendo) void mutar((c) => ({ ...c, reloj: { ...c.reloj, corriendo: false } }))
                    void setPantalla(tatami, torneo.id, { emergencia: Date.now() })
                    log(torneo.id, tatami, cat.id, 'emergencia', `Tatami ${tatami}: emergencia médica (${cat.nombre})`)
                  }}
                >
                  ✚ Emergencia médica
                </button>
              )}
            </>
          )}
          <span style={{ marginLeft: 'auto', fontSize: 13 }} className="muted">
            {nombreRonda(llave, combate.ronda)} · {cat.nombre}
          </span>
        </div>

        {emergencia && (
          <div className="row" role="alert" style={{ marginTop: 10, padding: 10, border: '2px solid #ef4444', borderRadius: 8, background: 'rgba(220, 38, 38, 0.18)' }}>
            <span style={{ fontWeight: 700, color: '#fca5a5' }}>
              ✚ Emergencia médica avisada ({new Date(emergencia).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' })}).{' '}
              {avisoLlega === 'nube'
                ? 'El organizador la ve en su panel.'
                : avisoLlega === 'local'
                  ? 'Se ve solo en el panel de esta notebook (el torneo no usa la nube): avisá también en persona.'
                  : 'Sin internet: el aviso no llega al organizador hasta que vuelva la conexión. Avisá en persona.'}
            </span>
            <button
              className="mbtn verde"
              onClick={() => {
                void setPantalla(tatami, torneo.id, { emergencia: undefined })
                log(torneo.id, tatami, cat.id, 'emergencia', `Tatami ${tatami}: emergencia médica resuelta`)
              }}
            >
              Emergencia resuelta
            </button>
          </div>
        )}
        {elegirGanador && !terminado && (
          <div className="row" style={{ marginTop: 10, padding: 10, border: '1px solid var(--gold-dark)', borderRadius: 8 }}>
            <span>Empate en puntos: definí el ganador.</span>
            <button className="mbtn" onClick={() => finalizar('shiro', 'hantei')}>Hantei: gana Shiro</button>
            <button className="mbtn rojo" onClick={() => finalizar('aka', 'hantei')}>Hantei: gana Aka</button>
            <button className="btn btn-sm" onClick={() => setElegirGanador(false)}>Cancelar</button>
          </div>
        )}
        {confirmarReinicio && (
          <div className="row" style={{ marginTop: 10, padding: 10, border: '1px solid var(--aka)', borderRadius: 8 }}>
            <span>¿Reiniciar el combate? Se borran puntos, penalizaciones y tiempo.</span>
            <button
              className="mbtn rojo"
              onClick={() => {
                void mutar(reiniciar)
                registrarEv('reinicio', 'Combate reiniciado')
                setConfirmarReinicio(false)
              }}
            >
              Reiniciar
            </button>
            <button className="mbtn" onClick={() => setConfirmarReinicio(false)}>Cancelar</button>
          </div>
        )}

        <div className="grid2" style={{ marginTop: 10, fontSize: 14 }}>
          <div>
            <span className="lbl">Últimas acciones</span>
            {ultimas.length === 0 && <div className="muted">Sin acciones todavía. Clic en el número suma 1, clic derecho resta 1.</div>}
            {ultimas.map((a, i) => (
              <div key={i}>
                {fmtReloj(a.reloj)} · {NOMBRE[a.lado]} ·{' '}
                {a.tipo === 'punto' ? (a.delta! > 0 ? '+1' : '−1') : `${PENALIZACIONES.find((p) => p.clave === a.pen)!.nombre} ${a.idx! + 1}`}
              </div>
            ))}
          </div>
          <div>
            <span className="lbl">Cola del tatami</span>
            <div>Ahora: {nombre(combate.shiro)} vs {nombre(combate.aka)}</div>
            {proximos.map((c, i) => (
              <div key={c.id} className={i ? 'muted' : ''}>
                {i === 0 ? 'Siguiente' : 'A prepararse'}: {nombre(c.shiro)} vs {nombre(c.aka)}
              </div>
            ))}
            {proximos.length === 0 && <div className="muted">Último combate de la categoría.</div>}
            <div className="row" style={{ marginTop: 6 }}>
              <button className="btn btn-sm" onClick={() => setVerLlave(!verLlave)}>{verLlave ? 'Ocultar llave' : 'Ver llave'}</button>
              {!terminado && (
                <>
                  <button className="btn btn-sm" onClick={() => confirm(`¿${nombre(combate.shiro)} no se presenta? Gana Aka por kiken.`) && finalizar('aka', 'kiken')}>Kiken shiro</button>
                  <button className="btn btn-sm" onClick={() => confirm(`¿${nombre(combate.aka)} no se presenta? Gana Shiro por kiken.`) && finalizar('shiro', 'kiken')}>Kiken aka</button>
                </>
              )}
            </div>
          </div>
        </div>
        {verLlave && <VistaLlave cat={cat} nombre={nombre} />}
      </div>
    </div>
  )
}

export function VistaLlave({ cat, nombre }: { cat: Categoria; nombre: (id?: string) => string }) {
  const llave = cat.llave!
  return (
    <div style={{ display: 'grid', gridTemplateColumns: `repeat(${llave.rondas}, minmax(160px, 1fr))`, gap: 10, marginTop: 10, overflowX: 'auto' }}>
      {Array.from({ length: llave.rondas }, (_, r) => (
        <div key={r} className="stack" style={{ justifyContent: 'space-around', gap: 6 }}>
          <span className="lbl">{nombreRonda(llave, r)}</span>
          {llave.combates
            .filter((c) => c.ronda === r)
            .sort((a, b) => a.idx - b.idx)
            .map((c) => (
              <div key={c.id} className="card" style={{ padding: '5px 8px', fontSize: 13 }}>
                {(['shiro', 'aka'] as Lado[]).map((l) => {
                  const id = c[l]
                  const gano = c.estado === 'terminado' && c.ganador && c.ganador === id
                  return (
                    <div key={l} className="between" style={{ fontWeight: gano ? 700 : 500, color: gano ? 'var(--gold-light)' : undefined }}>
                      <span>
                        <span style={{ display: 'inline-block', width: 8, height: 8, borderRadius: 2, marginRight: 5, background: l === 'aka' ? 'var(--aka)' : 'var(--shiro)' }} />
                        {id ? nombre(id) : c.metodo === 'bye' && r === 0 ? '—' : '…'}
                      </span>
                      {c.estado === 'terminado' && c.metodo !== 'bye' && <span>{c.puntos[l]}</span>}
                    </div>
                  )
                })}
                {c.metodo === 'bye' && <div className="muted" style={{ fontSize: 11 }}>Pasa directo</div>}
                {(c.metodo === 'hantei' || c.metodo === 'kiken') && <div className="muted" style={{ fontSize: 11 }}>Por {c.metodo}</div>}
              </div>
            ))}
        </div>
      ))}
    </div>
  )
}
