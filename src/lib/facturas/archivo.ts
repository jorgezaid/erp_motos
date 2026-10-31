/** PDF de la factura de una compra local (D44): validación del archivo y ruta en el bucket. */

/** Bucket privado, solo admin (migración facturas_compras). */
export const BUCKET_FACTURAS = 'facturas-compras';
/** Mismo límite que el bucket; la Server Action admite 6 MB (bodySizeLimit en next.config). */
export const MAX_BYTES_FACTURA = 5 * 1024 * 1024;
export const ACEPTA_FACTURA = '.pdf,application/pdf';

/** Todo PDF empieza con `%PDF-`: así no basta con renombrar otro archivo a .pdf. */
const FIRMA_PDF = [0x25, 0x50, 0x44, 0x46, 0x2d];
export const BYTES_FIRMA_PDF = FIRMA_PDF.length;

/**
 * Valida tipo, tamaño y los primeros bytes del archivo. `cabecera` son los primeros
 * `BYTES_FIRMA_PDF` bytes (o más). Devuelve el mensaje de error o null.
 */
export function validarFacturaPdf(archivo: { size: number; type: string }, cabecera: Uint8Array): string | null {
  if (archivo.type !== 'application/pdf') return 'Factura: solo se aceptan archivos PDF.';
  if (archivo.size === 0) return 'Factura: el archivo está vacío.';
  if (archivo.size > MAX_BYTES_FACTURA) return 'Factura: el archivo supera los 5 MB.';
  if (!FIRMA_PDF.every((b, i) => cabecera[i] === b)) return 'Factura: el archivo no es un PDF válido.';
  return null;
}

/** Un archivo por lote, con nombre fijo (la política del bucket solo admite esta ruta). */
export function rutaFactura(batchId: string): string {
  return `${batchId}/factura.pdf`;
}
