import 'server-only';
import type { ResultadoConteo } from '@/lib/conteo';
import { createClient } from '@/lib/supabase/server';
import type { Database } from '@/types/database';

export type ItemConteo = {
  vin: string;
  resultado: ResultadoConteo;
  veces: number;
  estado_sistema: Database['public']['Enums']['vehicle_status'] | null;
  ubicacion_sistema: string | null;
  codigo_modelo: string | null;
};

export type Conteo = {
  id: string;
  contado_at: string;
  ubicacion: string;
  contado_por: string;
  notas: string | null;
  esperadas: number;
  encontradas: number;
  faltantes: number;
  sobrantes: number;
  escaneos: number;
};

const COLUMNAS =
  'id, contado_at, notas, esperadas, encontradas, faltantes, sobrantes, escaneos, ubicacion:locations(nombre), contador:profiles(nombre)';

type FilaConteo = {
  id: string;
  contado_at: string;
  notas: string | null;
  esperadas: number;
  encontradas: number;
  faltantes: number;
  sobrantes: number;
  escaneos: number;
  ubicacion: { nombre: string } | null;
  contador: { nombre: string } | null;
};

const aConteo = (c: FilaConteo): Conteo => ({
  id: c.id,
  contado_at: c.contado_at,
  ubicacion: c.ubicacion?.nombre ?? '—',
  contado_por: c.contador?.nombre || '—',
  notas: c.notas,
  esperadas: c.esperadas,
  encontradas: c.encontradas,
  faltantes: c.faltantes,
  sobrantes: c.sobrantes,
  escaneos: c.escaneos,
});

/** Últimos conteos (D46), del más reciente al más antiguo; opcionalmente de una ubicación. */
export async function listarConteos(ubicacionId: string | null): Promise<Conteo[]> {
  const supabase = await createClient();
  let q = supabase.from('conteos_fisicos').select(COLUMNAS).order('contado_at', { ascending: false }).limit(200);
  if (ubicacionId) q = q.eq('location_id', ubicacionId);
  const { data, error } = await q;
  if (error) throw new Error(error.message);
  return data.map(aConteo);
}

/** Un conteo con sus ítems; null si no existe o el RLS no lo deja ver. */
export async function leerConteo(id: string): Promise<{ conteo: Conteo; items: ItemConteo[] } | null> {
  const supabase = await createClient();
  const [{ data: c, error }, { data: items, error: errorItems }] = await Promise.all([
    supabase.from('conteos_fisicos').select(COLUMNAS).eq('id', id),
    supabase
      .from('conteos_fisicos_items')
      .select('vin, resultado, veces, estado_sistema, ubicacion_sistema, codigo_modelo')
      .eq('conteo_id', id)
      .order('vin'),
  ]);
  if (error) throw new Error(error.message);
  if (errorItems) throw new Error(errorItems.message);
  const fila = c[0];
  return fila ? { conteo: aConteo(fila), items } : null;
}
