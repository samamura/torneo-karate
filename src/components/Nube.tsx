import { useState } from 'react'
import { hayNube } from '../nube/cliente'
import { useEstadoNube } from '../nube/hooks'
import { activarNube, desconectarNube, sincronizar } from '../nube/sync'
import type { EstadoNube } from '../nube/sync'
import type { Torneo } from '../types'

const hora = (t?: number) => (t ? new Date(t).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' }) : '')

export function textoEstado(e: EstadoNube): { clase: string; texto: string } {
  const pend = e.pendientes ? ` · ${e.pendientes} por subir` : ''
  switch (e.fase) {
    case 'sincronizado':
      return { clase: 'pill-ok', texto: `Nube · sincronizado${e.ultima ? ` ${hora(e.ultima)}` : ''}` }
    case 'subiendo':
      return { clase: 'pill-ok', texto: `Nube · subiendo${pend}` }
    case 'conectando':
      return { clase: 'pill-muted', texto: `Nube · conectando${pend}` }
    case 'sin_conexion':
      return { clase: 'pill-warn', texto: `Sin conexión · guardado en esta notebook${pend}` }
    case 'error':
      return { clase: 'pill-warn', texto: `Nube con error${pend}` }
  }
}

/** Indicador para la barra de la mesa: estado de la nube, o el aviso de siempre si el torneo es solo local. */
export function PillConexion({ torneoId, enLinea }: { torneoId: string; enLinea: boolean }) {
  const e = useEstadoNube(torneoId)
  if (!e) return <span className={`pill ${enLinea ? 'pill-ok' : 'pill-warn'}`}>{enLinea ? 'En línea · guardado en esta notebook' : 'Sin conexión · guardado en esta notebook'}</span>
  const t = textoEstado(e)
  return <span className={`pill ${t.clase}`} title={e.error}>{t.texto}</span>
}

export const linkPantalla = (torneoId: string, tatami: number) => `${location.origin}/vivo/${torneoId}/${tatami}`

/** Tarjeta del panel: activar la nube, mostrar el código para las mesas y el estado. */
export function TarjetaNube({ torneo }: { torneo: Torneo }) {
  const e = useEstadoNube(torneo.id)
  const [msg, setMsg] = useState<{ ok: boolean; texto: string }>()
  const [trabajando, setTrabajando] = useState(false)
  if (!hayNube) return null

  async function activar() {
    setTrabajando(true)
    setMsg(undefined)
    try {
      const codigo = await activarNube(torneo.id)
      setMsg({ ok: true, texto: `Listo. Las mesas se unen con el código ${codigo} y la contraseña del torneo.` })
    } catch (err) {
      setMsg({ ok: false, texto: err instanceof Error ? err.message : 'No se pudo activar la nube.' })
    } finally {
      setTrabajando(false)
    }
  }

  if (!e) {
    return (
      <div className="card between">
        <div>
          <div style={{ fontWeight: 700 }}>Nube</div>
          <div className="muted" style={{ fontSize: 13 }}>
            {torneo.codigoNube
              ? `Este torneo está en la nube (código ${torneo.codigoNube}), pero esta notebook no sincroniza.`
              : 'Sincroniza todas las notebooks en vivo, sin pasar archivos. Si se corta internet se sigue trabajando y se sube al volver.'}
          </div>
          {msg && <div className={msg.ok ? 'ok' : 'err'} style={{ fontSize: 13 }}>{msg.texto}</div>}
        </div>
        <button className="btn btn-gold" disabled={trabajando} onClick={activar}>
          {trabajando ? 'Activando…' : torneo.codigoNube ? 'Volver a sincronizar' : 'Activar nube'}
        </button>
      </div>
    )
  }

  const t = textoEstado(e)
  return (
    <div className="card stack" style={{ gap: 8 }}>
      <div className="between">
        <div className="row" style={{ gap: 14 }}>
          <div>
            <div className="lbl" style={{ margin: 0 }}>Código para las mesas</div>
            <div className="bb gold" style={{ fontSize: 34, letterSpacing: '0.15em' }}>{torneo.codigoNube ?? '—'}</div>
          </div>
          <div className="muted" style={{ fontSize: 13, maxWidth: 380 }}>
            En cada notebook: Inicio → «Unirse con código», con este código y la contraseña del torneo.
          </div>
        </div>
        <div className="stack" style={{ gap: 6, alignItems: 'flex-end' }}>
          <span className={`pill ${t.clase}`} title={e.error}>{t.texto}</span>
          <div className="row">
            <button className="btn btn-sm" onClick={() => void sincronizar(torneo.id)}>Sincronizar ahora</button>
            <button
              className="btn btn-sm"
              onClick={() => {
                if (confirm('¿Dejar de sincronizar en esta notebook? Los datos quedan acá y en la nube; las demás notebooks siguen sincronizando.')) void desconectarNube(torneo.id)
              }}
            >
              Dejar de sincronizar
            </button>
          </div>
        </div>
      </div>
      {e.error && <div className="err" style={{ fontSize: 13 }}>⚠ {e.error}</div>}
      {msg && <div className={msg.ok ? 'ok' : 'err'} style={{ fontSize: 13 }}>{msg.texto}</div>}
    </div>
  )
}
