/** Socios, porcentajes y retiros (D45). La BD vuelve a validar todo (CHECK, triggers y RLS). */
import { z } from 'zod';
import { Decimal } from '@/lib/decimal';
import { decimal, fechaOpcional, textoOpcional, textoRequerido } from './comunes';

export const METODOS_RETIRO = ['efectivo', 'transferencia', 'tarjeta'] as const;

export const esquemaRetiro = z.object({
  socio_id: z.uuid('Elige el socio.'),
  fecha: fechaOpcional('Fecha').refine((v) => v !== null, 'Fecha: es obligatoria.'),
  monto_pen: decimal('Monto', { escala: 2, positivo: true }).refine(
    (v) => (v.split('.')[0] ?? '').replace(/^0+(?=\d)/, '').length <= 12,
    'Monto: es demasiado grande.',
  ),
  metodo: z.enum(METODOS_RETIRO, 'Elige el método.'),
  nota: textoOpcional('Nota', 500),
});

export type EntradaRetiro = z.input<typeof esquemaRetiro>;
export type Retiro = z.output<typeof esquemaRetiro>;

export function retiroVacio(hoy: string): EntradaRetiro {
  return { socio_id: '', fecha: hoy, monto_pen: '', metodo: 'transferencia', nota: '' };
}

/** Porcentaje con hasta 2 decimales; '' o 0 = el socio no participa en esa vigencia. */
const porcentaje = z
  .string()
  .trim()
  .transform((v) => v.replace(',', '.'))
  .refine((v) => v === '' || /^\d{1,3}(\.\d{1,2})?$/.test(v), 'Porcentaje: número de 0 a 100 con hasta 2 decimales.')
  .refine((v) => v === '' || new Decimal(v).lte(100), 'Porcentaje: como máximo 100.');

/** Vigencia: mes (aaaa-mm) desde el que rigen los % y el % de cada socio. Σ = 100. */
export const esquemaVigencia = z
  .object({
    mes: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Mes: elige un mes.'),
    porcentajes: z.array(z.object({ socio_id: z.uuid(), porcentaje })).min(1),
  })
  .superRefine((v, ctx) => {
    const suma = v.porcentajes.reduce((s, p) => (p.porcentaje === '' ? s : s.plus(p.porcentaje)), new Decimal(0));
    if (!suma.eq(100)) {
      ctx.addIssue({ code: 'custom', path: ['porcentajes'], message: `Los porcentajes suman ${suma.toFixed(2)} %; deben sumar 100 %.` });
    }
  })
  .transform((v) => ({
    vigente_desde: `${v.mes}-01`,
    porcentajes: v.porcentajes
      .filter((p) => p.porcentaje !== '' && !new Decimal(p.porcentaje).isZero())
      .map((p) => ({ socio_id: p.socio_id, porcentaje: Number(p.porcentaje) })),
  }));

export type EntradaVigencia = z.input<typeof esquemaVigencia>;

export const esquemaSocio = z.object({
  nombre: textoRequerido('Nombre', 100),
  activo: z.boolean(),
});

export type EntradaSocio = z.input<typeof esquemaSocio>;
