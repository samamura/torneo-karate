import { useEffect, useRef, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useTorneo } from '../hooks'
import { estaDesbloqueado, hashClave, marcarDesbloqueado } from '../logic/clave'
import { Cargando, Logo } from './Comunes'

/** Pide la contraseña del torneo antes de mostrar el panel, la configuración o la mesa. */
export function ConClave({ children }: { children: React.ReactNode }) {
  const { id } = useParams()
  const torneo = useTorneo(id)
  const [, refrescar] = useState(0)
  if (torneo === undefined) return <Cargando />
  if (!torneo || estaDesbloqueado(torneo.id, torneo.claveHash)) return <>{children}</>
  return (
    <PantallaClave
      nombre={torneo.nombre}
      logos={[torneo.logoDojo, torneo.logoTorneo]}
      onProbar={async (v) => {
        const h = await hashClave(torneo.id, v)
        if (h !== torneo.claveHash) return false
        marcarDesbloqueado(torneo.id, h)
        refrescar((n) => n + 1)
        return true
      }}
    />
  )
}

function PantallaClave({ nombre, logos, onProbar }: { nombre: string; logos: (string | undefined)[]; onProbar: (v: string) => Promise<boolean> }) {
  const [valor, setValor] = useState('')
  const [error, setError] = useState(false)
  const ref = useRef<HTMLInputElement>(null)
  useEffect(() => ref.current?.focus(), [])
  async function probar() {
    if (!valor) return setError(true)
    if (await onProbar(valor)) return
    setError(true)
    setValor('')
    ref.current?.focus()
    setTimeout(() => setError(false), 2000)
  }
  return (
    <div className="clave-fondo">
      <div className="card stack clave-caja">
        <div className="row" style={{ justifyContent: 'center' }}>
          <Logo src={logos[0]} alt="Dojo" />
          <Logo src={logos[1]} alt="Torneo" />
        </div>
        <div className="bb gold" style={{ fontSize: 30, textAlign: 'center' }}>{nombre}</div>
        <label>
          <span className="lbl">Contraseña</span>
          <input
            ref={ref}
            className="full"
            type="password"
            autoComplete="off"
            placeholder="Ingresá la contraseña..."
            value={valor}
            onChange={(e) => {
              setValor(e.target.value)
              setError(false)
            }}
            onKeyDown={(e) => e.key === 'Enter' && void probar()}
          />
        </label>
        <div className="err" style={{ minHeight: 22, textAlign: 'center', letterSpacing: '0.1em' }}>{error && 'CONTRASEÑA INCORRECTA'}</div>
        <button className="btn btn-gold" style={{ padding: 12, fontSize: '1.1rem', letterSpacing: '0.1em' }} onClick={probar}>
          INGRESAR
        </button>
        <Link to="/" className="muted" style={{ textAlign: 'center', fontSize: 13 }}>Volver al inicio</Link>
      </div>
    </div>
  )
}
