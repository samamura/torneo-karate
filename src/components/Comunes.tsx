import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import type { Torneo } from '../types'

export function Logo({ src, alt }: { src?: string; alt: string }) {
  return src ? <img className="logo" src={src} alt={alt} /> : <div className="logo bb">{alt}</div>
}

export function Topbar({ torneo, titulo, sub, volver }: { torneo?: Torneo; titulo?: ReactNode; sub?: ReactNode; volver?: string }) {
  return (
    <div className="topbar">
      <div className="row" style={{ flexShrink: 0 }}>
        {volver && (
          <Link to={volver} className="btn btn-sm no-print" aria-label="Volver">
            ←
          </Link>
        )}
        <Logo src={torneo?.logoDojo} alt="Dojo" />
      </div>
      <div className="topbar-title">
        <div className="bb gold" style={{ fontSize: 28, lineHeight: 1 }}>
          {titulo ?? torneo?.nombre ?? 'Torneo de Karate'}
        </div>
        {sub && <div className="lbl" style={{ margin: 0 }}>{sub}</div>}
      </div>
      <Logo src={torneo?.logoTorneo} alt="Torneo" />
    </div>
  )
}

export function Cargando() {
  return <div className="page muted">Cargando…</div>
}

export function Metrica({ titulo, valor, nota, color }: { titulo: string; valor: ReactNode; nota?: ReactNode; color?: string }) {
  return (
    <div className="card">
      <span className="lbl">{titulo}</span>
      <div className="bb" style={{ fontSize: 32, color, lineHeight: 1.1 }}>
        {valor}
      </div>
      {nota && <div className="muted" style={{ fontSize: 12 }}>{nota}</div>}
    </div>
  )
}
