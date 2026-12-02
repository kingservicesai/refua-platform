-- Applied through Supabase's migration API. No patient grants are changed.
create table public.ally_applications (
 user_id uuid primary key references auth.users(id) on delete cascade,
 profile_type text not null check (profile_type in ('medico','paramedico','enfermero','centro','aseguradora')),
 display_name text not null check (length(btrim(display_name)) between 2 and 160),
 contact_name text not null check (length(btrim(contact_name)) between 2 and 160),
 region text not null check (length(btrim(region)) between 2 and 80),
 credential text not null check (length(btrim(credential)) between 2 and 100),
 institution text not null default '' check (length(institution)<=160),
 status text not null default 'pending' check (status in ('pending','requires_info','approved','rejected','suspended')),
 review_notes text not null default '' check(length(review_notes)<=1500),
 verification_source text not null default '' check(length(verification_source)<=500),
 reviewed_by uuid references auth.users(id), reviewed_at timestamptz,
 consent_version text not null check(consent_version='allies-2026-12-01'),
 created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
alter table public.ally_applications enable row level security;
revoke all on public.ally_applications from public, anon, authenticated;
grant select,delete on public.ally_applications to authenticated;
grant insert(user_id,profile_type,display_name,contact_name,region,credential,institution,consent_version) on public.ally_applications to authenticated;
grant update(profile_type,display_name,contact_name,region,credential,institution,status,review_notes,verification_source,consent_version) on public.ally_applications to authenticated;
create policy ally_read on public.ally_applications for select to authenticated using(user_id=(select auth.uid()) or exists(select 1 from public.refua_admins where user_id=(select auth.uid())));
create policy ally_insert on public.ally_applications for insert to authenticated with check(user_id=(select auth.uid()) and status='pending' and reviewed_by is null);
create policy ally_update on public.ally_applications for update to authenticated using(user_id=(select auth.uid()) or exists(select 1 from public.refua_admins where user_id=(select auth.uid()))) with check(user_id=(select auth.uid()) or exists(select 1 from public.refua_admins where user_id=(select auth.uid())));
create policy ally_delete on public.ally_applications for delete to authenticated using(user_id=(select auth.uid()) or exists(select 1 from public.refua_admins where user_id=(select auth.uid())));
create schema if not exists private;
create function private.guard_ally_application() returns trigger language plpgsql security invoker set search_path='' as $$
begin
 if exists(select 1 from public.refua_admins where user_id=(select auth.uid())) and old.user_id<>auth.uid() then
  if new.status<>'pending' and length(btrim(new.review_notes))<10 then raise exception 'Escribe el motivo de la decisión (mínimo 10 caracteres)'; end if;
  if new.status='approved' and length(btrim(new.verification_source))<10 then raise exception 'Registra la fuente de verificación'; end if;
  if (new.status,new.review_notes,new.verification_source) is distinct from (old.status,old.review_notes,old.verification_source) then new.reviewed_by=auth.uid();new.reviewed_at=now();end if;
 else
  if old.status not in ('pending','requires_info') then raise exception 'Solicitud cerrada: contacta con REFUA para modificarla';end if;
  if new.status<>old.status or new.review_notes<>old.review_notes or new.verification_source<>old.verification_source then raise exception 'No puedes modificar la revisión'; end if;
  new.status='pending';new.reviewed_by=null;new.reviewed_at=null;new.review_notes='';new.verification_source='';
 end if;
 new.updated_at=now();return new;
end $$;
revoke all on function private.guard_ally_application() from public;
create trigger ally_guard before update on public.ally_applications for each row execute function private.guard_ally_application();
create table public.ally_review_events (
 id bigint generated always as identity primary key, applicant_id uuid not null,
 actor_id uuid, status text not null, note text not null, source text not null,
 created_at timestamptz not null default now()
);
alter table public.ally_review_events enable row level security;
revoke all on public.ally_review_events from public,anon,authenticated;
grant select on public.ally_review_events to authenticated;
create policy ally_events_admin on public.ally_review_events for select to authenticated using(exists(select 1 from public.refua_admins where user_id=(select auth.uid())));
create function private.log_ally_review() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null then raise exception 'Authentication required';end if;
 if tg_op='DELETE' then
 insert into public.ally_review_events(applicant_id,actor_id,status,note,source) values(old.user_id,auth.uid(),'withdrawn','Solicitud retirada','');return old;
 end if;
 if tg_op='INSERT' or (new.status,new.review_notes,new.verification_source) is distinct from (old.status,old.review_notes,old.verification_source) then
 insert into public.ally_review_events(applicant_id,actor_id,status,note,source) values(new.user_id,auth.uid(),new.status,new.review_notes,new.verification_source);
 end if;
 return new;
end $$;
revoke all on function private.log_ally_review() from public;
create trigger ally_audit after insert or update or delete on public.ally_applications for each row execute function private.log_ally_review();
create index ally_application_status on public.ally_applications(status,created_at);
create index ally_review_applicant on public.ally_review_events(applicant_id,created_at);
