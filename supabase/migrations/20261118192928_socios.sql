-- =============================================================================
-- Reparto de utilidades entre socios (D45). Solo admin.
--
-- - socios: uno solo es el principal (se queda con los céntimos del redondeo).
-- - socios_vigencias + socios_porcentajes: los % rigen desde el primer día de un mes. Un mes usa
--   la vigencia más reciente con vigente_desde ≤ mes; los meses anteriores a la primera vigencia
--   usan la primera (así una venta pasada registrada después también se reparte). Cada vigencia
--   suma exactamente 100 % e incluye al principal: lo valida un constraint trigger diferido (se
--   pueden escribir las filas de una vigencia en cualquier orden dentro de la transacción).
-- - retiros_socios: lo que cada socio ya se llevó.
-- - v_reparto_mensual: utilidad neta del mes (v_utilidad_mensual, RN-23) × % de cada socio. Los no
--   principales reciben trunc(utilidad × % / 100, 2) (céntimos truncados hacia el cero, como
--   ROUND_DOWN de decimal.js); el principal, la utilidad menos la suma de los demás, así se queda
--   con los céntimos sobrantes (537.29 a 50/50 → principal 268.65, el otro 268.64). Un mes con
--   pérdida se reparte en negativo y el principal absorbe también el céntimo negativo.
--   Se calcula siempre en vivo: no se congelan meses.
--
-- No toca lotes, costeos, precios ni ventas.
-- =============================================================================

