import type { Metadata } from 'next';
import Link from 'next/link';
import { Encabezado } from '@/components/encabezado';
import { Button } from '@/components/ui/button';
import { exigirRol } from '@/lib/auth';
import { ROLES_TALLER } from '@/lib/roles';
import { createClient } from '@/lib/supabase/server';
import { ubicacionesActivas } from '../datos';
import { ConteoFisico, type MotoEsperada } from './conteo-fisico';

export const metadata: Metadata = { title: 'Conteo físico · ERP Vehículos Eléctricos' };

type SP = Record<string, string | string[] | undefined>;

/**
 * /inventario/conteo (D46): se elige una ubicación y se escanean o pegan los VIN que están
 * físicamente. Las motos esperadas salen de v_stock (sin costos ni precios) y sin las vendidas.
 */
export default async function PaginaConteo({ searchParams }: { searchParams: Promise<SP> }) {
  await exigirRol(...ROLES_TALLER);
  const sp = await searchParams;
  const ubicaciones = await ubicacionesActivas();
  const ubicacionId = typeof sp.ubicacion === 'string' && ubicaciones.some((u) => u.id === sp.ubicacion) ? sp.ubicacion : null;

  let esperadas: MotoEsperada[] = [];
  if (ubicacionId) {
    const supabase = await createClient();
    const { data, error } = await supabase
      .from('v_stock')
      .select('vin_chasis, codigo_modelo, estado, color_primario, color_secundario')
      .eq('location_id', ubicacionId)
      .neq('estado', 'vendido')
      .order('vin_chasis')
      .limit(2000);
    if (error) throw new Error(error.message);
    esperadas = data.map((f) => ({
      vin: f.vin_chasis ?? '',
      modelo: f.codigo_modelo ?? '',
      estado: f.estado ?? 'en_caja',
      colores: [f.color_primario, f.color_secundario].filter(Boolean).join(' / '),
    }));
  }

  return (
    <>
      <p className="text-sm text-muted-foreground">
        <Link href="/inventario" className="hover:underline">
          Inventario
        </Link>{' '}
        / Conteo físico
      </p>
      <Encabezado
        titulo="Conteo físico"
        descripcion="Elige una ubicación y escanea o pega los VIN de las motos que están ahí. Solo se registra el conteo: el inventario no cambia."
      >
        <Button asChild variant="outline">
          <Link href="/inventario/conteos">Conteos anteriores</Link>
        </Button>
      </Encabezado>
      {/* key: al cambiar de ubicación se empieza un conteo nuevo */}
      <ConteoFisico key={ubicacionId ?? 'ninguna'} ubicaciones={ubicaciones} ubicacionId={ubicacionId} esperadas={esperadas} />
    </>
  );
}
