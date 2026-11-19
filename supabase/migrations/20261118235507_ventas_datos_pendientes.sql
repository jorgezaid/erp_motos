-- =============================================================================
-- Ventas pasadas y clientes con datos pendientes (D47)
--   · Venta pasada (solo admin): sales_orders.fecha_venta_real (anterior a hoy). Al confirmar,
--     confirmada_at = ese día a las 12:00 de Lima, así la venta cae en su mes (utilidad, socios)
--     y la garantía empieza ese día. El admin puede elegir como vendedor a cualquier usuario
--     activo (en cualquier venta; el vendedor sigue sin poder cambiarlo).
--   · Datos pendientes (solo admin): cliente con solo un nombre o apodo y documento vacío ('').
--     sales_orders.datos_pendientes es una columna generada (documento = ''). Solo el admin
--     crea, deja así o confirma una venta con datos pendientes; en una confirmada, solo el
--     admin completa nombre, tipo y documento, y la marca se quita sola con un documento
--     válido (el CHECK documento_valido sigue exigiendo DNI 8, RUC 11 o CE en los demás casos).
--   · En una venta pasada el admin puede vender una moto en caja o en ensamble (salta RN-10
--     solo en este caso): el ítem y la garantía quedan con vendida_sin_inspeccion. Si la orden
--     se quita, borra o anula, la moto vuelve al estado que tenía (order_items.estado_previo).
--   · En una venta pasada el admin puede poner un precio bajo el costo landing, con motivo; el
--     margen negativo sale en v_sales_margin. Las ventas normales siguen igual.
--   · v_sales_margin y v_warranties: columnas nuevas al final.
--   · Protección: foto de todos los lotes, costeos y price_list antes y después.
-- =============================================================================

create temp table _foto_lotes as select id, to_jsonb(b) as fila from public.import_batches b;
create temp table _foto_costos as select batch_id, to_jsonb(c) as fila from public.batch_model_costs c;
create temp table _foto_precios as select batch_id, to_jsonb(p) as fila from public.price_list p;

-- ---------------------------------------------------------------- columnas
alter table public.sales_orders
  add column fecha_venta_real date,
  add column datos_pendientes boolean generated always as (cliente_documento = '') stored;

alter table public.sales_orders drop constraint documento_valido;
alter table public.sales_orders add constraint documento_valido check (
     cliente_documento = ''
  or (cliente_tipo_documento = 'DNI' and cliente_documento ~ '^[0-9]{8}$')
  or (cliente_tipo_documento = 'RUC' and cliente_documento ~ '^(10|15|17|20)[0-9]{9}$')
  or (cliente_tipo_documento = 'CE'  and cliente_documento ~ '^[A-Za-z0-9]{8,12}$')
);

comment on column public.sales_orders.fecha_venta_real is
  'D47: venta pasada (solo admin). Al confirmar, confirmada_at = ese día a las 12:00 de Lima.';
comment on column public.sales_orders.datos_pendientes is
  'D47: cliente sin documento (solo admin). Se quita sola al registrar un DNI, RUC o CE válido.';

create index sales_orders_datos_pendientes_idx on public.sales_orders (created_at desc) where cliente_documento = '';

alter table public.order_items
  add column estado_previo public.vehicle_status,
  add column vendida_sin_inspeccion boolean not null default false;

comment on column public.order_items.estado_previo is
  'D47: estado de la moto al agregarla; vuelve a él si se quita o se anula la orden (antes siempre listo_en_tienda).';
comment on column public.order_items.vendida_sin_inspeccion is
  'D47: moto en caja o en ensamble vendida en una venta pasada (sin pasar por la inspección, RN-10).';

alter table public.warranties
  add column vendida_sin_inspeccion boolean not null default false;

