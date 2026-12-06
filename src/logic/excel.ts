import * as XLSX from 'xlsx'
import type { Competidor, Modalidad } from '../types'

export const COLUMNAS = ['Nombre', 'Apellido', 'Dojo', 'Fecha de nacimiento', 'Sexo', 'Peso', 'Graduación', 'Modalidades'] as const

export function descargarPlantilla() {
  const ws = XLSX.utils.aoa_to_sheet([
    [...COLUMNAS],
    ['Valentina', 'Sosa', 'Shotokan Norte', '2013-05-20', 'Femenino', 42, 'Azul', 'Kata, Kumite'],
    ['Tomás', 'Gómez', 'Dojo Kenshin', '2011-09-02', 'Masculino', 61.5, 'Verde', 'Kumite'],
  ])
  ws['!cols'] = COLUMNAS.map(() => ({ wch: 18 }))
  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, ws, 'Competidores')
  XLSX.writeFile(wb, 'plantilla-competidores.xlsx')
}

const sinTildes = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim()

function fecha(v: unknown): string | undefined {
  if (v instanceof Date && !Number.isNaN(v.getTime())) {
    const d = new Date(v.getTime() - v.getTimezoneOffset() * 60000)
    return d.toISOString().slice(0, 10)
  }
  if (typeof v === 'string' && v.trim()) {
    const s = v.trim()
    const m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/) // dd/mm/aaaa
    if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`
    if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s
  }
  return undefined
}

function modalidades(v: unknown): Modalidad[] {
  const s = sinTildes(String(v ?? ''))
  const out: Modalidad[] = []
  if (s.includes('kata')) out.push('Kata')
  if (s.includes('kumite')) out.push('Kumite')
  return out
}

export interface FilaImportada {
  datos: Omit<Competidor, 'id' | 'torneoId' | 'categoriaIds'>
  fila: number
  avisos: string[]
}

export async function leerExcel(archivo: File): Promise<FilaImportada[]> {
  const wb = XLSX.read(await archivo.arrayBuffer(), { cellDates: true })
  const ws = wb.Sheets[wb.SheetNames[0]]
  const filas = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, raw: true, defval: '' })
  const iEnc = filas.findIndex((f) => f.some((c) => sinTildes(String(c)) === 'nombre'))
  if (iEnc < 0) throw new Error('No se encontró la fila de encabezados (columna "Nombre"). Usá la plantilla.')
  const enc = filas[iEnc].map((c) => sinTildes(String(c)))
  const col = (n: string) => enc.findIndex((c) => c.startsWith(sinTildes(n)))
  const ix = {
    nombre: col('nombre'),
    apellido: col('apellido'),
    club: col('dojo') >= 0 ? col('dojo') : col('club'), // se acepta también la columna «Club» de planillas viejas
    nac: col('fecha'),
    sexo: col('sexo'),
    peso: col('peso'),
    grad: col('graduacion'),
    mod: col('modalidad'),
  }
  const out: FilaImportada[] = []
  filas.slice(iEnc + 1).forEach((f, k) => {
    const get = (i: number) => (i >= 0 ? f[i] : '')
    const nombre = String(get(ix.nombre)).trim()
    if (!nombre) return
    const avisos: string[] = []
    const pesoRaw = get(ix.peso)
    const peso = pesoRaw === '' ? undefined : parseFloat(String(pesoRaw).replace(',', '.'))
    if (pesoRaw !== '' && Number.isNaN(peso)) avisos.push('Peso inválido')
    const nacRaw = get(ix.nac)
    const fechaNac = fecha(nacRaw)
    if (nacRaw !== '' && !fechaNac) avisos.push('Fecha de nacimiento inválida')
    out.push({
      fila: iEnc + k + 2,
      avisos,
      datos: {
        nombre,
        apellido: String(get(ix.apellido)).trim(),
        club: String(get(ix.club)).trim(),
        fechaNac,
        sexo: String(get(ix.sexo)).trim() || undefined,
        peso: peso !== undefined && !Number.isNaN(peso) ? peso : undefined,
        graduacion: String(get(ix.grad)).trim() || undefined,
        modalidades: ix.mod >= 0 ? modalidades(get(ix.mod)) : ['Kata'],
      },
    })
  })
  return out
}

export function exportarHojas(nombreArchivo: string, hojas: { nombre: string; filas: (string | number)[][] }[]) {
  const wb = XLSX.utils.book_new()
  for (const h of hojas) {
    const ws = XLSX.utils.aoa_to_sheet(h.filas)
    ws['!cols'] = (h.filas[0] ?? []).map(() => ({ wch: 20 }))
    XLSX.utils.book_append_sheet(wb, ws, h.nombre.slice(0, 31))
  }
  XLSX.writeFile(wb, nombreArchivo)
}
