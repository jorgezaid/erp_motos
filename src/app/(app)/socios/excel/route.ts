import { exigirRol } from '@/lib/auth';
import { hoyLima } from '@/lib/format';
import { excelSocios } from '@/lib/socios-excel';
import { consultarSocios } from '../datos';

/** Excel del reparto (hojas Mensual, Acumulado y Retiros). Solo admin (D45). */
export async function GET() {
  await exigirRol('admin');
  const { resumen, visibles, retiros } = await consultarSocios();
  const buffer = await excelSocios(
    resumen,
    visibles,
    retiros.map((r) => ({ fecha: r.fecha, socio: r.socio, monto_pen: r.monto_pen, metodo: r.metodoEtiqueta, nota: r.nota })),
  );
  return new Response(new Uint8Array(buffer), {
    headers: {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': `attachment; filename="socios-${hoyLima()}.xlsx"`,
      'Cache-Control': 'no-store',
    },
  });
}
