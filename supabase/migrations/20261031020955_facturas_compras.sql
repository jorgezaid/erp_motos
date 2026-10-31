-- =============================================================================
-- PDF de la factura de una compra local (D44, tarea 19.4)
--   · Bucket privado `facturas-compras` (≤ 5 MB, solo application/pdf): la factura tiene
--     precios, así que solo el admin la sube, la ve, la reemplaza o la borra (como los lotes).
--   · Un archivo por lote, en `<batch_id>/factura.pdf`; el lote debe existir y ser una compra
--     local. Sin columna nueva en import_batches: no cambian los lotes, sus costeos ni precios.
--   · Se lee con URL firmada desde el servidor.
-- =============================================================================

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('facturas-compras', 'facturas-compras', false, 5242880, array['application/pdf'])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

create policy "solo admin: facturas de compras" on storage.objects for all to authenticated
  using (bucket_id = 'facturas-compras' and (select public.has_role('admin')))
  with check (
    bucket_id = 'facturas-compras'
    and (select public.has_role('admin'))
    and name ~ '^[0-9a-f-]{36}/factura\.pdf$'
    and exists (
      select 1 from public.import_batches b
      where b.id::text = split_part(name, '/', 1) and b.tipo_lote = 'compra_local'
    )
  );
