/**
 * Contraseña del torneo. Como en las herramientas anteriores, bloquea la app al abrirla;
 * acá la elige el organizador y se guarda solo su hash (SHA-256), nunca el texto.
 * Viaja con el paquete para mesas, así cada notebook pide la misma contraseña.
 */
export async function hashClave(torneoId: string, clave: string): Promise<string> {
  const datos = new TextEncoder().encode(`${torneoId}:${clave}`)
  const h = await crypto.subtle.digest('SHA-256', datos)
  return Array.from(new Uint8Array(h), (b) => b.toString(16).padStart(2, '0')).join('')
}

const llave = (torneoId: string) => `torneo-desbloqueado:${torneoId}`

/** El desbloqueo dura mientras la ventana esté abierta (sessionStorage). */
export function estaDesbloqueado(torneoId: string, claveHash?: string): boolean {
  return !claveHash || sessionStorage.getItem(llave(torneoId)) === claveHash
}

export function marcarDesbloqueado(torneoId: string, claveHash: string) {
  sessionStorage.setItem(llave(torneoId), claveHash)
}

export function bloquear(torneoId: string) {
  sessionStorage.removeItem(llave(torneoId))
}
