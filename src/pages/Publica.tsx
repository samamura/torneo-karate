import { useLiveQuery } from 'dexie-react-hooks'
import { useParams } from 'react-router-dom'
import { Anuncio, NotasPublicas, Podio } from '../components/KataPantallas'
import KumiteBoard from '../components/KumiteBoard'
import { Logo } from '../components/Comunes'
import { db } from '../db'
import { useMapaCompetidores, useTorneo } from '../hooks'
import { nombreCompleto } from '../logic/categorias'
import { combateActual, podioKumite } from '../logic/kumite'
import type { Categoria, Competidor, Pantalla, Torneo } from '../types'
import { clasificados, competidorEnDesempate, nombreRondaKata, puestos } from '../logic/kata'

/** Pantalla del público: se abre en una segunda ventana (TV o proyector) y se actualiza sola. */
export default function Publica() {
  const { id, tatami: tStr } = useParams()
  const tatami = parseInt(tStr ?? '1')
  const torneo = useTorneo(id)
  const comps = useMapaCompetidores(id)
  const pantalla = useLiveQuery(() => db.pantallas.get(tatami), [tatami])
  const cat = useLiveQuery(() => (pantalla?.categoriaId ? db.categorias.get(pantalla.categoriaId) : undefined), [pantalla?.categoriaId])
  return <PublicaVista torneo={torneo} tatami={tatami} pantalla={pantalla?.torneoId === id ? pantalla : undefined} cat={cat} comps={comps} />
}

export type TorneoPublico = Pick<Torneo, 'nombre' | 'logoDojo' | 'logoTorneo'>

