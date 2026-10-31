import { describe, expect, it } from 'vitest';
import { TEXTO_FACTURA_DOLARES, TEXTO_FACTURA_DOS_LINEAS, TEXTO_FACTURA_SOLES } from './__fixtures__/factura-sunat';
import { cantidadDeLinea, compraDeFactura, sugerirModelo } from './compra';
import { leerFacturaSunat, MENSAJE_FACTURA_DOLARES } from './sunat';

function leer(texto: string) {
  const f = leerFacturaSunat(texto);
  if (!f) throw new Error('No se reconoció la factura.');
  return f;
}

const MODELOS = [
  { id: 'm-2', codigo_modelo: 'XSDU-2' },
  { id: 'm-29', codigo_modelo: 'XSDU-29' },
  { id: 'm-17', codigo_modelo: 'XSDU 17' },
];

describe('compraDeFactura (D44)', () => {
  it('D44: proveedor existente por RUC, factura, fecha y valor unitario sin IGV', () => {
    const r = compraDeFactura(leer(TEXTO_FACTURA_SOLES), { id: 'p1', nombre: 'Proveedor Demo', activo: true }, MODELOS);
    expect(r.aviso_moneda).toBeNull();
    expect(r.compra).toEqual({
      proveedor_id: 'p1',
      proveedor_nombre: 'Proveedor Demo',
      proveedor_ruc: '20100000001',
      aviso_proveedor: null,
      nro_factura: 'E001-4',
      fecha_compra: '2026-10-17',
      precio_incluye_igv: false,
      lineas: [{ linea: 0, model_id: '', cantidad: '6', precio: '1754.20', descripcion: expect.stringContaining('COLOR 1 ROJO') }],
      igv: '1894.54',
      total: '12419.74',
    });
    expect(r.vins.unidades).toHaveLength(6);
  });

  it('D44: sin proveedor con ese RUC → propone crearlo con la razón social', () => {
    const r = compraDeFactura(leer(TEXTO_FACTURA_SOLES), null, MODELOS);
    expect(r.compra).toMatchObject({
      proveedor_id: null,
      proveedor_nombre: 'PROVEEDOR DEMO S.A.C.',
      proveedor_ruc: '20100000001',
      aviso_proveedor: 'No hay un proveedor con RUC 20100000001: se registrará al crear la compra.',
    });
  });

  it('D44: proveedor desactivado → no se elige y se avisa', () => {
    const r = compraDeFactura(leer(TEXTO_FACTURA_SOLES), { id: 'p1', nombre: 'Demo', activo: false }, MODELOS);
    expect(r.compra?.proveedor_id).toBeNull();
    expect(r.compra?.aviso_proveedor).toMatch(/está desactivado/);
  });

  it('D44: en dólares no llena la compra, pero sí los VIN', () => {
    const r = compraDeFactura(leer(TEXTO_FACTURA_DOLARES), null, MODELOS);
    expect(r.compra).toBeNull();
    expect(r.aviso_moneda).toBe(MENSAJE_FACTURA_DOLARES);
    expect(r.vins.unidades).toHaveLength(6);
  });

  it('D44: sugiere el modelo de cada línea por su código', () => {
    const r = compraDeFactura(leer(TEXTO_FACTURA_DOS_LINEAS), null, MODELOS);
    expect(r.compra?.lineas.map((l) => [l.model_id, l.cantidad, l.precio])).toEqual([
      ['m-29', '2', '2500.00'],
      ['m-17', '1', '1200.50'],
    ]);
  });
});

describe('sugerirModelo y cantidadDeLinea (D44)', () => {
  it('D44: gana el código más largo y no confunde XSDU-2 con XSDU-29', () => {
    expect(sugerirModelo('TRIMOTO XSDU 29 ROJA', MODELOS)).toBe('m-29');
    expect(sugerirModelo('BICIMOTO XSDU-2 NEGRA', MODELOS)).toBe('m-2');
    expect(sugerirModelo('MOTO ELECTRICA', MODELOS)).toBeNull();
  });

  it('D44: cantidades', () => {
    expect(cantidadDeLinea('6.00')).toBe('6');
    expect(cantidadDeLinea('1.50')).toBe('1.50');
    expect(cantidadDeLinea('x')).toBe('x');
  });
});
