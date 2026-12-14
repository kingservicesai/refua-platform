alter table public.pacientes
  add column alergias_estado text check (alergias_estado in ('desconocidas', 'ninguna_conocida', 'declaradas')),
  add column revision_fecha timestamptz,
  add column revision_fuente text check (revision_fuente in ('titular', 'cuidador', 'profesional')),
  add column revision_confirmar boolean not null default false,
  add constraint pacientes_revision_completa check ((revision_fecha is null) = (revision_fuente is null));

create function refua_metrics.stamp_ficha_review() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.alergias_estado = 'declaradas' and nullif(btrim(new.alergias), '') is null then
    raise check_violation using message = 'Detalla las alergias declaradas.';
  end if;
  if new.alergias_estado in ('desconocidas', 'ninguna_conocida') and nullif(btrim(new.alergias), '') is not null then
    raise check_violation using message = 'El estado de alergias no coincide con el detalle registrado.';
  end if;

  if new.revision_confirmar then
    if new.revision_fuente is null then
      raise check_violation using message = 'Indica quién confirmó la información.';
    end if;
    new.revision_fecha := statement_timestamp();
  elsif tg_op = 'INSERT' then
    new.revision_fecha := null;
    new.revision_fuente := null;
  elsif row(new.nombre_completo, new.cedula, new.grupo_sanguineo, new.alergias_estado, new.alergias,
    new.patologias, new.medicacion, new.contacto_1_nombre, new.contacto_1_telefono, new.contacto_2_nombre,
    new.contacto_2_telefono, new.notas_rescate)
    is distinct from row(old.nombre_completo, old.cedula, old.grupo_sanguineo, old.alergias_estado, old.alergias,
    old.patologias, old.medicacion, old.contacto_1_nombre, old.contacto_1_telefono, old.contacto_2_nombre,
    old.contacto_2_telefono, old.notas_rescate) then
    new.revision_fecha := null;
    new.revision_fuente := null;
  else
    new.revision_fecha := old.revision_fecha;
    new.revision_fuente := old.revision_fuente;
  end if;
  new.revision_confirmar := false;
  return new;
end;
$$;
revoke all on function refua_metrics.stamp_ficha_review() from public, anon, authenticated;
create trigger stamp_ficha_review before insert or update on public.pacientes
for each row execute function refua_metrics.stamp_ficha_review();

create table public.refua_devices (
  id_codigo text primary key check (id_codigo ~ '^[A-Za-z0-9_-]{1,40}$'),
  ficha_codigo text not null references public.pacientes(id_codigo) on delete cascade,
  dispositivo_tipo text check (dispositivo_tipo in ('pulsera', 'sticker', 'tarjeta')),
  bloqueado boolean not null default false,
  check (id_codigo = ficha_codigo or dispositivo_tipo is not null)
);
create index refua_devices_by_ficha on public.refua_devices(ficha_codigo);

insert into public.refua_devices (id_codigo, ficha_codigo, dispositivo_tipo)
select id_codigo, id_codigo, dispositivo_tipo from public.pacientes;

alter table public.refua_devices enable row level security;
revoke all on public.refua_devices from public, anon, authenticated;
grant select on public.refua_devices to authenticated;
grant insert (id_codigo, ficha_codigo, dispositivo_tipo) on public.refua_devices to authenticated;
grant update (bloqueado) on public.refua_devices to authenticated;
create policy refua_devices_admin_read on public.refua_devices for select to authenticated
  using (exists (select 1 from public.refua_admins where user_id = (select auth.uid())));
create policy refua_devices_admin_add on public.refua_devices for insert to authenticated
  with check (id_codigo <> ficha_codigo and exists (select 1 from public.refua_admins where user_id = (select auth.uid())));
create policy refua_devices_admin_block on public.refua_devices for update to authenticated
  using (exists (select 1 from public.refua_admins where user_id = (select auth.uid())))
  with check (exists (select 1 from public.refua_admins where user_id = (select auth.uid())));

create function refua_metrics.sync_primary_device() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    insert into public.refua_devices (id_codigo, ficha_codigo, dispositivo_tipo)
      values (new.id_codigo, new.id_codigo, new.dispositivo_tipo);
  else
    update public.refua_devices set dispositivo_tipo = new.dispositivo_tipo
    where id_codigo = new.id_codigo and ficha_codigo = new.id_codigo;
  end if;
  return new;
end;
$$;
revoke all on function refua_metrics.sync_primary_device() from public, anon, authenticated;
create trigger sync_primary_device after insert or update of dispositivo_tipo on public.pacientes
for each row execute function refua_metrics.sync_primary_device();

