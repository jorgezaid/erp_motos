-- =============================================================================
-- Pruebas del conteo físico (D46): registrar_conteo_fisico compara los VIN leídos con lo que
-- dice el sistema para una ubicación, guarda el conteo y no cambia el inventario.
-- Uso: ./tests/run.sh
-- =============================================================================
\set QUIET on
\pset pager off
\o /dev/null

insert into auth.users (id, email, raw_user_meta_data) values
  (gen_random_uuid(), 'admin@ev.pe', '{"nombre":"Ana"}'),
  (gen_random_uuid(), 'tecnico@ev.pe', '{"nombre":"Tito"}'),
  (gen_random_uuid(), 'vt@ev.pe', '{"nombre":"Vale"}'),
  (gen_random_uuid(), 'vendedor@ev.pe', '{"nombre":"Vico"}');
update public.profiles p set rol = x.rol::public.app_role
from (values ('admin@ev.pe','admin'), ('tecnico@ev.pe','tecnico'), ('vt@ev.pe','vendedor_tecnico'),
             ('vendedor@ev.pe','vendedor')) x(email, rol)
join auth.users u on u.email = x.email where p.id = u.id;
insert into test.ids select email, id from auth.users;

set role authenticated;
select test.como('admin@ev.pe');

insert into public.locations (nombre, tipo) values ('CF Almacén', 'almacen'), ('CF Showroom', 'showroom'), ('CF Cerrada', 'almacen');
update public.locations set activo = false where nombre = 'CF Cerrada';
insert into test.ids select nombre, id from public.locations where nombre like 'CF %';

insert into public.vehicle_models (codigo_modelo, categoria, voltaje_sistema, amperaje_bateria_ah,
                                   potencia_motor_watts, volumen_cbm_unitario, exw_usd_unitario)
values ('CF-48', 'bicimoto', 48, 20, 500, 0.5, 300);
insert into public.import_batches (codigo_embarque, tipo_cambio) values ('CF-LOTE', 3.78);
insert into test.ids select 'lote', id from public.import_batches where codigo_embarque = 'CF-LOTE';
insert into test.ids select codigo_modelo, id from public.vehicle_models;
insert into public.batch_items (batch_id, model_id, cantidad_packing_list) values (test.id('lote'), test.id('CF-48'), 6);

-- En el almacén: AQUI1, AQUI2, AQUI3 (reservada) y VENDIDA. En el showroom: OTRA. Sin ubicación: SINUBI.
insert into public.vehicle_inventory (batch_id, model_id, vin_chasis, nro_motor, location_id) values
  (test.id('lote'), test.id('CF-48'), 'AQUI1', 'M1', test.id('CF Almacén')),
  (test.id('lote'), test.id('CF-48'), 'AQUI2', 'M2', test.id('CF Almacén')),
  (test.id('lote'), test.id('CF-48'), 'AQUI3', 'M3', test.id('CF Almacén')),
  (test.id('lote'), test.id('CF-48'), 'VENDIDA', 'M4', test.id('CF Almacén')),
  (test.id('lote'), test.id('CF-48'), 'OTRA', 'M5', test.id('CF Showroom')),
  (test.id('lote'), test.id('CF-48'), 'SINUBI', 'M6', null);
insert into test.ids select vin_chasis, id from public.vehicle_inventory;
reset role;
set session_replication_role = replica;
update public.vehicle_inventory set estado = 'reservado' where vin_chasis = 'AQUI3';
update public.vehicle_inventory set estado = 'vendido' where vin_chasis = 'VENDIDA';
set session_replication_role = default;
set role authenticated;

create temp table foto as
select md5(string_agg(t::text, '|' order by t.id)) as inventario from public.vehicle_inventory t;
grant select on foto to authenticated;

