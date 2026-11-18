-- =============================================================================
-- Reparto de utilidades entre socios (D45, migración socios)
-- Σ % = 100 con principal · vigencias por mes · céntimos al principal · pérdidas en negativo ·
-- retiros · solo admin · no toca lotes, costeos ni precios
-- =============================================================================
\set QUIET on
\pset pager off
\o /dev/null

insert into auth.users (id, email, raw_user_meta_data) values
  (gen_random_uuid(), 'admin@ev.pe',   '{"nombre":"Ana Admin"}'),
  (gen_random_uuid(), 'tecnico@ev.pe', '{"nombre":"Tito Técnico"}'),
  (gen_random_uuid(), 'ventas@ev.pe',  '{"nombre":"Vero Ventas"}'),
  (gen_random_uuid(), 'vt@ev.pe',      '{"nombre":"Vale VendeTec"}');
update public.profiles p set rol = x.rol::public.app_role
from (values ('admin@ev.pe','admin'), ('tecnico@ev.pe','tecnico'), ('ventas@ev.pe','vendedor'),
             ('vt@ev.pe','vendedor_tecnico')) x(email, rol)
join auth.users u on u.email = x.email where p.id = u.id;

-- Meses de prueba: M = mes actual de Lima
insert into test.ids values ('dummy', gen_random_uuid());
create temp table meses as
select date_trunc('month', public.fecha_lima()::timestamp)::date as m0,
       (date_trunc('month', public.fecha_lima()::timestamp) - interval '1 month')::date as m1,
       (date_trunc('month', public.fecha_lima()::timestamp) - interval '2 month')::date as m2,
       (date_trunc('month', public.fecha_lima()::timestamp) - interval '3 month')::date as m3;
grant select on meses to authenticated;

set role authenticated;
select test.como('admin@ev.pe');

-- ---------------------------------------------------------------- 1. datos iniciales
insert into test.ids select 'jorge', id from public.socios where nombre = 'Jorge';
insert into test.ids select 'franco', id from public.socios where nombre = 'Franco';
do $$ begin
  assert (select count(*) from public.socios) = 2, 'dos socios';
  assert (select es_principal from public.socios where id = test.id('jorge')), 'Jorge es el principal';
  assert (select count(*) from public.socios_vigencias) = 1, 'una vigencia inicial';
  assert (select vigente_desde from public.socios_vigencias) = (select m0 from meses),
    'sin ventas, la primera vigencia es el mes actual';
  assert (select array_agg(porcentaje order by porcentaje) from public.socios_porcentajes) = array[50.00, 50.00]::numeric[],
    '50 % y 50 %';
end $$;
insert into test.ids select 'vig_m0', id from public.socios_vigencias;
\echo '✔ 1. Jorge (principal) 50 % y Franco 50 % desde el mes de la primera venta (o el actual)'

-- ---------------------------------------------------------------- 2. validaciones
select test.expect_error(format($$select public.guardar_vigencia_socios(%L, '[{"socio_id":"%s","porcentaje":50},{"socio_id":"%s","porcentaje":40}]')$$,
  (select m0 from meses), test.id('jorge'), test.id('franco')), 'deben sumar 100');
select test.expect_error(format($$select public.guardar_vigencia_socios(%L, '[{"socio_id":"%s","porcentaje":100}]')$$,
  (select m0 from meses), test.id('franco')), 'socio principal (Jorge)');
select test.expect_error(format($$select public.guardar_vigencia_socios(%L, '[{"socio_id":"%s","porcentaje":100}]')$$,
  (select m0 + 14 from meses), test.id('jorge')), 'primer día de un mes');
select test.expect_error(format($$select public.guardar_vigencia_socios(%L, '[{"socio_id":"%s","porcentaje":101}]')$$,
  (select m0 from meses), test.id('jorge')), 'porcentaje_check');
-- Directo sobre la tabla: el trigger diferido lo detecta al confirmar
select test.expect_error(format($q$do $x$ begin
    update public.socios_porcentajes set porcentaje = 60 where socio_id = %L;
    set constraints all immediate;
  end $x$$q$, test.id('franco')), 'deben sumar 100');
select test.expect_error($q$do $x$ begin
    update public.socios set es_principal = false;
    set constraints all immediate;
  end $x$$q$, 'Falta el socio principal');
select test.expect_error($$insert into public.socios (nombre, es_principal) values ('Otro', true)$$, 'socios_un_principal_uk');
select test.expect_error($$insert into public.socios (nombre) values ('  jorge ')$$, 'socios_nombre_key');
select test.expect_error(format('delete from public.socios_vigencias where id = %L', test.id('vig_m0')),
  'al menos una vigencia');
