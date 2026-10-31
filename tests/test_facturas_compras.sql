-- =============================================================================
-- PDF de la factura de una compra local (D44, migración facturas_compras): bucket privado
-- `facturas-compras`, solo admin, un archivo `<batch_id>/factura.pdf` por compra local.
-- Uso: ./tests/run.sh
-- =============================================================================
\set QUIET on
\pset pager off
\o /dev/null

insert into auth.users (id, email, raw_user_meta_data) values
  (gen_random_uuid(), 'admin@ev.pe', '{"nombre":"Ana"}'),
  (gen_random_uuid(), 'tecnico@ev.pe', '{"nombre":"Tito"}'),
  (gen_random_uuid(), 'vendedor@ev.pe', '{"nombre":"Vico"}'),
  (gen_random_uuid(), 'mixto@ev.pe', '{"nombre":"Mixi"}');
update public.profiles p set rol = x.rol::public.app_role
from (values ('admin@ev.pe','admin'), ('tecnico@ev.pe','tecnico'), ('vendedor@ev.pe','vendedor'),
             ('mixto@ev.pe','vendedor_tecnico')) x(email, rol)
join auth.users u on u.email = x.email where p.id = u.id;

set role authenticated;
select test.como('admin@ev.pe');

insert into public.import_batches (codigo_embarque, tipo_lote, nro_factura, fecha_compra, tipo_cambio, precio_incluye_igv)
values ('CL-E001-4', 'compra_local', 'E001-4', '2026-10-28', 1, false);
insert into public.import_batches (codigo_embarque, tipo_cambio) values ('IMP-1', 3.75);
insert into test.ids select 'cl', id from public.import_batches where codigo_embarque = 'CL-E001-4';
insert into test.ids select 'imp', id from public.import_batches where codigo_embarque = 'IMP-1';

-- ---------------------------------------------------------------- 1. Bucket privado
reset role;
do $$ begin
  assert (select not public from storage.buckets where id = 'facturas-compras'), 'bucket privado';
  assert (select file_size_limit from storage.buckets where id = 'facturas-compras') = 5242880, 'máximo 5 MB';
  assert (select allowed_mime_types from storage.buckets where id = 'facturas-compras') = array['application/pdf'],
    'solo PDF';
end $$;
set role authenticated;
\echo '✔ 1. Bucket facturas-compras privado, 5 MB y solo PDF'

-- ---------------------------------------------------------------- 2. Admin: ruta del lote
select test.como('admin@ev.pe');
insert into storage.objects (bucket_id, name) values ('facturas-compras', test.id('cl') || '/factura.pdf');
do $$ begin
  assert (select count(*) from storage.objects where bucket_id = 'facturas-compras') = 1, 'admin sube la factura';
end $$;
-- Un solo archivo por lote, con nombre fijo
select test.expect_error(format($$insert into storage.objects (bucket_id, name) values ('facturas-compras', %L)$$,
  test.id('cl') || '/otra.pdf'), 'row-level security');
-- Solo en un lote existente y de compra local
select test.expect_error(format($$insert into storage.objects (bucket_id, name) values ('facturas-compras', %L)$$,
  test.id('imp') || '/factura.pdf'), 'row-level security');
select test.expect_error(format($$insert into storage.objects (bucket_id, name) values ('facturas-compras', %L)$$,
  gen_random_uuid() || '/factura.pdf'), 'row-level security');
select test.expect_error($$insert into storage.objects (bucket_id, name) values ('facturas-compras', '../x/factura.pdf')$$,
  'row-level security');
-- Reemplazar no puede moverla a otra ruta
select test.expect_error(format($$update storage.objects set name = %L where bucket_id = 'facturas-compras'$$,
  test.id('imp') || '/factura.pdf'), 'row-level security');
\echo '✔ 2. Admin: un archivo <batch_id>/factura.pdf por compra local; ni importaciones, ni lotes inexistentes, ni otras rutas'

-- ---------------------------------------------------------------- 3. Otros roles y anon
select test.como('tecnico@ev.pe');
do $$ begin
  assert (select count(*) from storage.objects where bucket_id = 'facturas-compras') = 0, 'técnico no ve facturas';
end $$;
select test.expect_error(format($$insert into storage.objects (bucket_id, name) values ('facturas-compras', %L)$$,
  test.id('cl') || '/factura.pdf'), 'row-level security');
delete from storage.objects where bucket_id = 'facturas-compras';

select test.como('vendedor@ev.pe');
do $$ begin
  assert (select count(*) from storage.objects where bucket_id = 'facturas-compras') = 0, 'vendedor no ve facturas';
end $$;
update storage.objects set metadata = '{}' where bucket_id = 'facturas-compras';
delete from storage.objects where bucket_id = 'facturas-compras';

select test.como('mixto@ev.pe');
do $$ begin
  assert (select count(*) from storage.objects where bucket_id = 'facturas-compras') = 0, 'vendedor_tecnico no ve facturas';
end $$;
delete from storage.objects where bucket_id = 'facturas-compras';

reset role;
set role anon;
do $$ begin
  assert (select count(*) from storage.objects where bucket_id = 'facturas-compras') = 0, 'anon no ve facturas';
end $$;
reset role;
set role authenticated;

select test.como('admin@ev.pe');
do $$ begin
  assert (select count(*) from storage.objects where bucket_id = 'facturas-compras') = 1,
    'RLS: técnico, vendedor y vendedor_tecnico no borran (0 filas)';
  assert (select metadata from storage.objects where bucket_id = 'facturas-compras') is null, 'ni editan';
end $$;
delete from storage.objects where bucket_id = 'facturas-compras';
do $$ begin
  assert (select count(*) from storage.objects where bucket_id = 'facturas-compras') = 0, 'admin borra la factura';
end $$;
\echo '✔ 3. Técnico, vendedor, vendedor_tecnico y anon no ven, suben, editan ni borran facturas'

\echo 'TODAS LAS PRUEBAS DE facturas_compras PASARON'
