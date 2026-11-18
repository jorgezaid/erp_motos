import { describe, expect, it } from 'vitest';
import { esquemaRetiro, esquemaVigencia } from './socio';

const J = '11111111-1111-4111-8111-111111111111';
const F = '22222222-2222-4222-8222-222222222222';

describe('esquemaVigencia', () => {
  it('D45: acepta 50/50 y arma vigente_desde con el día 1', () => {
    const r = esquemaVigencia.parse({ mes: '2026-10', porcentajes: [{ socio_id: J, porcentaje: '50' }, { socio_id: F, porcentaje: '50,00' }] });
    expect(r).toEqual({ vigente_desde: '2026-10-01', porcentajes: [{ socio_id: J, porcentaje: 50 }, { socio_id: F, porcentaje: 50 }] });
  });

  it('D45: la suma debe ser exactamente 100 %', () => {
    const r = esquemaVigencia.safeParse({ mes: '2026-10', porcentajes: [{ socio_id: J, porcentaje: '33.33' }, { socio_id: F, porcentaje: '66.66' }] });
    expect(r.success).toBe(false);
    expect(r.error?.issues[0]?.message).toContain('99.99');
  });

  it('un socio en blanco o en 0 no participa', () => {
    const r = esquemaVigencia.parse({ mes: '2026-10', porcentajes: [{ socio_id: J, porcentaje: '100' }, { socio_id: F, porcentaje: '' }] });
    expect(r.porcentajes).toEqual([{ socio_id: J, porcentaje: 100 }]);
  });

  it('rechaza más de 2 decimales, más de 100 y un mes inválido', () => {
    expect(esquemaVigencia.safeParse({ mes: '2026-10', porcentajes: [{ socio_id: J, porcentaje: '50.001' }] }).success).toBe(false);
    expect(esquemaVigencia.safeParse({ mes: '2026-10', porcentajes: [{ socio_id: J, porcentaje: '101' }] }).success).toBe(false);
    expect(esquemaVigencia.safeParse({ mes: '2026-13', porcentajes: [{ socio_id: J, porcentaje: '100' }] }).success).toBe(false);
  });
});

describe('esquemaRetiro', () => {
  it('D45: monto > 0, fecha y método obligatorios', () => {
    expect(esquemaRetiro.safeParse({ socio_id: F, fecha: '2026-10-15', monto_pen: '500', metodo: 'efectivo', nota: '' }).success).toBe(true);
    expect(esquemaRetiro.safeParse({ socio_id: F, fecha: '2026-10-15', monto_pen: '0', metodo: 'efectivo', nota: '' }).success).toBe(false);
    expect(esquemaRetiro.safeParse({ socio_id: F, fecha: '', monto_pen: '5', metodo: 'efectivo', nota: '' }).success).toBe(false);
    expect(esquemaRetiro.safeParse({ socio_id: F, fecha: '2026-10-15', monto_pen: '5', metodo: 'mixto', nota: '' }).success).toBe(false);
  });
});
