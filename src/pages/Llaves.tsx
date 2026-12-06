import { useParams } from 'react-router-dom'
import { Cargando, Topbar } from '../components/Comunes'
import { useCategorias, useMapaCompetidores, useTorneo } from '../hooks'
import { nombreCompleto } from '../logic/categorias'
import { VistaLlave } from './MesaKumite'

/** Llaves y órdenes de salida listos para imprimir (respaldo en papel). */
export default function Llaves() {
  const { id } = useParams()
  const torneo = useTorneo(id)
  const cats = useCategorias(id)
  const comps = useMapaCompetidores(id)
  if (!torneo || !cats) return <Cargando />
  const nombre = (cid?: string) => nombreCompleto(cid ? comps.get(cid) : undefined)
  const conLlave = cats.filter((c) => c.llave || c.kata).sort((a, b) => (a.tatami ?? 99) - (b.tatami ?? 99) || a.orden - b.orden)
  return (
    <>
      <Topbar torneo={torneo} sub="Llaves y órdenes de salida" volver={`/t/${torneo.id}`} />
      <div className="page stack">
        <div className="row no-print">
          <button className="btn btn-gold" onClick={() => window.print()}>Imprimir / guardar PDF</button>
          <span className="muted" style={{ fontSize: 13 }}>{conLlave.length} categorías</span>
        </div>
        {conLlave.length === 0 && <div className="muted">Todavía no hay llaves generadas.</div>}
        {conLlave.map((c) => (
          <div key={c.id} className="card" style={{ breakInside: 'avoid' }}>
            <div className="between">
              <span className="bb gold" style={{ fontSize: 22 }}>{c.nombre}</span>
              <span className="muted">{c.tatami ? `Tatami ${c.tatami}` : 'Sin tatami'}</span>
            </div>
            {c.llave && <VistaLlave cat={c} nombre={nombre} />}
            {c.kata && (
              <ol style={{ columns: 2, margin: '8px 0 0' }}>
                {c.kata.orden.map((cid) => (
                  <li key={cid}>
                    {nombre(cid)} <span className="muted">· {comps.get(cid)?.club}</span>
                  </li>
                ))}
              </ol>
            )}
          </div>
        ))}
      </div>
    </>
  )
}
