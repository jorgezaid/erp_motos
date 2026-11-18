'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useId, useState, useTransition } from 'react';
import { useFieldArray, useForm, useWatch } from 'react-hook-form';
import { BotonConfirmar } from '@/components/confirmar';
import { CampoSelect } from '@/components/formulario/campo-select';
import { Campo, CampoArea, CampoTexto } from '@/components/formulario/campo';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Decimal } from '@/lib/decimal';
import { METODO_PAGO_GASTO, opciones } from '@/lib/etiquetas';
import {
  esquemaRetiro,
  esquemaSocio,
  esquemaVigencia,
  retiroVacio,
  type EntradaRetiro,
  type EntradaSocio,
  type EntradaVigencia,
} from '@/lib/esquemas/socio';
import { avisar } from '@/lib/toast';
import { borrarRetiro, borrarVigencia, guardarRetiro, guardarSocio, guardarVigencia } from './acciones';

export type SocioOpcion = { id: string; nombre: string; es_principal: boolean; activo: boolean };

/** Registrar o corregir un retiro de un socio. */
export function DialogoRetiro({
  socios,
  hoy,
  id = null,
  inicial,
  disparador,
}: {
  socios: readonly SocioOpcion[];
  hoy: string;
  id?: string | null;
  inicial?: EntradaRetiro;
  disparador: React.ReactNode;
}) {
  const valores = inicial ?? retiroVacio(hoy);
  const [abierto, setAbierto] = useState(false);
  const [pendiente, startTransition] = useTransition();
  const {
    register,
    control,
    handleSubmit,
    getValues,
    reset,
    formState: { errors },
  } = useForm({ resolver: zodResolver(esquemaRetiro), defaultValues: valores });
  const activos = socios.filter((s) => s.activo || s.id === inicial?.socio_id).map((s) => ({ valor: s.id, etiqueta: s.nombre }));

  // La Server Action vuelve a validar la entrada cruda (como en gastos)
  const enviar = handleSubmit(() => {
    startTransition(async () => {
      const r = await guardarRetiro(id, getValues());
      if (avisar(r, id ? 'Retiro actualizado' : 'Retiro registrado')) setAbierto(false);
    });
  });

  return (
    <Dialog
      open={abierto}
      onOpenChange={(a) => {
        setAbierto(a);
        if (a) reset(valores);
      }}
    >
      <DialogTrigger asChild>{disparador}</DialogTrigger>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{id ? 'Editar retiro' : 'Registrar retiro'}</DialogTitle>
          <DialogDescription>Lo que un socio se lleva de las utilidades. Se descuenta de su saldo por cobrar.</DialogDescription>
        </DialogHeader>
        <form onSubmit={enviar} className="grid gap-4 sm:grid-cols-2" noValidate>
          <CampoSelect control={control} nombre="socio_id" etiqueta="Socio" opciones={activos} error={errors.socio_id?.message} />
          <CampoTexto etiqueta="Fecha" type="date" registro={register('fecha')} error={errors.fecha?.message} />
          <CampoTexto etiqueta="Monto (S/)" inputMode="decimal" placeholder="0.00" registro={register('monto_pen')} error={errors.monto_pen?.message} />
          <CampoSelect control={control} nombre="metodo" etiqueta="Método" opciones={opciones(METODO_PAGO_GASTO)} error={errors.metodo?.message} />
          <CampoArea etiqueta="Nota (opcional)" registro={register('nota')} error={errors.nota?.message} className="sm:col-span-2" />
          <DialogFooter className="sm:col-span-2">
            <Button type="submit" disabled={pendiente}>
              {pendiente ? 'Guardando…' : 'Guardar'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function BorrarRetiro({ id, descripcion }: { id: string; descripcion: string }) {
  return (
    <BotonConfirmar
      etiqueta="Borrar"
      tamano="sm"
      variante="outline"
      titulo="¿Borrar este retiro?"
      descripcion={<>Se borrará el retiro {descripcion}. El saldo por cobrar del socio aumentará en ese monto.</>}
      confirmar="Borrar"
      alConfirmar={async () => avisar(await borrarRetiro(id), 'Retiro borrado')}
    />
  );
}

/**
 * Porcentajes desde un mes. Si ya hay una vigencia en ese mes, se reemplazan sus %. Muestra la
 * suma en vivo; la BD vuelve a exigir Σ = 100 % y que el principal participe.
 */
export function DialogoVigencia({
  socios,
  inicial,
  disparador,
}: {
  socios: readonly SocioOpcion[];
  inicial: EntradaVigencia;
  disparador: React.ReactNode;
}) {
  const [abierto, setAbierto] = useState(false);
  const [pendiente, startTransition] = useTransition();
  const idMes = useId();
  const {
    register,
    control,
    handleSubmit,
    getValues,
    reset,
    formState: { errors },
  } = useForm({ resolver: zodResolver(esquemaVigencia), defaultValues: inicial });
  const { fields } = useFieldArray({ control, name: 'porcentajes' });
  const porcentajes = useWatch({ control, name: 'porcentajes' });
  let suma = new Decimal(0);
  for (const p of porcentajes ?? []) {
    const v = (p?.porcentaje ?? '').replace(',', '.');
    if (/^\d+(\.\d+)?$/.test(v)) suma = suma.plus(v);
  }
  const nombre = (socioId: string) => socios.find((s) => s.id === socioId);

  const enviar = handleSubmit(() => {
    startTransition(async () => {
      const r = await guardarVigencia(getValues());
      if (avisar(r, 'Porcentajes guardados')) setAbierto(false);
    });
  });

  return (
    <Dialog
      open={abierto}
      onOpenChange={(a) => {
        setAbierto(a);
        if (a) reset(inicial);
      }}
    >
      <DialogTrigger asChild>{disparador}</DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Porcentajes de los socios</DialogTitle>
          <DialogDescription>
            Rigen desde el mes elegido. Los meses anteriores conservan los porcentajes que tenían. Deben sumar 100 %.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={enviar} className="grid gap-4" noValidate>
          <Campo id={idMes} etiqueta="Desde el mes" error={errors.mes?.message}>
            <Input id={idMes} type="month" aria-invalid={!!errors.mes} {...register('mes')} />
          </Campo>
          <div className="grid gap-3">
            {fields.map((f, i) => {
              const s = nombre(f.socio_id);
              return (
                <CampoTexto
                  key={f.id}
                  etiqueta={`${s?.nombre ?? 'Socio'}${s?.es_principal ? ' (principal)' : ''} · %`}
                  inputMode="decimal"
                  placeholder="0"
                  registro={register(`porcentajes.${i}.porcentaje`)}
                  error={errors.porcentajes?.[i]?.porcentaje?.message}
                />
              );
            })}
          </div>
          <p className={suma.eq(100) ? 'text-sm text-muted-foreground' : 'text-sm text-destructive'} aria-live="polite">
            Suma: {suma.toFixed(2)} %{suma.eq(100) ? '' : ' · debe ser 100 %'}
          </p>
          {errors.porcentajes?.message && <p className="text-sm text-destructive">{errors.porcentajes.message}</p>}
          <p className="text-xs text-muted-foreground">Los céntimos del redondeo van al socio principal.</p>
          <DialogFooter>
            <Button type="submit" disabled={pendiente}>
              {pendiente ? 'Guardando…' : 'Guardar'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function BorrarVigencia({ id, desde }: { id: string; desde: string }) {
  return (
    <BotonConfirmar
      etiqueta="Borrar"
      tamano="sm"
      variante="outline"
      titulo="¿Borrar estos porcentajes?"
      descripcion={<>Los meses desde {desde} usarán los porcentajes de la vigencia anterior. Debe quedar al menos una.</>}
      confirmar="Borrar"
      alConfirmar={async () => avisar(await borrarVigencia(id), 'Porcentajes borrados')}
    />
  );
}

/** Alta o edición de un socio (nombre y activo). */
export function DialogoSocio({ id = null, inicial, disparador }: { id?: string | null; inicial?: EntradaSocio; disparador: React.ReactNode }) {
  const valores = inicial ?? { nombre: '', activo: true };
  const [abierto, setAbierto] = useState(false);
  const [pendiente, startTransition] = useTransition();
  const idActivo = useId();
  const {
    register,
    control,
    handleSubmit,
    getValues,
    reset,
    setValue,
    formState: { errors },
  } = useForm({ resolver: zodResolver(esquemaSocio), defaultValues: valores });
  const activo = useWatch({ control, name: 'activo' });

  const enviar = handleSubmit(() => {
    startTransition(async () => {
      const r = await guardarSocio(id, getValues());
      if (avisar(r, id ? 'Socio actualizado' : 'Socio agregado')) setAbierto(false);
    });
  });

  return (
    <Dialog
      open={abierto}
      onOpenChange={(a) => {
        setAbierto(a);
        if (a) reset(valores);
      }}
    >
      <DialogTrigger asChild>{disparador}</DialogTrigger>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>{id ? 'Editar socio' : 'Nuevo socio'}</DialogTitle>
          <DialogDescription>Para que reciba utilidades, dale un porcentaje en una vigencia.</DialogDescription>
        </DialogHeader>
        <form onSubmit={enviar} className="grid gap-4" noValidate>
          <CampoTexto etiqueta="Nombre" registro={register('nombre')} error={errors.nombre?.message} />
          {id && (
            <div className="flex items-center gap-2">
              <Checkbox id={idActivo} checked={activo} onCheckedChange={(v) => setValue('activo', v === true)} />
              <Label htmlFor={idActivo} className="font-normal">
                Activo (se le pueden registrar retiros)
              </Label>
            </div>
          )}
          <DialogFooter>
            <Button type="submit" disabled={pendiente}>
              {pendiente ? 'Guardando…' : 'Guardar'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
