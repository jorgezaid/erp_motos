import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { exigirRol } from '@/lib/auth';
import { BUCKET_FACTURAS, rutaFactura } from '@/lib/facturas/archivo';
import { createClient } from '@/lib/supabase/server';

/**
 * Abre el PDF de la factura de una compra local (D44): el bucket es privado, así que se
 * redirige a una URL firmada de 60 s.
 */
export async function GET(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  await exigirRol('admin');
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) return new NextResponse('Lote no válido.', { status: 400 });

  const supabase = await createClient();
  const { data, error } = await supabase.storage.from(BUCKET_FACTURAS).createSignedUrl(rutaFactura(id), 60);
  if (error || !data) return new NextResponse('La compra no tiene el PDF de la factura.', { status: 404 });
  return NextResponse.redirect(data.signedUrl, { headers: { 'Cache-Control': 'no-store' } });
}
