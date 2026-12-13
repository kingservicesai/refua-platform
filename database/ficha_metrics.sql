alter table public.pacientes
  add column dispositivo_tipo text
  check (dispositivo_tipo in ('pulsera', 'sticker', 'tarjeta'));

create schema refua_metrics;
revoke all on schema refua_metrics from public;
grant usage on schema refua_metrics to anon, authenticated;

create table refua_metrics.ficha_events (
  device_code text not null references public.pacientes(id_codigo) on delete cascade,
  event_id uuid not null,
  kind text not null check (kind in ('opening', 'contact_tap')),
  occurred_at timestamptz not null default statement_timestamp(),
  primary key (device_code, kind, event_id)
);

create index ficha_events_by_time on refua_metrics.ficha_events (occurred_at);
alter table refua_metrics.ficha_events enable row level security;
revoke all on refua_metrics.ficha_events from public, anon, authenticated;
grant insert (device_code, event_id, kind) on refua_metrics.ficha_events to anon, authenticated;
grant select (device_code, kind, occurred_at) on refua_metrics.ficha_events to authenticated;

create policy record_active_ficha_event
  on refua_metrics.ficha_events for insert to anon, authenticated
  with check (exists (select 1 from public.get_ficha(device_code)));

create policy read_ficha_events_as_admin
  on refua_metrics.ficha_events for select to authenticated
  using (exists (select 1 from public.refua_admins where user_id = (select auth.uid())));

create function public.record_ficha_event(p_code text, p_event uuid, p_kind text)
returns void
language sql
security invoker
set search_path = ''
as $$
  insert into refua_metrics.ficha_events (device_code, event_id, kind)
  select p_code, p_event, p_kind
  where p_code ~ '^[A-Za-z0-9_-]{1,40}$' and p_event is not null
    and p_kind in ('opening', 'contact_tap')
  on conflict do nothing;
$$;

revoke all on function public.record_ficha_event(text, uuid, text) from public, anon, authenticated;
grant execute on function public.record_ficha_event(text, uuid, text) to anon, authenticated;

create function public.get_ficha_metrics(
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
    select id_codigo as code, dispositivo_tipo as type, estado as state,
      nullif(regexp_replace(upper(cedula), '[[:space:].-]', '', 'g'), '') as holder
    from public.pacientes
    where (p_type is null or coalesce(dispositivo_tipo, 'sin_clasificar') = p_type)
      and (p_code is null or id_codigo = p_code)
  ),
  events as (
    select e.device_code as code, e.kind, e.occurred_at
    from refua_metrics.ficha_events e
    join devices d on d.code = e.device_code
    where e.occurred_at >= (first_day::timestamp at time zone local_tz)
      and e.occurred_at < ((local_today + 1)::timestamp at time zone local_tz)
  ),
  by_day as (
    select (occurred_at at time zone local_tz)::date as day,
      count(*) filter (where kind = 'opening') as openings
    from events
    group by 1
  ),
  by_device as (
    select code, count(*) filter (where kind = 'opening') as openings,
      count(*) filter (where kind = 'contact_tap') as contact_taps,
      max(occurred_at) filter (where kind = 'opening') as last_opening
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

revoke all on function public.get_ficha_metrics(integer, text, text, integer) from public, anon, authenticated;
grant execute on function public.get_ficha_metrics(integer, text, text, integer) to authenticated;