create function refua_metrics.read_public_ficha(p_id text)
returns table (
  nombre_completo text, cedula text, grupo_sanguineo text, alergias text, patologias text,
  medicacion text, contacto_1_nombre text, contacto_1_telefono text, contacto_2_nombre text,
  contacto_2_telefono text, alergias_estado text, revision_fecha timestamptz, revision_fuente text
)
language sql stable security definer set search_path = '' as $$
  select p.nombre_completo,
    case when nullif(p.cedula, '') is not null then repeat('*', greatest(length(p.cedula) - 3, 0)) || right(p.cedula, 3) end,
    p.grupo_sanguineo, p.alergias, p.patologias, p.medicacion, p.contacto_1_nombre,
    p.contacto_1_telefono, p.contacto_2_nombre, p.contacto_2_telefono, p.alergias_estado,
    p.revision_fecha, p.revision_fuente
  from public.refua_devices d join public.pacientes p on p.id_codigo = d.ficha_codigo
  where d.id_codigo = p_id and not d.bloqueado and p.estado = 'activo';
$$;
revoke all on function refua_metrics.read_public_ficha(text) from public, anon, authenticated;
grant execute on function refua_metrics.read_public_ficha(text) to anon, authenticated, service_role;
grant usage on schema refua_metrics to service_role;

create or replace function public.get_ficha(p_id text)
returns table (
  nombre_completo text, cedula text, grupo_sanguineo text, alergias text, patologias text,
  medicacion text, contacto_1_nombre text, contacto_1_telefono text, contacto_2_nombre text, contacto_2_telefono text
)
language sql stable security invoker set search_path = '' as $$
  select f.nombre_completo, f.cedula, f.grupo_sanguineo, f.alergias, f.patologias,
    f.medicacion, f.contacto_1_nombre, f.contacto_1_telefono, f.contacto_2_nombre, f.contacto_2_telefono
  from refua_metrics.read_public_ficha(p_id) f;
$$;

create function public.get_ficha_v2(p_id text)
returns table (
  nombre_completo text, cedula text, grupo_sanguineo text, alergias text, patologias text,
  medicacion text, contacto_1_nombre text, contacto_1_telefono text, contacto_2_nombre text,
  contacto_2_telefono text, alergias_estado text, revision_fecha timestamptz, revision_fuente text
)
language sql stable security invoker set search_path = '' as $$
  select * from refua_metrics.read_public_ficha(p_id);
$$;
revoke all on function public.get_ficha_v2(text) from public, anon, authenticated;
grant execute on function public.get_ficha_v2(text) to anon, authenticated, service_role;

create table refua_metrics.ficha_practices (
  id uuid primary key default gen_random_uuid(),
  device_code text not null references public.refua_devices(id_codigo) on delete cascade,
  started_at timestamptz not null default statement_timestamp(),
  started_by uuid not null default auth.uid()
);
alter table refua_metrics.ficha_practices enable row level security;
revoke all on refua_metrics.ficha_practices from public, anon, authenticated;
grant insert (device_code), select on refua_metrics.ficha_practices to authenticated;
create policy ficha_practices_admin_read on refua_metrics.ficha_practices for select to authenticated
  using (exists (select 1 from public.refua_admins where user_id = (select auth.uid())));
create policy ficha_practices_admin_create on refua_metrics.ficha_practices for insert to authenticated
  with check (started_by = (select auth.uid())
    and exists (select 1 from public.refua_admins where user_id = (select auth.uid()))
    and exists (select 1 from public.get_ficha(device_code)));

create function public.start_ficha_practice(p_code text)
returns table (practice_id uuid, expires_at timestamptz)
language sql security invoker set search_path = '' as $$
  insert into refua_metrics.ficha_practices (device_code) values (p_code)
  returning id, started_at + interval '20 minutes';
$$;
revoke all on function public.start_ficha_practice(text) from public, anon, authenticated;
grant execute on function public.start_ficha_practice(text) to authenticated;

create function refua_metrics.practice_is_open(p_code text, p_practice uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from refua_metrics.ficha_practices
    where id = p_practice and device_code = p_code and started_at > now() - interval '20 minutes'
  );
$$;
revoke all on function refua_metrics.practice_is_open(text, uuid) from public, anon, authenticated;
grant execute on function refua_metrics.practice_is_open(text, uuid) to anon, authenticated;

create function public.ficha_practice_is_open(p_code text, p_practice uuid) returns boolean
language sql stable security invoker set search_path = '' as $$
  select refua_metrics.practice_is_open(p_code, p_practice);
$$;
revoke all on function public.ficha_practice_is_open(text, uuid) from public, anon, authenticated;
grant execute on function public.ficha_practice_is_open(text, uuid) to anon, authenticated;

