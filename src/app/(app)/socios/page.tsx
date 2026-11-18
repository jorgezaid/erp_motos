import { Download } from 'lucide-react';
import type { Metadata } from 'next';
import { Encabezado } from '@/components/encabezado';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { exigirRol } from '@/lib/auth';
import { Decimal } from '@/lib/decimal';
import { formatFecha, formatPEN, hoyLima } from '@/lib/format';
import { etiquetaMes } from '@/lib/gastos';
import { cn } from '@/lib/utils';
import { consultarSocios } from './datos';
import { BorrarRetiro, BorrarVigencia, DialogoRetiro, DialogoSocio, DialogoVigencia } from './dialogos';

export const metadata: Metadata = { title: 'Socios · ERP Vehículos Eléctricos' };

/** Monto en soles; en rojo si es negativo (pérdida o saldo a favor del negocio). */
function Monto({ valor, className }: { valor: Decimal; className?: string }) {
  return <span className={cn('tabular-nums', valor.isNegative() && !valor.isZero() && 'text-destructive', className)}>{formatPEN(valor)}</span>;
}

function pct(valor: Decimal | string | number) {
  return `${new Decimal(valor).toDecimalPlaces(2).toString()} %`;
}

/** Reparto de utilidades entre socios (D45, solo admin). */
export default async function PaginaSocios() {
  await exigirRol('admin');
  const hoy = hoyLima();
  const { socios, visibles, resumen, retiros, vigencias } = await consultarSocios();
  const acumulado = new Map(resumen.acumulado.map((a) => [a.socio.id, a]));
  const opcionesSocios = socios.map((s) => ({ id: s.id, nombre: s.nombre, es_principal: s.es_principal, activo: s.activo }));
  const ultima = vigencias[0];
  const pctUltima = new Map((ultima?.socios_porcentajes ?? []).map((p) => [p.socio_id, String(p.porcentaje)]));
  const nombres = new Map(socios.map((s) => [s.id, s.nombre]));
  const mesActual = hoy.slice(0, 7);

  return (
    <>
      <Encabezado
        titulo="Socios"
        descripcion="Reparto de la utilidad neta de cada mes (ventas confirmadas − costo landing − gastos realizados). Se calcula en vivo: una venta o un gasto nuevo de un mes pasado cambia ese mes."
      >
        <Button variant="outline" asChild>
          <a href="/socios/excel" download>
            <Download aria-hidden />
            Exportar a Excel
          </a>
        </Button>
        <DialogoRetiro socios={opcionesSocios} hoy={hoy} disparador={<Button>Registrar retiro</Button>} />
      </Encabezado>

      <section aria-label="Acumulado por socio" className="mb-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {visibles.map((s) => {
          const a = acumulado.get(s.id);
          if (!a) return null;
          return (
            <Card key={s.id} className="gap-1 py-4">
              <CardContent className="grid gap-1 px-4">
                <p className="flex items-center gap-2 text-sm text-muted-foreground">
                  {s.nombre}
                  {s.es_principal && <Badge variant="secondary">Principal</Badge>}
                </p>
                <p className="text-2xl font-semibold" data-testid={`saldo-${s.nombre}`}>
                  <Monto valor={a.saldo} />
                </p>
                <p className="text-xs text-muted-foreground">
                  Saldo por cobrar · le toca {formatPEN(a.toca)} · retiró {formatPEN(a.retirado)}
                </p>
              </CardContent>
            </Card>
          );
        })}
        <Card className="gap-1 py-4">
          <CardContent className="grid gap-1 px-4">
            <p className="text-sm text-muted-foreground">Utilidad neta acumulada</p>
            <p className="text-2xl font-semibold">
              <Monto valor={resumen.utilidadTotal} />
            </p>
            <p className="text-xs text-muted-foreground">{resumen.meses.filter((m) => m.vigenteDesde).length} mes(es) con movimientos</p>
          </CardContent>
        </Card>
      </section>

      <section aria-labelledby="titulo-meses" className="mb-8">
        <h2 id="titulo-meses" className="mb-2 text-lg font-semibold">
          Por mes
        </h2>
        {resumen.meses.length === 0 ? (
          <p className="text-sm text-muted-foreground">Aún no hay ventas confirmadas, gastos realizados ni retiros.</p>
        ) : (
          <div className="overflow-x-auto rounded-md border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead rowSpan={2}>Mes</TableHead>
                  <TableHead rowSpan={2} className="text-right">
                    Utilidad neta
                  </TableHead>
                  {visibles.map((s) => (
                    <TableHead key={s.id} colSpan={3} className="border-l text-center">
                      {s.nombre}
                    </TableHead>
                  ))}
                </TableRow>
                <TableRow>
                  {visibles.map((s) => [
                    <TableHead key={`${s.id}-t`} className="border-l text-right">
                      Le toca
                    </TableHead>,
                    <TableHead key={`${s.id}-r`} className="text-right">
                      Retirado
                    </TableHead>,
                    <TableHead key={`${s.id}-s`} className="text-right">
                      Saldo acumulado
                    </TableHead>,
                  ])}
                </TableRow>
              </TableHeader>
              <TableBody>
                {resumen.meses.map((m) => (
                  <TableRow key={m.mes}>
                    <TableCell className="whitespace-nowrap">
                      {etiquetaMes(m.mes)}
                      {m.provisional && (
                        <Badge variant="outline" className="ml-2">
                          En curso
                        </Badge>
                      )}
                    </TableCell>
                    <TableCell className="text-right">
                      <Monto valor={m.utilidad} />
                    </TableCell>
                    {visibles.map((s) => {
                      const c = m.socios.get(s.id);
                      if (!c) return null;
                      return [
                        <TableCell key={`${s.id}-t`} className="border-l text-right">
                          <Monto valor={c.toca} />
                          {c.porcentaje && <span className="block text-xs text-muted-foreground">{pct(c.porcentaje)}</span>}
                        </TableCell>,
                        <TableCell key={`${s.id}-r`} className="text-right">
                          {c.retirado.isZero() ? <span className="text-muted-foreground">—</span> : <Monto valor={c.retirado} />}
                        </TableCell>,
                        <TableCell key={`${s.id}-s`} className="text-right font-medium">
                          <Monto valor={c.saldoAcumulado} />
                        </TableCell>,
                      ];
                    })}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
        <p className="mt-2 text-xs text-muted-foreground">
          Cada socio recibe su % de la utilidad redondeado a céntimos; los céntimos que sobran o faltan van al socio principal.
          Un mes con pérdida se reparte en negativo.
        </p>
      </section>

      <section aria-labelledby="titulo-retiros" className="mb-8">
        <h2 id="titulo-retiros" className="mb-2 text-lg font-semibold">
          Retiros
        </h2>
        {retiros.length === 0 ? (
          <p className="text-sm text-muted-foreground">Aún no hay retiros registrados.</p>
        ) : (
          <div className="overflow-x-auto rounded-md border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Fecha</TableHead>
                  <TableHead>Socio</TableHead>
                  <TableHead className="text-right">Monto</TableHead>
                  <TableHead>Método</TableHead>
                  <TableHead>Nota</TableHead>
                  <TableHead className="text-right">Acciones</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {retiros.map((r) => (
                  <TableRow key={r.id}>
                    <TableCell>{formatFecha(r.fecha)}</TableCell>
                    <TableCell>{r.socio}</TableCell>
                    <TableCell className="text-right tabular-nums">{formatPEN(r.monto_pen)}</TableCell>
                    <TableCell>{r.metodoEtiqueta}</TableCell>
                    <TableCell className="max-w-xs truncate" title={r.nota ?? undefined}>
                      {r.nota ?? <span className="text-muted-foreground">—</span>}
                    </TableCell>
                    <TableCell>
                      <div className="flex justify-end gap-2">
                        <DialogoRetiro
                          socios={opcionesSocios}
                          hoy={hoy}
                          id={r.id}
                          inicial={{
                            socio_id: r.socio_id,
                            fecha: r.fecha,
                            monto_pen: new Decimal(r.monto_pen).toFixed(2),
                            metodo: r.metodo === 'mixto' ? 'efectivo' : r.metodo,
                            nota: r.nota ?? '',
                          }}
                          disparador={
                            <Button variant="outline" size="sm" aria-label={`Editar retiro de ${r.socio} del ${formatFecha(r.fecha)}`}>
                              Editar
                            </Button>
                          }
                        />
                        <BorrarRetiro id={r.id} descripcion={`de ${r.socio} del ${formatFecha(r.fecha)} (${formatPEN(r.monto_pen)})`} />
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </section>

      <section aria-label="Configuración" className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Porcentajes</CardTitle>
            <CardDescription>
              Cada mes usa los porcentajes vigentes en ese mes; la primera vigencia cubre también los meses anteriores.
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-3">
            <ul className="grid gap-2">
              {vigencias.map((v) => {
                const desde = etiquetaMes(v.vigente_desde.slice(0, 7));
                return (
                  <li key={v.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-3">
                    <div>
                      <p className="font-medium">Desde {desde}</p>
                      <p className="text-sm text-muted-foreground">
                        {v.socios_porcentajes.map((p) => `${nombres.get(p.socio_id) ?? '—'} ${pct(p.porcentaje)}`).join(' · ')}
                      </p>
                    </div>
                    <div className="flex gap-2">
                      <DialogoVigencia
                        socios={opcionesSocios}
                        inicial={{
                          mes: v.vigente_desde.slice(0, 7),
                          porcentajes: socios
                            .filter((s) => s.activo || v.socios_porcentajes.some((p) => p.socio_id === s.id))
                            .map((s) => ({
                              socio_id: s.id,
                              porcentaje: String(v.socios_porcentajes.find((p) => p.socio_id === s.id)?.porcentaje ?? ''),
                            })),
                        }}
                        disparador={
                          <Button variant="outline" size="sm" aria-label={`Editar porcentajes desde ${desde}`}>
                            Editar
                          </Button>
                        }
                      />
                      {vigencias.length > 1 && <BorrarVigencia id={v.id} desde={desde} />}
                    </div>
                  </li>
                );
              })}
            </ul>
            <div>
              <DialogoVigencia
                socios={opcionesSocios}
                inicial={{
                  mes: mesActual,
                  porcentajes: socios.filter((s) => s.activo).map((s) => ({ socio_id: s.id, porcentaje: pctUltima.get(s.id) ?? '' })),
                }}
                disparador={<Button variant="outline">Nuevos porcentajes</Button>}
              />
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Socios</CardTitle>
            <CardDescription>El socio principal recibe los céntimos del redondeo.</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-3">
            <ul className="grid gap-2">
              {socios.map((s) => (
                <li key={s.id} className="flex items-center justify-between gap-2 rounded-md border p-3">
                  <span className="flex items-center gap-2">
                    {s.nombre}
                    {s.es_principal && <Badge variant="secondary">Principal</Badge>}
                    {!s.activo && <Badge variant="outline">Inactivo</Badge>}
                  </span>
                  <DialogoSocio
                    id={s.id}
                    inicial={{ nombre: s.nombre, activo: s.activo }}
                    disparador={
                      <Button variant="outline" size="sm" aria-label={`Editar ${s.nombre}`}>
                        Editar
                      </Button>
                    }
                  />
                </li>
              ))}
            </ul>
            <div>
              <DialogoSocio disparador={<Button variant="outline">Nuevo socio</Button>} />
            </div>
          </CardContent>
        </Card>
      </section>
    </>
  );
}
