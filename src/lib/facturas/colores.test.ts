import { describe, expect, it } from 'vitest';
import { agruparPorModelo, conteoColores, normalizarColor, repartirColores } from './colores';

const PISTAS = [
  { color: 'ROJO', cantidad: 1 },
  { color: 'AZUL', cantidad: 2 },
  { color: 'VERDE', cantidad: 3 },
];
const fila = (vin: string, color = '', linea = 0) => ({ vin, motor: `M-${vin}`, linea, color });

describe('colores de la factura (D44)', () => {
  it('D44: «Repartir según la factura» asigna en orden 1 ROJO, 2 AZUL, 3 VERDE', () => {
    const filas = ['a', 'b', 'c', 'd', 'e', 'f'].map((v) => fila(v));
    expect(repartirColores(filas, PISTAS).map((f) => f.color)).toEqual(['ROJO', 'AZUL', 'AZUL', 'VERDE', 'VERDE', 'VERDE']);
  });

  it('D44: con más filas que colores, el resto queda como estaba', () => {
    const filas = [fila('a'), fila('b', 'NEGRO')];
    expect(repartirColores(filas, [{ color: 'ROJO', cantidad: 1 }]).map((f) => f.color)).toEqual(['ROJO', 'NEGRO']);
  });

  it('D44: cuenta lo asignado frente a la factura, sin distinguir mayúsculas', () => {
    const filas = [fila('a', 'rojo'), fila('b', 'Azul '), fila('c', 'NEGRO'), fila('d')];
    expect(conteoColores(filas, PISTAS)).toEqual([
      { color: 'ROJO', asignadas: 1, esperadas: 1 },
      { color: 'AZUL', asignadas: 1, esperadas: 2 },
      { color: 'VERDE', asignadas: 0, esperadas: 3 },
      { color: 'NEGRO', asignadas: 1, esperadas: null },
    ]);
  });

  it('D44: normaliza como la BD', () => {
    expect(normalizarColor('  azul   marino ')).toBe('AZUL MARINO');
  });

  it('D44: agrupa por el modelo de cada línea; las de un ítem quitado van aparte', () => {
    const filas = [fila('a', '', 0), fila('b', '', 1), fila('c', '', 0), fila('d', '', 2)];
    const r = agruparPorModelo(filas, [
      { linea: 0, model_id: 'm29' },
      { linea: 1, model_id: 'm17' },
    ]);
    expect(r.grupos.map((g) => [g.model_id, g.filas.map((f) => f.vin)])).toEqual([
      ['m29', ['a', 'c']],
      ['m17', ['b']],
    ]);
    expect(r.sinModelo.map((f) => f.vin)).toEqual(['d']);
  });
});
