begin;

create or replace function public.rename_owned_rider(
  source_rider_id uuid,
  new_rider_name text
)
returns public.riders
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_owner uuid := (select auth.uid());
  clean_name text := regexp_replace(btrim(new_rider_name), '\s+', ' ', 'g');
  renamed public.riders;
begin
  if current_owner is null then
    raise exception 'Your session has expired. Sign in again.';
  end if;
  if clean_name = '' then
    raise exception 'Enter a rider name.';
  end if;
  if not exists (
    select 1
    from public.riders
    where id = source_rider_id
      and owner_id = current_owner
  ) then
    raise exception
      'The selected rider was not found or does not belong to this account.';
  end if;
  if exists (
    select 1
    from public.riders
    where owner_id = current_owner
      and id <> source_rider_id
      and lower(regexp_replace(btrim(name), '\s+', ' ', 'g')) =
        lower(clean_name)
  ) then
    raise exception 'A rider with that normalized name already exists.';
  end if;

  update public.riders
  set name = clean_name
  where id = source_rider_id
    and owner_id = current_owner
  returning * into renamed;

  return renamed;
end;
$$;

create or replace function public.manage_owned_rider(
  source_rider_id uuid,
  operation text,
  destination_rider_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_owner uuid := (select auth.uid());
  source_name text;
  destination_name text;
  unexpected_references text;
  source_baseline public.rider_record_baselines%rowtype;
  destination_baseline public.rider_record_baselines%rowtype;
  has_source_baseline boolean := false;
  has_destination_baseline boolean := false;
  inserted_visit_assignments integer := 0;
  deduplicated_visit_assignments integer := 0;
  inserted_ride_assignments integer := 0;
  deduplicated_ride_assignments integer := 0;
  removed_visit_assignments integer := 0;
  removed_ride_assignments integer := 0;
begin
  if current_owner is null then
    raise exception 'Your session has expired. Sign in again.';
  end if;
  if operation not in ('transfer', 'delete') then
    raise exception 'Unsupported rider-management operation.';
  end if;

  select name
  into source_name
  from public.riders
  where id = source_rider_id
    and owner_id = current_owner
  for update;
  if not found then
    raise exception
      'The source rider was not found or does not belong to this account.';
  end if;

  select string_agg(format('%I.%I', namespace.nspname, relation.relname), ', ')
  into unexpected_references
  from pg_catalog.pg_constraint foreign_key
  join pg_catalog.pg_class relation
    on relation.oid = foreign_key.conrelid
  join pg_catalog.pg_namespace namespace
    on namespace.oid = relation.relnamespace
  where foreign_key.contype = 'f'
    and foreign_key.confrelid = 'public.riders'::regclass
    and (namespace.nspname, relation.relname) not in (
      ('public', 'visit_riders'),
      ('public', 'ride_event_riders'),
      ('public', 'rider_record_baselines')
    );
  if unexpected_references is not null then
    raise exception
      'Rider transfer is blocked because additional rider-linked tables require review: %',
      unexpected_references;
  end if;

  if operation = 'transfer' then
    if destination_rider_id is null or destination_rider_id = source_rider_id then
      raise exception 'Choose a different destination rider.';
    end if;

    select name
    into destination_name
    from public.riders
    where id = destination_rider_id
      and owner_id = current_owner
    for update;
    if not found then
      raise exception
        'The destination rider was not found or does not belong to this account.';
    end if;

    select *
    into source_baseline
    from public.rider_record_baselines
    where rider_id = source_rider_id
      and owner_id = current_owner
    for update;
    has_source_baseline := found;

    select *
    into destination_baseline
    from public.rider_record_baselines
    where rider_id = destination_rider_id
      and owner_id = current_owner
    for update;
    has_destination_baseline := found;

    if (
      has_source_baseline
      and has_destination_baseline
      and source_baseline.historical_track_count > 0
      and destination_baseline.historical_track_count > 0
      and (
        source_baseline.historical_track_count <>
          destination_baseline.historical_track_count
        or source_baseline.track_baseline_effective_at is distinct from
          destination_baseline.track_baseline_effective_at
      )
    ) then
      raise exception using
        message = format(
          'Cannot safely merge historical baselines for %s and %s.',
          source_name,
          destination_name
        ),
        detail =
          'Both profiles have nonzero baseline metadata that is not identical. The totals were not added together and no records were changed.';
    end if;

    select count(*)
    into deduplicated_visit_assignments
    from public.visit_riders source_assignment
    where source_assignment.owner_id = current_owner
      and source_assignment.rider_id = source_rider_id
      and exists (
        select 1
        from public.visit_riders destination_assignment
        where destination_assignment.owner_id = current_owner
          and destination_assignment.visit_id = source_assignment.visit_id
          and destination_assignment.rider_id = destination_rider_id
      );

    insert into public.visit_riders (owner_id, visit_id, rider_id)
    select current_owner, source_assignment.visit_id, destination_rider_id
    from public.visit_riders source_assignment
    where source_assignment.owner_id = current_owner
      and source_assignment.rider_id = source_rider_id
      and not exists (
        select 1
        from public.visit_riders destination_assignment
        where destination_assignment.owner_id = current_owner
          and destination_assignment.visit_id = source_assignment.visit_id
          and destination_assignment.rider_id = destination_rider_id
      );
    get diagnostics inserted_visit_assignments = row_count;

    select count(*)
    into deduplicated_ride_assignments
    from public.ride_event_riders source_assignment
    where source_assignment.owner_id = current_owner
      and source_assignment.rider_id = source_rider_id
      and exists (
        select 1
        from public.ride_event_riders destination_assignment
        where destination_assignment.owner_id = current_owner
          and destination_assignment.ride_event_id =
            source_assignment.ride_event_id
          and destination_assignment.rider_id = destination_rider_id
      );

    insert into public.ride_event_riders (
      owner_id,
      ride_event_id,
      rider_id
    )
    select
      current_owner,
      source_assignment.ride_event_id,
      destination_rider_id
    from public.ride_event_riders source_assignment
    where source_assignment.owner_id = current_owner
      and source_assignment.rider_id = source_rider_id
      and not exists (
        select 1
        from public.ride_event_riders destination_assignment
        where destination_assignment.owner_id = current_owner
          and destination_assignment.ride_event_id =
            source_assignment.ride_event_id
          and destination_assignment.rider_id = destination_rider_id
      );
    get diagnostics inserted_ride_assignments = row_count;

    if has_source_baseline and (
      not has_destination_baseline
      or destination_baseline.historical_track_count = 0
    ) then
      insert into public.rider_record_baselines (
        rider_id,
        owner_id,
        historical_track_count,
        track_baseline_effective_at,
        updated_at
      )
      values (
        destination_rider_id,
        current_owner,
        source_baseline.historical_track_count,
        source_baseline.track_baseline_effective_at,
        now()
      )
      on conflict (rider_id) do update
      set owner_id = excluded.owner_id,
          historical_track_count = excluded.historical_track_count,
          track_baseline_effective_at =
            excluded.track_baseline_effective_at,
          updated_at = now();
    end if;

    delete from public.visit_riders
    where owner_id = current_owner
      and rider_id = source_rider_id;
    get diagnostics removed_visit_assignments = row_count;

    delete from public.ride_event_riders
    where owner_id = current_owner
      and rider_id = source_rider_id;
    get diagnostics removed_ride_assignments = row_count;

    delete from public.rider_record_baselines
    where owner_id = current_owner
      and rider_id = source_rider_id;
  else
    delete from public.visit_riders
    where owner_id = current_owner
      and rider_id = source_rider_id;
    get diagnostics removed_visit_assignments = row_count;

    delete from public.ride_event_riders
    where owner_id = current_owner
      and rider_id = source_rider_id;
    get diagnostics removed_ride_assignments = row_count;

    delete from public.rider_record_baselines
    where owner_id = current_owner
      and rider_id = source_rider_id;
  end if;

  delete from public.riders
  where id = source_rider_id
    and owner_id = current_owner;
  if not found then
    raise exception 'The source rider could not be deleted.';
  end if;

  return jsonb_build_object(
    'operation', operation,
    'sourceRiderId', source_rider_id,
    'sourceRiderName', source_name,
    'destinationRiderId', destination_rider_id,
    'destinationRiderName', destination_name,
    'insertedVisitAssignments', inserted_visit_assignments,
    'deduplicatedVisitAssignments', deduplicated_visit_assignments,
    'insertedRideAssignments', inserted_ride_assignments,
    'deduplicatedRideAssignments', deduplicated_ride_assignments,
    'removedVisitAssignments', removed_visit_assignments,
    'removedRideAssignments', removed_ride_assignments
  );
end;
$$;

revoke execute on function public.rename_owned_rider(uuid, text)
  from public, anon;
revoke execute on function public.manage_owned_rider(uuid, text, uuid)
  from public, anon;

grant execute on function public.rename_owned_rider(uuid, text)
  to authenticated;
grant execute on function public.manage_owned_rider(uuid, text, uuid)
  to authenticated;

commit;