do $$ begin
  assert (select sum(porcentaje) from public.socios_porcentajes) = 100, 'los % siguen intactos';
  assert (select es_principal from public.socios where id = test.id('jorge')), 'Jorge sigue siendo el principal';
end $$;
\echo '✔ 2. Σ = 100 %, el principal en cada vigencia, un solo principal, vigencia el día 1 y al menos una'

-- ---------------------------------------------------------------- lote liquidado con una venta este mes
reset role;
insert into public.vehicle_models (codigo_modelo, categoria, voltaje_sistema, amperaje_bateria_ah,
                                   potencia_motor_watts, volumen_cbm_unitario, exw_usd_unitario)
values ('TEST-48', 'bicimoto', 48, 20, 500, 0.50, 300);
insert into public.import_batches (codigo_embarque, tipo_cambio, publicidad_inicial_pen, alquiler_periodo_pen,
                                   sueldos_periodo_pen, flete_nacional_pen)
values ('LOTE-SOCIOS', 3.78, 300, 600, 900, 150);
insert into test.ids select 'lote', id from public.import_batches where codigo_embarque = 'LOTE-SOCIOS';
insert into test.ids select 'm48', id from public.vehicle_models where codigo_modelo = 'TEST-48';
insert into test.ids select 'showroom', id from public.locations where nombre = 'Showroom Piérola';
insert into public.batch_items (batch_id, model_id, cantidad_packing_list) values (test.id('lote'), test.id('m48'), 3);
insert into public.vehicle_inventory (batch_id, model_id, vin_chasis, nro_motor)
select test.id('lote'), test.id('m48'), 'SOC48VIN' || g, 'SOCMOT' || g from generate_series(1, 3) g;
insert into public.vehicle_batteries (vehicle_id, serial, posicion)
select v.id, 'BAT-' || v.vin_chasis || '-' || p, p
from public.vehicle_inventory v cross join generate_series(1, 4) p;
update public.vehicle_inventory set estado = 'en_ensamble';
insert into public.technical_inspections (vehicle_id, baterias_esperadas, baterias_contadas, voltaje_medido, vin_verificado, motor_verificado, checklist)
select id, 0, 4, 51.2, true, true, '{"frenos":true,"luces":true}' from public.vehicle_inventory;
update public.vehicle_inventory set estado = 'listo_en_tienda', location_id = test.id('showroom');
insert into public.batch_model_costs (batch_id, model_id, cantidad, tipo_cambio,
  fob_asignado_usd, flete_internacional_asignado_usd, gastos_agente_asignado_usd,
  impuestos_asignados_pen, flete_nacional_asignado_pen, alquiler_asignado_pen,
  sueldos_asignado_pen, publicidad_asignada_pen, armado_pen)
values (test.id('lote'), test.id('m48'), 3, 3.78, 900, 0, 0, 0, 150, 600, 900, 300, 180);
update public.import_batches set estado = 'liquidado' where id = test.id('lote');
set role authenticated;

create temp table foto as
select (select md5(coalesce(string_agg(t::text, '|' order by t::text), '')) from public.import_batches t)    as lotes,
       (select md5(coalesce(string_agg(t::text, '|' order by t::text), '')) from public.batch_model_costs t) as costeos,
       (select md5(coalesce(string_agg(t::text, '|' order by t::text), '')) from public.price_list t)        as precios;

select test.como('ventas@ev.pe');
insert into public.sales_orders (cliente_nombre, cliente_tipo_documento, cliente_documento)
values ('Juan Pérez', 'DNI', '45678912');
insert into test.ids select 'o1', id from public.sales_orders where cliente_documento = '45678912';
insert into public.order_items (order_id, vehicle_id)
select test.id('o1'), id from public.vehicle_inventory where vin_chasis = 'SOC48VIN1';
insert into public.payments (order_id, metodo, monto_pen)
select id, 'efectivo', total_pen from public.sales_orders where id = test.id('o1');
update public.sales_orders set estado = 'confirmada' where id = test.id('o1');

-- ---------------------------------------------------------------- 3. vigencias y reparto
select test.como('admin@ev.pe');
-- Gastos de meses pasados: M-1 (−100.01) y M-3 (−0.03). M solo tiene la venta.
insert into public.gastos (estado, fecha, categoria, descripcion, monto_pen, metodo_pago)
select 'realizado'::public.estado_gasto, m1 + 4, 'servicios'::public.categoria_gasto, 'Luz M-1', 100.01, 'efectivo'::public.payment_method from meses
union all
select 'realizado', m3 + 9, 'otros', 'Varios M-3', 0.03, 'efectivo' from meses;

