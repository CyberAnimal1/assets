-- MANUAL, IDEMPOTENT RIDER MERGE
-- Prerequisites:
--   1. Apply 20260725000000_add_rider_records_baselines.sql
--   2. Apply 20260725010000_add_rider_management_rpc.sql
-- Replace the UUID below with the authenticated Assets account owner_id.

begin;

select set_config(
  'request.jwt.claim.sub',
  '<AUTHENTICATED_USER_UUID>',
  true
);

do $merge$
declare
  target_owner uuid := '<AUTHENTICATED_USER_UUID>';
  source_ids uuid[];
  destination_ids uuid[];
  source_id uuid;
  destination_id uuid;
  source_name text;
  destination_name text;
  merge_pair text[];
begin
  foreach merge_pair slice 1 in array array[
    array['Dennis', 'Dennis G Jr'],
    array['Derrick', 'Derrick D S']
  ] loop
    source_name := merge_pair[1];
    destination_name := merge_pair[2];

    select array_agg(id)
    into source_ids
    from public.riders
    where owner_id = target_owner
      and lower(regexp_replace(btrim(name), '\s+', ' ', 'g')) =
        lower(regexp_replace(btrim(source_name), '\s+', ' ', 'g'));

    select array_agg(id)
    into destination_ids
    from public.riders
    where owner_id = target_owner
      and lower(regexp_replace(btrim(name), '\s+', ' ', 'g')) =
        lower(regexp_replace(btrim(destination_name), '\s+', ' ', 'g'));

    if coalesce(cardinality(destination_ids), 0) <> 1 then
      raise exception
        'Expected exactly one destination rider named %, found %.',
        destination_name,
        coalesce(cardinality(destination_ids), 0);
    end if;

    if coalesce(cardinality(source_ids), 0) = 0 then
      raise notice
        'Source rider % is already absent; % is unchanged.',
        source_name,
        destination_name;
      continue;
    elsif cardinality(source_ids) <> 1 then
      raise exception
        'Expected at most one source rider named %, found %.',
        source_name,
        cardinality(source_ids);
    end if;

    source_id := source_ids[1];
    destination_id := destination_ids[1];
    perform public.manage_owned_rider(
      source_id,
      'transfer',
      destination_id
    );
  end loop;
end
$merge$;

commit;

-- Verification: replace the same owner UUID.
select id, name
from public.riders
where owner_id = '<AUTHENTICATED_USER_UUID>'::uuid
order by name;

select
  rider.name,
  baseline.historical_track_count,
  baseline.track_baseline_effective_at,
  count(distinct visit_assignment.visit_id) as park_day_assignments,
  count(distinct ride_assignment.ride_event_id) as total_logged_rides
from public.riders rider
left join public.rider_record_baselines baseline
  on baseline.rider_id = rider.id
  and baseline.owner_id = rider.owner_id
left join public.visit_riders visit_assignment
  on visit_assignment.rider_id = rider.id
  and visit_assignment.owner_id = rider.owner_id
left join public.ride_event_riders ride_assignment
  on ride_assignment.rider_id = rider.id
  and ride_assignment.owner_id = rider.owner_id
where rider.owner_id = '<AUTHENTICATED_USER_UUID>'::uuid
  and lower(regexp_replace(btrim(rider.name), '\s+', ' ', 'g'))
    in ('dennis g jr', 'derrick d s')
group by
  rider.id,
  rider.name,
  baseline.historical_track_count,
  baseline.track_baseline_effective_at
order by rider.name;
