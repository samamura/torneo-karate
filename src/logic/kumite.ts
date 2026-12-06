/**
 * Kumite: puntos simples (+1 / −1), penalizaciones mubobi (3), jogai (4) y atenai (3),
 * como en "Kumite.html". Llave de eliminación directa con byes.
 */
import { PENALIZACIONES } from '../types'
import type { ClavePenalizacion, Combate, Lado, Llave, MetodoVictoria, Penalizaciones } from '../types'

export function penalVacias(): Penalizaciones {
  return Object.fromEntries(PENALIZACIONES.map((p) => [p.clave, Array(p.cantidad).fill(false)])) as Penalizaciones
}

export function nuevoCombate(ronda: number, idx: number, duracion: number): Combate {
  return {
    id: `r${ronda}c${idx}`,
    ronda,
    idx,
    estado: 'pendiente',
    puntos: { shiro: 0, aka: 0 },
    penal: { shiro: penalVacias(), aka: penalVacias() },
    acciones: [],
    reloj: { total: duracion, restante: duracion, corriendo: false },
  }
}

/** Orden estándar de cabezas de serie para una llave de `size` lugares (1-indexado). */
export function ordenSiembra(size: number): number[] {
  let s = [1]
  while (s.length < size) {
    const n = s.length * 2 + 1
    s = s.flatMap((x) => [x, n - x])
  }
  return s
}

function mezclar<T>(arr: T[], rnd: () => number): T[] {
  const a = [...arr]
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1))
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  return a
}

/**
 * Ordena competidores como cabezas de serie. Con separación por club se alternan
 * los clubes (los más numerosos primero), y el orden de siembra estándar los
 * reparte en mitades y cuartos distintos.
 */
export function sembrar(comp: { id: string; club: string }[], separarClub: boolean, rnd: () => number = Math.random): string[] {
  const mezclados = mezclar(comp, rnd)
  if (!separarClub) return mezclados.map((c) => c.id)
  const porClub = new Map<string, string[]>()
  for (const c of mezclados) {
    const k = c.club.trim().toLowerCase() || `__${c.id}`
    porClub.set(k, [...(porClub.get(k) ?? []), c.id])
  }
  const grupos = [...porClub.values()].sort((a, b) => b.length - a.length)
  const out: string[] = []
  for (let i = 0; out.length < comp.length; i++) for (const g of grupos) if (g[i]) out.push(g[i])
  return out
}

export function generarLlave(
  comp: { id: string; club: string }[],
  separarClub: boolean,
  duracion: number,
  rnd: () => number = Math.random,
): Llave {
  const n = Math.max(comp.length, 2)
  const size = 2 ** Math.ceil(Math.log2(n))
  const rondas = Math.log2(size)
  const semillas = sembrar(comp, separarClub, rnd)
  const slots = ordenSiembra(size).map((s) => semillas[s - 1]) // undefined = bye
  const combates: Combate[] = []
  for (let r = 0; r < rondas; r++) {
    const cant = size / 2 ** (r + 1)
    for (let i = 0; i < cant; i++) combates.push(nuevoCombate(r, i, duracion))
  }
  for (let i = 0; i < size / 2; i++) {
    const c = combates[i]
    c.shiro = slots[2 * i]
    c.aka = slots[2 * i + 1]
  }
  return recalcular({ rondas, combates })
}

export function combate(llave: Llave, ronda: number, idx: number): Combate | undefined {
  return llave.combates.find((c) => c.ronda === ronda && c.idx === idx)
}

/** Resuelve byes y lleva a cada ganador a su combate de la ronda siguiente. */
export function recalcular(llave: Llave): Llave {
  const combates = llave.combates.map((c) => ({ ...c }))
  const ll = { ...llave, combates }
  for (let r = 0; r < ll.rondas; r++) {
    for (const c of combates.filter((x) => x.ronda === r)) {
      if (r > 0) {
        const a = combate(ll, r - 1, c.idx * 2)
        const b = combate(ll, r - 1, c.idx * 2 + 1)
        const shiro = a?.ganador
        const aka = b?.ganador
        if ((c.shiro !== shiro || c.aka !== aka) && c.estado !== 'pendiente') {
          Object.assign(c, nuevoCombate(c.ronda, c.idx, c.reloj.total))
        }
        c.shiro = shiro
        c.aka = aka
        const prevListos = a?.estado === 'terminado' && b?.estado === 'terminado'
        if (prevListos && (!shiro || !aka) && (shiro || aka)) {
          Object.assign(c, { ganador: shiro ?? aka, metodo: 'bye', estado: 'terminado' })
        } else if (c.metodo === 'bye' && shiro && aka) {
          Object.assign(c, { ganador: undefined, metodo: undefined, estado: 'pendiente' })
        }
      } else if ((!c.shiro || !c.aka) && c.estado !== 'terminado') {
        const unico = c.shiro ?? c.aka
        Object.assign(c, { ganador: unico, metodo: 'bye', estado: 'terminado' })
      }
    }
  }
  return ll
}

