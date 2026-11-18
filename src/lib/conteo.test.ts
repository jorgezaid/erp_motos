import { describe, expect, it } from 'vitest';
import { compararConteo, ORDEN_RESULTADOS, ETIQUETA_RESULTADO, parsearLecturas } from './conteo';

describe('parsearLecturas', () => {
  it('D46: una lectura por línea, normalizada como RN-03 (mayúsculas, sin espacios)', () => {
    expect(parsearLecturas(' aqui 1 \r\nAQUI2\n\n  \tOTRA;vendida, x ')).toEqual(['AQUI1', 'AQUI2', 'OTRA', 'VENDIDA', 'X']);
    expect(parsearLecturas('')).toEqual([]);
  });
});

describe('compararConteo (D46, igual que registrar_conteo_fisico)', () => {
  const esperadas = [
    { vin: 'AQUI1', modelo: 'CF-48' },
    { vin: 'AQUI2', modelo: 'CF-48' },
    { vin: 'AQUI3', modelo: 'CF-48' },
  ];

  it('D46: encontradas, faltantes y lecturas que no cuadran; repetidas una vez', () => {
    const r = compararConteo(esperadas, ['aqui1', 'AQUI1', 'OTRA', 'NOEXISTE', 'aqui 3']);
    expect(r.encontradas.map((e) => e.vin)).toEqual(['AQUI1', 'AQUI3']);
    expect(r.faltantes).toEqual([{ vin: 'AQUI2', modelo: 'CF-48' }]);
    expect(r.noCuadran).toEqual([
      { vin: 'OTRA', veces: 1 },
      { vin: 'NOEXISTE', veces: 1 },
    ]);
    expect(r.repetidas).toEqual([{ vin: 'AQUI1', veces: 2 }]);
    expect(r.lecturas).toBe(5);
  });

  it('D46: sin lecturas, todo falta; ubicación vacía, todo sobra', () => {
    expect(compararConteo(esperadas, []).faltantes).toHaveLength(3);
    expect(compararConteo([], ['A', '']).noCuadran).toEqual([{ vin: 'A', veces: 1 }]);
  });

  it('cada resultado tiene etiqueta y lugar en el detalle', () => {
    expect([...ORDEN_RESULTADOS].sort()).toEqual(Object.keys(ETIQUETA_RESULTADO).sort());
  });
});
