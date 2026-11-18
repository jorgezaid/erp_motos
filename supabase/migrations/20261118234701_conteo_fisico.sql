-- =============================================================================
-- Conteo físico por ubicación (D46)
--   · Se elige una ubicación y se escanean o pegan los VIN de las motos que están físicamente.
--   · La RPC registrar_conteo_fisico compara con lo que dice el sistema y guarda el conteo con
--     su fecha y usuario, y un ítem por VIN:
--       encontrada         escaneada y el sistema la tiene en esa ubicación
--       faltante           el sistema la tiene en esa ubicación (no vendida) y no se escaneó
--       en_otra_ubicacion  escaneada, pero el sistema la tiene en otra ubicación (o sin ubicación)
--       vendida            escaneada, pero el sistema la tiene vendida
--       no_registrada      escaneada y no existe en el sistema
--     Un VIN escaneado varias veces se guarda una vez, con `veces`.
--   · Solo es un registro: no cambia vehicle_inventory (ni ubicación ni estado). Sin costos.
--   · Ven y registran conteos admin, técnico y vendedor_tecnico (puede_taller()); solo el admin
--     borra un conteo hecho por error. Nadie los edita.
-- =============================================================================

create type public.resultado_conteo as enum
  ('encontrada', 'faltante', 'en_otra_ubicacion', 'vendida', 'no_registrada');

create table public.conteos_fisicos (
  id            uuid primary key default gen_random_uuid(),
  location_id   uuid not null references public.locations (id),
  contado_por   uuid references public.profiles (id),
  contado_at    timestamptz not null default now(),
  notas         text check (notas is null or length(notas) <= 500),
  esperadas     int not null check (esperadas >= 0),
  encontradas   int not null check (encontradas >= 0),
  faltantes     int not null check (faltantes >= 0),
  sobrantes     int not null check (sobrantes >= 0),   -- escaneadas que no cuadran
  escaneos      int not null check (escaneos >= 0)     -- lecturas, con repetidas
);

create index on public.conteos_fisicos (location_id, contado_at desc);
create index on public.conteos_fisicos (contado_at desc);

create table public.conteos_fisicos_items (
  id                 bigint generated always as identity primary key,
  conteo_id          uuid not null references public.conteos_fisicos (id) on delete cascade,
  vin                text not null check (length(vin) between 1 and 40),
  vehicle_id         uuid references public.vehicle_inventory (id) on delete set null,
  resultado          public.resultado_conteo not null,
  veces              int not null default 0 check (veces >= 0),  -- 0 = faltante (no se escaneó)
  -- Lo que decía el sistema al contar (foto: no cambia si la moto se mueve después)
  estado_sistema     public.vehicle_status,
  ubicacion_sistema  text,
  codigo_modelo      text,
  unique (conteo_id, vin)
);

create index on public.conteos_fisicos_items (conteo_id, resultado);

alter table public.conteos_fisicos enable row level security;
alter table public.conteos_fisicos_items enable row level security;

-- Lectura para taller; solo los escribe la RPC (security definer). El admin borra un conteo.
create policy "taller lee conteos" on public.conteos_fisicos for select to authenticated
  using ((select public.puede_taller()));
create policy "admin borra conteos" on public.conteos_fisicos for delete to authenticated
  using ((select public.has_role('admin')));
create policy "taller lee ítems de conteos" on public.conteos_fisicos_items for select to authenticated
  using ((select public.puede_taller()));

-- Como en el resto (D30): authenticated tiene los grants y el RLS decide (sin políticas de
-- insert ni update, nadie escribe directo: 0 filas o error de RLS)
grant select, insert, update, delete on public.conteos_fisicos, public.conteos_fisicos_items to authenticated;
grant all on public.conteos_fisicos, public.conteos_fisicos_items to service_role;
grant usage, select on sequence public.conteos_fisicos_items_id_seq to service_role;
revoke all on public.conteos_fisicos, public.conteos_fisicos_items from anon;
revoke all on sequence public.conteos_fisicos_items_id_seq from anon;

