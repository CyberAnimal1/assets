-- MANUAL, IDEMPOTENT DATA REPAIR
-- Replace the UUID below with the authenticated Assets account owner_id.
-- Run the rider Records baseline migration before running this script.

begin;

do $seed$
declare
  target_owner uuid := '<AUTHENTICATED_USER_UUID>';
  target_visit_date timestamptz := '2026-07-24T12:00:00-04:00';
  target_visit_end timestamptz := '2026-07-24T23:59:59-04:00';
  baseline_cutoff timestamptz := '2026-07-24T00:00:00-04:00';
  target_names text[] := array[
    'Thunderbolt',
    'Steel Curtain',
    'Phantom’s Revenge',
    'Sky Rocket',
    'Exterminator'
  ];
  rider_ids uuid[];
  park_ids uuid[];
  visit_ids uuid[];
  coaster_ids uuid[];
  ride_ids uuid[];
  dennis_id uuid;
  derrick_id uuid;
  target_park_id uuid;
  target_visit_id uuid;
  target_coaster_id uuid;
  target_ride_id uuid;
  target_name text;
  ride_index integer := 0;
begin
  if to_regclass('public.rider_record_baselines') is null then
    raise exception
      'Run 20260725000000_add_rider_records_baselines.sql first.';
  end if;

  if not exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'coasters'
      and column_name = 'counts_as_track'
  ) then
    raise exception
      'The coasters.counts_as_track migration has not been applied.';
  end if;

  select array_agg(id)
  into rider_ids
  from public.riders
  where owner_id = target_owner
    and lower(
      regexp_replace(
        regexp_replace(btrim(name), '[’‘`´]', chr(39), 'g'),
        '\s+',
        ' ',
        'g'
      )
    ) = 'dennis';

  if coalesce(cardinality(rider_ids), 0) <> 1 then
    raise exception
      'Expected exactly one Dennis rider for owner %, found %.',
      target_owner,
      coalesce(cardinality(rider_ids), 0);
  end if;
  dennis_id := rider_ids[1];

  select array_agg(id)
  into rider_ids
  from public.riders
  where owner_id = target_owner
    and lower(
      regexp_replace(
        regexp_replace(btrim(name), '[’‘`´]', chr(39), 'g'),
        '\s+',
        ' ',
        'g'
      )
    ) = 'derrick';

  if coalesce(cardinality(rider_ids), 0) <> 1 then
    raise exception
      'Expected exactly one Derrick rider for owner %, found %.',
      target_owner,
      coalesce(cardinality(rider_ids), 0);
  end if;
  derrick_id := rider_ids[1];

  select array_agg(id)
  into park_ids
  from public.parks
  where owner_id = target_owner
    and lower(
      regexp_replace(
        regexp_replace(btrim(name), '[’‘`´]', chr(39), 'g'),
        '\s+',
        ' ',
        'g'
      )
    ) = 'kennywood';

  if coalesce(cardinality(park_ids), 0) = 0 then
    insert into public.parks (owner_id, name)
    values (target_owner, 'Kennywood')
    returning id into target_park_id;
  elsif cardinality(park_ids) = 1 then
    target_park_id := park_ids[1];
  else
    raise exception
      'Multiple normalized Kennywood parks exist for owner %. Resolve them before seeding.',
      target_owner;
  end if;

  select array_agg(id)
  into visit_ids
  from public.park_visits
  where owner_id = target_owner
    and park_id = target_park_id
    and visit_date >= '2026-07-24T00:00:00-04:00'::timestamptz
    and visit_date < '2026-07-25T00:00:00-04:00'::timestamptz;

  if coalesce(cardinality(visit_ids), 0) = 0 then
    insert into public.park_visits (
      owner_id,
      park_id,
      visit_date,
      ended_at
    )
    values (
      target_owner,
      target_park_id,
      target_visit_date,
      target_visit_end
    )
    returning id into target_visit_id;
  elsif cardinality(visit_ids) = 1 then
    target_visit_id := visit_ids[1];
    update public.park_visits
    set ended_at = coalesce(ended_at, target_visit_end)
    where owner_id = target_owner
      and id = target_visit_id;
  else
    raise exception
      'Multiple Kennywood visits exist on July 24, 2026 for owner %. Resolve them before seeding.',
      target_owner;
  end if;

  insert into public.visit_riders (owner_id, visit_id, rider_id)
  select target_owner, target_visit_id, target_rider.rider_id
  from unnest(array[dennis_id, derrick_id]) as target_rider(rider_id)
  where not exists (
    select 1
    from public.visit_riders existing
    where existing.owner_id = target_owner
      and existing.visit_id = target_visit_id
      and existing.rider_id = target_rider.rider_id
  );

  foreach target_name in array target_names loop
    ride_index := ride_index + 1;

    select array_agg(id)
    into coaster_ids
    from public.coasters
    where owner_id = target_owner
      and park_id = target_park_id
      and lower(
        regexp_replace(
          regexp_replace(btrim(name), '[’‘`´]', chr(39), 'g'),
          '\s+',
          ' ',
          'g'
        )
      ) = lower(
        regexp_replace(
          regexp_replace(btrim(target_name), '[’‘`´]', chr(39), 'g'),
          '\s+',
          ' ',
          'g'
        )
      );

    if coalesce(cardinality(coaster_ids), 0) = 0 then
      insert into public.coasters (
        owner_id,
        park_id,
        name,
        counts_as_track
      )
      values (
        target_owner,
        target_park_id,
        target_name,
        true
      )
      returning id into target_coaster_id;
    elsif cardinality(coaster_ids) = 1 then
      target_coaster_id := coaster_ids[1];
      update public.coasters
      set name = target_name,
          counts_as_track = true
      where owner_id = target_owner
        and id = target_coaster_id;
    else
      raise exception
        'Multiple normalized coaster rows exist for % at Kennywood.',
        target_name;
    end if;

    select array_agg(id)
    into ride_ids
    from public.ride_events
    where owner_id = target_owner
      and visit_id = target_visit_id
      and coaster_id = target_coaster_id;

    if coalesce(cardinality(ride_ids), 0) = 0 then
      insert into public.ride_events (
        owner_id,
        visit_id,
        coaster_id,
        ridden_at
      )
      values (
        target_owner,
        target_visit_id,
        target_coaster_id,
        target_visit_date + make_interval(mins => ride_index - 1)
      )
      returning id into target_ride_id;
    elsif cardinality(ride_ids) = 1 then
      target_ride_id := ride_ids[1];
    else
      raise exception
        'Multiple ride entries already exist for % on the target visit. No changes were committed.',
        target_name;
    end if;

    insert into public.ride_event_riders (
      owner_id,
      ride_event_id,
      rider_id
    )
    select target_owner, target_ride_id, target_rider.rider_id
    from unnest(array[dennis_id, derrick_id]) as target_rider(rider_id)
    where not exists (
      select 1
      from public.ride_event_riders existing
      where existing.owner_id = target_owner
        and existing.ride_event_id = target_ride_id
        and existing.rider_id = target_rider.rider_id
    );
  end loop;

  insert into public.rider_record_baselines (
    rider_id,
    owner_id,
    historical_track_count,
    track_baseline_effective_at,
    updated_at
  )
  values
    (dennis_id, target_owner, 160, baseline_cutoff, now()),
    (derrick_id, target_owner, 59, baseline_cutoff, now())
  on conflict (rider_id) do update
  set owner_id = excluded.owner_id,
      historical_track_count = excluded.historical_track_count,
      track_baseline_effective_at =
        excluded.track_baseline_effective_at,
      updated_at = now();
