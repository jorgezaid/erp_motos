'use server';

import { revalidatePath } from 'next/cache';
import { exigirRol } from '@/lib/auth';
import { exito, fallo, falloValidacion, mensajeDeError, type Resultado } from '@/lib/errores';
import {
  esquemaItemsNuevaCompra,
  esquemaNuevaCompraLocal,
  PROVEEDOR_NUEVO,
  type EntradaItemCompraLocal,
  type EntradaNuevaCompraLocal,
} from '@/lib/esquemas/compra-local';
import { esquemaNuevoLote, type EntradaNuevoLote } from '@/lib/esquemas/lote';
import { compraDeFactura, type FacturaCompraLeida } from '@/lib/facturas/compra';
import { leerTextoPdf } from '@/lib/facturas/pdf';
import { leerFacturaSunat, MENSAJE_NO_ES_FACTURA } from '@/lib/facturas/sunat';
import { createClient } from '@/lib/supabase/server';

export async function crearLote(entrada: EntradaNuevoLote): Promise<Resultado<{ id: string }>> {
  await exigirRol('admin');
  const d = esquemaNuevoLote.safeParse(entrada);
  if (!d.success) return falloValidacion(d.error);

  const supabase = await createClient();
  const { data, error } = await supabase.from('import_batches').insert(d.data).select('id').single();
  if (error) return fallo(mensajeDeError(error));
  revalidatePath('/lotes');
  return exito({ id: data.id });
}

/**
 * Compra local (D41): lote en soles con TC = 1. Si el proveedor es nuevo se registra primero; si
 * después falla el lote (o sus ítems), se borra lo creado para no dejarlo a medias. `items` son
 * los ítems confirmados en la vista previa de la factura PDF (D44); sin factura, va vacío.
 */
export async function crearCompraLocal(
  entrada: EntradaNuevaCompraLocal,
  items: EntradaItemCompraLocal[] = [],
): Promise<Resultado<{ id: string }>> {
  await exigirRol('admin');
  const d = esquemaNuevaCompraLocal.safeParse(entrada);
  if (!d.success) return falloValidacion(d.error);
  const it = esquemaItemsNuevaCompra.safeParse(items);
  if (!it.success) return falloValidacion(it.error);
  const c = d.data;
  const supabase = await createClient();

  let proveedorId = c.proveedor_id;
  const nuevo = proveedorId === PROVEEDOR_NUEVO;
  if (nuevo) {
    const ruc = c.proveedor_ruc.trim();
    const { data, error } = await supabase
      .from('proveedores')
      .insert({ nombre: c.proveedor_nombre.trim(), ruc: ruc || null })
      .select('id')
      .single();
    if (error) return fallo(mensajeDeError(error));
    proveedorId = data.id;
  }

  const { data, error } = await supabase
    .from('import_batches')
    .insert({
      tipo_lote: 'compra_local',
      tipo_cambio: 1,
      codigo_embarque: c.codigo_embarque,
      nro_factura: c.nro_factura,
      fecha_compra: c.fecha_compra,
      precio_incluye_igv: c.precio_incluye_igv,
      proveedor_id: proveedorId,
    })
    .select('id')
    .single();
  if (error) {
    if (nuevo) await supabase.from('proveedores').delete().eq('id', proveedorId);
    return fallo(mensajeDeError(error));
  }
  if (it.data.length > 0) {
    // Un solo INSERT: todos los ítems o ninguno
    const { error: errorItems } = await supabase.from('batch_items').insert(
      it.data.map((i) => ({
        batch_id: data.id,
        model_id: i.model_id,
        cantidad_packing_list: i.cantidad_packing_list,
        precio_compra_unitario_pen: Number(i.precio_compra_unitario_pen),
      })),
    );
    if (errorItems) {
      await supabase.from('import_batches').delete().eq('id', data.id);
      if (nuevo) await supabase.from('proveedores').delete().eq('id', proveedorId);
      return fallo(mensajeDeError(errorItems));
    }
  }
  revalidatePath('/lotes');
  if (nuevo) revalidatePath('/admin/proveedores');
  return exito({ id: data.id });
}

/**
 * Lee el PDF de la factura de una compra local (D44): devuelve la vista previa para el diálogo
 * «Nueva compra local». No guarda nada; procesa el archivo en memoria. Solo admin: tiene precios.
 */
export async function leerFacturaCompra(form: FormData): Promise<Resultado<FacturaCompraLeida>> {
  await exigirRol('admin');
  const lectura = await leerTextoPdf(form.get('factura'));
  if (!lectura.ok) return fallo(lectura.error);
  const factura = leerFacturaSunat(lectura.texto);
  if (!factura) return fallo(MENSAJE_NO_ES_FACTURA);

  const supabase = await createClient();
  const [{ data: proveedor }, { data: modelos }] = await Promise.all([
    factura.emisor.ruc
      ? supabase.from('proveedores').select('id, nombre, activo').eq('ruc', factura.emisor.ruc).maybeSingle()
      : Promise.resolve({ data: null }),
    supabase.from('vehicle_models').select('id, codigo_modelo').eq('activo', true),
  ]);
  return exito(compraDeFactura(factura, proveedor, modelos ?? []));
}
