-- =============================================================================
-- Ventas pasadas y clientes con datos pendientes (D47, migración ventas_datos_pendientes)
--   · Datos pendientes: solo el admin crea y confirma una venta sin documento; en una confirmada
--     solo el admin completa nombre y documento, y la marca se quita sola.
--   · Venta pasada (solo admin): fecha real anterior a hoy, vendedor = cualquier usuario activo,
--     confirmada_at y garantía en la fecha real, motos en caja o en ensamble (vendida sin
--     inspección) y precio bajo el costo con motivo. Las ventas normales no cambian.
-- =============================================================================
\set QUIET on
\pset pager off
\o /dev/null

insert into auth.users (id, email, raw_user_meta_data) values
  (gen_random_uuid(), 'admin@ev.pe',  '{"nombre":"Ana Admin"}'),
  (gen_random_uuid(), 'ventas@ev.pe', '{"nombre":"Franco Ventas"}'),
  (gen_random_uuid(), 'taller@ev.pe', '{"nombre":"Tito Técnico"}'),
  (gen_random_uuid(), 'baja@ev.pe',   '{"nombre":"Ex Empleado"}');
update public.profiles p set rol = x.rol::public.app_role
from (values ('admin@ev.pe','admin'), ('ventas@ev.pe','vendedor'), ('taller@ev.pe','tecnico'), ('baja@ev.pe','vendedor')) x(email, rol)
join auth.users u on u.email = x.email where p.id = u.id;
update public.profiles set activo = false where id = (select id from auth.users where email = 'baja@ev.pe');
insert into test.ids select email, id from auth.users;

set role authenticated;
select test.como('admin@ev.pe');

-- ---------------------------------------------------------------- lote liquidado
-- Costo landing S/ 1134.00; precio x1 S/ 2061.82 (como test_ajustar_precio.sql)
insert into public.vehicle_models (codigo_modelo, categoria, voltaje_sistema, amperaje_bateria_ah,
                                   potencia_motor_watts, volumen_cbm_unitario, exw_usd_unitario)
values ('TEST-48', 'bicimoto', 48, 20, 500, 0.50, 300);
insert into public.import_batches (codigo_embarque, tipo_cambio) values ('LOTE-PAS', 3.78);
insert into test.ids select 'lote', id from public.import_batches where codigo_embarque = 'LOTE-PAS';
insert into test.ids select 'm48', id from public.vehicle_models where codigo_modelo = 'TEST-48';
insert into test.ids select 'showroom', id from public.locations where nombre = 'Showroom Piérola';
insert into public.batch_items (batch_id, model_id, cantidad_packing_list) values (test.id('lote'), test.id('m48'), 6);
-- T1, T2, T3 en tienda; E1 en ensamble; C1 y C2 en caja
insert into public.vehicle_inventory (batch_id, model_id, vin_chasis, nro_motor)
select test.id('lote'), test.id('m48'), v, 'MOT' || v from unnest(array['T1', 'T2', 'T3', 'E1', 'C1', 'C2']) v;
insert into test.ids select vin_chasis, id from public.vehicle_inventory;
insert into public.vehicle_batteries (vehicle_id, serial, posicion)
select v.id, 'BAT-' || v.vin_chasis || '-' || p, p
from public.vehicle_inventory v cross join generate_series(1, 4) p where v.vin_chasis like 'T%';
update public.vehicle_inventory set estado = 'en_ensamble' where vin_chasis in ('T1', 'T2', 'T3', 'E1');
insert into public.technical_inspections (vehicle_id, baterias_esperadas, baterias_contadas, voltaje_medido, vin_verificado, motor_verificado, checklist)
select id, 0, 4, 51.2, true, true, '{"frenos":true,"luces":true}' from public.vehicle_inventory where vin_chasis like 'T%';
update public.vehicle_inventory set estado = 'listo_en_tienda', location_id = test.id('showroom') where vin_chasis like 'T%';
insert into public.batch_model_costs (batch_id, model_id, cantidad, tipo_cambio,
  fob_asignado_usd, flete_internacional_asignado_usd, gastos_agente_asignado_usd,
  impuestos_asignados_pen, flete_nacional_asignado_pen, alquiler_asignado_pen,
  sueldos_asignado_pen, publicidad_asignada_pen, armado_pen)
