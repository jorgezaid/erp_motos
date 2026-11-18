import type { Metadata } from 'next';
import Link from 'next/link';
import { Encabezado } from '@/components/encabezado';
import { BarraFiltros } from '@/components/tabla/barra-filtros';
import { Button } from '@/components/ui/button';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { exigirRol } from '@/lib/auth';
import { formatFechaHora } from '@/lib/format';
import { ROLES_TALLER } from '@/lib/roles';
import { ubicacionesActivas } from '../datos';
import { listarConteos } from './datos';

export const metadata: Metadata = { title: 'Conteos físicos · ERP Vehículos Eléctricos' };

type SP = Record<string, string | string[] | undefined>;

/** /inventario/conteos (D46): historial de conteos físicos, filtrable por ubicación. */
export default async function PaginaConteos({ searchParams }: { searchParams: Promise<SP> }) {
  await exigirRol(...ROLES_TALLER);
  const sp = await searchParams;
  const ubicaciones = await ubicacionesActivas();
  const ubicacionId = typeof sp.ubicacion === 'string' && ubicaciones.some((u) => u.id === sp.ubicacion) ? sp.ubicacion : null;
  const conteos = await listarConteos(ubicacionId);

  return (
    <>
      <p className="text-sm text-muted-foreground">
        <Link href="/inventario" className="hover:underline">
          Inventario
        </Link>{' '}
        / Conteos físicos
      </p>
      <Encabezado titulo="Conteos físicos" descripcion="Conteos guardados, del más reciente al más antiguo (últimos 200).">
        <Button asChild>
          <Link href={ubicacionId ? `/inventario/conteo?ubicacion=${ubicacionId}` : '/inventario/conteo'}>Nuevo conteo</Link>
        </Button>
      </Encabezado>
      <BarraFiltros
        busqueda={false}
        extras={[{ param: 'ubicacion', etiqueta: 'Ubicación', opciones: ubicaciones.map((u) => ({ valor: u.id, etiqueta: u.nombre })) }]} />
      {conteos.length === 0 ? (
        <p className="py-8 text-center text-sm text-muted-foreground">Todavía no hay conteos guardados.</p>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Fecha</TableHead>
              <TableHead>Ubicación</TableHead>
              <TableHead>Contado por</TableHead>
              <TableHead className="text-right">Esperadas</TableHead>
              <TableHead className="text-right">Encontradas</TableHead>
              <TableHead className="text-right">Faltan</TableHead>
              <TableHead className="text-right">No cuadran</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {conteos.map((c) => (
              <TableRow key={c.id}>
                <TableCell>
                  <Link href={`/inventario/conteos/${c.id}`} className="font-medium hover:underline">
                    {formatFechaHora(c.contado_at)}
                  </Link>
                </TableCell>
                <TableCell>{c.ubicacion}</TableCell>
                <TableCell>{c.contado_por}</TableCell>
                <TableCell className="text-right tabular-nums">{c.esperadas}</TableCell>
                <TableCell className="text-right tabular-nums">{c.encontradas}</TableCell>
                <TableCell className={`text-right tabular-nums ${c.faltantes > 0 ? 'font-semibold text-destructive' : ''}`}>{c.faltantes}</TableCell>
                <TableCell className={`text-right tabular-nums ${c.sobrantes > 0 ? 'font-semibold text-amber-700 dark:text-amber-400' : ''}`}>
                  {c.sobrantes}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </>
  );
}
