import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect, useMemo, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { Cargando, Logo } from '../components/Comunes'
import { db } from '../db'
import { useEnLinea, useMapaCompetidores, useTorneo } from '../hooks'
import { avance } from '../logic/resultados'
import { setPantalla } from '../logic/mesa'
import { exportarPaquete } from '../logic/torneo'
import MesaKata from './MesaKata'
import MesaKumite from './MesaKumite'
import { PillConexion, linkPantalla } from '../components/Nube'
import { estaEnNube } from '../nube/salida'
import { abrirMesa } from '../nube/sync'
import { anunciar, avisosMesa, miNotebook, miVentana, usePresentes } from '../nube/presencia'
import { textoAviso } from '../nube/avisos'

export default function Mesa() {
  const { id, tatami: tStr } = useParams()
  const tatami = parseInt(tStr ?? '1')
  const torneo = useTorneo(id)
  const comps = useMapaCompetidores(id)
  const cats = useLiveQuery(
    async () => (id ? (await db.categorias.where('tatami').equals(tatami).toArray()).filter((c) => c.torneoId === id).sort((a, b) => a.orden - b.orden) : []),
    [id, tatami],
  )
  const pantalla = useLiveQuery(() => db.pantallas.get(tatami), [tatami])
  const enLinea = useEnLinea()
  const [elegida, setElegida] = useState<string>()

  const jugables = useMemo(() => (cats ?? []).filter((c) => c.llave || c.kata), [cats])
  const porDefecto = jugables.find((c) => c.estado === 'en_curso') ?? jugables.find((c) => c.estado === 'pendiente') ?? jugables[0]
  const cat = jugables.find((c) => c.id === elegida) ?? porDefecto
  const siguiente = jugables.find((c) => c.estado !== 'terminada' && c.id !== cat?.id)

  // Esta ventana es la mesa del tatami: es la que publica la pantalla del público por link.
  useEffect(() => (id ? abrirMesa(id, tatami) : undefined), [id, tatami])

  // Avisar si este tatami (o esta categoría) está abierto en otro lugar a la vez.
  const enNube = !!id && estaEnNube(id)
  const emergencia = pantalla?.torneoId === id ? pantalla?.emergencia : undefined
  useEffect(() => (id && enNube ? anunciar(id, tatami, cat?.id, emergencia) : undefined), [id, enNube, tatami, cat?.id, emergencia])
  const presentes = usePresentes(enNube ? id : undefined)
  const avisos = avisosMesa({ ventana: miVentana, notebook: miNotebook, tatami, categoriaId: cat?.id }, presentes)

  useEffect(() => {
    if (id && cat) void setPantalla(tatami, id, { categoriaId: cat.id, kataPreview: undefined, hanteiVotos: undefined, aviso: undefined })
  }, [id, tatami, cat?.id])

  if (!torneo || !cats) return <Cargando />
  const espejo = pantalla?.torneoId === id ? !!pantalla?.espejo : false

  return (
    <div style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column' }}>
      <div className="between no-print" style={{ padding: '6px 12px', background: '#0b0b12', borderBottom: '1px solid var(--border)', fontSize: 14 }}>
        <div className="row">
          <Link to={`/t/${torneo.id}`} className="btn btn-sm" aria-label="Volver al panel">←</Link>
          <span className="bb gold" style={{ fontSize: 20 }}>Tatami {tatami}</span>
          <select value={cat?.id ?? ''} onChange={(e) => setElegida(e.target.value)} aria-label="Categoría en curso" style={{ maxWidth: 380 }}>
            {jugables.length === 0 && <option value="">Sin categorías con llave</option>}
            {jugables.map((c) => {
              const a = avance(c)
              return (
                <option key={c.id} value={c.id}>
                  {c.estado === 'terminada' ? '✓ ' : c.estado === 'en_curso' ? '▶ ' : ''}
                  {c.nombre} ({a.hechos}/{a.total})
                </option>
              )
            })}
          </select>
        </div>
        <div className="row">
          <button className="btn btn-sm" onClick={() => window.open(`/t/${torneo.id}/pantalla/${tatami}`, `publico-${tatami}`, 'popup,width=1280,height=720')}>
            Abrir pantalla del público
          </button>
          <button className="btn btn-sm" onClick={() => exportarPaquete(torneo.id, tatami)} title="Para llevar los resultados a la notebook del organizador">
            Exportar resultados
          </button>
          {estaEnNube(torneo.id) && (
            <button className="btn btn-sm" title="Para abrir la pantalla del público en cualquier TV, tablet o celular con internet" onClick={() => void navigator.clipboard.writeText(linkPantalla(torneo.id, tatami)).then(() => alert(`Link copiado:\n${linkPantalla(torneo.id, tatami)}`))}>
              Copiar link de pantalla
            </button>
          )}
          <PillConexion torneoId={torneo.id} enLinea={enLinea} />
        </div>
      </div>

      {avisos.map((a, i) => (
        <div key={i} role="alert" className="no-print" style={{ padding: '8px 14px', background: 'rgba(220, 38, 38, 0.18)', borderBottom: '1px solid rgba(220, 38, 38, 0.5)', color: '#fca5a5', fontWeight: 700, fontSize: 15 }}>
          ⚠ {textoAviso(a, tatami, cat?.nombre)}
        </div>
      ))}

      {!cat && (
        <div className="page stack" style={{ alignItems: 'center', textAlign: 'center', paddingTop: 60 }}>
          <div className="row">
            <Logo src={torneo.logoDojo} alt="Dojo" />
            <Logo src={torneo.logoTorneo} alt="Torneo" />
          </div>
          <div className="bb gold" style={{ fontSize: 36 }}>{torneo.nombre}</div>
          <div className="muted">
            Este tatami no tiene categorías con llave. Asigná categorías y generá las llaves en la configuración (paso 5).
          </div>
          <Link className="btn btn-gold" to={`/t/${torneo.id}/config`}>Ir a la configuración</Link>
        </div>
      )}
      {cat?.modalidad === 'Kumite' && cat.llave && (
        <MesaKumite
          key={cat.id}
          torneo={torneo}
          cat={cat}
          comps={comps}
          tatami={tatami}
          espejo={espejo}
          emergencia={emergencia}
          avisoLlega={!enNube ? 'local' : enLinea ? 'nube' : 'sin_conexion'}
          siguiente={siguiente}
          onSiguiente={() => siguiente && setElegida(siguiente.id)}
        />
      )}
      {cat?.modalidad === 'Kata' && cat.kata && (
        <MesaKata key={cat.id} torneo={torneo} cat={cat} comps={comps} tatami={tatami} siguiente={siguiente} onSiguiente={() => siguiente && setElegida(siguiente.id)} />
      )}
    </div>
  )
}