values (test.id('lote'), test.id('m48'), 6, 3.78, 1800, 0, 0, 0, 0, 0, 0, 0, 0);
update public.import_batches set estado = 'liquidado' where id = test.id('lote');
do $$ begin
  assert (select costo_landing_unitario_pen from public.batch_model_costs where batch_id = test.id('lote')) = 1134.00, 'costo 1134';
  assert (select precio_venta_pen from public.price_list where batch_id = test.id('lote') and tipo_venta = 'unidad_x1') = 2061.82, 'precio x1';
end $$;

create temp table foto as
select (select md5(string_agg(t::text, '|' order by t::text)) from public.import_batches t)    as lotes,
       (select md5(string_agg(t::text, '|' order by t::text)) from public.batch_model_costs t) as costeos,
       (select md5(string_agg(t::text, '|' order by t::text)) from public.price_list t)        as precios;
grant select on foto to authenticated;

-- ---------------------------------------------------------------- 1. datos pendientes
select test.como('ventas@ev.pe');
select test.expect_error($$insert into public.sales_orders (cliente_nombre, cliente_tipo_documento, cliente_documento)
  values ('Pepe', 'DNI', '')$$, 'Solo un administrador registra una venta con datos pendientes');
insert into public.sales_orders (cliente_nombre, cliente_tipo_documento, cliente_documento) values ('Lucía Ríos', 'DNI', '45678912');
insert into test.ids select 'o_normal', id from public.sales_orders where cliente_documento = '45678912';
select test.expect_error(format($$update public.sales_orders set cliente_documento = '' where id = %L$$, test.id('o_normal')),
  'Solo un administrador registra una venta con datos pendientes');

select test.como('admin@ev.pe');
select test.expect_error($$insert into public.sales_orders (cliente_nombre, cliente_tipo_documento, cliente_documento)
  values ('Pepe', 'DNI', '123')$$, 'documento_valido');
-- El admin la crea con solo un apodo y se la asigna al vendedor
insert into public.sales_orders (cliente_nombre, cliente_tipo_documento, cliente_documento, vendedor_id)
values ('El Flaco (apodo)', 'DNI', '  ', test.id('ventas@ev.pe'));
insert into test.ids select 'o_pend', id from public.sales_orders where cliente_nombre = 'El Flaco (apodo)';
do $$ begin
  assert (select datos_pendientes and cliente_documento = '' from public.sales_orders where id = test.id('o_pend')),
    'documento vacío → datos pendientes';
  assert not (select datos_pendientes from public.sales_orders where id = test.id('o_normal')), 'con DNI no está pendiente';
end $$;

-- El vendedor (dueño) arma la orden, pero no la confirma con datos pendientes
select test.como('ventas@ev.pe');
insert into public.order_items (order_id, vehicle_id) values (test.id('o_pend'), test.id('T2'));
insert into public.payments (order_id, metodo, monto_pen) values (test.id('o_pend'), 'efectivo', 2061.82);
select test.expect_error(format($$update public.sales_orders set estado = 'confirmada' where id = %L$$, test.id('o_pend')),
  'Solo un administrador confirma una venta con datos pendientes');

select test.como('admin@ev.pe');
update public.sales_orders set estado = 'confirmada' where id = test.id('o_pend');
do $$ begin
  assert (select estado = 'confirmada' and datos_pendientes from public.sales_orders where id = test.id('o_pend')),
    'el admin confirma; sigue en la lista de datos pendientes';
  assert (select count(*) from public.sales_orders where datos_pendientes) = 1, 'lista de ventas con datos pendientes';
end $$;

-- Completar datos: solo el admin; el vendedor sí puede cambiar el teléfono (RN-17)
select test.como('ventas@ev.pe');
select test.expect_error(format($$update public.sales_orders set cliente_documento = '70123456' where id = %L$$, test.id('o_pend')),
  'solo un administrador completa');
update public.sales_orders set cliente_telefono = '999888777' where id = test.id('o_pend');
do $$ begin
  assert (select cliente_telefono from public.sales_orders where id = test.id('o_pend')) = '999888777', 'RN-17 sigue igual';