-- ---------------------------------------------------------------- orden: al crear
create or replace function public.sales_order_before_insert() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.estado        := 'borrador';
  new.total_pen     := 0;
  new.metodo_pago   := null;
  new.confirmada_at := null;
  new.anulada_at    := null;
  if not public.is_privileged() then
    new.vendedor_id := auth.uid();
  end if;
  new.cliente_documento := upper(btrim(coalesce(new.cliente_documento, '')));

  if new.cliente_documento = '' and not public.is_privileged() then
    raise exception 'Indica el DNI, RUC o CE del cliente. Solo un administrador registra una venta con datos pendientes.'
      using errcode = '42501';
  end if;
  if new.fecha_venta_real is not null then
    if not public.is_privileged() then
      raise exception 'Solo un administrador registra una venta pasada.' using errcode = '42501';
    end if;
    if new.fecha_venta_real >= public.fecha_lima() then
      raise exception 'La fecha real de la venta debe ser anterior a hoy.';
    end if;
  end if;
  if new.vendedor_id is not null and new.vendedor_id is distinct from auth.uid()
     and not exists (select 1 from public.profiles p where p.id = new.vendedor_id and p.activo) then
    raise exception 'El vendedor elegido no es un usuario activo.';
  end if;
  return new;
end $$;

-- ---------------------------------------------------------------- orden: confirmar, anular, editar
create or replace function public.sales_order_before_update() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_items    int;
  v_minimo   int;
  v_pagado   numeric(14,2);
  v_metodos  int;
  v_metodo   public.payment_method;
  v_editable text[];
begin
  if old.estado = 'anulada' then
    raise exception 'La orden #% está anulada y no puede modificarse', old.numero;
  end if;

  -- Campos que el cliente nunca controla
  new.total_pen := public.recalcular_total_orden(old.id);
  if not public.is_privileged() then
    new.vendedor_id := old.vendedor_id;
  end if;
  if new.estado = old.estado then
    new.metodo_pago   := old.metodo_pago;
    new.confirmada_at := old.confirmada_at;
    new.anulada_at    := old.anulada_at;
  end if;
  new.cliente_documento := upper(btrim(coalesce(new.cliente_documento, '')));

  if old.estado = 'confirmada' and new.estado = 'confirmada' then
    -- Una venta confirmada solo admite actualizar datos de contacto; con datos pendientes, el
    -- admin además completa nombre y documento (D47). datos_pendientes es generada: en un
    -- BEFORE llega nula, así que no se compara.
    v_editable := array['cliente_telefono', 'cliente_email', 'updated_at', 'datos_pendientes'];
    if old.cliente_documento = '' and public.is_privileged() then
      v_editable := v_editable || array['cliente_nombre', 'cliente_tipo_documento', 'cliente_documento'];
    end if;
    if (to_jsonb(new) - v_editable) is distinct from (to_jsonb(old) - v_editable) then
      if old.cliente_documento = '' and public.is_privileged() then
        raise exception 'La orden #% está confirmada: solo se completan el nombre y el documento del cliente', old.numero;
      elsif old.cliente_documento = '' then
        raise exception 'La orden #% está confirmada: solo un administrador completa los datos del cliente', old.numero
          using errcode = '42501';
      end if;
      raise exception 'La orden #% está confirmada; para corregirla, anúlela y cree una nueva', old.numero;
    end if;
  end if;

  if new.tipo_venta <> old.tipo_venta and old.estado <> 'borrador' then
    raise exception 'El tipo de venta solo se cambia en borrador';
  end if;

  if old.estado = 'confirmada' and new.estado = 'borrador' then
    raise exception 'Una orden confirmada no puede volver a borrador';
  end if;

  -- D47: datos pendientes, venta pasada y vendedor (en borrador; una confirmada ya se validó arriba)
  if new.cliente_documento = '' and old.cliente_documento <> '' and not public.is_privileged() then
    raise exception 'Indica el DNI, RUC o CE del cliente. Solo un administrador registra una venta con datos pendientes.'
      using errcode = '42501';
  end if;
  if new.fecha_venta_real is distinct from old.fecha_venta_real then
    if not public.is_privileged() then
      raise exception 'Solo un administrador registra una venta pasada.' using errcode = '42501';
    end if;
    if new.fecha_venta_real >= public.fecha_lima() then
      raise exception 'La fecha real de la venta debe ser anterior a hoy.';
    end if;
  end if;
  if new.vendedor_id is distinct from old.vendedor_id and new.vendedor_id is not null
     and not exists (select 1 from public.profiles p where p.id = new.vendedor_id and p.activo) then
    raise exception 'El vendedor elegido no es un usuario activo.';
  end if;

  -- CONFIRMAR
  if old.estado = 'borrador' and new.estado = 'confirmada' then
    if new.cliente_documento = '' and not public.is_privileged() then
      raise exception 'Registra el DNI (8 dígitos), RUC (11) o CE del cliente para confirmar. Solo un administrador confirma una venta con datos pendientes.'
        using errcode = '42501';
    end if;
    if new.fecha_venta_real is not null and not public.is_privileged() then
      raise exception 'Solo un administrador confirma una venta pasada.' using errcode = '42501';
    end if;

    select count(*) into v_items from public.order_items where order_id = old.id and activo;
    select cantidad_minima into v_minimo from public.price_margins where tipo_venta = new.tipo_venta;

    if v_items = 0 then
      raise exception 'La orden no tiene unidades';
    end if;
    if v_items < v_minimo then
      raise exception 'Venta % exige mínimo % unidades; la orden tiene %', new.tipo_venta, v_minimo, v_items;
    end if;

    select coalesce(sum(monto_pen), 0), count(distinct metodo), min(metodo::text)::public.payment_method
      into v_pagado, v_metodos, v_metodo
    from public.payments where order_id = old.id;

    if v_pagado <> new.total_pen then
      raise exception 'Pagos registrados S/ % no cuadran con el total S/ %', v_pagado, new.total_pen;
    end if;

    new.metodo_pago   := case when v_metodos > 1 then 'mixto' else v_metodo end;
    new.confirmada_at := case
      when new.fecha_venta_real is not null then (new.fecha_venta_real + time '12:00') at time zone 'America/Lima'
      else now() end;
  end if;

  -- ANULAR
  if new.estado = 'anulada' then
    if old.estado = 'confirmada' and not public.is_privileged() then
      raise exception 'Solo un administrador puede anular una venta confirmada' using errcode = '42501';
    end if;
    new.total_pen  := old.total_pen;    -- se conserva el monto histórico
    new.anulada_at := now();
  end if;

  return new;
