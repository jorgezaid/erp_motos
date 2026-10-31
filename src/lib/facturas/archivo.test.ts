import { describe, expect, it } from 'vitest';
import { MAX_BYTES_FACTURA, rutaFactura, validarFacturaPdf } from './archivo';

const pdf = new TextEncoder().encode('%PDF-1.7\n');
const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d]);

describe('validarFacturaPdf (D44)', () => {
  it('D44: acepta un PDF de hasta 5 MB', () => {
    expect(validarFacturaPdf({ size: 1000, type: 'application/pdf' }, pdf)).toBeNull();
    expect(validarFacturaPdf({ size: MAX_BYTES_FACTURA, type: 'application/pdf' }, pdf)).toBeNull();
  });

  it('D44: rechaza otro tipo, vacío o más de 5 MB', () => {
    expect(validarFacturaPdf({ size: 10, type: 'image/png' }, png)).toMatch(/solo se aceptan archivos PDF/);
    expect(validarFacturaPdf({ size: 0, type: 'application/pdf' }, pdf)).toMatch(/vacío/);
    expect(validarFacturaPdf({ size: MAX_BYTES_FACTURA + 1, type: 'application/pdf' }, pdf)).toMatch(/5 MB/);
  });

  it('D44: rechaza un archivo renombrado a .pdf (sin la firma %PDF-)', () => {
    expect(validarFacturaPdf({ size: 10, type: 'application/pdf' }, png)).toMatch(/no es un PDF válido/);
    expect(validarFacturaPdf({ size: 10, type: 'application/pdf' }, new Uint8Array([0x25, 0x50]))).toMatch(
      /no es un PDF válido/,
    );
  });

  it('D44: un archivo por lote con nombre fijo', () => {
    expect(rutaFactura('8c1d5a2e-0000-4000-8000-000000000001')).toBe('8c1d5a2e-0000-4000-8000-000000000001/factura.pdf');
  });
});