end $$;
select test.como('admin@ev.pe');
select test.expect_error(format($$update public.sales_orders set cliente_documento = '7012' where id = %L$$, test.id('o_pend')),
  'documento_valido');
select test.expect_error(format($$update public.sales_orders set fecha_venta_real = public.fecha_lima() - 2 where id = %L$$, test.id('o_pend')),
  'solo se completan el nombre y el documento');
update public.sales_orders set cliente_nombre = 'José Flores', cliente_tipo_documento = 'DNI', cliente_documento = ' 70123456 '
where id = test.id('o_pend');
do $$ begin
  assert (select (cliente_nombre, cliente_documento, datos_pendientes) from public.sales_orders where id = test.id('o_pend'))
       = ('José Flores'::text, '70123456'::text, false), 'el admin completa nombre y DNI: la marca se quita sola';
end $$;
select test.expect_error(format($$update public.sales_orders set cliente_nombre = 'Otro' where id = %L$$, test.id('o_pend')),
  'anúlela');
\echo '✔ 1. Datos pendientes: solo el admin crea y confirma sin documento; solo el admin completa y la marca se quita sola'

-- ---------------------------------------------------------------- 2. venta pasada: permisos y validaciones
select test.como('ventas@ev.pe');
select test.expect_error($$insert into public.sales_orders (cliente_nombre, cliente_tipo_documento, cliente_documento, fecha_venta_real)
  values ('Ana', 'DNI', '41234567', public.fecha_lima() - 3)$$, 'Solo un administrador registra una venta pasada');
select test.expect_error(format($$update public.sales_orders set fecha_venta_real = public.fecha_lima() - 3 where id = %L$$,
  test.id('o_normal')), 'Solo un administrador registra una venta pasada');
select test.como('admin@ev.pe');
select test.expect_error($$insert into public.sales_orders (cliente_nombre, cliente_tipo_documento, cliente_documento, fecha_venta_real)
  values ('Ana', 'DNI', '41234567', public.fecha_lima())$$, 'anterior a hoy');
select test.expect_error(format($$insert into public.sales_orders (cliente_nombre, cliente_tipo_documento, cliente_documento, vendedor_id)
  values ('Ana', 'DNI', '41234567', %L)$$, test.id('baja@ev.pe')), 'no es un usuario activo');
-- Cualquier usuario activo puede ser el vendedor (aunque sea técnico)
insert into public.sales_orders (cliente_nombre, cliente_tipo_documento, cliente_documento, vendedor_id, fecha_venta_real)
values ('Cliente del técnico', 'DNI', '41234567', test.id('taller@ev.pe'), public.fecha_lima() - 1);
do $$ begin
  assert (select vendedor_id from public.sales_orders where cliente_documento = '41234567') = test.id('taller@ev.pe'),
    'el admin elige a cualquier usuario activo como vendedor';
end $$;
delete from public.sales_orders where cliente_documento = '41234567';
\echo '✔ 2. Venta pasada: solo el admin, fecha anterior a hoy y vendedor activo (cualquier rol)'

-- ---------------------------------------------------------------- 3. venta pasada sin inspección y bajo el costo
-- En una venta normal, ni el admin agrega motos sin inspección ni baja del costo
insert into public.sales_orders (cliente_nombre, cliente_tipo_documento, cliente_documento) values ('Normal Admin', 'DNI', '42345678');
insert into test.ids select 'o_admin', id from public.sales_orders where cliente_documento = '42345678';
select test.expect_error(format($$insert into public.order_items (order_id, vehicle_id) values (%L, %L)$$,
  test.id('o_admin'), test.id('C1')), 'no está disponible');
insert into public.order_items (order_id, vehicle_id) values (test.id('o_admin'), test.id('T3'));
select test.expect_error(format($$select public.ajustar_precio_item(%L, jsonb_build_array(jsonb_build_object('item_id', (select id from public.order_items where order_id = %L), 'precio', 1000)), 'Remate de temporada')$$,
  test.id('o_admin'), test.id('o_admin')), 'por debajo del costo landing');
delete from public.sales_orders where id = test.id('o_admin');

