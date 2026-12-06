import { createClient, type SupabaseClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const clave = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined

/** Cliente de Supabase, o null si la app se compiló sin nube (funciona solo local). */
export const supabase: SupabaseClient | null =
  url && clave ? createClient(url, clave, { auth: { persistSession: true, autoRefreshToken: true } }) : null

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
