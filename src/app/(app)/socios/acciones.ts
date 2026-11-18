'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { exigirRol } from '@/lib/auth';
import { exito, fallo, falloValidacion, MENSAJE_SIN_FILAS, mensajeDeError, sinFilasAfectadas, type Resultado } from '@/lib/errores';
import {
  esquemaRetiro,
  esquemaSocio,
  esquemaVigencia,
  type EntradaRetiro,
  type EntradaSocio,
  type EntradaVigencia,
} from '@/lib/esquemas/socio';
import { createClient } from '@/lib/supabase/server';

const idValido = (id: string) => z.uuid().safeParse(id).success;

/** Registra (sin id) o corrige un retiro. La BD fija creado_por y rechaza fechas futuras. */
export async function guardarRetiro(id: string | null, entrada: EntradaRetiro): Promise<Resultado> {
  await exigirRol('admin');
  if (id !== null && !idValido(id)) return fallo('Retiro no válido.');
  const d = esquemaRetiro.safeParse(entrada);
  if (!d.success) return falloValidacion(d.error);
  const fila = { ...d.data, monto_pen: Number(d.data.monto_pen) };

  const supabase = await createClient();
  const { data, error } =
    id === null
      ? await supabase.from('retiros_socios').insert(fila).select('id')
      : await supabase.from('retiros_socios').update(fila).eq('id', id).select('id');
  if (error) return fallo(mensajeDeError(error));
  if (sinFilasAfectadas(data)) return fallo(MENSAJE_SIN_FILAS);
  revalidatePath('/socios');
  return exito(null);
}

export async function borrarRetiro(id: string): Promise<Resultado> {
  await exigirRol('admin');
  if (!idValido(id)) return fallo('Retiro no válido.');
  const supabase = await createClient();
  const { data, error } = await supabase.from('retiros_socios').delete().eq('id', id).select('id');
  if (error) return fallo(mensajeDeError(error));
  if (sinFilasAfectadas(data)) return fallo(MENSAJE_SIN_FILAS);
  revalidatePath('/socios');
  return exito(null);
}

/** Crea la vigencia del mes o reemplaza sus % (RPC transaccional; la BD valida Σ = 100 y el principal). */
export async function guardarVigencia(entrada: EntradaVigencia): Promise<Resultado> {
  await exigirRol('admin');
  const d = esquemaVigencia.safeParse(entrada);
  if (!d.success) return falloValidacion(d.error);
  const supabase = await createClient();
  const { error } = await supabase.rpc('guardar_vigencia_socios', {
    p_vigente_desde: d.data.vigente_desde,
    p_porcentajes: d.data.porcentajes,
  });
  if (error) return fallo(mensajeDeError(error));
  revalidatePath('/socios');
  return exito(null);
}

/** Borra una vigencia (la BD exige que quede al menos una). */
export async function borrarVigencia(id: string): Promise<Resultado> {
  await exigirRol('admin');
  if (!idValido(id)) return fallo('Vigencia no válida.');
  const supabase = await createClient();
  const { data, error } = await supabase.from('socios_vigencias').delete().eq('id', id).select('id');
  if (error) return fallo(mensajeDeError(error));
  if (sinFilasAfectadas(data)) return fallo(MENSAJE_SIN_FILAS);
  revalidatePath('/socios');
  return exito(null);
}

/** Alta (sin id) o edición del nombre y del estado de un socio. El principal no se cambia desde la app. */
export async function guardarSocio(id: string | null, entrada: EntradaSocio): Promise<Resultado> {
  await exigirRol('admin');
  if (id !== null && !idValido(id)) return fallo('Socio no válido.');
  const d = esquemaSocio.safeParse(entrada);
  if (!d.success) return falloValidacion(d.error);
  const supabase = await createClient();
  const { data, error } =
    id === null
      ? await supabase.from('socios').insert(d.data).select('id')
      : await supabase.from('socios').update(d.data).eq('id', id).select('id');
  if (error) return fallo(mensajeDeError(error));
  if (sinFilasAfectadas(data)) return fallo(MENSAJE_SIN_FILAS);
  revalidatePath('/socios');
  return exito(null);
}