-- Venta pasada hace 40 días, con apodo, vendida por Franco, con C1 (en caja) y E1 (en ensamble)
insert into public.sales_orders (cliente_nombre, cliente_tipo_documento, cliente_documento, vendedor_id, fecha_venta_real)
values ('Don Lucho', 'DNI', '', test.id('ventas@ev.pe'), public.fecha_lima() - 40);
insert into test.ids select 'o_pas', id from public.sales_orders where cliente_nombre = 'Don Lucho';
insert into public.order_items (order_id, vehicle_id) values (test.id('o_pas'), test.id('C1')), (test.id('o_pas'), test.id('E1'));
do $$ begin
  assert (select array_agg(v.vin_chasis || ':' || v.estado || ':' || oi.estado_previo || ':' || oi.vendida_sin_inspeccion order by v.vin_chasis)
          from public.order_items oi join public.vehicle_inventory v on v.id = oi.vehicle_id where oi.order_id = test.id('o_pas'))
       = array['C1:reservado:en_caja:true', 'E1:reservado:en_ensamble:true'], 'reservadas, con su estado previo y la marca';
end $$;
-- Quitarla de la orden la devuelve a su estado (no a tienda)
delete from public.order_items where order_id = test.id('o_pas') and vehicle_id = test.id('E1');
do $$ begin
  assert (select estado from public.vehicle_inventory where id = test.id('E1')) = 'en_ensamble', 'E1 vuelve a en ensamble';
end $$;
insert into public.order_items (order_id, vehicle_id) values (test.id('o_pas'), test.id('E1'));

-- El vendedor dueño de la orden no agrega motos sin inspección ni la confirma
select test.como('ventas@ev.pe');
select test.expect_error(format($$insert into public.order_items (order_id, vehicle_id) values (%L, %L)$$,
  test.id('o_pas'), test.id('C2')), 'solo un administrador vende una moto sin inspección');
-- Ni un UPDATE directo reserva una moto (en tienda o en caja)
select test.como('admin@ev.pe');
select test.expect_error(format($$update public.vehicle_inventory set estado = 'reservado' where id = %L$$, test.id('T1')),
  'solo se reserva agregándola a una orden');
select test.expect_error(format($$update public.vehicle_inventory set estado = 'reservado' where id = %L$$, test.id('C2')),
  'solo se vende en una venta pasada');

-- Precio bajo el costo en la venta pasada: el admin, con motivo
select test.expect_error(format($$select public.ajustar_precio_item(%L, jsonb_build_array(jsonb_build_object('item_id', (select id from public.order_items where order_id = %L and vehicle_id = %L), 'precio', 1000)), '')$$,
  test.id('o_pas'), test.id('o_pas'), test.id('C1')), 'motivo');
select public.ajustar_precio_item(test.id('o_pas'),
  jsonb_build_array(jsonb_build_object('item_id', (select id from public.order_items where order_id = test.id('o_pas') and vehicle_id = test.id('C1')), 'precio', 1000)),
  'Se vendió en remate el mes pasado');
insert into public.payments (order_id, metodo, monto_pen) values (test.id('o_pas'), 'efectivo', 3061.82);

-- Un vendedor no confirma una venta pasada (aunque tenga documento)
update public.sales_orders set cliente_documento = '43456789' where id = test.id('o_pas');
select test.como('ventas@ev.pe');
select test.expect_error(format($$update public.sales_orders set estado = 'confirmada' where id = %L$$, test.id('o_pas')),
  'Solo un administrador confirma una venta pasada');
select test.como('admin@ev.pe');
update public.sales_orders set cliente_documento = '' where id = test.id('o_pas');
update public.sales_orders set estado = 'confirmada' where id = test.id('o_pas');

do $$
declare
  v_fecha date := public.fecha_lima() - 40;