-- ---------------------------------------------------------------- 1. Comparación
select test.como('tecnico@ev.pe');
-- Lecturas: aqui1 en minúsculas y con espacios, AQUI1 repetida, OTRA (showroom), VENDIDA,
-- SINUBI (sin ubicación), NOEXISTE y líneas vacías. AQUI2 y AQUI3 no se leen.
insert into test.ids select 'c1', public.registrar_conteo_fisico(test.id('CF Almacén'),
  array[' aqui 1 ', 'AQUI1', 'OTRA', 'VENDIDA', 'SINUBI', 'NoExiste', '', '   ', null], '  Conteo de prueba  ');
do $$
declare c record;
begin
  select * into c from public.conteos_fisicos where id = test.id('c1');
  assert c.contado_por = test.id('tecnico@ev.pe'), 'contado_por = quien cuenta';
  assert c.contado_at is not null, 'fecha del conteo';
  assert c.notas = 'Conteo de prueba', 'notas sin espacios de más';
  assert c.escaneos = 6, 'seis lecturas válidas (las vacías no cuentan)';
  assert (c.esperadas, c.encontradas, c.faltantes, c.sobrantes) = (3, 1, 2, 4),
    format('esperadas 3 (sin la vendida), encontrada 1, faltantes 2, sobrantes 4: %s', c);

  assert (select array_agg(vin || ':' || resultado || ':' || veces order by vin)
          from public.conteos_fisicos_items where conteo_id = c.id)
       = array['AQUI1:encontrada:2', 'AQUI2:faltante:0', 'AQUI3:faltante:0', 'NOEXISTE:no_registrada:1',
               'OTRA:en_otra_ubicacion:1', 'SINUBI:en_otra_ubicacion:1', 'VENDIDA:vendida:1'],
    'un ítem por VIN, normalizado (RN-03), con su resultado y lecturas';
  assert (select estado_sistema from public.conteos_fisicos_items where conteo_id = c.id and vin = 'AQUI3') = 'reservado',
    'una reservada que no se leyó es faltante, con su estado de ese momento';
  assert (select ubicacion_sistema from public.conteos_fisicos_items where conteo_id = c.id and vin = 'OTRA') = 'CF Showroom',
    'se guarda dónde la tenía el sistema';
  assert (select vehicle_id is null and codigo_modelo is null from public.conteos_fisicos_items
          where conteo_id = c.id and vin = 'NOEXISTE'), 'no registrada: sin moto ni modelo';
  assert (select codigo_modelo from public.conteos_fisicos_items where conteo_id = c.id and vin = 'AQUI2') = 'CF-48',
    'modelo de la faltante';
end $$;
\echo '✔ 1. Encontradas, faltantes (también reservadas), en otra ubicación, vendidas y no registradas; VIN normalizado y repetidos'

-- ---------------------------------------------------------------- 2. Casos límite
-- Ubicación vacía en el sistema y sin lecturas: todo en cero (se puede guardar)
insert into test.ids select 'c2', public.registrar_conteo_fisico(test.id('CF Showroom'), '{}');
do $$ begin
  assert (select (esperadas, encontradas, faltantes, sobrantes, escaneos) from public.conteos_fisicos where id = test.id('c2'))
       = (1, 0, 1, 0, 0), 'showroom: OTRA falta';
end $$;
select test.expect_error(format('select public.registrar_conteo_fisico(%L, array[%L])', test.id('CF Cerrada'), 'AQUI1'),
  'ubicación activa');
select test.expect_error($$select public.registrar_conteo_fisico(null, array['AQUI1'])$$, 'ubicación activa');
select test.expect_error(format('select public.registrar_conteo_fisico(%L, array_fill(%L::text, array[1001]))',
  test.id('CF Almacén'), 'AQUI1'), 'como máximo 1000');
select test.expect_error(format('select public.registrar_conteo_fisico(%L, array[%L])',
  test.id('CF Almacén'), repeat('X', 41)), 'no parece un VIN');
select test.expect_error(format('select public.registrar_conteo_fisico(%L, array[%L], %L)',
  test.id('CF Almacén'), 'AQUI1', repeat('n', 501)), '500 caracteres');