end $$;

-- Igual que en ajustar_precio_item (D38), salvo: la garantía empieza el día de confirmada_at en
-- Lima (la fecha real en una venta pasada) y lleva vendida_sin_inspeccion; al anular, cada moto
-- vuelve a su estado previo (D47).
create or replace function public.sales_order_after_update() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  it       record;
  v_precio numeric;
  v_inicio date;
begin
  -- Cambio de tipo de venta en borrador: se re-cotizan todas las unidades
  if new.tipo_venta <> old.tipo_venta and new.estado = 'borrador' then
    for it in select oi.id, oi.vehicle_id from public.order_items oi where oi.order_id = new.id and oi.activo loop
      v_precio := public.precio_unidad(it.vehicle_id, new.tipo_venta);
      if v_precio is null then
        raise exception 'Una unidad de la orden no tiene precio %', new.tipo_venta;
      end if;
      update public.order_items
      set precio_unitario_pen = v_precio, precio_lista_pen = v_precio,
          motivo_ajuste = null, ajustado_por = null, ajustado_at = null
      where id = it.id;
    end loop;
    update public.sales_orders set total_pen = public.recalcular_total_orden(new.id) where id = new.id;
  end if;

  -- Confirmada: unidades vendidas + garantías desde el día de la venta
  if new.estado = 'confirmada' and old.estado = 'borrador' then
    update public.vehicle_inventory v set estado = 'vendido'
    from public.order_items oi
    where oi.order_id = new.id and oi.activo and v.id = oi.vehicle_id;

    v_inicio := (new.confirmada_at at time zone 'America/Lima')::date;
    insert into public.warranties (vehicle_id, order_id, cobertura, fecha_inicio, fecha_fin, vendida_sin_inspeccion)
    select oi.vehicle_id, new.id, c.cobertura, v_inicio, v_inicio + make_interval(months => c.meses),
           oi.vendida_sin_inspeccion
    from public.order_items oi
    join public.vehicle_inventory v on v.id = oi.vehicle_id
    join public.vehicle_models m on m.id = v.model_id
    cross join lateral (values ('general'::public.warranty_coverage, m.garantia_meses),
                               ('baterias'::public.warranty_coverage, m.garantia_baterias_meses)) c(cobertura, meses)
    where oi.order_id = new.id and oi.activo and c.meses > 0;
  end if;

  -- Anulada: liberar unidades (a su estado previo) y anular garantías
  if new.estado = 'anulada' and old.estado <> 'anulada' then
    -- Primero se desactivan los ítems (así la unidad deja de estar "en orden viva")
    update public.order_items set activo = false where order_id = new.id and activo;

    update public.vehicle_inventory v set estado = coalesce(oi.estado_previo, 'listo_en_tienda')
    from public.order_items oi
    where oi.order_id = new.id and v.id = oi.vehicle_id and v.estado in ('reservado', 'vendido');

    update public.warranties set anulada = true where order_id = new.id;
  end if;

  return null;