-- Primera vigencia en M-2 (50/50) y la de M pasa a Jorge 33.33 / Franco 66.67
select public.guardar_vigencia_socios((select m2 from meses),
  format('[{"socio_id":"%s","porcentaje":50},{"socio_id":"%s","porcentaje":50}]', test.id('jorge'), test.id('franco'))::jsonb);
select public.guardar_vigencia_socios((select m0 from meses),
  format('[{"socio_id":"%s","porcentaje":33.33},{"socio_id":"%s","porcentaje":66.67}]', test.id('jorge'), test.id('franco'))::jsonb);

do $$
declare
  mm record;
  u  numeric;
begin
  select * into mm from meses;
  assert (select count(*) from public.socios_vigencias) = 2, 'dos vigencias (la de M se reemplazó, no se duplicó)';

  -- M-1: pérdida −100.01 con 50/50 → Franco trunc(−50.005) = −50.00; Jorge el resto, −50.01
  assert (select monto_pen from public.v_reparto_mensual where mes = mm.m1 and socio_id = test.id('franco')) = -50.00,
    'M-1: Franco −50.00 (truncado hacia el cero)';
  assert (select monto_pen from public.v_reparto_mensual where mes = mm.m1 and socio_id = test.id('jorge')) = -50.01,
    'M-1: Jorge −50.01 (céntimos al principal)';
  assert (select vigente_desde from public.v_reparto_mensual where mes = mm.m1 limit 1) = mm.m2,
    'M-1 usa la vigencia de M-2';

  -- M-3: anterior a la primera vigencia → usa la primera (50/50). −0.03 → Franco −0.01, Jorge −0.02
  assert (select monto_pen from public.v_reparto_mensual where mes = mm.m3 and socio_id = test.id('franco')) = -0.01,
    'M-3: Franco −0.01';
  assert (select monto_pen from public.v_reparto_mensual where mes = mm.m3 and socio_id = test.id('jorge')) = -0.02,
    'M-3: Jorge −0.02';

  -- M: utilidad positiva (venta, sin gastos) con 33.33/66.67
  select utilidad_neta_pen into u from public.v_utilidad_mensual where mes = mm.m0;
  assert u > 0, 'M tiene utilidad positiva';
  assert (select monto_pen from public.v_reparto_mensual where mes = mm.m0 and socio_id = test.id('franco'))
       = trunc(u * 66.67 / 100, 2), 'M: Franco 66.67 % truncado';
  assert (select monto_pen from public.v_reparto_mensual where mes = mm.m0 and socio_id = test.id('jorge'))
       = u - trunc(u * 66.67 / 100, 2), 'M: Jorge el resto';

  -- Cada mes suma exactamente la utilidad
  assert not exists (select 1 from public.v_reparto_mensual r
                     group by r.mes, r.utilidad_neta_pen having sum(r.monto_pen) <> r.utilidad_neta_pen),
    'Σ montos = utilidad neta en cada mes';
end $$;

-- Una vigencia nueva (M+1) no cambia los meses anteriores
create temp table antes as select mes, socio_id, monto_pen from public.v_reparto_mensual;
select public.guardar_vigencia_socios((select (m0 + interval '1 month')::date from meses),
  format('[{"socio_id":"%s","porcentaje":90},{"socio_id":"%s","porcentaje":10}]', test.id('jorge'), test.id('franco'))::jsonb);
do $$ begin
  assert not exists (select mes, socio_id, monto_pen from public.v_reparto_mensual
                     except select mes, socio_id, monto_pen from antes)
     and not exists (select mes, socio_id, monto_pen from antes
                     except select mes, socio_id, monto_pen from public.v_reparto_mensual),
    'los meses anteriores conservan su %';
end $$;
-- Y se puede borrar (quedan otras)
delete from public.socios_vigencias where vigente_desde = (select (m0 + interval '1 month')::date from meses);
do $$ begin
  assert (select count(*) from public.socios_vigencias) = 2, 'vigencia futura borrada';
  assert (select count(*) from public.socios_porcentajes) = 4, 'sus % se borran en cascada';
end $$;
\echo '✔ 3. Cada mes usa su vigencia (la primera cubre los anteriores), céntimos al principal y pérdidas en negativo'

-- ---------------------------------------------------------------- 4. retiros
insert into public.retiros_socios (socio_id, fecha, monto_pen, metodo, nota, creado_por)
values (test.id('franco'), public.fecha_lima(), 500, 'transferencia', 'Adelanto', test.id('dummy'));
do $$ begin
  assert (select creado_por from public.retiros_socios) = auth.uid(), 'creado_por lo fija el sistema';