\echo '✔ 2. Ubicación sin lecturas; ubicación activa, ≤ 1000 lecturas, VIN ≤ 40 y notas ≤ 500'

-- ---------------------------------------------------------------- 3. Permisos
select test.como('vt@ev.pe');
select public.registrar_conteo_fisico(test.id('CF Almacén'), array['AQUI1', 'AQUI2', 'AQUI3']);
do $$ begin
  assert (select count(*) from public.conteos_fisicos) = 3, 'vendedor_tecnico registra y ve los conteos';
  assert (select count(*) from public.conteos_fisicos_items where conteo_id = test.id('c1')) = 7, 've los ítems';
end $$;
-- Nadie edita, inserta a mano ni (salvo el admin) borra
select test.expect_error(format($$insert into public.conteos_fisicos (location_id, esperadas, encontradas, faltantes, sobrantes, escaneos)
  values (%L, 0, 0, 0, 0, 0)$$, test.id('CF Almacén')), 'row-level security');
update public.conteos_fisicos set faltantes = 0 where id = test.id('c1');
update public.conteos_fisicos_items set resultado = 'encontrada' where conteo_id = test.id('c1');
delete from public.conteos_fisicos_items where conteo_id = test.id('c1');
delete from public.conteos_fisicos where id = test.id('c1');
do $$ begin
  assert (select faltantes from public.conteos_fisicos where id = test.id('c1')) = 2, 'no edita el conteo (0 filas)';
  assert (select count(*) from public.conteos_fisicos_items where conteo_id = test.id('c1') and resultado = 'faltante') = 2,
    'ni sus ítems';
  assert (select count(*) from public.conteos_fisicos_items where conteo_id = test.id('c1')) = 7, 'ni los borra';
  assert exists (select 1 from public.conteos_fisicos where id = test.id('c1')), 'el vendedor_tecnico no borra (0 filas)';
end $$;
select test.como('admin@ev.pe');
update public.conteos_fisicos set faltantes = 0 where id = test.id('c1');
do $$ begin
  assert (select faltantes from public.conteos_fisicos where id = test.id('c1')) = 2, 'tampoco el admin edita';
end $$;

select test.como('vendedor@ev.pe');
select test.expect_error(format('select public.registrar_conteo_fisico(%L, array[%L])', test.id('CF Almacén'), 'AQUI1'),
  'Solo un administrador, un técnico o un vendedor + técnico');
do $$ begin
  assert (select count(*) from public.conteos_fisicos) = 0, 'el vendedor no ve conteos';
  assert (select count(*) from public.conteos_fisicos_items) = 0, 'ni sus ítems';
end $$;

reset role;
set role anon;
select test.expect_error('select * from public.conteos_fisicos', 'permission denied');
select test.expect_error($$select public.registrar_conteo_fisico(null, null)$$, 'permission denied');
reset role;
set role authenticated;

select test.como('admin@ev.pe');
delete from public.conteos_fisicos where id = test.id('c2');
do $$ begin
  assert not exists (select 1 from public.conteos_fisicos where id = test.id('c2')), 'el admin borra un conteo';
  assert not exists (select 1 from public.conteos_fisicos_items where conteo_id = test.id('c2')), 'con sus ítems';
end $$;
\echo '✔ 3. Admin, técnico y vendedor_tecnico cuentan y ven; el vendedor y anon no; nadie edita; solo el admin borra'

-- ---------------------------------------------------------------- 4. No toca el inventario
do $$ begin
  assert (select md5(string_agg(t::text, '|' order by t.id)) from public.vehicle_inventory t) = (select inventario from foto),
    'vehicle_inventory no cambió (ni ubicación ni estado)';
  assert (select count(*) from public.movimientos_ubicacion where desde_location_id is not null) = 0,
    'ningún movimiento de ubicación';
end $$;
\echo '✔ 4. El conteo no cambia el inventario'
\echo ''
\echo 'TODAS LAS PRUEBAS DE conteo_fisico PASARON'
