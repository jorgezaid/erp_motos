import { CalendarClock, ShieldAlert, UserRoundPen } from 'lucide-react';
import { formatFecha } from '@/lib/format';
import { cn } from '@/lib/utils';

const BASE =
  'inline-flex w-fit items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium whitespace-nowrap';
const AMBAR = 'border-amber-300 bg-amber-100 text-amber-900 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-100';
const AZUL = 'border-sky-300 bg-sky-100 text-sky-900 dark:border-sky-800 dark:bg-sky-950 dark:text-sky-100';

/** D47: moto vendida sin pasar por la inspección (venta pasada del admin). Ícono + texto. */
export function EtiquetaSinInspeccion({ className }: { className?: string }) {
  return (
    <span className={cn(BASE, AMBAR, className)} title="Vendida en caja o en ensamble, sin la inspección técnica (RN-10)">
      <ShieldAlert className="size-3.5" aria-hidden />
      Sin inspección
    </span>
  );
}

/** D47: cliente sin DNI, RUC ni CE (solo el admin la confirma y la completa). */
export function EtiquetaDatosPendientes({ className }: { className?: string }) {
  return (
    <span className={cn(BASE, AMBAR, className)} title="Falta el DNI, RUC o CE del cliente">
      <UserRoundPen className="size-3.5" aria-hidden />
      Datos pendientes
    </span>
  );
}

/** D47: venta registrada después, con su fecha real. */
export function EtiquetaVentaPasada({ fecha, className }: { fecha: string; className?: string }) {
  return (
    <span className={cn(BASE, AZUL, className)} title="Venta registrada después, con su fecha real">
      <CalendarClock className="size-3.5" aria-hidden />
      Venta pasada · {formatFecha(fecha)}
    </span>
  );
}
