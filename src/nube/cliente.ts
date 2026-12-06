import { createClient, type SupabaseClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const clave = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined

/**
 * Cliente de Supabase, o null si la app se compiló sin nube (funciona solo local).
 * Si las variables están mal cargadas, la app sigue andando sin nube en vez de romperse.
 */
export const supabase: SupabaseClient | null = crear()

function crear(): SupabaseClient | null {
  if (!url || !clave) return null
  if (!/^https:\/\/[^\s]+$/.test(url)) {
    console.warn('VITE_SUPABASE_URL no es una dirección https: la nube queda desactivada.')
    return null
  }
  try {
    return createClient(url, clave, { auth: { persistSession: true, autoRefreshToken: true } })
  } catch (e) {
    console.warn('No se pudo configurar la nube:', e)
    return null
  }
}

export const hayNube = supabase !== null

/** Sesión anónima de esta notebook (se crea la primera vez y queda guardada). */
export async function asegurarSesion(): Promise<string> {
  if (!supabase) throw new Error('La app no tiene la nube configurada.')
  const { data } = await supabase.auth.getSession()
  if (data.session) return data.session.user.id
  const r = await supabase.auth.signInAnonymously()
  if (r.error || !r.data.user) throw new Error(r.error?.message ?? 'No se pudo iniciar sesión en la nube.')
  return r.data.user.id
}
