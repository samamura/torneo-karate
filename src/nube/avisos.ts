/** Avisos de mesas abiertas en dos lugares a la vez (lógica pura; ver presencia.ts). */

export interface Presente {
  ventana: string // cada ventana o pestaña abierta
  notebook: string // la misma para todas las ventanas de una notebook
  tatami?: number // undefined: no es una mesa (por ejemplo, el panel)
  categoriaId?: string
  desde: number
  emergencia?: number // la mesa avisó una emergencia médica (desde cuándo)
}

export interface Aviso {
  tipo: 'mismo_tatami' | 'misma_categoria'
  otraNotebook: boolean // false: es otra ventana de la misma notebook
  tatami: number
  desde: number
}

/** Avisos para la mesa `yo` según lo que tienen abierto las demás ventanas. */
export function avisosMesa(yo: Pick<Presente, 'ventana' | 'notebook' | 'tatami' | 'categoriaId'>, todos: Presente[]): Aviso[] {
  const out: Aviso[] = []
  for (const p of todos) {
    if (p.ventana === yo.ventana || p.tatami === undefined) continue
    const otraNotebook = p.notebook !== yo.notebook
    if (p.tatami === yo.tatami) out.push({ tipo: 'mismo_tatami', otraNotebook, tatami: p.tatami, desde: p.desde })
    else if (yo.categoriaId && p.categoriaId === yo.categoriaId) out.push({ tipo: 'misma_categoria', otraNotebook, tatami: p.tatami, desde: p.desde })
  }
  return out
}

/** Para el panel: qué ventanas tienen abierto cada tatami. */
export function abiertasPorTatami(todos: Presente[]): Map<number, Presente[]> {
  const m = new Map<number, Presente[]>()
  for (const p of todos) if (p.tatami !== undefined) m.set(p.tatami, [...(m.get(p.tatami) ?? []), p])
  return m
}

/** Texto del aviso para la pantalla de la mesa. */
export function textoAviso(a: Aviso, tatami: number, categoria?: string): string {
  const donde = a.otraNotebook ? 'otra notebook' : 'otra ventana de esta notebook'
  const hora = new Date(a.desde).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' })
  if (a.tipo === 'mismo_tatami')
    return `El tatami ${tatami} también está abierto en ${donde} (desde las ${hora}). Si las dos cargan combates, los resultados se pueden mezclar: dejalo abierto en una sola.`
  return `«${categoria ?? 'Esta categoría'}» también está abierta en el tatami ${a.tatami} (${donde}). Revisá con el organizador cuál de las dos mesas la juega.`
}