end $$;

-- ---------------------------------------------------------------- ítems
-- Igual que en ajustar_precio_item (D38), más: en una venta pasada el admin agrega motos en caja
-- o en ensamble (vendida_sin_inspeccion); se guarda el estado previo de la moto.
create or replace function public.order_item_before_insert() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  o public.sales_orders;
  v public.vehicle_inventory;
  v_batch_estado public.batch_status;
begin
  select * into o from public.sales_orders where id = new.order_id for update;
  if o.estado <> 'borrador' then
    raise exception 'La orden #% ya no es editable (estado: %)', o.numero, o.estado;
  end if;

  select * into v from public.vehicle_inventory where id = new.vehicle_id for update;
  if v.estado in ('en_caja', 'en_ensamble') and o.fecha_venta_real is not null then
    if not public.is_privileged() then
      raise exception 'Unidad %: solo un administrador vende una moto sin inspección (venta pasada)', v.vin_chasis
        using errcode = '42501';
    end if;
    new.vendida_sin_inspeccion := true;
  elsif v.estado <> 'listo_en_tienda' then
    raise exception 'La unidad % no está disponible (estado: %)', v.vin_chasis, v.estado;
  else
    new.vendida_sin_inspeccion := false;
  end if;
  new.estado_previo := v.estado;

  select b.estado into v_batch_estado from public.import_batches b where b.id = v.batch_id;
  if v_batch_estado <> 'liquidado' then
    raise exception 'La unidad % pertenece a un lote sin liquidar: aún no tiene costo ni precio', v.vin_chasis;
  end if;

  new.precio_unitario_pen := public.precio_unidad(v.id, o.tipo_venta);
  if new.precio_unitario_pen is null then
    raise exception 'No hay precio % para la unidad %', o.tipo_venta, v.vin_chasis;
  end if;
  new.precio_lista_pen := new.precio_unitario_pen;
  new.motivo_ajuste    := null;
  new.ajustado_por     := null;
  new.ajustado_at      := null;

  new.activo := true;
  return new;
end $$;

-- Quitar la moto de un borrador: vuelve a su estado previo (antes siempre a tienda)
create or replace function public.order_item_after_delete() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if old.activo then
    update public.vehicle_inventory set estado = coalesce(old.estado_previo, 'listo_en_tienda')
    where id = old.vehicle_id and estado = 'reservado';
  end if;
  update public.sales_orders set total_pen = public.recalcular_total_orden(old.order_id) where id = old.order_id;
  return null;
end $$;

-- ---------------------------------------------------------------- máquina de estados de la moto
-- Igual que en reglas_negocio, más (D47): en caja / en ensamble → reservado solo por un ítem
-- vendida_sin_inspeccion de un borrador, y reservado / vendido → en caja / en ensamble al
-- liberarla (cuando ya no está en una orden viva).
create or replace function public.guard_vehicle_update() returns trigger
language plpgsql set search_path = '' as $$
declare
  v_esperadas   int;
  v_registradas int;
  v_aprobada    boolean;
