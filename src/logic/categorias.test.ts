import { describe, expect, it } from 'vitest'
import * as XLSX from 'xlsx'
import { asignar, categoriaPeso, coincideEdad, coincideGraduacion, combinaciones, edadEn, nombreCategoria, variablesPorDefecto } from './categorias'
import { leerExcel } from './excel'
import type { Categoria, Competidor, Torneo } from '../types'

const torneo: Torneo = {
  id: 't',
  nombre: 'T',
  fecha: '2026-12-12',
  sede: '',
  tatamis: 2,
  kumiteDuracion: 60,
  kataJueces: 5,
  separarClub: true,
  variables: variablesPorDefecto(),
  creado: 0,
}

describe('reglas de categorías', () => {
  it('edad y rangos', () => {
    expect(edadEn('2013-12-13', '2026-12-12')).toBe(12)
    expect(edadEn('2013-12-12', '2026-12-12')).toBe(13)
    expect(coincideEdad(12, '12-13')).toBe(true)
    expect(coincideEdad(18, '+18')).toBe(true)
    expect(coincideEdad(7, '-7')).toBe(true)
    expect(coincideEdad(14, '12-13')).toBe(false)
  })
  it('peso', () => {
    const v = ['-50', '-57', '-63', '+70', '-70']
    expect(categoriaPeso(50, v)).toBe('-50')
    expect(categoriaPeso(50.1, v)).toBe('-57')
    expect(categoriaPeso(70, v)).toBe('-70')
    expect(categoriaPeso(80, v)).toBe('+70')
  })
  it('combinaciones: el peso solo aplica a kumite', () => {
    const c = combinaciones(torneo)
    expect(c.filter((x) => x.modalidad === 'Kata')).toHaveLength(2 * 6 * 3)
    expect(c.filter((x) => x.modalidad === 'Kumite')).toHaveLength(2 * 6 * 5 * 3)
  })
  it('asigna kata y kumite, y avisa si falta el peso', () => {
    const cats: Categoria[] = combinaciones(torneo).map((c, i) => ({ ...c, id: `c${i}`, torneoId: 't', nombre: nombreCategoria(c), orden: i, estado: 'pendiente', actualizado: 0 }))
    const comp: Competidor = { id: 'x', torneoId: 't', nombre: 'A', apellido: 'B', club: 'C', fechaNac: '2013-05-20', sexo: 'Femenino', peso: 42, graduacion: 'Azul', modalidades: ['Kata', 'Kumite'], categoriaIds: [] }
    const r = asignar(comp, cats, torneo)
    expect(r.problemas).toEqual([])
    expect(r.categoriaIds.map((id) => cats.find((c) => c.id === id)!.nombre)).toEqual([
      'Kata · Femenino · 12-13 años · Naranja, verde y azul',
      'Kumite · Femenino · 12-13 años · -50 kg · Naranja, verde y azul',
    ])
    expect(asignar({ ...comp, graduacion: undefined }, cats, torneo).problemas).toContain('Falta la graduación')
    const sinPeso = asignar({ ...comp, peso: undefined }, cats, torneo)
    expect(sinPeso.problemas).toContain('Sin peso: no entra en kumite')
  })
})

describe('graduaciones por grupo', () => {
  it('listas, rangos y un solo color, con o sin tildes', () => {
    expect(coincideGraduacion('Celeste', 'Blanco, celeste y amarillo')).toBe(true)
    expect(coincideGraduacion('Naranja', 'Blanco, celeste y amarillo')).toBe(false)
    expect(coincideGraduacion('marron', 'Marrón y negro')).toBe(true)
    expect(coincideGraduacion('Cinturón negro', 'Marrón y negro')).toBe(true)
    expect(coincideGraduacion('Verde', 'Blanco a verde')).toBe(true)
    expect(coincideGraduacion('Azul', 'Blanco a verde')).toBe(false)
    expect(coincideGraduacion('Negro', 'Negro')).toBe(true)
    expect(coincideGraduacion('2º dan', '2º dan')).toBe(true) // valores propios: coincidencia exacta
    expect(coincideGraduacion(undefined, 'Negro')).toBe(false)
  })

  it('con la configuración por defecto, todos los del Excel de ejemplo quedan con categoría', async () => {
    // Se arma el nombre del módulo así para que el compilador de la app (sin tipos de Node) no lo revise.
    const fs: { readFileSync(p: string): Uint8Array } = await import(/* @vite-ignore */ ['node', 'fs'].join(':'))
    const buf = fs.readFileSync('ejemplos/competidores-ejemplo.xlsx')
    const file = { arrayBuffer: async () => buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) } as unknown as File
    const filas = await leerExcel(file)
    const cats: Categoria[] = combinaciones(torneo).map((c, i) => ({ ...c, id: `c${i}`, torneoId: 't', nombre: nombreCategoria(c), orden: i, estado: 'pendiente', actualizado: 0 }))
    const problemas = filas.flatMap((f) => asignar({ ...f.datos, id: 'x', torneoId: 't', categoriaIds: [] }, cats, torneo).problemas.map((p) => `${f.datos.nombre}: ${p}`))
    expect(filas).toHaveLength(33)
    expect(problemas).toEqual([])
  })
})

describe('importación de Excel', () => {
  it('lee la plantilla con fechas, comas decimales y modalidades', async () => {
    const ws = XLSX.utils.aoa_to_sheet([
      ['Planilla del dojo'],
      ['Nombre', 'Apellido', 'Dojo', 'Fecha de nacimiento', 'Sexo', 'Peso', 'Graduación', 'Modalidades'],
      ['Valentina', 'Sosa', 'Shotokan', '20/05/2013', 'F', '42,5', 'Azul', 'Kata y Kumite'],
      ['Tomás', 'Gómez', 'Kenshin', '2011-09-02', 'Masculino', 'abc', '', 'kumite'],
      ['', '', '', '', '', '', '', ''],
    ])
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, ws, 'Hoja')
    const buf = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer
    const file = { arrayBuffer: async () => buf } as unknown as File
    const filas = await leerExcel(file)
    expect(filas).toHaveLength(2)
    expect(filas[0].datos).toMatchObject({ nombre: 'Valentina', club: 'Shotokan', fechaNac: '2013-05-20', peso: 42.5, modalidades: ['Kata', 'Kumite'] })
    expect(filas[1].avisos).toContain('Peso inválido')
    expect(filas[1].datos.modalidades).toEqual(['Kumite'])
  })
})
