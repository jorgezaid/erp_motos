import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { leerFacturaSunat } from './sunat';

vi.mock('server-only', () => ({}));
const { leerTextoPdf, MENSAJE_PDF_ILEGIBLE } = await import('./pdf');

/** PDF mínimo de una página; con `texto` vacío no tiene texto (como un escaneo). */
function pdfMinimo(texto: string): Uint8Array {
  const contenido = texto ? `BT /F1 12 Tf 72 720 Td (${texto}) Tj ET` : '';
  const objetos = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${contenido.length} >>\nstream\n${contenido}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  let pdf = '%PDF-1.4\n';
  const offsets = objetos.map((o, i) => {
    const offset = pdf.length;
    pdf += `${i + 1} 0 obj\n${o}\nendobj\n`;
    return offset;
  });
  const xref = pdf.length;
  pdf += `xref\n0 ${objetos.length + 1}\n0000000000 65535 f \n`;
  pdf += offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('');
  pdf += `trailer\n<< /Size ${objetos.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return new TextEncoder().encode(pdf);
}

function archivo(datos: Uint8Array, tipo = 'application/pdf') {
  return new File([datos as BlobPart], 'factura.pdf', { type: tipo });
}

describe('leerTextoPdf (D44)', () => {
  it('D44: extrae el texto en memoria', async () => {
    const r = await leerTextoPdf(archivo(pdfMinimo('FACTURA ELECTRONICA RUC 20100000001')));
    expect(r).toEqual({ ok: true, texto: expect.stringContaining('FACTURA ELECTRONICA RUC 20100000001') });
  });

  it('D44: un PDF sin texto (escaneado) → mensaje claro para seguir a mano', async () => {
    expect(await leerTextoPdf(archivo(pdfMinimo('')))).toEqual({ ok: false, error: MENSAJE_PDF_ILEGIBLE });
  });

  it('D44: un PDF dañado → mensaje claro', async () => {
    const roto = new TextEncoder().encode('%PDF-1.4\nesto no es un pdf');
    expect(await leerTextoPdf(archivo(roto))).toEqual({ ok: false, error: MENSAJE_PDF_ILEGIBLE });
  });

  it('D44: valida tipo y firma antes de leer', async () => {
    expect(await leerTextoPdf(archivo(pdfMinimo('x'), 'image/png'))).toMatchObject({ ok: false, error: expect.stringMatching(/solo se aceptan/) });
    expect(await leerTextoPdf(archivo(new TextEncoder().encode('hola')))).toMatchObject({ ok: false, error: expect.stringMatching(/no es un PDF/) });
    expect(await leerTextoPdf('texto')).toEqual({ ok: false, error: 'Elige el PDF de la factura.' });
  });

  // PDF real del cliente: solo en la máquina local y fuera del repo (FACTURA_PDF=<ruta>)
  const real = process.env.FACTURA_PDF;
  it.skipIf(!real || !existsSync(real))('D44: la factura real se lee completa', async () => {
    const r = await leerTextoPdf(archivo(new Uint8Array(readFileSync(String(real)))));
    expect(r.ok).toBe(true);
    const f = r.ok ? leerFacturaSunat(r.texto) : null;
    expect(f?.moneda).toBe('PEN');
    expect(f?.serie_numero).toBe('E001-4');
    expect(f?.lineas.map((l) => [l.cantidad, l.valor_unitario])).toEqual([['6.00', '1754.20']]);
    expect([f?.igv, f?.total]).toEqual(['1894.54', '12419.74']);
    expect(f?.unidades).toHaveLength(6);
    expect(f?.unidades.every((u) => u.motor.slice(-6) === u.vin.slice(-6))).toBe(true);
    expect(f?.pistas_color).toEqual([
      { color: 'ROJO', cantidad: 1 },
      { color: 'AZUL', cantidad: 2 },
      { color: 'VERDE', cantidad: 3 },
    ]);
    expect(f?.avisos_vin).toEqual([]);
  });
});