alter table refua_metrics.ficha_events
  drop constraint ficha_events_device_code_fkey,
  add constraint ficha_events_device_code_fkey foreign key (device_code)
    references public.refua_devices(id_codigo) on delete cascade,
  add column practice_id uuid references refua_metrics.ficha_practices(id) on delete cascade;
create index ficha_events_practice_id on refua_metrics.ficha_events(practice_id) where practice_id is not null;
grant insert (practice_id) on refua_metrics.ficha_events to anon, authenticated;
grant select (practice_id) on refua_metrics.ficha_events to authenticated;
alter policy record_active_ficha_event on refua_metrics.ficha_events
  with check (exists (select 1 from public.get_ficha(device_code))
    and (practice_id is null or refua_metrics.practice_is_open(device_code, practice_id)));

create function public.record_ficha_practice(p_code text, p_event uuid, p_kind text, p_practice uuid)
returns void language sql security invoker set search_path = '' as $$
  insert into refua_metrics.ficha_events (device_code, event_id, kind, practice_id)
  select p_code, p_event, p_kind, p_practice
  where p_practice is not null and p_event is not null and p_kind in ('opening', 'contact_tap')
  on conflict do nothing;
$$;
revoke all on function public.record_ficha_practice(text, uuid, text, uuid) from public, anon, authenticated;
grant execute on function public.record_ficha_practice(text, uuid, text, uuid) to anon, authenticated;

create table public.refua_incidents (
  id uuid primary key default gen_random_uuid(),
  device_code text not null references public.refua_devices(id_codigo) on delete cascade,
  occurred_at timestamptz not null check (occurred_at <= now()),
  contact_confirmed boolean not null,
  created_at timestamptz not null default statement_timestamp(),
  created_by uuid not null default auth.uid()
);
create index refua_incidents_by_date on public.refua_incidents(occurred_at);
create index refua_incidents_by_device on public.refua_incidents(device_code);
alter table public.refua_incidents enable row level security;
revoke all on public.refua_incidents from public, anon, authenticated;
grant select on public.refua_incidents to authenticated;
grant insert (id, device_code, occurred_at, contact_confirmed) on public.refua_incidents to authenticated;
grant update (contact_confirmed) on public.refua_incidents to authenticated;
create policy refua_incidents_admin_read on public.refua_incidents for select to authenticated
  using (exists (select 1 from public.refua_admins where user_id = (select auth.uid())));
create policy refua_incidents_admin_create on public.refua_incidents for insert to authenticated
  with check (created_by = (select auth.uid())
    and exists (select 1 from public.refua_admins where user_id = (select auth.uid())));
create policy refua_incidents_admin_confirm on public.refua_incidents for update to authenticated
  using (exists (select 1 from public.refua_admins where user_id = (select auth.uid())))
  with check (exists (select 1 from public.refua_admins where user_id = (select auth.uid())));

create function public.get_ficha_review(p_filter text default 'pendientes', p_page integer default 0)
returns jsonb language plpgsql stable security invoker set search_path = '' as $$
declare result jsonb;
begin
  if not exists (select 1 from public.refua_admins where user_id = (select auth.uid())) then
    raise insufficient_privilege using message = 'Administración de REFUA requerida';
  end if;
  if p_filter is null or p_filter not in ('pendientes', 'todas', 'consentimiento', 'revision', 'tipo')
    or p_page is null or p_page not between 0 and 1000000 then
    raise invalid_parameter_value using message = 'Filtro de revisión inválido';
  end if;

  with fichas as (
    select p.id_codigo as code, p.estado as state, p.consentimiento_fecha is null as consent_missing,
      p.revision_fecha as checked_at,
      p.revision_fecha is null or p.revision_fecha < now() - interval '90 days' as review_due,
      d.dispositivo_tipo is null as type_missing
    from public.pacientes p left join public.refua_devices d on d.id_codigo = p.id_codigo
  ), filtered as (
    select * from fichas where
      p_filter = 'todas'
      or (p_filter = 'pendientes' and state = 'activo' and (consent_missing or review_due or type_missing))
      or (p_filter = 'consentimiento' and state = 'activo' and consent_missing)
      or (p_filter = 'revision' and state = 'activo' and review_due)
      or (p_filter = 'tipo' and state = 'activo' and type_missing)
  )
  select jsonb_build_object(
    'active', (select count(*) from fichas where state = 'activo'),
    'consent_missing', (select count(*) from fichas where state = 'activo' and consent_missing),
    'review_due', (select count(*) from fichas where state = 'activo' and review_due),
    'type_missing', (select count(*) from fichas where state = 'activo' and type_missing),
    'total', (select count(*) from filtered),
    'fichas', (select coalesce(jsonb_agg(to_jsonb(f) order by f.code), '[]'::jsonb) from
      (select * from filtered order by code offset p_page * 25 limit 25) f)
  ) into result;
  return result;
