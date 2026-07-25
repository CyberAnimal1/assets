begin;

create table if not exists public.rider_record_baselines (
  rider_id uuid primary key references public.riders(id) on delete cascade,
  owner_id uuid not null references auth.users(id) on delete cascade,
  historical_track_count integer not null default 0
    check (historical_track_count >= 0),
  track_baseline_effective_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner_id, rider_id)
);

create or replace function public.enforce_rider_record_baseline_owner()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (
    select 1
    from public.riders
    where id = new.rider_id
      and owner_id = new.owner_id
  ) then
    raise exception 'The rider does not belong to the baseline owner.';
  end if;
  return new;
end;
$$;

revoke execute on function public.enforce_rider_record_baseline_owner()
  from public, anon, authenticated;

drop trigger if exists enforce_rider_record_baseline_owner
  on public.rider_record_baselines;
create trigger enforce_rider_record_baseline_owner
before insert or update on public.rider_record_baselines
for each row execute function public.enforce_rider_record_baseline_owner();

alter table public.rider_record_baselines enable row level security;

drop policy if exists "Owners can read rider record baselines"
  on public.rider_record_baselines;
create policy "Owners can read rider record baselines"
  on public.rider_record_baselines
  for select
  to authenticated
  using ((select auth.uid()) = owner_id);

drop policy if exists "Owners can insert rider record baselines"
  on public.rider_record_baselines;
create policy "Owners can insert rider record baselines"
  on public.rider_record_baselines
  for insert
  to authenticated
  with check ((select auth.uid()) = owner_id);

drop policy if exists "Owners can update rider record baselines"
  on public.rider_record_baselines;
create policy "Owners can update rider record baselines"
  on public.rider_record_baselines
  for update
  to authenticated
  using ((select auth.uid()) = owner_id)
  with check ((select auth.uid()) = owner_id);

drop policy if exists "Owners can delete rider record baselines"
  on public.rider_record_baselines;
create policy "Owners can delete rider record baselines"
  on public.rider_record_baselines
  for delete
  to authenticated
  using ((select auth.uid()) = owner_id);

grant select, insert, update, delete
  on public.rider_record_baselines
  to authenticated;

alter table public.coasters
  add column if not exists counts_as_track boolean not null default true;

-- Zipper is a flat ride, not a coaster track. The explicit flag also allows
-- other non-track attractions to be classified without name-based UI logic.
update public.coasters
set counts_as_track = false
where lower(regexp_replace(btrim(name), '\s+', ' ', 'g')) = 'zipper';

commit;

-- The accepted cutoff is midnight at Kennywood on July 24, 2026:
-- 2026-07-24T00:00:00-04:00 (2026-07-24T04:00:00Z).
-- The authenticated Records loader and the manual Kennywood seed store that
-- cutoff on the exact Dennis and Derrick baseline rows.