end $$;
select test.expect_error(format($$insert into public.retiros_socios (socio_id, fecha, monto_pen, metodo)
  values (%L, public.fecha_lima() + 1, 10, 'efectivo')$$, test.id('jorge')), 'posterior a hoy');
select test.expect_error(format($$insert into public.retiros_socios (socio_id, fecha, monto_pen, metodo)
  values (%L, public.fecha_lima(), 0, 'efectivo')$$, test.id('jorge')), 'monto_pen_check');
select test.expect_error(format($$insert into public.retiros_socios (socio_id, fecha, monto_pen, metodo)
  values (%L, public.fecha_lima(), 10, 'mixto')$$, test.id('jorge')), 'metodo_check');
insert into public.socios (nombre) values ('Inactivo');
update public.socios set activo = false where nombre = 'Inactivo';
select test.expect_error($$insert into public.retiros_socios (socio_id, fecha, monto_pen, metodo)
  select id, public.fecha_lima(), 10, 'efectivo' from public.socios where nombre = 'Inactivo'$$, 'desactivado');
\echo '✔ 4. Retiros: monto > 0, sin "mixto", fecha ≤ hoy, socio activo y creado_por del sistema'

-- ---------------------------------------------------------------- 5. solo admin
select test.como('tecnico@ev.pe');
do $$ begin
  assert (select count(*) from public.socios) = 0, 'técnico no ve socios';
  assert (select count(*) from public.retiros_socios) = 0, 'técnico no ve retiros';
  assert (select count(*) from public.v_reparto_mensual) = 0, 'técnico no ve el reparto';
end $$;
select test.como('ventas@ev.pe');
do $$ begin
  assert (select count(*) from public.socios_vigencias) = 0, 'vendedor no ve vigencias';
  assert (select count(*) from public.socios_porcentajes) = 0, 'vendedor no ve porcentajes';
  assert (select count(*) from public.v_reparto_mensual) = 0, 'vendedor no ve el reparto';
end $$;
select test.expect_error(format($$select public.guardar_vigencia_socios(%L, '[]')$$, (select m0 from meses)),
  'Solo un administrador');
select test.como('vt@ev.pe');
do $$ begin
  assert (select count(*) from public.socios) = 0, 'vendedor_tecnico no ve socios';
  assert (select count(*) from public.retiros_socios) = 0, 'vendedor_tecnico no ve retiros';
  assert (select count(*) from public.v_reparto_mensual) = 0, 'vendedor_tecnico no ve el reparto';
end $$;
select test.expect_error(format($$insert into public.retiros_socios (socio_id, fecha, monto_pen, metodo)
  values (%L, public.fecha_lima(), 10, 'efectivo')$$, test.id('jorge')), 'Solo un administrador');
update public.retiros_socios set monto_pen = 1;
delete from public.retiros_socios;
update public.socios_porcentajes set porcentaje = 1;

reset role;
set role anon;
select test.expect_error('select * from public.socios', 'permission denied');
select test.expect_error('select * from public.retiros_socios', 'permission denied');
select test.expect_error('select * from public.v_reparto_mensual', 'permission denied');
reset role;
set role authenticated;

select test.como('admin@ev.pe');
do $$ begin
  assert (select monto_pen from public.retiros_socios) = 500, 'RLS: los otros roles no editan retiros (0 filas)';
  assert (select count(*) from public.retiros_socios) = 1, 'ni los borran';
  assert (select sum(porcentaje) from public.socios_porcentajes) = 200, 'ni cambian porcentajes (2 vigencias × 100)';
end $$;
\echo '✔ 5. Técnico, vendedor, vendedor_tecnico y anon no ven ni cambian socios, retiros ni el reparto'

-- ---------------------------------------------------------------- 6. no toca lotes, costeos ni precios
do $$ begin
  assert (select md5(coalesce(string_agg(t::text, '|' order by t::text), '')) from public.import_batches t)
       = (select lotes from foto), 'import_batches no cambió';
  assert (select md5(coalesce(string_agg(t::text, '|' order by t::text), '')) from public.batch_model_costs t)
       = (select costeos from foto), 'batch_model_costs no cambió';
  assert (select md5(coalesce(string_agg(t::text, '|' order by t::text), '')) from public.price_list t)
       = (select precios from foto), 'price_list no cambió';
end $$;
\echo '✔ 6. El reparto no toca lotes, costeos ni precios'
\echo ''
\echo 'TODAS LAS PRUEBAS DE SOCIOS PASARON'
