import { describe, expect, it } from 'vitest'
import * as XLSX from 'xlsx'
import { asignar, categoriaPeso, coincideEdad, combinaciones, edadEn, nombreCategoria, variablesPorDefecto } from './categorias'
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
    expect(c.filter((x) => x.modalidad === 'Kata')).toHaveLength(2 * 6)
    expect(c.filter((x) => x.modalidad === 'Kumite')).toHaveLength(2 * 6 * 5)
  })
  it('asigna kata y kumite, y avisa si falta el peso', () => {
    const cats: Categoria[] = combinaciones(torneo).map((c, i) => ({ ...c, id: `c${i}`, torneoId: 't', nombre: nombreCategoria(c), orden: i, estado: 'pendiente', actualizado: 0 }))
    const comp: Competidor = { id: 'x', torneoId: 't', nombre: 'A', apellido: 'B', club: 'C', fechaNac: '2013-05-20', sexo: 'Femenino', peso: 42, modalidades: ['Kata', 'Kumite'], categoriaIds: [] }
    const r = asignar(comp, cats, torneo)
    expect(r.problemas).toEqual([])
    expect(r.categoriaIds.map((id) => cats.find((c) => c.id === id)!.nombre)).toEqual([
      'Kata · Femenino · 12-13 años',
      'Kumite · Femenino · 12-13 años · -50 kg',
    ])
    const sinPeso = asignar({ ...comp, peso: undefined }, cats, torneo)
    expect(sinPeso.problemas).toContain('Sin peso: no entra en kumite')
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
