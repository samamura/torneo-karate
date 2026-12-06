import { useLiveQuery } from 'dexie-react-hooks'
import { useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Topbar } from '../components/Comunes'
import { db } from '../db'
import { crearTorneo, importarPaquete } from '../logic/torneo'
import { hayNube } from '../nube/cliente'
import { unirseConCodigo } from '../nube/sync'

export default function Inicio() {
  const torneos = useLiveQuery(() => db.torneos.orderBy('creado').reverse().toArray(), [])
  const nav = useNavigate()
  const archivo = useRef<HTMLInputElement>(null)
  const [msg, setMsg] = useState<{ ok: boolean; texto: string }>()
  const [uniendo, setUniendo] = useState(false)

  async function nuevo() {
    const id = await crearTorneo()
    nav(`/t/${id}/config`)
  }

  async function importar(f?: File) {
    if (!f) return
    try {
      const r = await importarPaquete(f)
      setMsg({ ok: true, texto: r.nuevo ? 'Torneo importado.' : `Resultados importados: ${r.actualizadas} categorías actualizadas.` })
      if (r.nuevo) nav(`/t/${r.torneoId}`)
    } catch (e) {
      setMsg({ ok: false, texto: e instanceof Error ? e.message : 'No se pudo leer el archivo.' })
    }
  }

  return (
    <>
      <Topbar titulo="Torneo de Karate" sub="Sistema de competencia" />
      <div className="page" style={{ maxWidth: 820 }}>
        <div className="between" style={{ marginBottom: 14 }}>
          <span className="lbl" style={{ margin: 0 }}>Torneos en esta notebook</span>
          <div className="row">
            {hayNube && (
              <button className="btn" onClick={() => setUniendo(!uniendo)}>
                Unirse con código
              </button>
            )}
            <button className="btn" onClick={() => archivo.current?.click()}>
              Importar paquete
            </button>
            <button className="btn btn-gold" onClick={nuevo}>
              + Nuevo torneo
            </button>
            <input ref={archivo} type="file" accept=".json" hidden onChange={(e) => (importar(e.target.files?.[0]), (e.target.value = ''))} />
          </div>
        </div>
        {msg && <div className={msg.ok ? 'ok' : 'err'} style={{ marginBottom: 10 }}>{msg.texto}</div>}
        {uniendo && <Unirse onListo={(id) => nav(`/t/${id}`)} />}
        <div className="stack">
          {torneos?.length === 0 && (
            <div className="card muted">
              Creá tu primer torneo, o importá el paquete que te pasó el organizador para usar esta notebook como mesa.
            </div>
          )}
          {torneos?.map((t) => (
            <div className="card between" key={t.id}>
              <div>
                <div className="bb gold" style={{ fontSize: 24 }}>
                  {t.nombre}
                </div>
                <div className="muted" style={{ fontSize: 13 }}>
                  {t.fecha.split('-').reverse().join('/')} · {t.sede || 'Sin sede'} · {t.tatamis} tatamis
                </div>
              </div>
              <div className="row">
                <Link className="btn" to={`/t/${t.id}/config`}>
                  Configurar
                </Link>
                <Link className="btn btn-gold" to={`/t/${t.id}`}>
                  Abrir
                </Link>
              </div>
            </div>
          ))}
        </div>
        <p className="muted" style={{ fontSize: 13, marginTop: 24 }}>
          Todo se guarda en esta notebook y funciona sin internet. Para usar otra notebook como mesa:{' '}
          {hayNube ? '«Unirse con código» (con el código que muestra el panel del organizador), o ' : ''}
          exportá el paquete del torneo desde el panel y abrilo acá con «Importar paquete».
        </p>
      </div>
    </>
  )
}

function Unirse({ onListo }: { onListo: (torneoId: string) => void }) {
  const [codigo, setCodigo] = useState('')
  const [clave, setClave] = useState('')
  const [error, setError] = useState('')
  const [trabajando, setTrabajando] = useState(false)
  async function unirse() {
    if (!codigo.trim() || !clave) return setError('Completá el código y la contraseña.')
    setTrabajando(true)
    setError('')
    try {
      onListo(await unirseConCodigo(codigo, clave))
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo unir al torneo.')
      setTrabajando(false)
    }
  }
  return (
    <div className="card stack" style={{ marginBottom: 14, borderColor: 'var(--gold)' }}>
      <div style={{ fontWeight: 700 }}>Unirse a un torneo en la nube</div>
      <div className="muted" style={{ fontSize: 13 }}>El organizador ve el código en su panel. La contraseña es la del torneo. Hace falta internet solo esta vez.</div>
      <div className="row">
        <input aria-label="Código del torneo" placeholder="Código" value={codigo} maxLength={6} style={{ width: 130, textTransform: 'uppercase', letterSpacing: '0.15em' }} onChange={(e) => setCodigo(e.target.value.toUpperCase())} />
        <input aria-label="Contraseña del torneo" type="password" autoComplete="off" placeholder="Contraseña" value={clave} onChange={(e) => setClave(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && void unirse()} />
        <button className="btn btn-gold" disabled={trabajando} onClick={unirse}>{trabajando ? 'Uniendo…' : 'Unirse'}</button>
      </div>
      {error && <div className="err" style={{ fontSize: 13 }}>{error}</div>}
    </div>
  )
}
