import { z } from 'zod';
import { exigirRol } from '@/lib/auth';
import { ETIQUETA_RESULTADO } from '@/lib/conteo';
import { ESTADO_UNIDAD } from '@/lib/etiquetas';
import { ROLES_TALLER } from '@/lib/roles';
import { aCsv, respuestaCsv, type ColumnaCsv } from '@/lib/tabla';
import { leerConteo, type ItemConteo } from '../../datos';

const COLUMNAS: ColumnaCsv<ItemConteo>[] = [
  { encabezado: 'VIN', valor: (i) => i.vin },
  { encabezado: 'Resultado', valor: (i) => ETIQUETA_RESULTADO[i.resultado] },
  { encabezado: 'Modelo', valor: (i) => i.codigo_modelo },
  { encabezado: 'Estado en el sistema', valor: (i) => (i.estado_sistema ? ESTADO_UNIDAD[i.estado_sistema] : '') },
  { encabezado: 'Ubicación en el sistema', valor: (i) => i.ubicacion_sistema },
  { encabezado: 'Lecturas', valor: (i) => i.veces },
];

/** CSV de un conteo físico (D46): un VIN por fila con su resultado. Sin costos ni precios. */
export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  await exigirRol(...ROLES_TALLER);
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) return new Response('Conteo no válido', { status: 404 });
  const datos = await leerConteo(id);
  if (!datos) return new Response('Conteo no encontrado', { status: 404 });
  const fecha = datos.conteo.contado_at.slice(0, 10);
  return respuestaCsv(aCsv(datos.items, COLUMNAS), `conteo-${fecha}.csv`);
}
