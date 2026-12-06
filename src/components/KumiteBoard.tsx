import { fmtReloj } from '../hooks'
import { nombreCompleto } from '../logic/categorias'
import { PENALIZACIONES } from '../types'
import type { ClavePenalizacion, Combate, Competidor, Lado } from '../types'

interface Props {
  combate: Combate
  shiro?: Competidor
  aka?: Competidor
  logo?: string
  espejo: boolean
  interactivo?: boolean
  flash?: { lado: Lado; tipo: 'mas' | 'menos'; n: number }
  aviso?: string
  onSumar?: (lado: Lado, delta: 1 | -1) => void
  onPenal?: (lado: Lado, pen: ClavePenalizacion, idx: number) => void
  alto?: string
}

/** Marcador de kumite con la estética de Kumite.html: shiro gris a la izquierda, aka rojo a la derecha. */
export default function KumiteBoard({ combate, shiro, aka, logo, espejo, interactivo, flash, aviso, onSumar, onPenal, alto }: Props) {
  const panel = (lado: Lado, c?: Competidor) => (
    <div className={`kpanel ${lado}`}>
      <div className="knombre">{c ? nombreCompleto(c) : lado === 'shiro' ? 'SHIRO' : 'AKA'}</div>
      <div className="kclub">{c?.club}</div>
      <div className="kpens">
        {PENALIZACIONES.map((p) => (
          <div className="kpen" key={p.clave}>
            <span className="kpen-lbl">{p.nombre.toUpperCase()}</span>
            <div style={{ display: 'flex', gap: 5, flexDirection: lado === 'aka' ? 'row-reverse' : 'row' }}>
              {combate.penal[lado][p.clave].map((on, i) => (
                <button
                  key={i}
                  className={`pbox${on ? ' on' : ''}`}
                  aria-label={`${p.nombre} ${i + 1} ${lado}`}
                  disabled={!interactivo}
                  style={{ cursor: interactivo ? 'pointer' : 'default' }}
                  onClick={(e) => {
                    e.stopPropagation()
                    onPenal?.(lado, p.clave, i)
                  }}
                />
              ))}
            </div>
          </div>
        ))}
      </div>
      <div
        className={`kscore${flash?.lado === lado ? ' ' + flash.tipo : ''}`}
        key={flash?.lado === lado ? flash.n : undefined}
        style={{ cursor: interactivo ? 'pointer' : 'default' }}
        onClick={() => interactivo && onSumar?.(lado, 1)}
        onContextMenu={(e) => {
          if (!interactivo) return
          e.preventDefault()
          onSumar?.(lado, -1)
        }}
        title={interactivo ? 'Clic: +1 · Clic derecho: −1' : undefined}
      >
        {combate.puntos[lado]}
      </div>
    </div>
  )
  const fin = combate.reloj.restante <= 0
  return (
    <div className={`kumite${espejo ? ' espejo' : ''}`} style={{ minHeight: alto }}>
      {panel('shiro', shiro)}
      <div className="kdiv" />
      {panel('aka', aka)}
      {logo && <img className="klogo" src={logo} alt="" />}
      <div className={`kreloj${fin ? ' fin' : ''}`}>{fmtReloj(combate.reloj.restante)}</div>
      {aviso && (
        <div className="kganador">
          <span>{aviso}</span>
        </div>
      )}
    </div>
  )
}
