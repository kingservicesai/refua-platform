-- Approved allies may opt into a directory visible only to other approved allies.
create table public.ally_directory_opt_ins (
  user_id uuid primary key references public.ally_applications(user_id) on delete cascade,
  created_at timestamptz not null default now()
);
alter table public.ally_directory_opt_ins enable row level security;
revoke all on public.ally_directory_opt_ins from public, anon, authenticated;
grant select, insert, delete on public.ally_directory_opt_ins to authenticated;
create policy ally_directory_own_select on public.ally_directory_opt_ins
  for select to authenticated using (user_id = (select auth.uid()));
create policy ally_directory_own_insert on public.ally_directory_opt_ins
  for insert to authenticated with check (
    user_id = (select auth.uid()) and exists (
      select 1 from public.ally_applications a
      where a.user_id = (select auth.uid()) and a.status = 'approved'
    )
  );
create policy ally_directory_own_delete on public.ally_directory_opt_ins
  for delete to authenticated using (user_id = (select auth.uid()));

create function public.list_approved_allies()
returns table (profile_type text, display_name text, region text, institution text)
language sql stable security definer set search_path = '' as $$
  select a.profile_type, a.display_name, a.region, a.institution
  from public.ally_applications a
  join public.ally_directory_opt_ins d on d.user_id = a.user_id
  where a.status = 'approved'
    and exists (
      select 1 from public.ally_applications me
      where me.user_id = (select auth.uid()) and me.status = 'approved'
    )
  order by a.display_name
  limit 200;
$$;
revoke all on function public.list_approved_allies() from public, anon;
grant execute on function public.list_approved_allies() to authenticated;
