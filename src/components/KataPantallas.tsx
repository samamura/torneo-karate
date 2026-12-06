import { nombreCompleto } from '../logic/categorias'
import type { Calculo, Competidor } from '../types'

export function Anuncio({ etiqueta, nombre, siguiente }: { etiqueta: string; nombre: string; siguiente?: string | null }) {
  return (
    <div className="anuncio" key={nombre + etiqueta}>
      <div className="anuncio-lbl">{etiqueta}</div>
      <div className="anuncio-nombre">{nombre.toUpperCase()}</div>
      <div className="anuncio-linea" />
      <div className="anuncio-sig">{siguiente ? `Se prepara: ${siguiente.toUpperCase()}` : siguiente === null ? 'Último competidor' : ''}</div>
    </div>
  )
}

export function desglose(notas: number[], calc: Calculo): string {
  return notas
    .map((n, i) => (calc.descartadas.includes(i) ? `[${n.toFixed(2)} elim.]` : n.toFixed(2)))
    .join(' + ')
}

/** Notas y puntaje final, como en la pantalla de kata actual. */
export function NotasPublicas({ notas, calc, titulo = 'Puntaje final' }: { notas: number[]; calc: Calculo; titulo?: string }) {
  const max = calc.descartadas.length === 2 ? calc.descartadas[1] : calc.descartadas[0]
  const min = calc.descartadas.length === 2 ? calc.descartadas[0] : undefined
  return (
    <div className="stack" style={{ gap: '3vh' }}>
      <div className="jueces" style={{ gridTemplateColumns: `repeat(${notas.length}, minmax(0, 1fr))` }}>
        {notas.map((n, i) => (
          <div className="juez" key={i}>
            <label>JUEZ {i + 1}</label>
            <input readOnly value={n.toFixed(1)} className={i === max ? 'xmax' : i === min ? 'xmin' : ''} />
          </div>
        ))}
      </div>
      <div className="card resultado">
        <span className="lbl">{titulo}</span>
        <div className="valor">{calc.final.toFixed(2)}</div>
        <div className="muted">{desglose(notas, calc)}</div>
      </div>
    </div>
  )
}

export interface FilaPodio {
  puesto: number
  competidor?: Competidor
  detalle?: string
}

const COLORES: Record<number, string> = {
  1: 'linear-gradient(180deg, #F5D76E, #A07D1C)',
  2: 'linear-gradient(180deg, #C0C0C0, #888)',
  3: 'linear-gradient(180deg, #CD7F32, #8B4513)',
}
const ALTOS: Record<number, string> = { 1: '24vh', 2: '17vh', 3: '11vh' }

export function Podio({ filas, titulo = 'Resultado final' }: { filas: FilaPodio[]; titulo?: string }) {
  const top = filas.filter((f) => f.puesto <= 3)
  const orden = [top.find((f) => f.puesto === 2), top.find((f) => f.puesto === 1), ...top.filter((f) => f.puesto === 3)].filter(
    Boolean,
  ) as FilaPodio[]
  const resto = filas.filter((f) => f.puesto > 3)
  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', padding: '3vh 2vw' }}>
      <div className="bb gold" style={{ fontSize: '4vh', letterSpacing: '0.2em' }}>
        {titulo}
      </div>
      <div className="podio">
        {orden.map((f, i) => (
          <div className="podio-slot" key={i}>
            <div className="podio-ap">{f.competidor?.apellido || nombreCompleto(f.competidor)}</div>
            <div className="podio-nom">{f.competidor?.apellido ? f.competidor.nombre : ''}</div>
            <div className="podio-nom">{f.competidor?.club}</div>
            {f.detalle && <div className="podio-pts">{f.detalle}</div>}
            <div className="podio-bloque" style={{ height: ALTOS[f.puesto], background: COLORES[f.puesto] }}>
              {f.puesto}
            </div>
          </div>
        ))}
      </div>
      {resto.length > 0 && (
        <table className="tbl" style={{ maxWidth: 640 }}>
          <tbody>
            {resto.map((f, i) => (
              <tr key={i}>
                <td style={{ width: 40 }} className="muted">
                  {f.puesto}.º
                </td>
                <td>{nombreCompleto(f.competidor)}</td>
                <td className="muted">{f.competidor?.club}</td>
                <td style={{ textAlign: 'right' }} className="gold">
                  {f.detalle}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  )
}