end
$seed$;

commit;

-- Verification: replace the same owner UUID before running these queries.
select
  visit.id as visit_id,
  park.name as park_name,
  visit.visit_date,
  visit.ended_at
from public.park_visits visit
join public.parks park on park.id = visit.park_id
where visit.owner_id = '<AUTHENTICATED_USER_UUID>'::uuid
  and lower(regexp_replace(btrim(park.name), '\s+', ' ', 'g')) = 'kennywood'
  and visit.visit_date >= '2026-07-24T00:00:00-04:00'::timestamptz
  and visit.visit_date < '2026-07-25T00:00:00-04:00'::timestamptz;

select
  coaster.name as coaster_name,
  ride.id as ride_event_id,
  array_agg(rider.name order by rider.name) as assigned_riders
from public.ride_events ride
join public.park_visits visit on visit.id = ride.visit_id
join public.parks park on park.id = visit.park_id
join public.coasters coaster on coaster.id = ride.coaster_id
join public.ride_event_riders assignment
  on assignment.ride_event_id = ride.id
join public.riders rider on rider.id = assignment.rider_id
where ride.owner_id = '<AUTHENTICATED_USER_UUID>'::uuid
  and lower(regexp_replace(btrim(park.name), '\s+', ' ', 'g')) = 'kennywood'
  and visit.visit_date >= '2026-07-24T00:00:00-04:00'::timestamptz
  and visit.visit_date < '2026-07-25T00:00:00-04:00'::timestamptz
group by coaster.name, ride.id
order by ride.ridden_at;