create table public.socios (
  id           uuid primary key default gen_random_uuid(),
  nombre       text not null check (length(btrim(nombre)) between 1 and 100),
  es_principal boolean not null default false,
  activo       boolean not null default true,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create unique index socios_nombre_key on public.socios (lower(btrim(nombre)));
create unique index socios_un_principal_uk on public.socios (es_principal) where es_principal;
comment on table public.socios is 'Socios del negocio para el reparto de utilidades (D45). Solo admin.';

create table public.socios_vigencias (
  id            uuid primary key default gen_random_uuid(),
  vigente_desde date not null unique check (extract(day from vigente_desde) = 1),
  creado_por    uuid references public.profiles (id) default auth.uid(),
  created_at    timestamptz not null default now()
);
comment on table public.socios_vigencias is
  'Desde qué mes rige cada reparto de porcentajes (D45). La primera vigencia cubre también los meses anteriores.';

create table public.socios_porcentajes (
  vigencia_id uuid not null references public.socios_vigencias (id) on delete cascade,
  socio_id    uuid not null references public.socios (id),
  porcentaje  numeric(5,2) not null check (porcentaje > 0 and porcentaje <= 100),
  primary key (vigencia_id, socio_id)
);
create index socios_porcentajes_socio_idx on public.socios_porcentajes (socio_id);

create table public.retiros_socios (
  id          uuid primary key default gen_random_uuid(),
  socio_id    uuid not null references public.socios (id),
  fecha       date not null,
  monto_pen   numeric(14,2) not null check (monto_pen > 0),
  metodo      public.payment_method not null check (metodo <> 'mixto'),
  nota        text check (length(nota) <= 500),
  creado_por  uuid references public.profiles (id),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index retiros_socios_socio_fecha_idx on public.retiros_socios (socio_id, fecha);
comment on table public.retiros_socios is 'Retiros de utilidades de cada socio (D45). Solo admin.';

-- ---------------------------------------------------------------- validación de una vigencia
create function public.validar_vigencia_socios(p_vigencia_id uuid) returns void
language plpgsql set search_path = '' as $$
declare
  v_desde     date;
  v_suma      numeric;
  v_principal record;
begin
  select vigente_desde into v_desde from public.socios_vigencias where id = p_vigencia_id;
  if not found then
    return;   -- vigencia borrada (sus porcentajes se borran en cascada)
  end if;

  select coalesce(sum(porcentaje), 0) into v_suma from public.socios_porcentajes where vigencia_id = p_vigencia_id;
  if v_suma <> 100 then
    raise exception 'Los porcentajes de los socios desde % suman % %%; deben sumar 100 %%.',
      to_char(v_desde, 'MM/YYYY'), to_char(v_suma, 'FM990.00');
  end if;

  select id, nombre into v_principal from public.socios where es_principal;
  if not found then
    raise exception 'Falta el socio principal: es quien recibe los céntimos del redondeo.';
  end if;
  if not exists (select 1 from public.socios_porcentajes
                 where vigencia_id = p_vigencia_id and socio_id = v_principal.id) then
    raise exception 'El socio principal (%) debe tener un porcentaje en la vigencia desde %.',
      v_principal.nombre, to_char(v_desde, 'MM/YYYY');
  end if;
end $$;

create function public.trg_validar_porcentajes_socios() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op in ('UPDATE', 'DELETE') then
    perform public.validar_vigencia_socios(old.vigencia_id);
  end if;
  if tg_op in ('INSERT', 'UPDATE') and (tg_op = 'INSERT' or new.vigencia_id <> old.vigencia_id) then
    perform public.validar_vigencia_socios(new.vigencia_id);
  end if;
  return null;
end $$;

create constraint trigger trg_validar_porcentajes_socios
  after insert or update or delete on public.socios_porcentajes
  deferrable initially deferred
  for each row execute function public.trg_validar_porcentajes_socios();

create function public.trg_validar_vigencia_socios() returns trigger
language plpgsql set search_path = '' as $$
begin
  perform public.validar_vigencia_socios(new.id);
  return null;
end $$;

create constraint trigger trg_validar_vigencia_socios
  after insert on public.socios_vigencias
  deferrable initially deferred
  for each row execute function public.trg_validar_vigencia_socios();

-- Cambiar el principal: todas las vigencias deben seguir incluyéndolo
create function public.trg_validar_principal_socios() returns trigger
language plpgsql set search_path = '' as $$
declare
  v record;
begin
  for v in select id from public.socios_vigencias loop
    perform public.validar_vigencia_socios(v.id);
  end loop;
  return null;
end $$;

create constraint trigger trg_validar_principal_socios
  after insert or update or delete on public.socios
  deferrable initially deferred
  for each row execute function public.trg_validar_principal_socios();

-- Siempre queda al menos una vigencia
create function public.guard_vigencia_socios_delete() returns trigger
language plpgsql set search_path = '' as $$
begin
  if (select count(*) from public.socios_vigencias) <= 1 then
    raise exception 'Debe quedar al menos una vigencia de porcentajes.';
  end if;
  return old;
end $$;

create trigger trg_guard_vigencia_socios_delete before delete on public.socios_vigencias
  for each row execute function public.guard_vigencia_socios_delete();

-- ---------------------------------------------------------------- retiros: creado_por y fecha
create function public.guard_retiro_socio() returns trigger
language plpgsql set search_path = '' as $$
begin
  -- RLS ya lo impide; esto solo evita que otro rol reciba «socio desactivado» (no ve la fila del socio)
  if not public.has_role('admin') then
    raise exception 'Solo un administrador registra retiros de socios.' using errcode = '42501';
  end if;
  if tg_op = 'INSERT' then
    new.creado_por := auth.uid();
    if not exists (select 1 from public.socios where id = new.socio_id and activo) then
      raise exception 'El socio está desactivado: no se le registran retiros.';
    end if;
  else
    new.creado_por := old.creado_por;
    new.created_at := old.created_at;
  end if;
  if new.fecha > public.fecha_lima() then
    raise exception 'La fecha del retiro no puede ser posterior a hoy.';
  end if;
  return new;
end $$;

create trigger trg_guard_retiro_socio before insert or update on public.retiros_socios
  for each row execute function public.guard_retiro_socio();
create trigger trg_updated_at before update on public.retiros_socios
  for each row execute function public.set_updated_at();
create trigger trg_updated_at before update on public.socios
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------- RPC: guardar una vigencia completa
-- p_porcentajes: [{"socio_id": "…", "porcentaje": 50}, …]. Crea la vigencia o reemplaza sus %.
-- Todo o nada; la validación corre al final de la RPC (mensaje inmediato) y también al confirmar.
create function public.guardar_vigencia_socios(p_vigente_desde date, p_porcentajes jsonb) returns uuid
language plpgsql set search_path = '' as $$
declare
  v_id uuid;
begin
  if not public.has_role('admin') then
    raise exception 'Solo un administrador configura el reparto entre socios.' using errcode = '42501';
  end if;
  if p_vigente_desde is null or extract(day from p_vigente_desde) <> 1 then
    raise exception 'La vigencia empieza el primer día de un mes.';
  end if;
  if p_porcentajes is null or jsonb_typeof(p_porcentajes) <> 'array' or jsonb_array_length(p_porcentajes) = 0 then
    raise exception 'Indica el porcentaje de cada socio.';
  end if;

  insert into public.socios_vigencias (vigente_desde) values (p_vigente_desde)
  on conflict (vigente_desde) do update set vigente_desde = excluded.vigente_desde
  returning id into v_id;

  delete from public.socios_porcentajes where vigencia_id = v_id;
  insert into public.socios_porcentajes (vigencia_id, socio_id, porcentaje)
  select v_id, x.socio_id, x.porcentaje
  from jsonb_to_recordset(p_porcentajes) as x(socio_id uuid, porcentaje numeric);

  perform public.validar_vigencia_socios(v_id);
  return v_id;
end $$;

-- ---------------------------------------------------------------- reparto mensual
create view public.v_reparto_mensual with (security_invoker = true) as
with meses as (
  select u.mes, u.ventas_pen, u.costo_landing_pen, u.gastos_pen, u.utilidad_neta_pen,
         coalesce(
           (select v.id from public.socios_vigencias v where v.vigente_desde <= u.mes
            order by v.vigente_desde desc limit 1),
           (select v.id from public.socios_vigencias v order by v.vigente_desde asc limit 1)) as vigencia_id
  from public.v_utilidad_mensual u
), filas as (
  select m.mes, m.ventas_pen, m.costo_landing_pen, m.gastos_pen, m.utilidad_neta_pen,
         sv.vigente_desde, s.id as socio_id, s.nombre as socio, s.es_principal, p.porcentaje,
         case when s.es_principal then null
              else trunc(m.utilidad_neta_pen * p.porcentaje / 100, 2) end as monto_no_principal
  from meses m
  join public.socios_vigencias sv on sv.id = m.vigencia_id
  join public.socios_porcentajes p on p.vigencia_id = m.vigencia_id
  join public.socios s on s.id = p.socio_id
)
select mes, vigente_desde, socio_id, socio, es_principal, porcentaje,
       ventas_pen, costo_landing_pen, gastos_pen, utilidad_neta_pen,
       case when es_principal
            then utilidad_neta_pen - coalesce(sum(monto_no_principal) over (partition by mes), 0)
            else monto_no_principal end as monto_pen
from filas;

comment on view public.v_reparto_mensual is
  'D45: lo que le toca a cada socio por mes de Lima (utilidad neta RN-23 × %). Céntimos al principal. Solo admin.';

-- ---------------------------------------------------------------- seguridad: solo admin
alter table public.socios             enable row level security;
alter table public.socios_vigencias   enable row level security;
alter table public.socios_porcentajes enable row level security;
alter table public.retiros_socios     enable row level security;

create policy "solo admin: socios" on public.socios for all to authenticated
  using ((select public.has_role('admin'))) with check ((select public.has_role('admin')));
create policy "solo admin: vigencias de socios" on public.socios_vigencias for all to authenticated
  using ((select public.has_role('admin'))) with check ((select public.has_role('admin')));
create policy "solo admin: porcentajes de socios" on public.socios_porcentajes for all to authenticated
  using ((select public.has_role('admin'))) with check ((select public.has_role('admin')));
create policy "solo admin: retiros de socios" on public.retiros_socios for all to authenticated
  using ((select public.has_role('admin'))) with check ((select public.has_role('admin')));

grant select, insert, update, delete on public.socios, public.socios_vigencias,
  public.socios_porcentajes, public.retiros_socios to authenticated;
grant all on public.socios, public.socios_vigencias, public.socios_porcentajes, public.retiros_socios to service_role;
revoke all on public.socios, public.socios_vigencias, public.socios_porcentajes, public.retiros_socios from anon;

grant select on public.v_reparto_mensual to authenticated, service_role;
revoke all on public.v_reparto_mensual from anon;

revoke execute on function public.validar_vigencia_socios(uuid) from public, anon;
revoke execute on function public.trg_validar_porcentajes_socios() from public, anon;
revoke execute on function public.trg_validar_vigencia_socios() from public, anon;
revoke execute on function public.trg_validar_principal_socios() from public, anon;
revoke execute on function public.guard_vigencia_socios_delete() from public, anon;
revoke execute on function public.guard_retiro_socio() from public, anon;
revoke execute on function public.guardar_vigencia_socios(date, jsonb) from public, anon;

-- ---------------------------------------------------------------- datos iniciales (decisión del cliente)
-- Jorge (principal) 50 % y Franco 50 %, desde el mes de la primera venta confirmada de esta BD
-- (o el mes actual si aún no hay ventas).
-- Una sola sentencia: los triggers diferidos validan al final de ella aunque psql corra en autocommit.
with s as (
  insert into public.socios (nombre, es_principal) values ('Jorge', true), ('Franco', false)
  returning id
), v as (
  insert into public.socios_vigencias (vigente_desde)
  select coalesce(
    (select date_trunc('month', min(confirmada_at) at time zone 'America/Lima')::date
     from public.sales_orders where estado = 'confirmada'),
    date_trunc('month', public.fecha_lima()::timestamp)::date)
  returning id
)
insert into public.socios_porcentajes (vigencia_id, socio_id, porcentaje)
select v.id, s.id, 50 from v cross join s;
