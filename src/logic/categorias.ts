import type { Categoria, Competidor, Modalidad, Torneo, VariableClave } from '../types'

export const VARIABLES: { clave: VariableClave; nombre: string; soloKumite?: boolean }[] = [
  { clave: 'sexo', nombre: 'Sexo' },
  { clave: 'edad', nombre: 'Edad' },
  { clave: 'peso', nombre: 'Peso', soloKumite: true },
  { clave: 'graduacion', nombre: 'Graduación' },
]

export const MODALIDADES: Modalidad[] = ['Kata', 'Kumite']

/** Cinturones en orden de menor a mayor. */
export const CINTURONES = ['Blanco', 'Celeste', 'Amarillo', 'Naranja', 'Verde', 'Azul', 'Marrón', 'Negro']

export const GRUPOS_GRADUACION = ['Blanco, celeste y amarillo', 'Naranja, verde y azul', 'Marrón y negro']

export function variablesPorDefecto(): Torneo['variables'] {
  return {
    sexo: { activa: true, valores: ['Femenino', 'Masculino'] },
    edad: { activa: true, valores: ['8-9', '10-11', '12-13', '14-15', '16-17', '+18'] },
    peso: { activa: true, valores: ['-50', '-57', '-63', '-70', '+70'] },
    graduacion: { activa: true, valores: [...GRUPOS_GRADUACION] },
  }
}

export function nombreCategoria(c: Pick<Categoria, 'modalidad' | 'sexo' | 'edad' | 'peso' | 'graduacion'>): string {
  return [
    c.modalidad,
    c.sexo,
    c.edad ? `${c.edad} años` : undefined,
    c.peso ? `${c.peso} kg` : undefined,
    c.graduacion,
  ]
    .filter(Boolean)
    .join(' · ')
}

type Combinacion = Pick<Categoria, 'modalidad' | 'sexo' | 'edad' | 'peso' | 'graduacion'>

export function combinaciones(t: Pick<Torneo, 'variables'>): Combinacion[] {
  let out: Combinacion[] = MODALIDADES.map((modalidad) => ({ modalidad }))
  for (const v of VARIABLES) {
    const cfg = t.variables[v.clave]
    if (!cfg.activa || cfg.valores.length === 0) continue
    out = out.flatMap((c) =>
      v.soloKumite && c.modalidad !== 'Kumite' ? [c] : cfg.valores.map((val) => ({ ...c, [v.clave]: val })),
    )
  }
  return out
}

export function edadEn(fechaNac: string, fechaTorneo: string): number {
  const n = new Date(fechaNac + 'T00:00:00')
  const t = new Date(fechaTorneo + 'T00:00:00')
  let e = t.getFullYear() - n.getFullYear()
  if (t.getMonth() < n.getMonth() || (t.getMonth() === n.getMonth() && t.getDate() < n.getDate())) e--
  return e
}

/** Rango de edad: "8-9", "+18" (18 o más), "-7" (7 o menos), "12" (exacto). */
export function coincideEdad(edad: number, rango: string): boolean {
  const r = rango.replace(/\s|años/g, '')
  if (r.startsWith('+')) return edad >= parseFloat(r.slice(1))
  if (r.startsWith('-')) return edad <= parseFloat(r.slice(1))
  const [a, b] = r.split('-').map(parseFloat)
  return b === undefined || Number.isNaN(b) ? edad === a : edad >= a && edad <= b
}

/** Pesos en orden: "-50", "-57", "+70". Cada "-X" toma los que superan el límite anterior. */
export function categoriaPeso(peso: number, valores: string[]): string | undefined {
  const limites = valores
    .map((v) => ({ v, n: parseFloat(v.replace(/[^\d.]/g, '')), mas: v.trim().startsWith('+') }))
    .filter((x) => !Number.isNaN(x.n))
  const menos = limites.filter((x) => !x.mas).sort((a, b) => a.n - b.n)
  const hasta = menos.find((x) => peso <= x.n)
  if (hasta) return hasta.v
  const mas = limites.filter((x) => x.mas).sort((a, b) => b.n - a.n).find((x) => peso > x.n)
  return mas?.v
}

