import { describe, expect, it } from 'vitest';
import { TEXTO_FACTURA_DOLARES, TEXTO_FACTURA_DOS_LINEAS, TEXTO_FACTURA_SOLES } from './__fixtures__/factura-sunat';
import {
  cuadreFactura,
  emparejarVinMotor,
  leerFacturaSunat,
  pistasDeColor,
  singularColor,
  vinsDeFactura,
} from './sunat';

/** Falla la prueba si el texto no se reconoce como factura. */
function leer(texto: string) {
  const f = leerFacturaSunat(texto);
  if (!f) throw new Error('No se reconoció la factura.');
  return f;
}

const VINS = ['100150', '100160', '100162', '100143', '100144', '100145'];

describe('leerFacturaSunat (D44)', () => {
  const f = leer(TEXTO_FACTURA_SOLES);

  it('D44: lee el emisor, la factura, la fecha y la moneda', () => {
    expect(f.emisor).toEqual({ ruc: '20100000001', razon_social: 'PROVEEDOR DEMO S.A.C.' });
    expect(f.serie_numero).toBe('E001-4');
    expect(f.fecha_emision).toBe('2026-10-17');
    expect(f.moneda).toBe('PEN');
  });

  it('D44: lee la línea (cantidad y valor unitario sin IGV), el IGV y el total', () => {
    expect(f.lineas).toHaveLength(1);
    expect(f.lineas[0]).toMatchObject({ cantidad: '6.00', unidad: 'UNIDAD', valor_unitario: '1754.20' });
    expect(f.descuentos).toBe('0.00');
    expect(f.igv).toBe('1894.54');
    expect(f.total).toBe('12419.74');
  });

  it('D44: empareja cada VIN con su motor por los últimos 6 caracteres', () => {
    expect(f.unidades).toEqual(VINS.map((s) => ({ vin: `TSTVN1A1ATX${s}`, motor: `TSTMT1500W26${s}`, linea: 0 })));
    expect(f.avisos_vin).toEqual([]);
  });

  it('D44: pistas de color en singular («1 ROJO 2 AZULES 3 VERDES»)', () => {
    expect(f.pistas_color).toEqual([
      { color: 'ROJO', cantidad: 1 },
      { color: 'AZUL', cantidad: 2 },
      { color: 'VERDE', cantidad: 3 },
    ]);
  });

  it('D44: la factura en dólares se reconoce (y sus VIN se leen igual)', () => {
    const d = leer(TEXTO_FACTURA_DOLARES);
    expect(d.moneda).toBe('USD');
    expect(d.total).toBe('12419.74');
    expect(d.unidades).toHaveLength(6);
  });

  it('D44: varias líneas, con aviso si un motor no coincide con su VIN', () => {
    const d = leer(TEXTO_FACTURA_DOS_LINEAS);
    expect(d.lineas.map((l) => [l.cantidad, l.valor_unitario])).toEqual([
      ['2.00', '2500.00'],
      ['1.00', '1200.50'],
    ]);
    expect(d.lineas[0]?.descripcion).toContain('XSDU-29');
    expect(d.unidades).toEqual([
      { vin: 'TSTVN1A1ATX200001', motor: 'TSTMT1500W26200001', linea: 0 },
      { vin: 'TSTVN1A1ATX200002', motor: '', linea: 0 },
      { vin: 'TSTVN1A1ATX300001', motor: 'TSTMT1500W26300001', linea: 1 },
    ]);
    expect(d.avisos_vin).toEqual([
      'El VIN TSTVN1A1ATX200002 no tiene un motor que termine en 200002: escríbelo a mano.',
      'Motores sin VIN: TSTMT1500W26999999.',
    ]);
    expect(d.pistas_color).toEqual([
      { color: 'NEGRO', cantidad: 2 },
      { color: 'GRIS', cantidad: 1 },
    ]);
    expect(cuadreFactura(d.lineas, d.igv, d.total)?.cuadra).toBe(true);
  });

  it('D44: un texto que no es factura electrónica → null', () => {
    expect(leerFacturaSunat('Guía de remisión\nRUC: 20100000001')).toBeNull();
    expect(leerFacturaSunat('')).toBeNull();
  });

  it('D44: avisa si la cantidad no coincide con los VIN', () => {
    const texto = TEXTO_FACTURA_SOLES.replace('TSTVN1A1ATX100145', '');
    const d = leer(texto);
    expect(d.unidades).toHaveLength(5);
    expect(d.avisos_vin).toContain('La factura dice 6 unidades pero trae 5 VIN.');
    expect(d.avisos_vin).toContain('Motores sin VIN: TSTMT1500W26100145.');
  });
});

