'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { CampoTexto } from '@/components/formulario/campo';
import { CampoSelect } from '@/components/formulario/campo-select';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { FileText } from 'lucide-react';
import { toast } from 'sonner';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { aFilaRegistro, VistaPreviaVins } from '@/components/vista-previa-vins';
import { agruparPorModelo, type FilaVin } from '@/lib/facturas/colores';
import type { OpcionProveedor } from '@/lib/consultas/proveedores';
import {
  codigoCompraLocal,
  esquemaItemsNuevaCompra,
  esquemaNuevaCompraLocal,
  PROVEEDOR_NUEVO,
  type EntradaItemCompraLocal,
  type EntradaNuevaCompraLocal,
} from '@/lib/esquemas/compra-local';
import { ACEPTA_FACTURA, BYTES_FIRMA_PDF, validarFacturaPdf } from '@/lib/facturas/archivo';
import type { FacturaCompraLeida, LineaCompraLeida } from '@/lib/facturas/compra';
import { hoyLima } from '@/lib/format';
import { avisar } from '@/lib/toast';
import { subirFacturaPdf } from './[id]/acciones';
import { crearCompraLocal, leerFacturaCompra } from './acciones';
import { registrarUnidades } from '../inventario/registro/acciones';
import { ItemsFactura } from './items-factura';

const SIN_UBICACION = '__ninguna__';

function aItems(lineas: readonly LineaCompraLeida[]): EntradaItemCompraLocal[] {
  return lineas.map((l) => ({ model_id: l.model_id, cantidad_packing_list: l.cantidad, precio_compra_unitario_pen: l.precio }));
}

/** Primer error de los ítems, con su número («Ítem 2: Elige un modelo.»). */
function errorDeItems(lineas: readonly LineaCompraLeida[]): string | null {
  const r = esquemaItemsNuevaCompra.safeParse(aItems(lineas));
  const issue = r.error?.issues[0];
  if (!issue) return null;
  return typeof issue.path[0] === 'number' ? `Ítem ${issue.path[0] + 1}: ${issue.message}` : issue.message;
}

/**
 * Nueva compra local (D41): proveedor (o uno nuevo con su RUC), factura, código sugerido
 * `CL-<factura>` (editable), fecha de compra y si el precio de la factura incluye IGV.
 * Opcional (D44): «Adjuntar factura PDF» llena todo eso y los ítems en una vista previa editable;
 * nada se guarda hasta «Crear compra», que también guarda el PDF en la compra.
 */