begin
  -- Identidad inmutable una vez en proceso de venta
  if old.estado in ('reservado', 'vendido')
     and (new.vin_chasis, new.nro_motor, new.batch_id, new.model_id)
         is distinct from (old.vin_chasis, old.nro_motor, old.batch_id, old.model_id) then
    raise exception 'No se puede cambiar VIN, motor, lote ni modelo de una unidad reservada o vendida';
  end if;

  new.vin_chasis := upper(trim(new.vin_chasis));
  new.nro_motor  := upper(trim(new.nro_motor));

  if new.estado = old.estado then
    return new;
  end if;

  if not (
       (old.estado = 'en_caja'         and new.estado in ('en_ensamble', 'reservado'))
    or (old.estado = 'en_ensamble'     and new.estado in ('en_caja', 'listo_en_tienda', 'reservado'))
    or (old.estado = 'listo_en_tienda' and new.estado in ('en_ensamble', 'reservado'))
    or (old.estado = 'reservado'       and new.estado in ('listo_en_tienda', 'vendido', 'en_caja', 'en_ensamble'))
    or (old.estado = 'vendido'         and new.estado in ('listo_en_tienda', 'en_caja', 'en_ensamble'))
  ) then
    raise exception 'Transición no permitida: % → %', old.estado, new.estado;
  end if;

  -- Pasar a tienda exige: baterías completas + última inspección aprobada + ubicación
  if new.estado = 'listo_en_tienda' and old.estado = 'en_ensamble' then
    select m.cantidad_baterias_12v into v_esperadas
    from public.vehicle_models m where m.id = new.model_id;

    select count(*) into v_registradas
    from public.vehicle_batteries b where b.vehicle_id = new.id;

    if v_registradas <> v_esperadas then
      raise exception 'Unidad %: tiene % serial(es) de batería registrados; el modelo exige %',
        new.vin_chasis, v_registradas, v_esperadas;
    end if;

    select t.aprobada into v_aprobada
    from public.technical_inspections t
    where t.vehicle_id = new.id
    order by t.created_at desc
    limit 1;

    if v_aprobada is distinct from true then
      raise exception 'Unidad %: requiere una inspección técnica aprobada (la última está observada o no existe)',
        new.vin_chasis;
    end if;

    if new.location_id is null then
      raise exception 'Unidad %: asigne una ubicación antes de pasarla a tienda', new.vin_chasis;
    end if;
  end if;

  -- Reservado / vendido solo a través de una orden de venta
  if new.estado = 'reservado' and not exists (
       select 1 from public.order_items oi join public.sales_orders o on o.id = oi.order_id
       where oi.vehicle_id = new.id and oi.activo and o.estado = 'borrador'
         and (old.estado = 'listo_en_tienda' or oi.vendida_sin_inspeccion)) then
    if old.estado in ('en_caja', 'en_ensamble') then
      raise exception 'Unidad %: sin inspección aprobada solo se vende en una venta pasada del administrador',
        new.vin_chasis;
    end if;
    raise exception 'Una unidad solo se reserva agregándola a una orden de venta';
  end if;

  if new.estado = 'vendido' and not exists (
       select 1 from public.order_items oi join public.sales_orders o on o.id = oi.order_id
       where oi.vehicle_id = new.id and oi.activo and o.estado = 'confirmada') then
    raise exception 'Una unidad solo se marca vendida confirmando su orden de venta';
  end if;

  -- Liberar (reservado/vendido → tienda, caja o ensamble) solo si ya no está en una orden viva
  if old.estado in ('reservado', 'vendido') and new.estado in ('listo_en_tienda', 'en_caja', 'en_ensamble') and exists (
       select 1 from public.order_items oi where oi.vehicle_id = new.id and oi.activo) then
    raise exception 'La unidad % sigue en una orden de venta activa; quítela o anule la orden', new.vin_chasis;
  end if;

  return new;
end $$;