describe('vinsDeFactura (D44: lo que ve el técnico)', () => {
  it('D44: solo VIN, motor, pistas de color y avisos; ningún precio ni total', () => {
    const v = vinsDeFactura(leer(TEXTO_FACTURA_SOLES));
    expect(Object.keys(v).sort()).toEqual(['avisos', 'pistas_color', 'unidades']);
    expect(Object.keys(v.unidades[0] ?? {}).sort()).toEqual(['linea', 'motor', 'vin']);
    const json = JSON.stringify(v);
    for (const monto of ['1754', '1894', '12419', '10525', 'RUC', '20100000001', 'PROVEEDOR', 'E001']) {
      expect(json).not.toContain(monto);
    }
  });
});

describe('cuadreFactura (D44)', () => {
  it('D44: 6 × 1 754.20 + 1 894.54 = 12 419.74', () => {
    expect(cuadreFactura([{ cantidad: '6.00', valor_unitario: '1754.20' }], '1894.54', '12419.74')).toEqual({
      cuadra: true,
      subtotal: '10525.20',
      esperado: '12419.74',
      total: '12419.74',
      diferencia: '0.00',
    });
  });

  it('D44: si no cuadra, da la diferencia', () => {
    const c = cuadreFactura([{ cantidad: '6', valor_unitario: '1754.00' }], '1894.54', '12419.74');
    expect(c).toMatchObject({ cuadra: false, esperado: '12418.54', diferencia: '1.20' });
  });

  it('D44: sin IGV o sin total, o con montos inválidos → null', () => {
    expect(cuadreFactura([], null, '1')).toBeNull();
    expect(cuadreFactura([], '1', null)).toBeNull();
    expect(cuadreFactura([{ cantidad: 'x', valor_unitario: '1' }], '1', '2')).toBeNull();
  });
});

describe('emparejarVinMotor y colores (D44)', () => {
  it('D44: un motor no se usa dos veces; dos candidatos → vacío con aviso', () => {
    const r = emparejarVinMotor(['AAAAAAAAAAA123456'], ['M0000000123456', 'M9999999123456']);
    expect(r.unidades).toEqual([{ vin: 'AAAAAAAAAAA123456', motor: '' }]);
    expect(r.avisos[0]).toMatch(/varios motores/);
  });

  it('D44: VIN repetidos', () => {
    const r = emparejarVinMotor(['AAAAAAAAAAA123456', 'AAAAAAAAAAA123456'], ['M0000000123456']);
    expect(r.avisos).toContain('VIN repetidos en la factura: AAAAAAAAAAA123456.');
  });

  it('D44: plurales de los colores', () => {
    expect(['ROJOS', 'AZULES', 'VERDES', 'GRISES', 'NEGROS', 'NARANJAS', 'ROJO', 'AZUL', 'PLOMO'].map(singularColor)).toEqual([
      'ROJO',
      'AZUL',
      'VERDE',
      'GRIS',
      'NEGRO',
      'NARANJA',
      'ROJO',
      'AZUL',
      'PLOMO',
    ]);
    expect(pistasDeColor('COLOR: 2 AZULES MARINOS 1 ROJO 1 rojo VIN: X')).toEqual([
      { color: 'AZUL MARINO', cantidad: 2 },
      { color: 'ROJO', cantidad: 2 },
    ]);
    expect(pistasDeColor('MOTO ELÉCTRICA 1500W')).toEqual([]);
  });
});