/** Lo que se ve en el TV. Los datos vienen de esta notebook o, por link, de la nube. */
export function PublicaVista({ torneo, tatami, pantalla, cat, comps }: {
  torneo?: TorneoPublico
  tatami: number
  pantalla?: Pantalla
  cat?: Categoria
  comps: Map<string, Competidor>
}) {
  const nombre = (cid?: string) => nombreCompleto(cid ? comps.get(cid) : undefined)

  const espera = (
    <div className="publica" style={{ alignItems: 'center', justifyContent: 'center', gap: 20 }}>
      <div className="row" style={{ gap: 30 }}>
        <Logo src={torneo?.logoDojo} alt="Dojo" />
        <Logo src={torneo?.logoTorneo} alt="Torneo" />
      </div>
      <div className="bb gold" style={{ fontSize: '9vh' }}>{torneo?.nombre ?? 'Torneo de Karate'}</div>
      <div className="bb muted" style={{ fontSize: '5vh' }}>Tatami {tatami}</div>
    </div>
  )
  if (!torneo || !pantalla || !cat) return espera

  const barra = (etiqueta: string, centro: string) => (
    <div className="topbar">
      <Logo src={torneo.logoDojo} alt="Dojo" />
      <div className="topbar-title">
        <div className="lbl" style={{ margin: 0 }}>{etiqueta}</div>
        <div className="bb gold" style={{ fontSize: '4.5vh' }}>{centro.toUpperCase()}</div>
        <div className="muted" style={{ fontSize: 14 }}>{cat.nombre}</div>
      </div>
      <Logo src={torneo.logoTorneo} alt="Torneo" />
    </div>
  )

  if (cat.modalidad === 'Kumite' && cat.llave) {
    const c = cat.llave.combates.find((x) => x.id === pantalla.combateId) ?? combateActual(cat.llave)
    if (!c) {
      return (
        <div className="publica">
          {barra('Resultado final', cat.nombre)}
          <Podio filas={podioKumite(cat.llave).map((p) => ({ puesto: p.puesto, competidor: comps.get(p.competidorId) }))} />
        </div>
      )
    }
    return (
      <div className="publica">
        <KumiteBoard combate={c} shiro={c.shiro ? comps.get(c.shiro) : undefined} aka={c.aka ? comps.get(c.aka) : undefined} logo={torneo.logoTorneo} espejo={pantalla.espejo} aviso={pantalla.aviso} alto="100vh" />
      </div>
    )
  }

  const k = cat.kata
  if (!k) return espera
  const enDesempate = k.fase.startsWith('desempate')
  const idActual = enDesempate ? competidorEnDesempate(k) : k.orden[k.actual]
  const seg = k.segmentos[0]
  const rr = nombreRondaKata(k)

  if (k.fase === 'presenta' || k.fase === 'desempate_presenta') {
    const sig = enDesempate ? (seg && k.rondaActual ? seg.miembros[k.rondaActual.idx + 1] : undefined) : k.orden[k.actual + 1]
    return (
      <div className="publica" style={{ justifyContent: 'center' }}>
        <Anuncio etiqueta={enDesempate ? 'Por desempate se presenta' : rr ? `${rr} · Se presenta` : 'Se presenta'} nombre={nombre(idActual)} siguiente={sig ? nombre(sig) : null} />
      </div>
    )
  }
  if (k.fase === 'puntuar' || k.fase === 'desempate_puntuar') {
    const prev = pantalla.kataPreview?.competidorId === idActual ? pantalla.kataPreview : undefined
    return (
      <div className="publica">
        {barra(enDesempate ? 'Ronda de desempate' : rr ? `${rr} · Competidor en turno` : 'Competidor en turno', nombre(idActual))}
        <div className="page" style={{ maxWidth: 1400, width: '100%', paddingTop: '5vh' }}>
          {prev ? (
            <NotasPublicas notas={prev.notas} calc={prev.calc} titulo={enDesempate ? 'Puntaje desempate' : 'Puntaje final'} />
          ) : (
            <div className="anuncio" style={{ minHeight: '50vh' }}>
              <div className="anuncio-lbl">Esperando puntuación</div>
            </div>
          )}
        </div>
      </div>
    )
  }
  if (k.fase === 'hantei' && seg) {
    const v = pantalla.hanteiVotos ?? []
    const r = v.filter((x) => x === 'rojo').length
    const b = v.filter((x) => x === 'blanco').length
    return (
      <div className="publica">
        {barra('Hantei', 'Decisión de los jueces')}
        <div className="grid2" style={{ padding: '6vh 4vw', gap: '4vw' }}>
          <div className="card" style={{ background: 'rgba(192,57,43,0.15)', borderColor: 'var(--red)', textAlign: 'center', padding: '4vh' }}>
            <div className="lbl" style={{ color: 'var(--red-light)', fontSize: 18 }}>Rojo</div>
            <div className="bb" style={{ fontSize: '8vh', color: 'var(--red-light)' }}>{nombre(seg.miembros[0])}</div>
            <div className="bb" style={{ fontSize: '14vh', color: 'var(--red-light)' }}>{r}</div>
          </div>
          <div className="card" style={{ background: 'rgba(240,240,240,0.08)', borderColor: '#ccc', textAlign: 'center', padding: '4vh' }}>
            <div className="lbl" style={{ color: '#ddd', fontSize: 18 }}>Blanco</div>
            <div className="bb" style={{ fontSize: '8vh', color: '#eee' }}>{nombre(seg.miembros[1])}</div>
            <div className="bb" style={{ fontSize: '14vh', color: '#eee' }}>{b}</div>
          </div>
        </div>
      </div>
    )
  }
  if (k.fase === 'clasificados') {
    const proxima = nombreRondaKata(k, (k.ronda ?? 0) + 1).toLowerCase()
    return (
      <div className="publica">
        {barra(`Clasificados a la ${proxima}`, cat.nombre)}
        <div className="page stack" style={{ maxWidth: 1100, width: '100%', paddingTop: '4vh', gap: '1.5vh' }}>
          {clasificados(k).map((r, i) => (
            <div key={r.competidorId} className="card between" style={{ padding: '1.6vh 2vw' }}>
              <span className="bb" style={{ fontSize: '5vh' }}><span className="gold">{i + 1}.</span> {nombre(r.competidorId)}</span>
              <span className="bb gold" style={{ fontSize: '5vh' }}>{r.calc.final.toFixed(2)}</span>
            </div>
          ))}
        </div>
      </div>
    )
  }
  return (
    <div className="publica">
      {barra('Resultado final', cat.nombre)}
      <Podio
        filas={puestos(k.resultados).map((p) => ({
          puesto: p.puesto,
          competidor: comps.get(p.r.competidorId),
          detalle: p.r.calc.final.toFixed(2),
        }))}
      />
    </div>
  )
}