-- ---------------------------------------------------------------- ajustar_precio_item (D38, D42, D43, D47)
-- Igual que en precio_sobre_lista, salvo: en una venta pasada el admin puede dejar el precio
-- bajo el costo landing, con motivo (D47). Las ventas normales siguen con la regla de siempre.
create or replace function public.ajustar_precio_item(p_order_id uuid, p_ajustes jsonb, p_motivo text)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  o         public.sales_orders;
  a         jsonb;
  it        public.order_items;
  v_vin     text;
  v_precio  numeric;
  v_costo   numeric;
  v_max     numeric;
  v_aumento numeric;
  v_admin   boolean := public.has_role('admin');
  v_motivo  text := nullif(trim(p_motivo), '');
  v_total   numeric;
begin
  if not (v_admin or public.puede_vender()) then
    raise exception 'Solo un administrador o un vendedor puede ajustar precios' using errcode = '42501';
  end if;
  if jsonb_typeof(p_ajustes) is distinct from 'array' or jsonb_array_length(p_ajustes) = 0 then
    raise exception 'Indica al menos un precio';
  end if;
  if jsonb_array_length(p_ajustes) > 100 then
    raise exception 'Se ajustan hasta 100 unidades a la vez';
  end if;

  select * into o from public.sales_orders where id = p_order_id for update;
  if not found or not public.can_edit_order(p_order_id) then
    raise exception 'La orden no existe o pertenece a otro vendedor' using errcode = '42501';
  end if;
  if o.estado <> 'borrador' then
    raise exception 'La orden #% ya no es editable (estado: %)', o.numero, o.estado;
  end if;

  select descuento_max_vendedor, aumento_max_lista into v_max, v_aumento from public.configuracion_ventas where id;
  v_max := coalesce(v_max, 0);
  v_aumento := coalesce(v_aumento, 0);

  for a in select * from jsonb_array_elements(p_ajustes) loop
    begin
      v_precio := (a ->> 'precio')::numeric;
      select * into it from public.order_items
      where id = (a ->> 'item_id')::uuid and order_id = p_order_id and activo
      for update;
    exception when invalid_text_representation then
      raise exception 'Un dato no tiene el formato esperado';
    end;
    if it.id is null then
      raise exception 'Una de las unidades no está en la orden #%', o.numero;
    end if;
    select v.vin_chasis into v_vin from public.vehicle_inventory v where v.id = it.vehicle_id;

    if v_precio is null or v_precio <= 0 or v_precio <> round(v_precio, 2) then
      raise exception 'Unidad %: el precio debe ser mayor que 0 y tener hasta 2 decimales', v_vin;
    end if;
    -- Tope sobre la lista (todos los roles, también el admin): evita errores de tipeo
    if v_precio > it.precio_lista_pen * (1 + v_aumento) then
      raise exception '%', format('El precio supera en más de %s %% el precio de lista. Revisa el monto.',
                                  trim_scale(v_aumento * 100));
    end if;
    if v_precio > it.precio_lista_pen and (v_motivo is null or length(v_motivo) < 5) then
      raise exception 'Indica el motivo del precio sobre la lista (mínimo 5 caracteres)';
    end if;
    if v_precio < it.precio_lista_pen and (v_motivo is null or length(v_motivo) < 5) then
      raise exception 'Indica el motivo del descuento (mínimo 5 caracteres)';
    end if;
    -- Límite del vendedor (también del vendedor_tecnico): no revela el costo
    if not v_admin and it.precio_lista_pen - v_precio > it.precio_lista_pen * v_max then
      raise exception '%', format('Descuentos mayores al %s%% requieren autorización del administrador',
                                  trim_scale(v_max * 100));
    end if;

    select c.costo_landing_unitario_pen into v_costo
    from public.vehicle_inventory v
    join public.batch_model_costs c on c.batch_id = v.batch_id and c.model_id = v.model_id
    where v.id = it.vehicle_id;
    if v_costo is null then
      raise exception 'Unidad %: no tiene costo landing; no se puede ajustar su precio', v_vin;
    end if;
    if v_precio < v_costo then
      if not v_admin then
        raise exception 'Unidad %: el precio está por debajo del mínimo permitido', v_vin;
      end if;
      -- D47: solo en una venta pasada, con motivo (queda con margen negativo en la auditoría)
      if o.fecha_venta_real is null then
        raise exception 'Unidad %: S/ % está por debajo del costo landing (S/ %)', v_vin, v_precio, v_costo;
      end if;
      if v_motivo is null or length(v_motivo) < 5 then
        raise exception 'Indica el motivo del precio bajo el costo (mínimo 5 caracteres)';
      end if;
    end if;

    update public.order_items
    set precio_unitario_pen = v_precio,
        motivo_ajuste = case when v_precio <> it.precio_lista_pen then v_motivo end,
        ajustado_por  = case when v_precio <> it.precio_lista_pen then auth.uid() end,
        ajustado_at   = case when v_precio <> it.precio_lista_pen then now() end
    where id = it.id;
  end loop;

  -- sales_order_before_update recalcula total_pen desde los ítems
  update public.sales_orders set updated_at = now() where id = p_order_id
  returning total_pen into v_total;
  return jsonb_build_object('total', v_total);