end;
$$;
revoke all on function public.get_ficha_review(text, integer) from public, anon, authenticated;
grant execute on function public.get_ficha_review(text, integer) to authenticated;

create or replace function public.get_ficha_metrics(
  p_days integer default 30,
  p_type text default null,
  p_code text default null,
  p_page integer default 0
)
returns jsonb
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  local_tz constant text := 'America/Caracas';
  local_today date := (now() at time zone local_tz)::date;
  first_day date;
  metrics jsonb;
begin
  if not exists (select 1 from public.refua_admins where user_id = (select auth.uid())) then
    raise insufficient_privilege using message = 'Administración de REFUA requerida';
  end if;

  if p_days is null or p_days not in (7, 30, 90)
    or p_page is null or p_page not between 0 and 1000000
    or (p_type is not null and p_type not in ('pulsera', 'sticker', 'tarjeta', 'sin_clasificar'))
    or (p_code is not null and p_code !~ '^[A-Za-z0-9_-]{1,40}$') then
    raise invalid_parameter_value using message = 'Filtros de estadísticas inválidos';
  end if;

  first_day := local_today - (p_days - 1);
  with devices as (
    select d.id_codigo as code, d.dispositivo_tipo as type,
      case when d.bloqueado then 'bloqueado' else p.estado end as state,
      nullif(regexp_replace(upper(p.cedula), '[[:space:].-]', '', 'g'), '') as holder
    from public.refua_devices d join public.pacientes p on p.id_codigo = d.ficha_codigo
    where (p_type is null or coalesce(d.dispositivo_tipo, 'sin_clasificar') = p_type)
      and (p_code is null or d.id_codigo = p_code)
  ),
  events as (
    select e.device_code as code, e.kind, e.occurred_at, e.practice_id
    from refua_metrics.ficha_events e
    join devices d on d.code = e.device_code
    where e.occurred_at >= (first_day::timestamp at time zone local_tz)
      and e.occurred_at < ((local_today + 1)::timestamp at time zone local_tz)
  ),
  by_day as (
    select (occurred_at at time zone local_tz)::date as day,
      count(*) filter (where kind = 'opening' and practice_id is null) as openings
    from events
    group by 1
  ),
  by_device as (
    select code, count(*) filter (where kind = 'opening' and practice_id is null) as openings,
      count(*) filter (where kind = 'contact_tap' and practice_id is null) as contact_taps,
      max(occurred_at) filter (where kind = 'opening' and practice_id is null) as last_opening
    from events
    group by code
  ),
  device_page as (
    select d.code, d.type, d.state, coalesce(b.openings, 0) as openings,
      coalesce(b.contact_taps, 0) as contact_taps, b.last_opening
    from devices d
    left join by_device b on b.code = d.code
    order by openings desc, d.code
    offset p_page * 25 limit 25
  )
  select jsonb_build_object(
    'active_ids', (select count(*) from devices where state = 'activo'),
    'active_holders', (select count(distinct holder) from devices where state = 'activo'),
    'active_without_document', (select count(*) from devices where state = 'activo' and holder is null),
    'openings', (select coalesce(sum(openings), 0) from by_device),
    'opened_ids', (select count(*) from by_device where openings > 0),
    'contact_taps', (select coalesce(sum(contact_taps), 0) from by_device),
    'practice_openings', (select count(*) from events where kind = 'opening' and practice_id is not null),
    'practice_contact_taps', (select count(*) from events where kind = 'contact_tap' and practice_id is not null),
    'incidents', (
      select count(*) from public.refua_incidents i join devices d on d.code = i.device_code
      where i.occurred_at >= (first_day::timestamp at time zone local_tz)
        and i.occurred_at < ((local_today + 1)::timestamp at time zone local_tz)
    ),
    'confirmed_contacts', (
      select count(*) from public.refua_incidents i join devices d on d.code = i.device_code
      where i.contact_confirmed and i.occurred_at >= (first_day::timestamp at time zone local_tz)
        and i.occurred_at < ((local_today + 1)::timestamp at time zone local_tz)
    ),
    'device_count', (select count(*) from devices),
    'days', (
      select jsonb_agg(jsonb_build_object('day', first_day + series.n, 'openings', coalesce(b.openings, 0)) order by series.n)
      from generate_series(0, p_days - 1) as series(n)
      left join by_day b on b.day = first_day + series.n
    ),
    'devices', (
      select coalesce(jsonb_agg(to_jsonb(d) order by d.openings desc, d.code), '[]'::jsonb)
      from device_page d
    )
  ) into metrics;
  return metrics;
end;
$$;