export function DialogoCompraLocal({
  proveedores,
  modelos,
  ubicaciones,
}: {
  proveedores: OpcionProveedor[];
  modelos: { id: string; codigo_modelo: string }[];
  ubicaciones: { id: string; nombre: string }[];
}) {
  const router = useRouter();
  const [abierto, setAbierto] = useState(false);
  const [pendiente, startTransition] = useTransition();
  const [leyendo, startLectura] = useTransition();
  const [archivo, setArchivo] = useState<File | null>(null);
  const [claveArchivo, setClaveArchivo] = useState(0);
  const [errorArchivo, setErrorArchivo] = useState<string | null>(null);
  const [leida, setLeida] = useState<FacturaCompraLeida | null>(null);
  const [lineas, setLineas] = useState<LineaCompraLeida[]>([]);
  // Paso 2 (D44): la compra ya existe y se registran los VIN de la factura
  const [creada, setCreada] = useState<{ id: string; lineas: LineaCompraLeida[] } | null>(null);
  const [ubicacion, setUbicacion] = useState(SIN_UBICACION);
  const [registrando, setRegistrando] = useState(false);
  const inicial: EntradaNuevaCompraLocal = {
    proveedor_id: proveedores.length ? '' : PROVEEDOR_NUEVO,
    proveedor_nombre: '',
    proveedor_ruc: '',
    nro_factura: '',
    codigo_embarque: '',
    fecha_compra: hoyLima(),
    precio_incluye_igv: true,
  };
  const {
    register,
    control,
    handleSubmit,
    getValues,
    getFieldState,
    setValue,
    reset,
    formState: { errors },
  } = useForm({ resolver: zodResolver(esquemaNuevaCompraLocal), defaultValues: inicial });
  const proveedor = useWatch({ control, name: 'proveedor_id' });
  const compra = leida?.compra ?? null;
  const errorItems = lineas.length > 0 ? errorDeItems(lineas) : null;

  function limpiarFactura() {
    setArchivo(null);
    setErrorArchivo(null);
    setLeida(null);
    setLineas([]);
    setClaveArchivo((c) => c + 1);
  }

  async function elegirArchivo(f: File | null) {
    setLeida(null);
    setLineas([]);
    setArchivo(f);
    setErrorArchivo(f ? validarFacturaPdf(f, new Uint8Array(await f.slice(0, BYTES_FIRMA_PDF).arrayBuffer())) : null);
  }

  function leerFactura() {
    if (!archivo || errorArchivo) return;
    const form = new FormData();
    form.set('factura', archivo);
    startLectura(async () => {
      const r = await leerFacturaCompra(form);
      // Si no se puede leer, el mensaje lo dice y se sigue con la carga manual
      if (!r.ok) return setErrorArchivo(r.error);
      setLeida(r.datos);
      const c = r.datos.compra;
      if (!c) return;
      reset({
        ...inicial,
        proveedor_id: c.proveedor_id ?? PROVEEDOR_NUEVO,
        proveedor_nombre: c.proveedor_id ? '' : c.proveedor_nombre,
        proveedor_ruc: c.proveedor_id ? '' : c.proveedor_ruc,
        nro_factura: c.nro_factura,
        codigo_embarque: codigoCompraLocal(c.nro_factura),
        fecha_compra: c.fecha_compra || inicial.fecha_compra,
        precio_incluye_igv: c.precio_incluye_igv,
      });
      setLineas(c.lineas);
    });
  }

  const enviar = handleSubmit(() => {
    if (errorItems) return;
    const valores = getValues();
    startTransition(async () => {
      const r = await crearCompraLocal(valores, aItems(lineas));
      if (!avisar(r, 'Compra local creada')) return;
      if (archivo && !errorArchivo) {
        const form = new FormData();
        form.set('factura', archivo);
        const subida = await subirFacturaPdf(r.datos.id, form);
        if (!subida.ok) toast.warning('La compra se creó, pero no se pudo guardar el PDF: adjúntalo en la pestaña Datos.');
      }
      if (leida && leida.vins.unidades.length > 0 && lineas.length > 0) {
        setCreada({ id: r.datos.id, lineas });
        return;
      }
      setAbierto(false);
      router.push(`/lotes/${r.datos.id}/packing`);
    });
  });

  function terminar(id: string, pestana: 'packing' | 'unidades') {
    setAbierto(false);
    setCreada(null);
    router.push(`/lotes/${id}/${pestana}`);
  }

  /** Registra cada modelo en su llamada (todo o nada por modelo; RN-03 y RN-04 en la BD). */
  async function registrarVins(filas: FilaVin[]): Promise<boolean> {
    if (!creada) return false;
    const { grupos, sinModelo } = agruparPorModelo(filas, creada.lineas);
    if (sinModelo.length > 0) {
      toast.error(`${sinModelo.length} moto(s) son de un ítem que quitaste: sácalas de la lista o regístralas después.`);
      return false;
    }
    setRegistrando(true);
    let registradas = 0;
    try {
      for (const g of grupos) {
        const r = await registrarUnidades({
          batchId: creada.id,
          modelId: g.model_id,
          locationId: ubicacion === SIN_UBICACION ? null : ubicacion,
          filas: g.filas.map(aFilaRegistro),
        });
        if (!r.ok) {
          if (registradas === 0) {
            toast.error(r.error);
            return false;
          }
          toast.error(`Se registraron ${registradas} unidad(es); las demás no: ${r.error} Regístralas en Inventario → Registrar unidades.`);
          terminar(creada.id, 'unidades');
          return true;
        }
        registradas += r.datos.registradas;
      }
    } finally {
      setRegistrando(false);
    }
    toast.success(`${registradas} unidad(es) registradas`);
    terminar(creada.id, 'unidades');
    return true;
  }

  return (
    <Dialog
      open={abierto}
      onOpenChange={(a) => {
        // Cerrar en el paso 2: la compra ya existe, se abre
        if (!a && creada) return terminar(creada.id, 'packing');
        setAbierto(a);
        if (a) {
          reset(inicial);
          limpiarFactura();
          setCreada(null);
          setUbicacion(SIN_UBICACION);
        }
      }}
    >
      <DialogTrigger asChild>
        <Button variant="outline">Nueva compra local</Button>
      </DialogTrigger>
      <DialogContent className={lineas.length > 0 ? 'max-h-[90vh] overflow-y-auto sm:max-w-3xl' : 'max-h-[90vh] overflow-y-auto'}>
        <DialogHeader>
          <DialogTitle>{creada ? 'Registrar unidades de la factura' : 'Nueva compra local'}</DialogTitle>
          <DialogDescription>
            {creada
              ? 'La compra se creó. Revisa los VIN, los motores y el color de cada moto, y regístralas.'
              : 'Motos compradas a un proveedor en el Perú, en soles. Adjunta la factura PDF para llenar los datos, o complétalos a mano; los gastos se completan después.'}
          </DialogDescription>
        </DialogHeader>
        {creada && leida ? (
          <div className="grid gap-4">
            <div className="grid max-w-xs gap-1.5">
              <Label htmlFor="ubicacion-compra">Ubicación inicial (opcional)</Label>
              <Select value={ubicacion} onValueChange={setUbicacion}>
                <SelectTrigger id="ubicacion-compra" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={SIN_UBICACION}>Sin ubicación</SelectItem>
                  {ubicaciones.map((u) => (
                    <SelectItem key={u.id} value={u.id}>
                      {u.nombre}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <VistaPreviaVins
              datos={leida.vins}
              pendiente={registrando}
              etiquetaConfirmar={(n) => (registrando ? 'Registrando…' : `Registrar ${n} unidad(es)`)}
              onConfirmar={registrarVins}
            />
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => terminar(creada.id, 'packing')} disabled={registrando}>
                Omitir y abrir la compra
              </Button>
            </DialogFooter>
          </div>
        ) : (
          <>
            <div className="grid gap-2 rounded-md border p-3">
              <Label htmlFor="factura-pdf">Adjuntar factura PDF (opcional)</Label>
              <div className="flex flex-wrap items-center gap-2">
                <Input
                  key={claveArchivo}
                  id="factura-pdf"
                  type="file"
                  accept={ACEPTA_FACTURA}
                  className="max-w-xs"
                  aria-invalid={!!errorArchivo}
                  onChange={(e) => void elegirArchivo(e.target.files?.[0] ?? null)}
                />
                <Button type="button" variant="outline" onClick={leerFactura} disabled={!archivo || !!errorArchivo || leyendo}>
                  <FileText aria-hidden />
                  {leyendo ? 'Leyendo…' : 'Leer factura'}
                </Button>
                {archivo && (
                  <Button type="button" variant="ghost" onClick={limpiarFactura}>
                    Quitar
                  </Button>
                )}
              </div>
              <p className="text-xs text-muted-foreground">
                Factura electrónica de SUNAT, hasta 5 MB. Revisa los datos antes de crear la compra; el PDF se guarda con la
                compra y solo lo ve el administrador.
              </p>
              {errorArchivo && (
                <Alert variant="destructive">
                  <AlertDescription>{errorArchivo}</AlertDescription>
                </Alert>
              )}
              {leida?.aviso_moneda && (
                <Alert>
                  <AlertDescription>
                    {leida.aviso_moneda}
                    {leida.vins.unidades.length > 0 &&
                      ` Los ${leida.vins.unidades.length} VIN y motores sí se leyeron: después de agregar los ítems, cárgalos en Inventario → Registrar unidades → Desde factura PDF.`}
                  </AlertDescription>
                </Alert>
              )}
            </div>
            <form onSubmit={enviar} className="grid gap-4" noValidate>
              <CampoSelect
                control={control}
                nombre="proveedor_id"
                etiqueta="Proveedor"
                opciones={[...proveedores, { valor: PROVEEDOR_NUEVO, etiqueta: '+ Proveedor nuevo' }]}
                error={errors.proveedor_id?.message}
                placeholder="Elige el proveedor"
              />
              {compra?.aviso_proveedor && <p className="-mt-2 text-sm text-muted-foreground">{compra.aviso_proveedor}</p>}
              {proveedor === PROVEEDOR_NUEVO && (
                <div className="grid gap-4 sm:grid-cols-2">
                  <CampoTexto
                    etiqueta="Nombre del proveedor"
                    registro={register('proveedor_nombre')}
                    error={errors.proveedor_nombre?.message}
                  />
                  <CampoTexto
                    etiqueta="RUC"
                    inputMode="numeric"
                    registro={register('proveedor_ruc')}
                    error={errors.proveedor_ruc?.message}
                    ayuda="Opcional: 11 dígitos."
                  />
                </div>
              )}
              <div className="grid gap-4 sm:grid-cols-2">
                <CampoTexto
                  etiqueta="N.º de factura"
                  registro={register('nro_factura', {
                    // Sugiere el código mientras el usuario no lo haya cambiado a mano
                    onChange: (e: React.ChangeEvent<HTMLInputElement>) => {
                      if (!getFieldState('codigo_embarque').isDirty) {
                        setValue('codigo_embarque', codigoCompraLocal(e.target.value));
                      }
                    },
                  })}
                  error={errors.nro_factura?.message}
                  placeholder="F001-000123"
                />
                <CampoTexto
                  etiqueta="Código"
                  registro={register('codigo_embarque')}
                  error={errors.codigo_embarque?.message}
                  ayuda="Se sugiere CL-<factura>; puedes cambiarlo."
                />
                <CampoTexto
                  etiqueta="Fecha de compra"
                  type="date"
                  registro={register('fecha_compra')}
                  error={errors.fecha_compra?.message}
                />
              </div>
              <div className="flex items-start gap-3 rounded-md border p-3">
                <Controller
                  control={control}
                  name="precio_incluye_igv"
                  render={({ field }) => (
                    <Switch id="nueva-incluye-igv" checked={field.value} onCheckedChange={field.onChange} />
                  )}
                />
                <div className="grid gap-1">
                  <Label htmlFor="nueva-incluye-igv">Los precios de la factura incluyen IGV</Label>
                  <p className="text-xs text-muted-foreground">Se puede cambiar después en la pestaña Costos.</p>
                </div>
              </div>
              {compra && lineas.length > 0 && (
                <div className="grid gap-2">
                  <Label>Ítems de la factura</Label>
                  <ItemsFactura
                    lineas={lineas}
                    igv={compra.igv}
                    total={compra.total}
                    modelos={modelos}
                    error={errorItems}
                    onChange={setLineas}
                  />
                </div>
              )}
              <DialogFooter>
                <Button type="submit" disabled={pendiente}>
                  {pendiente ? 'Creando…' : 'Crear compra'}
                </Button>
              </DialogFooter>
            </form>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