export function combateActual(llave: Llave): Combate | undefined {
  return [...llave.combates]
    .sort((a, b) => a.ronda - b.ronda || a.idx - b.idx)
    .find((c) => c.estado !== 'terminado' && c.shiro && c.aka)
}

export function siguientesCombates(llave: Llave, cantidad: number): Combate[] {
  const actual = combateActual(llave)
  return [...llave.combates]
    .sort((a, b) => a.ronda - b.ronda || a.idx - b.idx)
    .filter((c) => c.estado !== 'terminado' && c.shiro && c.aka && c.id !== actual?.id)
    .slice(0, cantidad)
}

export function llaveTerminada(llave: Llave): boolean {
  const final = combate(llave, llave.rondas - 1, 0)
  return final?.estado === 'terminado'
}

export function nombreRonda(llave: Llave, ronda: number): string {
  const faltan = llave.rondas - ronda
  if (faltan === 1) return 'Final'
  if (faltan === 2) return 'Semifinal'
  if (faltan === 3) return 'Cuartos de final'
  return `Ronda ${ronda + 1}`
}

/* ───────────── Acciones sobre un combate ───────────── */

export function sumar(c: Combate, lado: Lado, delta: 1 | -1): Combate {
  if (delta < 0 && c.puntos[lado] === 0) return c
  return {
    ...c,
    estado: 'en_curso',
    puntos: { ...c.puntos, [lado]: c.puntos[lado] + delta },
    acciones: [...c.acciones, { t: Date.now(), reloj: c.reloj.restante, tipo: 'punto', lado, delta }],
  }
}

export function penalizar(c: Combate, lado: Lado, pen: ClavePenalizacion, idx: number): Combate {
  const arr = [...c.penal[lado][pen]]
  arr[idx] = !arr[idx]
  return {
    ...c,
    estado: 'en_curso',
    penal: { ...c.penal, [lado]: { ...c.penal[lado], [pen]: arr } },
    acciones: [...c.acciones, { t: Date.now(), reloj: c.reloj.restante, tipo: 'penalizacion', lado, pen, idx }],
  }
}

export function deshacer(c: Combate): Combate {
  const ultima = c.acciones[c.acciones.length - 1]
  if (!ultima) return c
  const acciones = c.acciones.slice(0, -1)
  if (ultima.tipo === 'punto') {
    return { ...c, acciones, puntos: { ...c.puntos, [ultima.lado]: c.puntos[ultima.lado] - (ultima.delta ?? 0) } }
  }
  const arr = [...c.penal[ultima.lado][ultima.pen!]]
  arr[ultima.idx!] = !arr[ultima.idx!]
  return { ...c, acciones, penal: { ...c.penal, [ultima.lado]: { ...c.penal[ultima.lado], [ultima.pen!]: arr } } }
}

export function reiniciar(c: Combate): Combate {
  return { ...nuevoCombate(c.ronda, c.idx, c.reloj.total), id: c.id, shiro: c.shiro, aka: c.aka }
}

export function ganadorPorPuntos(c: Combate): Lado | null {
  if (c.puntos.shiro > c.puntos.aka) return 'shiro'
  if (c.puntos.aka > c.puntos.shiro) return 'aka'
  return null
}

export function terminar(c: Combate, lado: Lado, metodo: MetodoVictoria): Combate {
  return {
    ...c,
    ganador: lado === 'shiro' ? c.shiro : c.aka,
    metodo,
    estado: 'terminado',
    reloj: { ...c.reloj, corriendo: false },
  }
}

export function actualizarCombate(llave: Llave, c: Combate): Llave {
  const combates = llave.combates.map((x) => (x.id === c.id ? c : x))
  return c.estado === 'terminado' ? recalcular({ ...llave, combates }) : { ...llave, combates }
}

/** Podio: 1.º ganador de la final, 2.º perdedor, 3.º los dos perdedores de semifinal. */
export function podioKumite(llave: Llave): { puesto: number; competidorId: string }[] {
  const out: { puesto: number; competidorId: string }[] = []
  const final = combate(llave, llave.rondas - 1, 0)
  if (!final || final.estado !== 'terminado' || !final.ganador) return out
  out.push({ puesto: 1, competidorId: final.ganador })
  const sub = final.ganador === final.shiro ? final.aka : final.shiro
  if (sub) out.push({ puesto: 2, competidorId: sub })
  if (llave.rondas >= 2) {
    for (const i of [0, 1]) {
      const semi = combate(llave, llave.rondas - 2, i)
      if (semi?.estado === 'terminado' && semi.metodo !== 'bye') {
        const perd = semi.ganador === semi.shiro ? semi.aka : semi.shiro
        if (perd) out.push({ puesto: 3, competidorId: perd })
      }
    }
  }
  return out
}
