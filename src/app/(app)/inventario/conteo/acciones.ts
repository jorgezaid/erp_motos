'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { exigirRol } from '@/lib/auth';
import { MAX_LECTURAS_CONTEO } from '@/lib/conteo';
import { exito, fallo, falloValidacion, MENSAJE_SIN_FILAS, mensajeDeError, sinFilasAfectadas, type Resultado } from '@/lib/errores';
import { ROLES_TALLER } from '@/lib/roles';
import { createClient } from '@/lib/supabase/server';

const esquemaConteo = z.object({
  ubicacionId: z.uuid('Elige una ubicación.'),
  lecturas: z
    .array(z.string().max(60, 'Hay una lectura demasiado larga: no parece un VIN.'))
    .max(MAX_LECTURAS_CONTEO, `Un conteo admite como máximo ${MAX_LECTURAS_CONTEO} lecturas. Divide el conteo.`),
  notas: z.string().trim().max(500, 'Las notas admiten como máximo 500 caracteres.'),
});

export type EntradaConteo = z.input<typeof esquemaConteo>;

/** D46: guarda el conteo con la RPC `registrar_conteo_fisico` (no cambia el inventario). */
export async function registrarConteo(entrada: EntradaConteo): Promise<Resultado<{ id: string }>> {
  await exigirRol(...ROLES_TALLER);
  const d = esquemaConteo.safeParse(entrada);
  if (!d.success) return falloValidacion(d.error);

  const supabase = await createClient();
  const { data, error } = await supabase.rpc('registrar_conteo_fisico', {
    p_location_id: d.data.ubicacionId,
    p_vins: d.data.lecturas,
    p_notas: d.data.notas || undefined,
  });
  if (error) return fallo(mensajeDeError(error));

  revalidatePath('/inventario/conteos');
  return exito({ id: data });
}

/** D46: solo el admin borra un conteo hecho por error (RLS; se comprueban las filas). */
export async function borrarConteo(id: string): Promise<Resultado> {
  await exigirRol('admin');
  if (!z.uuid().safeParse(id).success) return fallo('Conteo no válido.');
  const supabase = await createClient();
  const { data, error } = await supabase.from('conteos_fisicos').delete().eq('id', id).select('id');
  if (error) return fallo(mensajeDeError(error));
  if (sinFilasAfectadas(data)) return fallo(MENSAJE_SIN_FILAS);
  revalidatePath('/inventario/conteos');
  return exito(null);
}
