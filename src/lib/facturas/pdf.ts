import 'server-only';
import { extractText, getDocumentProxy } from 'unpdf';
import { BYTES_FIRMA_PDF, validarFacturaPdf } from './archivo';

/** Una factura electrónica ocupa 1 o 2 páginas; más es otro documento. */
export const MAX_PAGINAS_FACTURA = 20;
const LIMITE_MS = 10_000;

export const MENSAJE_PDF_ILEGIBLE =
  'No se pudo leer el texto del PDF (puede ser una imagen escaneada o un formato distinto). Completa los datos a mano.';

export type TextoPdf = { ok: true; texto: string } | { ok: false; error: string };

/**
 * Valida el archivo (PDF, ≤ 5 MB, firma `%PDF-`) y extrae su texto en memoria, sin escribir en
 * disco, con un máximo de páginas y de tiempo.
 */
export async function leerTextoPdf(archivo: unknown): Promise<TextoPdf> {
  if (!(archivo instanceof File)) return { ok: false, error: 'Elige el PDF de la factura.' };
  const datos = new Uint8Array(await archivo.arrayBuffer());
  const invalido = validarFacturaPdf(archivo, datos.subarray(0, BYTES_FIRMA_PDF));
  if (invalido) return { ok: false, error: invalido };

  let temporizador: ReturnType<typeof setTimeout> | undefined;
  try {
    const lectura = (async () => {
      const pdf = await getDocumentProxy(datos, { disableFontFace: true });
      try {
        if (pdf.numPages > MAX_PAGINAS_FACTURA) return null;
        const { text } = await extractText(pdf, { mergePages: true });
        return text;
      } finally {
        await pdf.loadingTask.destroy();
      }
    })();
    const limite = new Promise<never>((_, rechazar) => {
      temporizador = setTimeout(() => rechazar(new Error('tiempo')), LIMITE_MS);
    });
    const texto = await Promise.race([lectura, limite]);
    if (texto === null) return { ok: false, error: `El PDF tiene más de ${MAX_PAGINAS_FACTURA} páginas: no parece una factura.` };
    if (texto.replace(/\s+/g, '').length < 20) return { ok: false, error: MENSAJE_PDF_ILEGIBLE };
    return { ok: true, texto };
  } catch (e) {
    if (e instanceof Error && e.name === 'PasswordException') {
      return { ok: false, error: 'El PDF está protegido con contraseña. Completa los datos a mano.' };
    }
    return { ok: false, error: MENSAJE_PDF_ILEGIBLE };
  } finally {
    clearTimeout(temporizador);
  }
}
