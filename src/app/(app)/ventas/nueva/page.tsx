import type { Metadata } from 'next';
import { Encabezado } from '@/components/encabezado';
import { exigirRol } from '@/lib/auth';
import { hoyLima } from '@/lib/format';
import { ETIQUETA_ROL, ROLES_VENTA } from '@/lib/roles';
import { leerEscalas } from '@/lib/consultas/escalas';
import { minimosPorTipo, tiposActivos } from '@/lib/escalas';
import { createClient } from '@/lib/supabase/server';
import { FormularioNuevaVenta, type UsuarioActivo } from './formulario-nueva';

export const metadata: Metadata = { title: 'Nueva venta · ERP Vehículos Eléctricos' };

/**
 * /ventas/nueva (SPEC M6): tipo de venta y cliente → orden en borrador (D26). Solo escalas activas (D31).
 * D47: el admin además registra ventas pasadas (fecha real y vendedor = cualquier usuario activo)
 * y clientes con datos pendientes. La lista de usuarios solo se consulta para el admin.
 */
export default async function NuevaVenta() {
  const sesion = await exigirRol(...ROLES_VENTA);
  const esAdmin = sesion.rol === 'admin';
  const escalas = await leerEscalas();

  let usuarios: UsuarioActivo[] = [];
  if (esAdmin) {
    const supabase = await createClient();
    const { data, error } = await supabase.rpc('listar_usuarios');
    if (error) throw new Error(error.message);
    usuarios = data
      .filter((u) => u.activo)
      .map((u) => ({
        id: u.id,
        etiqueta: `${u.nombre || u.email}${u.rol ? ` · ${ETIQUETA_ROL[u.rol]}` : ''}`,
      }))
      .sort((a, b) => a.etiqueta.localeCompare(b.etiqueta, 'es'));
  }

  return (
    <>
      <Encabezado titulo="Nueva venta" descripcion="Elige la escala y registra al cliente; luego agrega unidades y pagos." />
      <FormularioNuevaVenta
        activas={tiposActivos(escalas)}
        minimos={minimosPorTipo(escalas)}
        admin={esAdmin ? { userId: sesion.userId, usuarios, hoy: hoyLima() } : null}
      />
    </>
  );
}
