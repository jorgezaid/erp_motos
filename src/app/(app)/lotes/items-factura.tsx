'use client';

import { Trash2 } from 'lucide-react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Decimal } from '@/lib/decimal';
import type { LineaCompraLeida } from '@/lib/facturas/compra';
import { cuadreFactura } from '@/lib/facturas/sunat';
import { formatPEN } from '@/lib/format';

function subtotal(l: LineaCompraLeida): string {
  try {
    return formatPEN(new Decimal(l.cantidad).times(l.precio).toDecimalPlaces(2));
  } catch {
    return '—';
  }
}

/**
 * Ítems leídos de la factura PDF (D44), editables antes de crear la compra: modelo (la factura no
 * lo dice; se sugiere por el código), cantidad y valor unitario sin IGV. Debajo, el cuadre
 * cantidad × valor + IGV = total con los montos de la factura.
 */
export function ItemsFactura({
  lineas,
  igv,
  total,
  modelos,
  error,
  onChange,
}: {
  lineas: LineaCompraLeida[];
  igv: string | null;
  total: string | null;
  modelos: { id: string; codigo_modelo: string }[];
  error: string | null;
  onChange: (lineas: LineaCompraLeida[]) => void;
}) {
  const cuadre = cuadreFactura(
    lineas.map((l) => ({ cantidad: l.cantidad, valor_unitario: l.precio })),
    igv,
    total,
  );
  const cambiar = (i: number, cambio: Partial<LineaCompraLeida>) =>
    onChange(lineas.map((l, j) => (j === i ? { ...l, ...cambio } : l)));

  return (
    <div className="grid gap-3">
      <div className="overflow-x-auto rounded-md border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="min-w-40">Modelo</TableHead>
              <TableHead className="w-24">Cantidad</TableHead>
              <TableHead className="w-32">Valor unit. sin IGV</TableHead>
              <TableHead className="text-right">Subtotal</TableHead>
              <TableHead />
            </TableRow>
          </TableHeader>
          <TableBody>
            {lineas.map((l, i) => (
              <TableRow key={i}>
                <TableCell className="align-top">
                  <Select value={l.model_id} onValueChange={(v) => cambiar(i, { model_id: v })}>
                    <SelectTrigger className="w-full" aria-label={`Modelo del ítem ${i + 1}`}>
                      <SelectValue placeholder="Elige el modelo" />
                    </SelectTrigger>
                    <SelectContent>
                      {modelos.map((m) => (
                        <SelectItem key={m.id} value={m.id}>
                          {m.codigo_modelo}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <p className="mt-1 line-clamp-2 max-w-64 text-xs text-muted-foreground" title={l.descripcion}>
                    {l.descripcion}
                  </p>
                </TableCell>
                <TableCell className="align-top">
                  <Input
                    inputMode="numeric"
                    value={l.cantidad}
                    aria-label={`Cantidad del ítem ${i + 1}`}
                    onChange={(e) => cambiar(i, { cantidad: e.target.value })}
                  />
                </TableCell>
                <TableCell className="align-top">
                  <Input
                    inputMode="decimal"
                    value={l.precio}
                    aria-label={`Valor unitario del ítem ${i + 1}`}
                    onChange={(e) => cambiar(i, { precio: e.target.value })}
                  />
                </TableCell>
                <TableCell className="text-right align-top tabular-nums">{subtotal(l)}</TableCell>
                <TableCell className="align-top">
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label={`Quitar el ítem ${i + 1}`}
                    onClick={() => onChange(lineas.filter((_, j) => j !== i))}
                  >
                    <Trash2 className="size-4" />
                  </Button>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      {error && <p className="text-sm text-destructive">{error}</p>}
      {cuadre && (
        <dl className="grid grid-cols-[auto_auto] justify-end gap-x-6 gap-y-1 text-sm tabular-nums">
          <dt className="text-muted-foreground">Valor de venta</dt>
          <dd className="text-right">{formatPEN(cuadre.subtotal)}</dd>
          <dt className="text-muted-foreground">IGV (de la factura)</dt>
          <dd className="text-right">{formatPEN(igv)}</dd>
          <dt className="font-medium">Importe total (de la factura)</dt>
          <dd className="text-right font-medium">{formatPEN(cuadre.total)}</dd>
        </dl>
      )}
      {cuadre && !cuadre.cuadra && (
        <Alert variant="destructive">
          <AlertDescription>
            No cuadra: cantidad × valor + IGV = {formatPEN(cuadre.esperado)}, pero el total de la factura es{' '}
            {formatPEN(cuadre.total)} (diferencia {formatPEN(cuadre.diferencia)}). Revisa la cantidad y el valor unitario.
          </AlertDescription>
        </Alert>
      )}
      {cuadre?.cuadra && (
        <p className="text-sm text-muted-foreground">Cuadra: cantidad × valor unitario + IGV = importe total.</p>
      )}
    </div>
  );
}
