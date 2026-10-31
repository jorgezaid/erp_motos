'use client';

import { FileText } from 'lucide-react';
import { useState, useTransition } from 'react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { aFilaRegistro, VistaPreviaVins } from '@/components/vista-previa-vins';
import { ACEPTA_FACTURA, BYTES_FIRMA_PDF, validarFacturaPdf } from '@/lib/facturas/archivo';
import type { VinsFactura } from '@/lib/facturas/sunat';
import type { FilaRegistro } from '@/lib/registro';
import { leerVinsFactura } from './acciones';

/**
 * Pestaña «Desde factura PDF» del registro (D44): el servidor devuelve solo VIN, motor y pistas
 * de color. Lo confirmado pasa a la lista de abajo, que se registra con «Registrar».
 */
export function CargarVinsPdf({ onAgregar }: { onAgregar: (filas: FilaRegistro[]) => void }) {
  const [archivo, setArchivo] = useState<File | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [datos, setDatos] = useState<VinsFactura | null>(null);
  const [lectura, setLectura] = useState(0);
  const [leyendo, startTransition] = useTransition();

  async function elegir(f: File | null) {
    setDatos(null);
    setArchivo(f);
    setError(f ? validarFacturaPdf(f, new Uint8Array(await f.slice(0, BYTES_FIRMA_PDF).arrayBuffer())) : null);
  }

  function leer() {
    if (!archivo || error) return;
    const form = new FormData();
    form.set('factura', archivo);
    startTransition(async () => {
      const r = await leerVinsFactura(form);
      if (!r.ok) return setError(r.error);
      setDatos(r.datos);
      setLectura((n) => n + 1);
    });
  }

  return (
    <div className="grid gap-3">
      <div className="grid gap-2">
        <Label htmlFor="vins-pdf">Factura PDF del proveedor</Label>
        <div className="flex flex-wrap items-center gap-2">
          <Input
            id="vins-pdf"
            type="file"
            accept={ACEPTA_FACTURA}
            className="max-w-xs"
            aria-invalid={!!error}
            onChange={(e) => void elegir(e.target.files?.[0] ?? null)}
          />
          <Button type="button" variant="outline" onClick={leer} disabled={!archivo || !!error || leyendo}>
            <FileText aria-hidden />
            {leyendo ? 'Leyendo…' : 'Cargar VIN desde PDF'}
          </Button>
        </div>
        <p className="text-xs text-muted-foreground">
          Se leen solo los VIN, los motores y los colores; el PDF no se guarda. Hasta 5 MB.
        </p>
      </div>
      {error && (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
      {datos && (
        <VistaPreviaVins
          key={lectura}
          datos={datos}
          etiquetaConfirmar={(n) => `Agregar ${n} a la lista`}
          onConfirmar={(filas) => {
            onAgregar(filas.map(aFilaRegistro));
            return true;
          }}
        />
      )}
    </div>
  );
}