begin
  assert (select confirmada_at at time zone 'America/Lima' from public.sales_orders where id = test.id('o_pas'))
       = v_fecha + time '12:00', 'confirmada_at = fecha real a las 12:00 de Lima';
  assert (select vendedor_id from public.sales_orders where id = test.id('o_pas')) = test.id('ventas@ev.pe'), 'vendedor: Franco';
  assert (select datos_pendientes from public.sales_orders where id = test.id('o_pas')), 'sigue con datos pendientes';
  assert (select count(*) from public.warranties where order_id = test.id('o_pas')) = 4, 'general y baterías por moto';
  assert not exists (select 1 from public.warranties where order_id = test.id('o_pas')
                     and (fecha_inicio <> v_fecha or not vendida_sin_inspeccion)), 'garantía desde la fecha real y sin inspección';
  assert (select fecha_fin from public.warranties where order_id = test.id('o_pas') and cobertura = 'general' limit 1)
       = (v_fecha + interval '12 months')::date, '12 meses desde la fecha real';
  assert (select count(*) from public.vehicle_inventory where vin_chasis in ('C1', 'E1') and estado = 'vendido') = 2, 'vendidas';
  -- Auditoría de márgenes: margen negativo, sin inspección y venta pasada
  assert (select (utilidad_pen, vendida_sin_inspeccion, fecha_venta_real, datos_pendientes, motivo_ajuste)
          from public.v_sales_margin where order_id = test.id('o_pas') and vin_chasis = 'C1')
       = (-134.00::numeric, true, v_fecha, true, 'Se vendió en remate el mes pasado'::text), 'C1 en rojo en la auditoría';
  assert (select ventas_pen from public.v_utilidad_mensual where mes = date_trunc('month', v_fecha)::date) >= 3061.82,
    'la venta cae en el mes de la fecha real';
  assert (select bool_and(vendida_sin_inspeccion and datos_pendientes) from public.v_warranties where order_id = test.id('o_pas')),
    'v_warranties muestra la marca';
end $$;

-- Anular: cada moto vuelve a su estado previo
update public.sales_orders set estado = 'anulada', motivo_anulacion = 'Prueba de anulación' where id = test.id('o_pas');
do $$ begin
  assert (select estado from public.vehicle_inventory where id = test.id('C1')) = 'en_caja', 'C1 vuelve a en caja';
  assert (select estado from public.vehicle_inventory where id = test.id('E1')) = 'en_ensamble', 'E1 vuelve a en ensamble';
  assert (select bool_and(anulada) from public.warranties where order_id = test.id('o_pas')), 'garantías anuladas';
end $$;
\echo '✔ 3. Venta pasada: motos sin inspección, precio bajo el costo con motivo, fecha y garantía reales; anular devuelve el estado'

-- ---------------------------------------------------------------- 4. las ventas normales no cambian
select test.como('ventas@ev.pe');
insert into public.order_items (order_id, vehicle_id) values (test.id('o_normal'), test.id('T1'));
insert into public.payments (order_id, metodo, monto_pen) values (test.id('o_normal'), 'tarjeta', 2061.82);
update public.sales_orders set estado = 'confirmada' where id = test.id('o_normal');
do $$ begin
  assert (select confirmada_at > now() - interval '1 minute' from public.sales_orders where id = test.id('o_normal')),
    'confirmada_at = ahora';
  assert not exists (select 1 from public.warranties where order_id = test.id('o_normal')
                     and (fecha_inicio <> public.fecha_lima() or vendida_sin_inspeccion)), 'garantía desde hoy, con inspección';
  assert (select estado_previo from public.order_items where order_id = test.id('o_normal')) = 'listo_en_tienda', 'estado previo';
end $$;
select test.como('admin@ev.pe');
update public.sales_orders set estado = 'anulada', motivo_anulacion = 'Prueba normal' where id = test.id('o_normal');
do $$ begin
  assert (select estado from public.vehicle_inventory where id = test.id('T1')) = 'listo_en_tienda', 'vuelve a tienda';
end $$;
\echo '✔ 4. Las ventas normales siguen igual (fecha de hoy, motos en tienda, costo como mínimo)'

-- ---------------------------------------------------------------- 5. no toca lotes, costeos ni precios
do $$ begin
  assert (select md5(string_agg(t::text, '|' order by t::text)) from public.import_batches t) = (select lotes from foto), 'lotes';
  assert (select md5(string_agg(t::text, '|' order by t::text)) from public.batch_model_costs t) = (select costeos from foto), 'costeos';
  assert (select md5(string_agg(t::text, '|' order by t::text)) from public.price_list t) = (select precios from foto), 'precios';
end $$;
\echo '✔ 5. No toca lotes, costeos ni precios'
\echo ''
\echo 'TODAS LAS PRUEBAS DE ventas_datos_pendientes PASARON'
