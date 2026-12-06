/**
 * Pide al navegador que no borre los datos de la app (IndexedDB) aunque se quede
 * sin espacio. Sin este permiso, Chrome puede borrarlos solo cuando falta lugar
 * en el disco. Chrome lo concede sin preguntar si la app está instalada o se usa
 * seguido; Firefox muestra un aviso.
 */
let estado: boolean | undefined
let pedido: Promise<boolean | undefined> | undefined

export function pedirPersistencia(): Promise<boolean | undefined> {
  pedido ??= (async () => {
    if (!navigator.storage?.persist) return undefined // navegador sin soporte: no hay nada que hacer
    try {
      estado = (await navigator.storage.persisted()) || (await navigator.storage.persist())
    } catch {
      estado = undefined
    }
    return estado
  })()
  return pedido
}

/** Para volver a pedirlo (por ejemplo, después de instalar la app). */
export function reintentarPersistencia() {
  pedido = undefined
  return pedirPersistencia()
}
