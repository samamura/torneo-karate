export type Modalidad = 'Kata' | 'Kumite'
export type Jueces = 3 | 5

export type VariableClave = 'sexo' | 'edad' | 'peso' | 'graduacion'

export interface VariableConfig {
  activa: boolean
  valores: string[]
}

export interface Torneo {
  id: string
  nombre: string
  fecha: string // YYYY-MM-DD
  sede: string
  tatamis: number
  logoDojo?: string // data URL
  logoTorneo?: string // data URL
  kumiteDuracion: number // segundos
  kataJueces: Jueces
  separarClub: boolean
  /** Kata con varias rondas: cuántos pasan al terminar cada ronda (sin contar la final). Vacío = una sola ronda. */
  kataCortes?: number[]
  /** SHA-256 de la contraseña para abrir el torneo (panel, configuración y mesas). */
  claveHash?: string
  /** Código para que las mesas se unan al torneo en la nube. */
  codigoNube?: string
  variables: Record<VariableClave, VariableConfig>
  creado: number
  actualizado?: number // última modificación (para sincronizar)
  version?: number // versión de la nube de la que parte esta copia
}

export type EstadoCategoria = 'pendiente' | 'en_curso' | 'terminada'

export interface Categoria {
  id: string
  torneoId: string
  nombre: string
  modalidad: Modalidad
  sexo?: string
  edad?: string
  peso?: string
  graduacion?: string
  jueces?: Jueces // solo kata; si falta se usa el del torneo
  duracion?: number // solo kumite; si falta se usa el del torneo
  kataCortes?: number[] // solo kata: rondas de esta categoría; si falta se usa el del torneo
  tatami?: number
  orden: number
  estado: EstadoCategoria
  manual?: boolean // creada a mano: no se borra al regenerar
  /** Kumite: llave. Kata: estado de la competencia. */
  llave?: Llave
  kata?: KataEstado
  actualizado: number
  version?: number // versión de la nube de la que parte esta copia
}

export interface Competidor {
  id: string
  torneoId: string
  nombre: string
  apellido: string
  club: string // dojo del competidor (en pantalla se muestra como «Dojo»)
  fechaNac?: string // YYYY-MM-DD
  sexo?: string
  peso?: number
  graduacion?: string
  modalidades: Modalidad[]
  categoriaIds: string[]
  asignacionManual?: string[] // categorías elegidas a mano (fusiones, correcciones)
  actualizado?: number // última modificación (para sincronizar)
  version?: number // versión de la nube de la que parte esta copia
}

/* ───────────── Kumite ───────────── */

export type Lado = 'shiro' | 'aka'

export const PENALIZACIONES = [
  { clave: 'mubobi', nombre: 'Mubobi', cantidad: 3 },
  { clave: 'jogai', nombre: 'Jogai', cantidad: 4 },
  { clave: 'atenai', nombre: 'Atenai', cantidad: 3 },
] as const

export type ClavePenalizacion = (typeof PENALIZACIONES)[number]['clave']

export type Penalizaciones = Record<ClavePenalizacion, boolean[]>

export interface AccionKumite {
  t: number // timestamp
  reloj: number // segundos restantes al momento de la acción
  tipo: 'punto' | 'penalizacion'
  lado: Lado
  delta?: 1 | -1
  pen?: ClavePenalizacion
  idx?: number
}

export type MetodoVictoria = 'puntos' | 'hantei' | 'kiken' | 'bye'

export interface Combate {
  id: string
  ronda: number // 0 = primera ronda
  idx: number // posición dentro de la ronda
  shiro?: string // competidorId
  aka?: string
  ganador?: string
  metodo?: MetodoVictoria
  estado: 'pendiente' | 'en_curso' | 'terminado'
  puntos: Record<Lado, number>
  penal: Record<Lado, Penalizaciones>
  acciones: AccionKumite[]
  reloj: { total: number; restante: number; corriendo: boolean }
}

export interface Llave {
  rondas: number
  combates: Combate[]
}

/* ───────────── Kata ───────────── */

export interface Calculo {
  final: number
  minValida: number
  maxValida: number
  descartadas: number[] // índices de jueces descartados
}

export interface ResultadoKata {
  competidorId: string
  notas: number[]
  calc: Calculo
  rondasExtra: number[][]
  posDesempate?: number
  metodo: 'Directo' | 'Ronda extra' | 'Hantei'
  hantei?: { votos: number; total: number }
}

export interface SegmentoEmpate {
  tipo: 'ronda' | 'hantei'
  miembros: string[] // competidorIds en el orden actual
  offset: number // posición absoluta (0 = primer puesto)
}

export interface RondaKataCerrada {
  resultados: ResultadoKata[]
  pasan: number
}

export interface KataEstado {
  fase: 'presenta' | 'puntuar' | 'desempate_presenta' | 'desempate_puntuar' | 'hantei' | 'clasificados' | 'podio'
  orden: string[] // orden de salida
  actual: number // índice en orden (fase puntuar)
  resultados: ResultadoKata[]
  segmentos: SegmentoEmpate[] // pendientes; el primero es el activo
  rondaActual?: { idx: number; notas: Record<string, number[]> }
  /** Varias rondas: índice de la ronda en curso (0 = primera). */
  ronda?: number
  /** Cuántos pasan al terminar cada ronda que no es la final. */
  cortes?: number[]
  /** Rondas ya jugadas, con sus resultados. */
  anteriores?: RondaKataCerrada[]
}

/* ───────────── Pantalla pública y registro ───────────── */

export interface Pantalla {
  tatami: number
  torneoId: string
  categoriaId?: string
  combateId?: string
  espejo: boolean
  aviso?: string
  /** Kata: notas en vista previa (primer Enter), visibles en la pantalla del público. */
  kataPreview?: { competidorId: string; notas: number[]; calc: Calculo }
  /** Kata: votos del hantei en curso. */
  hanteiVotos?: ('rojo' | 'blanco' | '')[]
  /** Desde cuándo la mesa avisó una emergencia médica (sin resolver). */
  emergencia?: number
  actualizado: number
}

export interface Evento {
  id?: number
  torneoId: string
  tatami?: number
  categoriaId?: string
  t: number
  tipo: string
  detalle: string
}