end $$;

comment on function public.ajustar_precio_item(uuid, jsonb, text) is
  'D38/D43/D47: ajusta el precio final de ítems de una orden en borrador (≥ costo landing salvo el admin en una venta pasada, con motivo; ≤ lista × (1 + aumento_max_lista); motivo si difiere de la lista; límite % de descuento para quien no es admin).';

-- ---------------------------------------------------------------- vistas (columnas nuevas al final)
create or replace view public.v_sales_margin with (security_invoker = true) as
select o.id as order_id, o.numero, o.confirmada_at, o.tipo_venta, o.cliente_nombre,
       v.vin_chasis, m.codigo_modelo,
       oi.precio_unitario_pen,
       c.costo_landing_unitario_pen,
       oi.precio_unitario_pen - c.costo_landing_unitario_pen as utilidad_pen,
       round((oi.precio_unitario_pen - c.costo_landing_unitario_pen) / nullif(oi.precio_unitario_pen, 0), 4) as margen_real,
       b.tipo_lote, b.proveedor_id, pr.nombre as proveedor,
       o.fecha_venta_real, oi.vendida_sin_inspeccion, o.datos_pendientes, oi.motivo_ajuste
from public.sales_orders o
join public.order_items oi on oi.order_id = o.id and oi.activo
join public.vehicle_inventory v on v.id = oi.vehicle_id
join public.vehicle_models m on m.id = v.model_id
join public.batch_model_costs c on c.batch_id = v.batch_id and c.model_id = v.model_id
join public.import_batches b on b.id = v.batch_id
left join public.proveedores pr on pr.id = b.proveedor_id
where o.estado = 'confirmada';

create or replace view public.v_warranties with (security_invoker = true) as
select w.id, w.vehicle_id, w.order_id, w.cobertura, w.fecha_inicio, w.fecha_fin, w.anulada, w.created_at,
       v.vin_chasis, m.codigo_modelo, o.numero as orden_numero, o.cliente_nombre, o.cliente_documento,
       (not w.anulada and public.fecha_lima() between w.fecha_inicio and w.fecha_fin) as vigente,
       greatest(w.fecha_fin - public.fecha_lima(), 0) as dias_restantes,
       w.vendida_sin_inspeccion, o.datos_pendientes
from public.warranties w
join public.vehicle_inventory v on v.id = w.vehicle_id
join public.vehicle_models m on m.id = v.model_id
join public.sales_orders o on o.id = w.order_id;

-- ---------------------------------------------------------------- protección
do $$
begin
  if exists (select * from _foto_lotes except select id, to_jsonb(b) from public.import_batches b)
     or exists (select id, to_jsonb(b) from public.import_batches b except select * from _foto_lotes)
     or exists (select * from _foto_costos except select batch_id, to_jsonb(c) from public.batch_model_costs c)
     or exists (select batch_id, to_jsonb(c) from public.batch_model_costs c except select * from _foto_costos)
     or exists (select * from _foto_precios except select batch_id, to_jsonb(p) from public.price_list p)
     or exists (select batch_id, to_jsonb(p) from public.price_list p except select * from _foto_precios) then
    raise exception 'La migración ventas_datos_pendientes cambió lotes, costeos o precios existentes: se cancela';
  end if;
end $$;

drop table _foto_lotes, _foto_costos, _foto_precios;
