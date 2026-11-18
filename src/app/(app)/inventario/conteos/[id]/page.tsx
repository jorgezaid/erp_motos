import { Download } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { z } from 'zod';
import { Encabezado } from '@/components/encabezado';
import { EstadoUnidad } from '@/components/estado-badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { exigirRol } from '@/lib/auth';
import { AYUDA_RESULTADO, ETIQUETA_RESULTADO, ORDEN_RESULTADOS } from '@/lib/conteo';
import { formatFechaHora } from '@/lib/format';
import { ROLES_TALLER } from '@/lib/roles';
import { leerConteo } from '../datos';
import { BorrarConteo } from './borrar-conteo';

export const metadata: Metadata = { title: 'Conteo físico · ERP Vehículos Eléctricos' };

/** Detalle de un conteo físico (D46): ítems agrupados por resultado, lo que hay que revisar primero. */
export default async function PaginaDetalleConteo({ params }: { params: Promise<{ id: string }> }) {
  const sesion = await exigirRol(...ROLES_TALLER);
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const datos = await leerConteo(id);
  if (!datos) notFound();
  const { conteo, items } = datos;

  return (
    <>
      <p className="text-sm text-muted-foreground">
        <Link href="/inventario" className="hover:underline">
          Inventario
        </Link>{' '}
        /{' '}
        <Link href="/inventario/conteos" className="hover:underline">
          Conteos físicos
        </Link>{' '}
        / {formatFechaHora(conteo.contado_at)}
      </p>
      <Encabezado
        titulo={`Conteo de ${conteo.ubicacion}`}
        descripcion={`${formatFechaHora(conteo.contado_at)} · contado por ${conteo.contado_por} · ${conteo.escaneos} lectura(s)`}
      >
        <Button variant="outline" asChild>
          <a href={`/inventario/conteos/${conteo.id}/csv`} download>
            <Download className="size-4" aria-hidden />
            CSV
          </a>
        </Button>
        {sesion.rol === 'admin' && <BorrarConteo id={conteo.id} />}
      </Encabezado>

      <div className="mb-6 grid gap-3 sm:grid-cols-4">
        <Cifra titulo="Esperadas" valor={conteo.esperadas} />
        <Cifra titulo="Encontradas" valor={conteo.encontradas} />
        <Cifra titulo="Faltan" valor={conteo.faltantes} clase={conteo.faltantes > 0 ? 'text-destructive' : ''} />
        <Cifra titulo="No cuadran" valor={conteo.sobrantes} clase={conteo.sobrantes > 0 ? 'text-amber-700 dark:text-amber-400' : ''} />
      </div>
      {conteo.notas && <p className="mb-6 text-sm whitespace-pre-line">{conteo.notas}</p>}

      <div className="grid gap-6">
        {ORDEN_RESULTADOS.map((resultado) => {
          const grupo = items.filter((i) => i.resultado === resultado);
          if (grupo.length === 0) return null;
          const enOtra = resultado === 'en_otra_ubicacion';
          return (
            <Card key={resultado}>
              <CardHeader>
                <CardTitle>
                  {ETIQUETA_RESULTADO[resultado]} ({grupo.length})
                </CardTitle>
                <CardDescription>{AYUDA_RESULTADO[resultado]}</CardDescription>
              </CardHeader>
              <CardContent>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>VIN</TableHead>
                      <TableHead>Modelo</TableHead>
                      <TableHead>Estado en el sistema</TableHead>
                      {enOtra && <TableHead>Ubicación en el sistema</TableHead>}
                      <TableHead className="text-right">Lecturas</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {grupo.map((i) => (
                      <TableRow key={i.vin}>
                        <TableCell className="font-mono">{i.vin}</TableCell>
                        <TableCell>{i.codigo_modelo ?? '—'}</TableCell>
                        <TableCell>{i.estado_sistema ? <EstadoUnidad estado={i.estado_sistema} /> : '—'}</TableCell>
                        {enOtra && <TableCell>{i.ubicacion_sistema ?? 'Sin ubicación'}</TableCell>}
                        <TableCell className="text-right tabular-nums">{i.veces}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>
          );
        })}
      </div>
    </>
  );
}

function Cifra({ titulo, valor, clase = '' }: { titulo: string; valor: number; clase?: string }) {
  return (
    <div className="rounded-lg border p-4">
      <p className="text-sm text-muted-foreground">{titulo}</p>
      <p className={`text-2xl font-semibold tabular-nums ${clase}`}>{valor}</p>
    </div>
  );
}
