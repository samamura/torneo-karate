import { useEffect, useMemo, useState } from 'react'
import { useParams } from 'react-router-dom'
import { supabase } from '../nube/cliente'
import type { DatosPantallaPublica } from '../nube/sync'
import type { Competidor } from '../types'
import { PublicaVista, type TorneoPublico } from './Publica'

/**
 * Pantalla del público por link (/vivo/:torneo/:tatami): se abre en cualquier TV,
 * tablet o celular con internet, sin instalar nada ni contraseña. Lee la copia que
 * publica la mesa en la nube (solo nombres, dojos y puntajes) y se actualiza en vivo.
 */
export default function PublicaNube() {
  const { id = '', tatami: tStr } = useParams()
  const tatami = parseInt(tStr ?? '1')
  const [torneo, setTorneo] = useState<TorneoPublico>()
  const [datos, setDatos] = useState<DatosPantallaPublica>()
  const [error, setError] = useState('')

  useEffect(() => {
    if (!supabase) return setError('Esta versión de la app no tiene la nube configurada.')
    const sb = supabase
    let vivo = true
    void sb.rpc('torneo_publico', { p_id: id }).then(({ data }) => vivo && data && setTorneo(data as TorneoPublico))
    const leer = () =>
      sb
        .from('pantallas_publicas')
        .select('datos')
        .eq('torneo_id', id)
        .eq('tatami', tatami)
        .maybeSingle()
        .then(({ data }) => vivo && data && setDatos(data.datos as DatosPantallaPublica))
    void leer()
    const canal = sb
      .channel(`pantalla:${id}:${tatami}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'pantallas_publicas', filter: `torneo_id=eq.${id}` }, (p) => {
        const fila = p.new as { tatami?: number; datos?: DatosPantallaPublica }
        if (fila.tatami === tatami && fila.datos) setDatos(fila.datos)
      })
      .subscribe((estado) => {
        if (estado === 'SUBSCRIBED') void leer() // por si cambió algo mientras se conectaba
      })
    // Al volver la conexión se relee todo.
    const alVolver = () => void leer()
    window.addEventListener('online', alVolver)
    return () => {
      vivo = false
      window.removeEventListener('online', alVolver)
      void sb.removeChannel(canal)
    }
  }, [id, tatami])

  const comps = useMemo(
    () => new Map((datos?.competidores ?? []).map((c) => [c.id, { ...c, torneoId: id, modalidades: [], categoriaIds: [] } as Competidor])),
    [datos, id],
  )

  if (error) return <div className="page err">{error}</div>
  return <PublicaVista torneo={torneo} tatami={tatami} pantalla={datos?.pantalla} cat={datos?.categoria} comps={comps} />
}