const norm = (s?: string) => (s ?? '').trim().toLowerCase()
const sinTildes = (s?: string) => norm(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '')

/** Posición del cinturón (0 = blanco), o -1 si no se reconoce. Acepta «marron», «Cinturón verde», etc. */
export function nivelCinturon(s?: string): number {
  const t = sinTildes(s)
  if (!t) return -1
  return CINTURONES.findIndex((c) => t.includes(sinTildes(c)))
}

/**
 * ¿El cinturón del competidor entra en el grupo de la categoría?
 * El grupo puede ser una lista («Naranja, verde y azul», «Marrón / negro»), un rango
 * («Blanco a amarillo») o un solo color («Negro»).
 */
export function coincideGraduacion(cinturon: string | undefined, grupo: string): boolean {
  if (norm(cinturon) === norm(grupo)) return true
  const nivel = nivelCinturon(cinturon)
  if (nivel < 0) return false
  const g = sinTildes(grupo)
  const rango = g.match(/^(.+?)\s+(?:a|al|hasta)\s+(.+)$/)
  if (rango) {
    const [a, b] = [nivelCinturon(rango[1]), nivelCinturon(rango[2])]
    if (a >= 0 && b >= 0) return nivel >= Math.min(a, b) && nivel <= Math.max(a, b)
  }
  return g
    .split(/\s*(?:,|\/|\by\b|\be\b)\s*/)
    .some((parte) => parte && nivelCinturon(parte) === nivel)
}

function coincideSexo(sexoComp: string | undefined, sexoCat: string): boolean {
  if (norm(sexoCat).startsWith('mix')) return true
  return norm(sexoComp).charAt(0) !== '' && norm(sexoComp).charAt(0) === norm(sexoCat).charAt(0)
}

export interface Asignacion {
  categoriaIds: string[]
  problemas: string[]
}

export function asignar(comp: Competidor, categorias: Categoria[], torneo: Torneo): Asignacion {
  const problemas: string[] = []
  const ids: string[] = []
  const v = torneo.variables
  const edad = comp.fechaNac ? edadEn(comp.fechaNac, torneo.fecha) : undefined
  for (const mod of comp.modalidades) {
    if (v.sexo.activa && !comp.sexo) {
      problemas.push('Falta el sexo')
      continue
    }
    if (v.edad.activa && edad === undefined) {
      problemas.push('Falta la fecha de nacimiento')
      continue
    }
    if (mod === 'Kumite' && v.peso.activa && comp.peso === undefined) {
      problemas.push('Sin peso: no entra en kumite')
      continue
    }
    const peso = mod === 'Kumite' && v.peso.activa && comp.peso !== undefined ? categoriaPeso(comp.peso, v.peso.valores) : undefined
    const cat = categorias.find(
      (c) =>
        c.modalidad === mod &&
        (!c.sexo || coincideSexo(comp.sexo, c.sexo)) &&
        (!c.edad || (edad !== undefined && coincideEdad(edad, c.edad))) &&
        (!c.peso || c.peso === peso) &&
        (!c.graduacion || coincideGraduacion(comp.graduacion, c.graduacion)),
    )
    if (cat) ids.push(cat.id)
    else if (v.graduacion.activa && !comp.graduacion) problemas.push('Falta la graduación')
    else
      problemas.push(
        `Sin categoría de ${mod.toLowerCase()}${edad !== undefined ? ` (edad ${edad}` : ''}${v.graduacion.activa && comp.graduacion ? `${edad !== undefined ? ', ' : ' ('}${comp.graduacion.toLowerCase()})` : edad !== undefined ? ')' : ''}`,
      )
  }
  if (comp.modalidades.length === 0) problemas.push('No tiene modalidades')
  return { categoriaIds: ids, problemas }
}

export function nombreCompleto(c?: Pick<Competidor, 'nombre' | 'apellido'>): string {
  if (!c) return '—'
  return `${c.nombre} ${c.apellido}`.trim()
}