-- ---------------------------------------------------------------- RPC
-- p_vins: los VIN leídos, en cualquier formato (se normalizan como RN-03: mayúsculas, sin
-- espacios). Vacíos se ignoran. Máximo 1000 lecturas. Devuelve el id del conteo.
create function public.registrar_conteo_fisico(p_location_id uuid, p_vins text[], p_notas text default null)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_id     uuid;
  v_vins   text[];
  v_largo  text;
begin
  if not public.puede_taller() then
    raise exception 'Solo un administrador, un técnico o un vendedor + técnico registra conteos físicos.'
      using errcode = '42501';
  end if;
  if p_location_id is null or not exists (select 1 from public.locations where id = p_location_id and activo) then
    raise exception 'Elige una ubicación activa.';
  end if;
  if coalesce(cardinality(p_vins), 0) > 1000 then
    raise exception 'Un conteo admite como máximo 1000 lecturas. Divide el conteo.';
  end if;
  if p_notas is not null and length(btrim(p_notas)) > 500 then
    raise exception 'Las notas admiten como máximo 500 caracteres.';
  end if;

  v_vins := array(
    select regexp_replace(upper(x), '\s', '', 'g') from unnest(coalesce(p_vins, '{}')) x
    where regexp_replace(coalesce(x, ''), '\s', '', 'g') <> '');
  select x into v_largo from unnest(v_vins) x where length(x) > 40 limit 1;
  if found then
    raise exception 'La lectura «%…» no parece un VIN (más de 40 caracteres).', left(v_largo, 20);
  end if;

  insert into public.conteos_fisicos (location_id, contado_por, notas, esperadas, encontradas, faltantes, sobrantes, escaneos)
  values (p_location_id, auth.uid(), nullif(btrim(p_notas), ''), 0, 0, 0, 0, cardinality(v_vins))
  returning id into v_id;

  -- Escaneadas (una fila por VIN distinto)
  insert into public.conteos_fisicos_items
    (conteo_id, vin, vehicle_id, resultado, veces, estado_sistema, ubicacion_sistema, codigo_modelo)
  select v_id, e.vin, vi.id,
         case when vi.id is null then 'no_registrada'
              when vi.estado = 'vendido' then 'vendida'
              when vi.location_id = p_location_id then 'encontrada'
              else 'en_otra_ubicacion' end::public.resultado_conteo,
         e.veces, vi.estado, l.nombre, vm.codigo_modelo
  from (select x as vin, count(*)::int as veces from unnest(v_vins) x group by x) e
  left join public.vehicle_inventory vi on vi.vin_chasis = e.vin
  left join public.locations l on l.id = vi.location_id
  left join public.vehicle_models vm on vm.id = vi.model_id;

  -- Faltantes: el sistema las tiene aquí (no vendidas) y no se escanearon
  insert into public.conteos_fisicos_items
    (conteo_id, vin, vehicle_id, resultado, veces, estado_sistema, ubicacion_sistema, codigo_modelo)
  select v_id, vi.vin_chasis, vi.id, 'faltante', 0, vi.estado, l.nombre, vm.codigo_modelo
  from public.vehicle_inventory vi
  join public.locations l on l.id = vi.location_id
  join public.vehicle_models vm on vm.id = vi.model_id
  where vi.location_id = p_location_id and vi.estado <> 'vendido'
    and vi.vin_chasis <> all (v_vins);

  update public.conteos_fisicos c set
    encontradas = r.encontradas,
    faltantes   = r.faltantes,
    esperadas   = r.encontradas + r.faltantes,
    sobrantes   = r.sobrantes
  from (select count(*) filter (where resultado = 'encontrada')::int as encontradas,
               count(*) filter (where resultado = 'faltante')::int as faltantes,
               count(*) filter (where resultado in ('en_otra_ubicacion', 'vendida', 'no_registrada'))::int as sobrantes
        from public.conteos_fisicos_items where conteo_id = v_id) r
  where c.id = v_id;

  return v_id;
end $$;

comment on function public.registrar_conteo_fisico(uuid, text[], text) is
  'D46: guarda un conteo físico de una ubicación comparando los VIN leídos con el sistema. No cambia el inventario.';

revoke execute on function public.registrar_conteo_fisico(uuid, text[], text) from public, anon;
grant execute on function public.registrar_conteo_fisico(uuid, text[], text) to authenticated, service_role;
