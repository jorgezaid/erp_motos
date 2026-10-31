'use client';

import { FileText } from 'lucide-react';
import { useId, useState, useTransition } from 'react';
import { BotonConfirmar } from '@/components/confirmar';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ACEPTA_FACTURA, BYTES_FIRMA_PDF, validarFacturaPdf } from '@/lib/facturas/archivo';
import { avisar } from '@/lib/toast';
import { quitarFacturaPdf, subirFacturaPdf } from './acciones';

/** PDF de la factura de una compra local (D44): adjuntar, ver, reemplazar y quitar. Solo admin. */
export function FacturaPdf({ id, tieneFactura }: { id: string; tieneFactura: boolean }) {
  const idArchivo = useId();
  const [archivo, setArchivo] = useState<File | null>(null);
  const [error, setError] = useState<string>();
  const [clave, setClave] = useState(0);
  const [pendiente, startTransition] = useTransition();

  async function elegir(f: File | null) {
    setArchivo(f);
    setError(f ? (validarFacturaPdf(f, new Uint8Array(await f.slice(0, BYTES_FIRMA_PDF).arrayBuffer())) ?? undefined) : undefined);
  }

  function subir() {
    if (!archivo || error) return;
    const form = new FormData();
    form.set('factura', archivo);
    startTransition(async () => {
      const r = await subirFacturaPdf(id, form);
      if (!r.ok) setError(r.error);
      if (avisar(r, tieneFactura ? 'Factura reemplazada' : 'Factura adjuntada')) {
        setArchivo(null);
        setClave((c) => c + 1);
      }
    });
  }

  return (
    <Card className="max-w-3xl">
      <CardHeader>
        <CardTitle>Factura PDF</CardTitle>
        <CardDescription>
          {tieneFactura
            ? 'La factura del proveedor está guardada. Solo el administrador puede verla.'
            : 'Adjunta el PDF de la factura del proveedor (hasta 5 MB). Solo el administrador puede verla.'}
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4">
        {tieneFactura && (
          <div className="flex flex-wrap items-center gap-2">
            <Button asChild variant="outline">
              <a href={`/lotes/${id}/factura`} target="_blank" rel="noopener noreferrer">
                <FileText aria-hidden />
                Ver factura
              </a>
            </Button>
            <BotonConfirmar
              etiqueta="Quitar"
              variante="outline"
              titulo="¿Quitar la factura?"
              descripcion="Se borra el PDF guardado. Los datos de la compra no cambian."
              confirmar="Quitar"
              alConfirmar={async () => avisar(await quitarFacturaPdf(id), 'Factura quitada')}
            />
          </div>
        )}
        <div className="grid gap-2">
          <Label htmlFor={idArchivo}>{tieneFactura ? 'Reemplazar por otro PDF' : 'Archivo PDF'}</Label>
          <div className="flex flex-wrap items-center gap-2">
            <Input
              key={clave}
              id={idArchivo}
              type="file"
              accept={ACEPTA_FACTURA}
              className="max-w-sm"
              aria-invalid={!!error}
              aria-describedby={error ? `${idArchivo}-error` : undefined}
              onChange={(e) => void elegir(e.target.files?.[0] ?? null)}
            />
            <Button type="button" onClick={subir} disabled={!archivo || !!error || pendiente}>
              {pendiente ? 'Subiendo…' : tieneFactura ? 'Reemplazar' : 'Adjuntar'}
            </Button>
          </div>
          {error && (
            <p id={`${idArchivo}-error`} className="text-sm text-destructive">
              {error}
            </p>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
