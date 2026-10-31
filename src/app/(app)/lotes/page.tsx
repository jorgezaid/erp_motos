import type { Metadata } from 'next';
import { Encabezado } from '@/components/encabezado';
import { BarraFiltros } from '@/components/tabla/barra-filtros';
import { Paginacion } from '@/components/tabla/paginacion';
import { exigirRol } from '@/lib/auth';
import { opcionesProveedores } from '@/lib/consultas/proveedores';
import { ESTADO_LOTE, opciones, TIPO_LOTE } from '@/lib/etiquetas';
import { createClient } from '@/lib/supabase/server';
import { leerParams } from '@/lib/tabla';
import { consultarLotes } from './datos';
import { DialogoCompraLocal } from './dialogo-compra-local';
import { DialogoNuevoLote } from './dialogo-nuevo-lote';
import { TablaLotes } from './tabla-lotes';

export const metadata: Metadata = { title: 'Lotes · ERP Vehículos Eléctricos' };

type SP = Record<string, string | string[] | undefined>;

export default async function PaginaLotes({ searchParams }: { searchParams: Promise<SP> }) {
  await exigirRol('admin');
  const sp = await searchParams;
  const params = leerParams(sp);
  const proveedor = typeof sp.proveedor === 'string' ? sp.proveedor : '';
  const origen = typeof sp.origen === 'string' ? sp.origen : '';
  const supabase = await createClient();
  const [{ filas, total }, proveedores, { data: modelos }, { data: ubicaciones }] = await Promise.all([
    consultarLotes({ ...params, proveedor, origen }),
    opcionesProveedores(),
    supabase.from('vehicle_models').select('id, codigo_modelo').eq('activo', true).order('codigo_modelo'),
    supabase.from('locations').select('id, nombre').eq('activo', true).order('nombre'),
  ]);

  return (
    <>
      <Encabezado
        titulo="Lotes"
        descripcion="Importaciones (cada contenedor) y compras locales, con sus costos, costeo y unidades."
      >
        <DialogoCompraLocal proveedores={proveedores} modelos={modelos ?? []} ubicaciones={ubicaciones ?? []} />
        <DialogoNuevoLote proveedores={proveedores} />
      </Encabezado>
      <BarraFiltros
        placeholder="Buscar por código, DAM, factura o proveedor"
        estados={opciones(ESTADO_LOTE)}
        extras={[
          { param: 'origen', etiqueta: 'Origen', opciones: opciones(TIPO_LOTE) },
          { param: 'proveedor', etiqueta: 'Proveedor', opciones: proveedores },
        ]}
        csvHref="/lotes/csv"
      />
      <TablaLotes filas={filas} />
      <Paginacion pagina={params.pagina} total={total} searchParams={sp} />
    </>
  );
}
