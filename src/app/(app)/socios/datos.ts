import 'server-only';
import { METODO_PAGO } from '@/lib/etiquetas';
import { hoyLima } from '@/lib/format';
import { resumenSocios, sociosVisibles } from '@/lib/socios';
import { createClient } from '@/lib/supabase/server';
import { MAX_FILAS_CSV } from '@/lib/tabla';

/** Todo lo de /socios y su Excel (solo admin: el RLS devuelve 0 filas a otro rol). */
export async function consultarSocios() {
  const supabase = await createClient();
  const [socios, reparto, retiros, vigencias] = await Promise.all([
    supabase.from('socios').select('id, nombre, es_principal, activo').order('nombre'),
    supabase
      .from('v_reparto_mensual')
      .select('mes, vigente_desde, socio_id, porcentaje, es_principal, utilidad_neta_pen')
      .order('mes')
      .limit(MAX_FILAS_CSV),
    supabase
      .from('retiros_socios')
      .select('id, socio_id, fecha, monto_pen, metodo, nota')
      .order('fecha', { ascending: false })
      .order('created_at', { ascending: false })
      .limit(MAX_FILAS_CSV),
    supabase
      .from('socios_vigencias')
      .select('id, vigente_desde, socios_porcentajes (socio_id, porcentaje)')
      .order('vigente_desde', { ascending: false }),
  ]);
  for (const r of [socios, reparto, retiros, vigencias]) if (r.error) throw new Error(r.error.message);

  const filasSocios = socios.data ?? [];
  const filasReparto = (reparto.data ?? []).filter(
    (f): f is typeof f & { mes: string; vigente_desde: string; socio_id: string; porcentaje: number; es_principal: boolean; utilidad_neta_pen: number } =>
      f.mes !== null && f.vigente_desde !== null && f.socio_id !== null && f.porcentaje !== null && f.es_principal !== null && f.utilidad_neta_pen !== null,
  );
  const filasRetiros = retiros.data ?? [];
  const resumen = resumenSocios(filasSocios, filasReparto, filasRetiros, hoyLima().slice(0, 7));
  const nombres = new Map(filasSocios.map((s) => [s.id, s.nombre]));

  return {
    socios: filasSocios,
    visibles: sociosVisibles(filasSocios, resumen),
    resumen,
    retiros: filasRetiros.map((r) => ({ ...r, socio: nombres.get(r.socio_id) ?? '—', metodoEtiqueta: METODO_PAGO[r.metodo] })),
    vigencias: vigencias.data ?? [],
  };
}

export type DatosSocios = Awaited<ReturnType<typeof consultarSocios>>;
