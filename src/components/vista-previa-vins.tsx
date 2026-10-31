'use client';

import { Trash2 } from 'lucide-react';
import { useId, useMemo, useState } from 'react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { conteoColores, repartirColores, type FilaVin } from '@/lib/facturas/colores';
import type { VinsFactura } from '@/lib/facturas/sunat';
import { normalizarSerial, validarFilas, type FilaRegistro } from '@/lib/registro';

export function aFilaRegistro(f: FilaVin): FilaRegistro {
  return { vin: normalizarSerial(f.vin), motor: normalizarSerial(f.motor), color1: f.color.trim() || null, color2: null };
}

/**
 * Vista previa de los VIN leídos de una factura PDF (D44): VIN, motor y color editables. La
 * factura dice cuántas motos hay de cada color, no cuál es cuál: el usuario asigna el color de
 * cada una (o usa «Repartir según la factura» y lo revisa). Nada se guarda hasta confirmar.
 * Úsala con `key` para empezar de nuevo con otra factura.
 */
export function VistaPreviaVins({
  datos,
  etiquetaConfirmar,
  pendiente = false,
  deshabilitado = false,
  onConfirmar,
}: {
  datos: VinsFactura;
  etiquetaConfirmar: (n: number) => string;
  pendiente?: boolean;
  deshabilitado?: boolean;
  /** Devuelve true si las filas se usaron (la vista previa se vacía). */
  onConfirmar: (filas: FilaVin[]) => Promise<boolean> | boolean;
}) {
  const idColores = useId();
  const [filas, setFilas] = useState<FilaVin[]>(() => datos.unidades.map((u) => ({ ...u, color: '' })));
  const errores = useMemo(() => validarFilas(filas.map(aFilaRegistro)), [filas]);
  const conteo = conteoColores(filas, datos.pistas_color);
  const sinColor = filas.filter((f) => !f.color.trim()).length;
  const pista = datos.pistas_color.map((p) => `${p.cantidad} ${p.color}`).join(', ');

  const cambiar = (i: number, cambio: Partial<FilaVin>) => setFilas((fs) => fs.map((f, j) => (j === i ? { ...f, ...cambio } : f)));

  async function confirmar() {
    if (await onConfirmar(filas)) setFilas([]);
  }

  if (filas.length === 0) return null;

  return (
    <div className="grid gap-3">
      {datos.avisos.length > 0 && (
        <Alert>
          <AlertDescription>
            <ul className="list-disc pl-4">
              {datos.avisos.map((a) => (
                <li key={a}>{a}</li>
              ))}
            </ul>
          </AlertDescription>
        </Alert>
      )}
      {datos.pistas_color.length > 0 && (
        <div className="grid gap-2 rounded-md border p-3">
          <p className="text-sm">
            La factura dice <strong>{pista}</strong>, pero no qué VIN es de qué color: revisa el color de cada moto.
          </p>
          <div className="flex flex-wrap items-center gap-2">
            {conteo.map((c) => (
              <span key={c.color} className="rounded-md border px-2 py-0.5 text-xs tabular-nums">
                {c.color} {c.asignadas}
                {c.esperadas !== null ? `/${c.esperadas}` : ' (no está en la factura)'}
              </span>
            ))}
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setFilas((fs) => repartirColores(fs, datos.pistas_color))}
            >
              Repartir según la factura
            </Button>
          </div>
        </div>
      )}
      <datalist id={idColores}>
        {datos.pistas_color.map((p) => (
          <option key={p.color} value={p.color} />
        ))}
      </datalist>
      <div className="max-h-96 overflow-auto rounded-md border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>#</TableHead>
              <TableHead>VIN</TableHead>
              <TableHead>Motor</TableHead>
              <TableHead>Color</TableHead>
              <TableHead />
            </TableRow>
          </TableHeader>
          <TableBody>
            {filas.map((f, i) => (
              <TableRow key={i}>
                <TableCell>{i + 1}</TableCell>
                <TableCell>
                  <Input
                    className="min-w-48 font-mono"
                    value={f.vin}
                    aria-label={`VIN de la fila ${i + 1}`}
                    onChange={(e) => cambiar(i, { vin: e.target.value })}
                  />
                </TableCell>
                <TableCell>
                  <Input
                    className="min-w-48 font-mono"
                    value={f.motor}
                    aria-label={`Motor de la fila ${i + 1}`}
                    aria-invalid={!f.motor}
                    onChange={(e) => cambiar(i, { motor: e.target.value })}
                  />
                </TableCell>
                <TableCell>
                  <Input
                    className="min-w-28"
                    list={idColores}
                    value={f.color}
                    maxLength={30}
                    aria-label={`Color de la fila ${i + 1}`}
                    onChange={(e) => cambiar(i, { color: e.target.value })}
                  />
                </TableCell>
                <TableCell className="text-right">
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label={`Quitar fila ${i + 1}`}
                    onClick={() => setFilas((fs) => fs.filter((_, j) => j !== i))}
                  >
                    <Trash2 className="size-4" />
                  </Button>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      {errores.length > 0 && (
        <Alert variant="destructive">
          <AlertDescription>
            <ul className="list-disc pl-4">
              {errores.slice(0, 10).map((e) => (
                <li key={`${e.linea}-${e.mensaje}`}>
                  Fila {e.linea}: {e.mensaje}
                </li>
              ))}
            </ul>
          </AlertDescription>
        </Alert>
      )}
      {sinColor > 0 && <p className="text-sm text-muted-foreground">{sinColor} moto(s) sin color.</p>}
      <div>
        <Button type="button" onClick={() => void confirmar()} disabled={errores.length > 0 || pendiente || deshabilitado}>
          {etiquetaConfirmar(filas.length)}
        </Button>
      </div>
    </div>
  );
}
