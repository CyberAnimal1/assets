import { supabase } from "@/lib/supabase";

export type Rider = {
  id: string;
  owner_id: string;
  name: string;
  created_at: string;
};

export type Park = {
  id: string;
  owner_id: string;
  name: string;
  created_at: string;
};

export type ParkVisit = {
  id: string;
  owner_id: string;
  park_id: string;
  visit_date: string;
  ended_at: string | null;
};

export type ActiveVisit = {
  visit: ParkVisit;
  park: Park;
  riders: Rider[];
};

export type RideEvent = {
  id: string;
  ride_at: string;
  coasterName: string;
  riderNames: string[];
};

export type ActiveParkDayResult = {
  activeVisit: ActiveVisit | null;
  riderError: string | null;
};

export type HistoryEntry = {
  id: string;
  park_id: string;
  visit_date: string;
  park_name: string;
  rider_ids: string[];
  rider_names: string[];
  ride_count: number;
};

export type Summary = {
  parksVisited: number;
  coastersLogged: number;
  totalRides: number;
};

export type RiderRecord = {
  riderId: string;
  riderName: string;
  startingTrackCount: number;
  trackCount: number;
  totalRidesLogged: number;
  parkDayAssignments: number;
  baselineEffectiveAt: string | null;
};

export type RiderManagementResult = {
  operation: "transfer" | "delete";
  sourceRiderId: string;
  sourceRiderName: string;
  destinationRiderId: string | null;
  destinationRiderName: string | null;
  insertedVisitAssignments: number;
  deduplicatedVisitAssignments: number;
  insertedRideAssignments: number;
  deduplicatedRideAssignments: number;
  removedVisitAssignments: number;
  removedRideAssignments: number;
};

type RideEventRow = {
  id: string;
  ridden_at: string;
  coasters: Array<{ name: string }> | { name: string } | null;
  ride_event_riders: Array<{
    riders: Array<{ name: string }> | { name: string } | null;
  }>;
};

type RiderRecordBaselineRow = {
  rider_id: string;
  owner_id: string;
  historical_track_count: number;
  track_baseline_effective_at: string | null;
};

type RiderRecordAssignmentRow = {
  rider_id: string;
  ride_event_id: string;
  ride_events:
    | {
        id: string;
        ridden_at: string;
        coasters:
          | { name: string; counts_as_track: boolean }
          | Array<{ name: string; counts_as_track: boolean }>
          | null;
        park_visits:
          | {
              parks:
                | { name: string }
                | Array<{ name: string }>
                | null;
            }
          | Array<{
              parks:
                | { name: string }
                | Array<{ name: string }>
                | null;
            }>
          | null;
      }
    | Array<{
        id: string;
        ridden_at: string;
        coasters:
          | { name: string; counts_as_track: boolean }
          | Array<{ name: string; counts_as_track: boolean }>
          | null;
        park_visits:
          | {
              parks:
                | { name: string }
                | Array<{ name: string }>
                | null;
            }
          | Array<{
              parks:
                | { name: string }
                | Array<{ name: string }>
                | null;
            }>
          | null;
      }>
    | null;
};

const defaultRiderNames = ["Dennis", "Derrick"];
const acceptedHistoricalTrackCounts = new Map([
  ["dennis", 160],
  ["derrick", 59],
]);
const acceptedHistoricalBaselineCutoff = "2026-07-24T04:00:00.000Z";
const noHistoricalBaselineCutoff = "1970-01-01T00:00:00.000Z";

type DataErrorLike = {
  code?: unknown;
  details?: unknown;
  hint?: unknown;
  message?: unknown;
};

function normalize(value: string) {
  return value.trim().replace(/\s+/g, " ").toLocaleLowerCase();
}

function normalizeTrackIdentity(value: string) {
  return value
    .normalize("NFKC")
    .replace(/[’‘`´]/g, "'")
    .trim()
    .replace(/\s+/g, " ")
    .toLocaleLowerCase();
}

function isUuid(value: string) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
    value,
  );
}

function relationOne<T>(value: T | T[] | null | undefined): T | null {
  if (!value) {
    return null;
  }
  return Array.isArray(value) ? value[0] ?? null : value;
}

function relationMany<T>(value: T | T[] | null | undefined): T[] {
  if (!value) {
    return [];
  }
  return Array.isArray(value) ? value : [value];
}

function stringField(value: unknown) {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

export function formatDataError(error: unknown, fallback: string) {
  if (error instanceof Error) {
    return error.message;
  }
  if (!error || typeof error !== "object") {
    return fallback;
  }

  const candidate = error as DataErrorLike;
  const message = stringField(candidate.message);
  if (!message) {
    return fallback;
  }

  const code = stringField(candidate.code);
  const details = stringField(candidate.details);
  const hint = stringField(candidate.hint);
  return [
    code ? `[${code}] ${message}` : message,
    details ? `Details: ${details}` : null,
    hint ? `Hint: ${hint}` : null,
  ]
    .filter(Boolean)
    .join(" ");
}

export function logDataError(context: string, error: unknown) {
  const candidate =
    error && typeof error === "object" ? (error as DataErrorLike) : {};
  console.error(context, {
    code: candidate.code ?? null,
    message:
      candidate.message ??
      (error instanceof Error ? error.message : String(error)),
    details: candidate.details ?? null,
    hint: candidate.hint ?? null,
  });
}

export async function requireAuthenticatedOwner(expectedUserId: string) {
  const { data, error } = await supabase.auth.getSession();
  if (error) {
    throw error;
  }

  const sessionUserId = data.session?.user.id;
  if (!sessionUserId) {
    throw new Error("Your session has expired. Sign in again and retry.");
  }
  if (sessionUserId !== expectedUserId) {
    throw new Error(
      "The authenticated account changed. Return home and retry setup.",
    );
  }

  return sessionUserId;
}

export async function loadRiders(userId: string): Promise<Rider[]> {
  const { data, error } = await supabase
    .from("riders")
    .select("id, owner_id, name, created_at")
    .eq("owner_id", userId)
    .order("name", { ascending: true });

  if (error) {
    throw error;
  }

  return (data ?? []) as Rider[];
}

export async function ensureRiders(userId: string): Promise<Rider[]> {
  const existing = await loadRiders(userId);
  if (existing.length > 0) {
    return existing;
  }

  const { error } = await supabase.from("riders").insert(
    defaultRiderNames.map((name) => ({ owner_id: userId, name })),
  );
  if (error) {
    throw error;
  }

  return loadRiders(userId);
}

export async function createRider(
  userId: string,
  name: string,
): Promise<Rider> {
  await requireAuthenticatedOwner(userId);
  const cleanName = name.trim().replace(/\s+/g, " ");
  const existing = (await loadRiders(userId)).find(
    (rider) => normalize(rider.name) === normalize(cleanName),
  );
  if (existing) {
    return existing;
  }

  const { data, error } = await supabase
    .from("riders")
    .insert({ owner_id: userId, name: cleanName })
    .select("id, owner_id, name, created_at")
    .single();

  if (error) {
    throw error;
  }
  return data as Rider;
}

export async function loadActiveParkDay(
  userId: string,
  requestedVisitId?: string | null,
): Promise<ActiveParkDayResult> {
  await requireAuthenticatedOwner(userId);
  if (requestedVisitId && !isUuid(requestedVisitId)) {
    return { activeVisit: null, riderError: null };
  }

  let visitQuery = supabase
    .from("park_visits")
    .select("id, owner_id, park_id, visit_date, ended_at")
    .eq("owner_id", userId)
    .is("ended_at", null);

  if (requestedVisitId) {
    visitQuery = visitQuery.eq("id", requestedVisitId);
  } else {
    visitQuery = visitQuery
      .order("visit_date", { ascending: false })
      .order("id", { ascending: false })
      .limit(1);
  }

  const { data, error } = await visitQuery.maybeSingle();

  if (error) {
    logDataError("Active park-day core query failed", error);
    throw error;
  }
  if (!data) {
    return { activeVisit: null, riderError: null };
  }

  const visit = data as ParkVisit;
  const { data: parkData, error: parkError } = await supabase
    .from("parks")
    .select("id, owner_id, name, created_at")
    .eq("owner_id", userId)
    .eq("id", visit.park_id)
    .maybeSingle();

  if (parkError) {
    logDataError("Active park-day park query failed", parkError);
    throw parkError;
  }
  if (!parkData) {
    throw new Error(
      "The active park day exists, but its park record is unavailable. Check the park record and its access policy.",
    );
  }

  let riders: Rider[] = [];
  let riderError: string | null = null;
  const { data: assignmentData, error: assignmentError } = await supabase
    .from("visit_riders")
    .select("rider_id")
    .eq("owner_id", userId)
    .eq("visit_id", visit.id);

  if (assignmentError) {
    logDataError("Active park-day rider-assignment query failed", assignmentError);
    riderError = formatDataError(
      assignmentError,
      "The riders assigned to this park day could not be loaded.",
    );
  } else {
    const riderIds = (assignmentData ?? []).map(
      (row) => (row as { rider_id: string }).rider_id,
    );
    if (riderIds.length > 0) {
      const { data: riderData, error: ridersError } = await supabase
        .from("riders")
        .select("id, owner_id, name, created_at")
        .eq("owner_id", userId)
        .in("id", riderIds)
        .order("name", { ascending: true });
      if (ridersError) {
        logDataError("Active park-day riders query failed", ridersError);
        riderError = formatDataError(
          ridersError,
          "The assigned rider records could not be loaded.",
        );
      } else {
        riders = (riderData ?? []) as Rider[];
      }
    }
  }

  return {
    activeVisit: {
      visit,
      park: parkData as Park,
      riders,
    },
    riderError,
  };
}

export async function loadActiveVisit(
  userId: string,
  requestedVisitId?: string | null,
): Promise<ActiveVisit | null> {
  return (await loadActiveParkDay(userId, requestedVisitId)).activeVisit;
}

export async function loadRideEvents(
  userId: string,
  visitId: string,
): Promise<RideEvent[]> {
  const { data, error } = await supabase
    .from("ride_events")
    .select(
      "id, ridden_at, coasters(name), ride_event_riders(riders(name))",
    )
    .eq("owner_id", userId)
    .eq("visit_id", visitId)
    .order("ridden_at", { ascending: false });

  if (error) {
    logDataError("Active park-day ride-history query failed", error);
    throw error;
  }

  return ((data ?? []) as unknown as RideEventRow[]).map((row) => ({
    id: row.id,
    ride_at: row.ridden_at,
    coasterName: relationOne(row.coasters)?.name ?? "Unknown coaster",
    riderNames: row.ride_event_riders.flatMap((item) =>
      relationMany(item.riders).map((rider) => rider.name),
    ),
  }));
}

export async function loadCompletedVisits(
  userId: string,
  loadAll = false,
): Promise<HistoryEntry[]> {
  let query = supabase
    .from("park_visits")
    .select("id, park_id, visit_date, parks(name), visit_riders(rider_id, riders(name))")
    .eq("owner_id", userId)
    .not("ended_at", "is", null)
    .order("visit_date", { ascending: false });

  if (!loadAll) {
    query = query.limit(3);
  }

  const { data, error } = await query;
  if (error) {
    throw error;
  }

  type VisitRow = {
    id: string;
    park_id: string;
    visit_date: string;
    parks: Array<{ name: string }> | { name: string } | null;
    visit_riders: Array<{
      rider_id: string;
      riders: Array<{ name: string }> | { name: string } | null;
    }>;
  };

  const visits = (data ?? []) as unknown as VisitRow[];
  const ids = visits.map((visit) => visit.id);
  const counts = new Map<string, number>();

  if (ids.length > 0) {
    const { data: rideRows, error: rideError } = await supabase
      .from("ride_events")
      .select("visit_id")
      .eq("owner_id", userId)
      .in("visit_id", ids);
    if (rideError) {
      throw rideError;
    }
    for (const row of rideRows ?? []) {
      const visitId = (row as { visit_id: string }).visit_id;
      counts.set(visitId, (counts.get(visitId) ?? 0) + 1);
    }
  }

  return visits.map((visit) => ({
    id: visit.id,
    park_id: visit.park_id,
    visit_date: visit.visit_date,
    park_name: relationOne(visit.parks)?.name ?? "Unknown park",
    rider_ids: visit.visit_riders.map((item) => item.rider_id),
    rider_names: visit.visit_riders.flatMap((item) =>
      relationMany(item.riders).map((rider) => rider.name),
    ),
    ride_count: counts.get(visit.id) ?? 0,
  }));
}

export async function loadRiderRecords(
  userId: string,
): Promise<RiderRecord[]> {
  await requireAuthenticatedOwner(userId);
  const riders = await loadRiders(userId);
  if (riders.length === 0) {
    return [];
  }

  const { data: existingBaselineData, error: baselineQueryError } =
    await supabase
      .from("rider_record_baselines")
      .select(
        "rider_id, owner_id, historical_track_count, track_baseline_effective_at",
      )
      .eq("owner_id", userId);
  if (baselineQueryError) {
    throw baselineQueryError;
  }

  const existingBaselines = (existingBaselineData ??
    []) as RiderRecordBaselineRow[];
  const existingRiderIds = new Set(
    existingBaselines.map((baseline) => baseline.rider_id),
  );
  const missingBaselines = riders
    .filter((rider) => !existingRiderIds.has(rider.id))
    .map((rider) => {
      const historicalTrackCount =
        acceptedHistoricalTrackCounts.get(normalize(rider.name)) ?? 0;
      return {
        rider_id: rider.id,
        owner_id: userId,
        historical_track_count: historicalTrackCount,
        track_baseline_effective_at:
          historicalTrackCount > 0
            ? acceptedHistoricalBaselineCutoff
            : noHistoricalBaselineCutoff,
      };
    });

  const correctedHistoricalBaselines = riders.flatMap((rider) => {
    const acceptedTrackCount = acceptedHistoricalTrackCounts.get(
      normalize(rider.name),
    );
    const existing = existingBaselines.find(
      (baseline) => baseline.rider_id === rider.id,
    );
    if (
      acceptedTrackCount === undefined ||
      !existing ||
      (existing.historical_track_count === acceptedTrackCount &&
        existing.track_baseline_effective_at &&
        new Date(existing.track_baseline_effective_at).getTime() ===
          new Date(acceptedHistoricalBaselineCutoff).getTime())
    ) {
      return [];
    }
    return [
      {
        rider_id: rider.id,
        owner_id: userId,
        historical_track_count: acceptedTrackCount,
        track_baseline_effective_at: acceptedHistoricalBaselineCutoff,
      },
    ];
  });

  const baselineUpserts = [
    ...missingBaselines,
    ...correctedHistoricalBaselines,
  ];
  if (baselineUpserts.length > 0) {
    const { error: baselineInsertError } = await supabase
      .from("rider_record_baselines")
      .upsert(baselineUpserts, {
        onConflict: "rider_id",
      });
    if (baselineInsertError) {
      throw baselineInsertError;
    }
  }

  const { data: baselineData, error: refreshedBaselineError } = await supabase
    .from("rider_record_baselines")
    .select(
      "rider_id, owner_id, historical_track_count, track_baseline_effective_at",
    )
    .eq("owner_id", userId)
    .in(
      "rider_id",
      riders.map((rider) => rider.id),
    );
  if (refreshedBaselineError) {
    throw refreshedBaselineError;
  }

  const baselines = (baselineData ?? []) as RiderRecordBaselineRow[];
  const baselineByRider = new Map(
    baselines.map((baseline) => [baseline.rider_id, baseline]),
  );

  const { data: assignmentData, error: assignmentError } = await supabase
    .from("ride_event_riders")
    .select(
      "rider_id, ride_event_id, ride_events(id, ridden_at, coasters(name, counts_as_track), park_visits(parks(name)))",
    )
    .eq("owner_id", userId)
    .in(
      "rider_id",
      riders.map((rider) => rider.id),
    );
  if (assignmentError) {
    throw assignmentError;
  }

  const rideIdsByRider = new Map<string, Set<string>>();
  const trackKeysByRider = new Map<string, Set<string>>();
  const visitIdsByRider = new Map<string, Set<string>>();

  const { data: visitAssignmentData, error: visitAssignmentError } =
    await supabase
      .from("visit_riders")
      .select("rider_id, visit_id")
      .eq("owner_id", userId)
      .in(
        "rider_id",
        riders.map((rider) => rider.id),
      );
  if (visitAssignmentError) {
    throw visitAssignmentError;
  }
  for (const row of visitAssignmentData ?? []) {
    const assignment = row as { rider_id: string; visit_id: string };
    const visitIds =
      visitIdsByRider.get(assignment.rider_id) ?? new Set<string>();
    visitIds.add(assignment.visit_id);
    visitIdsByRider.set(assignment.rider_id, visitIds);
  }

  for (const assignment of (assignmentData ??
    []) as unknown as RiderRecordAssignmentRow[]) {
    const ride = relationOne(assignment.ride_events);
    if (!ride) {
      continue;
    }

    const riderRideIds =
      rideIdsByRider.get(assignment.rider_id) ?? new Set<string>();
    riderRideIds.add(assignment.ride_event_id);
    rideIdsByRider.set(assignment.rider_id, riderRideIds);

    const baseline = baselineByRider.get(assignment.rider_id);
    if (
      !baseline?.track_baseline_effective_at ||
      new Date(ride.ridden_at).getTime() <=
        new Date(baseline.track_baseline_effective_at).getTime()
    ) {
      continue;
    }

    const coaster = relationOne(ride.coasters);
    const visit = relationOne(ride.park_visits);
    const park = relationOne(visit?.parks);
    if (!coaster?.counts_as_track || !coaster.name || !park?.name) {
      continue;
    }

    const trackKeys =
      trackKeysByRider.get(assignment.rider_id) ?? new Set<string>();
    trackKeys.add(
      `${normalizeTrackIdentity(park.name)}\u0000${normalizeTrackIdentity(
        coaster.name,
      )}`,
    );
    trackKeysByRider.set(assignment.rider_id, trackKeys);
  }

  return riders.map((rider) => {
    const baseline = baselineByRider.get(rider.id);
    const startingTrackCount = baseline?.historical_track_count ?? 0;
    return {
      riderId: rider.id,
      riderName: rider.name,
      startingTrackCount,
      trackCount:
        startingTrackCount + (trackKeysByRider.get(rider.id)?.size ?? 0),
      totalRidesLogged: rideIdsByRider.get(rider.id)?.size ?? 0,
      parkDayAssignments: visitIdsByRider.get(rider.id)?.size ?? 0,
      baselineEffectiveAt:
        baseline?.track_baseline_effective_at ?? null,
    };
  });
}

export async function renameRider(
  userId: string,
  riderId: string,
  name: string,
): Promise<Rider> {
  await requireAuthenticatedOwner(userId);
  const { data, error } = await supabase.rpc("rename_owned_rider", {
    source_rider_id: riderId,
    new_rider_name: name,
  });
  if (error) {
    throw error;
  }
  return data as Rider;
}

export async function manageRider({
  userId,
  sourceRiderId,
  operation,
  destinationRiderId = null,
}: {
  userId: string;
  sourceRiderId: string;
  operation: "transfer" | "delete";
  destinationRiderId?: string | null;
}): Promise<RiderManagementResult> {
  await requireAuthenticatedOwner(userId);
  const { data, error } = await supabase.rpc("manage_owned_rider", {
    source_rider_id: sourceRiderId,
    operation,
    destination_rider_id: destinationRiderId,
  });
  if (error) {
    throw error;
  }
  return data as RiderManagementResult;
}

async function requireOwnedVisit(userId: string, visitId: string) {
  await requireAuthenticatedOwner(userId);
  if (!isUuid(visitId)) {
    throw new Error("The selected park day is invalid.");
  }

  const { data, error } = await supabase
    .from("park_visits")
    .select("id, owner_id, park_id, visit_date, ended_at")
    .eq("owner_id", userId)
    .eq("id", visitId)
    .maybeSingle();

  if (error) {
    throw error;
  }
  if (!data) {
    throw new Error(
      "This park day was not found or does not belong to the authenticated account.",
    );
  }

  return data as ParkVisit;
}

export async function verifyVisitOwnership(
  userId: string,
  visitId: string,
) {
  await requireOwnedVisit(userId, visitId);
}

export async function updateParkDay({
  userId,
  visitId,
  parkName,
  visitDate,
  riderIds,
}: {
  userId: string;
  visitId: string;
  parkName: string;
  visitDate: string;
  riderIds: string[];
}) {
  const cleanParkName = parkName.trim().replace(/\s+/g, " ");
  const uniqueRiderIds = [...new Set(riderIds)];
  if (!cleanParkName) {
    throw new Error("Enter a park name.");
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(visitDate)) {
    throw new Error("Choose a valid visit date.");
  }
  if (uniqueRiderIds.length === 0) {
    throw new Error("Select at least one rider.");
  }

  await requireOwnedVisit(userId, visitId);

  const { data: ownedRiders, error: riderValidationError } = await supabase
    .from("riders")
    .select("id")
    .eq("owner_id", userId)
    .in("id", uniqueRiderIds);
  if (riderValidationError) {
    throw riderValidationError;
  }
  if ((ownedRiders ?? []).length !== uniqueRiderIds.length) {
    throw new Error(
      "One or more selected riders do not belong to the authenticated account.",
    );
  }

  const { data: parkRows, error: parkQueryError } = await supabase
    .from("parks")
    .select("id, owner_id, name, created_at")
    .eq("owner_id", userId);
  if (parkQueryError) {
    throw parkQueryError;
  }

  let park = ((parkRows ?? []) as Park[]).find(
    (candidate) => normalize(candidate.name) === normalize(cleanParkName),
  );
  if (!park) {
    const { data, error } = await supabase
      .from("parks")
      .insert({ owner_id: userId, name: cleanParkName })
      .select("id, owner_id, name, created_at")
      .single();
    if (error) {
      throw error;
    }
    park = data as Park;
  }

  const { data: existingAssignments, error: assignmentQueryError } =
    await supabase
      .from("visit_riders")
      .select("rider_id")
      .eq("owner_id", userId)
      .eq("visit_id", visitId);
  if (assignmentQueryError) {
    throw assignmentQueryError;
  }

  const existingIds = new Set(
    (existingAssignments ?? []).map(
      (row) => (row as { rider_id: string }).rider_id,
    ),
  );
  const removedIds = [...existingIds].filter(
    (riderId) => !uniqueRiderIds.includes(riderId),
  );
  const addedIds = uniqueRiderIds.filter(
    (riderId) => !existingIds.has(riderId),
  );

  if (removedIds.length > 0) {
    const { error } = await supabase
      .from("visit_riders")
      .delete()
      .eq("owner_id", userId)
      .eq("visit_id", visitId)
      .in("rider_id", removedIds);
    if (error) {
      throw error;
    }
  }

  if (addedIds.length > 0) {
    const { error } = await supabase.from("visit_riders").insert(
      addedIds.map((riderId) => ({
        owner_id: userId,
        visit_id: visitId,
        rider_id: riderId,
      })),
    );
    if (error) {
      throw error;
    }
  }

  const visitTimestamp = new Date(
    `${visitDate}T12:00:00.000Z`,
  ).toISOString();
  const { error: updateError } = await supabase
    .from("park_visits")
    .update({
      park_id: park.id,
      visit_date: visitTimestamp,
    })
    .eq("owner_id", userId)
    .eq("id", visitId);
  if (updateError) {
    throw updateError;
  }
}

export async function deleteParkDay(userId: string, visitId: string) {
  await requireOwnedVisit(userId, visitId);

  const { data: rideRows, error: rideQueryError } = await supabase
    .from("ride_events")
    .select("id")
    .eq("owner_id", userId)
    .eq("visit_id", visitId);
  if (rideQueryError) {
    throw rideQueryError;
  }

  const rideIds = (rideRows ?? []).map(
    (row) => (row as { id: string }).id,
  );
  if (rideIds.length > 0) {
    const { error: riderLogError } = await supabase
      .from("ride_event_riders")
      .delete()
      .eq("owner_id", userId)
      .in("ride_event_id", rideIds);
    if (riderLogError) {
      throw riderLogError;
    }

    const { error: rideError } = await supabase
      .from("ride_events")
      .delete()
      .eq("owner_id", userId)
      .eq("visit_id", visitId);
    if (rideError) {
      throw rideError;
    }
  }

  const { error: assignmentError } = await supabase
    .from("visit_riders")
    .delete()
    .eq("owner_id", userId)
    .eq("visit_id", visitId);
  if (assignmentError) {
    throw assignmentError;
  }

  const { error: visitError } = await supabase
    .from("park_visits")
    .delete()
    .eq("owner_id", userId)
    .eq("id", visitId);
  if (visitError) {
    throw visitError;
  }
}

export async function loadSummary(userId: string): Promise<Summary> {
  const [visitsResult, ridesResult] = await Promise.all([
    supabase
      .from("park_visits")
      .select("park_id")
      .eq("owner_id", userId),
    supabase
      .from("ride_events")
      .select("id, coaster_id")
      .eq("owner_id", userId),
  ]);

  if (visitsResult.error) {
    throw visitsResult.error;
  }
  if (ridesResult.error) {
    throw ridesResult.error;
  }

  return {
    parksVisited: new Set(
      (visitsResult.data ?? []).map(
        (row) => (row as { park_id: string }).park_id,
      ),
    ).size,
    coastersLogged: new Set(
      (ridesResult.data ?? []).map(
        (row) => (row as { coaster_id: string }).coaster_id,
      ),
    ).size,
    totalRides: ridesResult.data?.length ?? 0,
  };
}

export async function createParkDay({
  userId,
  parkName,
  riderIds,
}: {
  userId: string;
  parkName: string;
  riderIds: string[];
}): Promise<string> {
  await requireAuthenticatedOwner(userId);
  const active = await loadActiveVisit(userId);
  if (active) {
    await assignVisitRiders(userId, active.visit.id, riderIds);
    return active.visit.id;
  }

  const cleanParkName = parkName.trim().replace(/\s+/g, " ");
  const { data: parkRows, error: parkQueryError } = await supabase
    .from("parks")
    .select("id, owner_id, name, created_at")
    .eq("owner_id", userId);
  if (parkQueryError) {
    throw parkQueryError;
  }

  let park = ((parkRows ?? []) as Park[]).find(
    (candidate) => normalize(candidate.name) === normalize(cleanParkName),
  );

  if (!park) {
    const { data, error } = await supabase
      .from("parks")
      .insert({ owner_id: userId, name: cleanParkName })
      .select("id, owner_id, name, created_at")
      .single();
    if (error) {
      throw error;
    }
    park = data as Park;
  }

  const { data: visitData, error: visitError } = await supabase
    .from("park_visits")
    .insert({
      owner_id: userId,
      park_id: park.id,
      visit_date: new Date().toISOString(),
      ended_at: null,
    })
    .select("id")
    .single();
  if (visitError) {
    throw visitError;
  }

  const visitId = (visitData as { id: string }).id;
  const { error: riderError } = await supabase.from("visit_riders").insert(
    riderIds.map((riderId) => ({
      owner_id: userId,
      visit_id: visitId,
      rider_id: riderId,
    })),
  );

  if (riderError) {
    await supabase
      .from("park_visits")
      .delete()
      .eq("owner_id", userId)
      .eq("id", visitId);
    throw riderError;
  }

  return visitId;
}

export async function assignVisitRiders(
  userId: string,
  visitId: string,
  riderIds: string[],
) {
  await requireAuthenticatedOwner(userId);
  const uniqueRiderIds = [...new Set(riderIds)];
  if (uniqueRiderIds.length === 0) {
    throw new Error("Select at least one rider before continuing.");
  }

  const { data: visit, error: visitError } = await supabase
    .from("park_visits")
    .select("id")
    .eq("owner_id", userId)
    .eq("id", visitId)
    .is("ended_at", null)
    .maybeSingle();
  if (visitError) {
    logDataError("Park-day validation query failed", visitError);
    throw visitError;
  }
  if (!visit) {
    throw new Error(
      "That park day is no longer active. Return to Daily Setup and start a new one.",
    );
  }

  const { data: existingRows, error: existingError } = await supabase
    .from("visit_riders")
    .select("rider_id")
    .eq("owner_id", userId)
    .eq("visit_id", visitId)
    .in("rider_id", uniqueRiderIds);
  if (existingError) {
    logDataError("Existing visit-rider query failed", existingError);
    throw existingError;
  }

  const existingIds = new Set(
    (existingRows ?? []).map((row) => (row as { rider_id: string }).rider_id),
  );
  const missingIds = uniqueRiderIds.filter((id) => !existingIds.has(id));
  if (missingIds.length === 0) {
    return;
  }

  const { error: insertError } = await supabase.from("visit_riders").insert(
    missingIds.map((riderId) => ({
      owner_id: userId,
      visit_id: visitId,
      rider_id: riderId,
    })),
  );
  if (insertError) {
    logDataError("Visit-rider insert failed", insertError);
    throw insertError;
  }
}

export async function endParkDay(userId: string, visitId: string) {
  const { error } = await supabase
    .from("park_visits")
    .update({ ended_at: new Date().toISOString() })
    .eq("owner_id", userId)
    .eq("id", visitId);
  if (error) {
    throw error;
  }
}

export async function saveRide({
  userId,
  activeVisit,
  rideName,
  riderIds,
}: {
  userId: string;
  activeVisit: ActiveVisit;
  rideName: string;
  riderIds: string[];
}) {
  const cleanName = rideName.trim().replace(/\s+/g, " ");
  const { data: coasterRows, error: coasterQueryError } = await supabase
    .from("coasters")
    .select("id, owner_id, park_id, name, created_at")
    .eq("owner_id", userId)
    .eq("park_id", activeVisit.park.id);
  if (coasterQueryError) {
    throw coasterQueryError;
  }

  type Coaster = {
    id: string;
    owner_id: string;
    park_id: string;
    name: string;
    created_at: string;
  };

  let coaster = ((coasterRows ?? []) as Coaster[]).find(
    (candidate) => normalize(candidate.name) === normalize(cleanName),
  );

  if (!coaster) {
    const { data, error } = await supabase
      .from("coasters")
      .insert({
        owner_id: userId,
        park_id: activeVisit.park.id,
        name: cleanName,
      })
      .select("id, owner_id, park_id, name, created_at")
      .single();
    if (error) {
      throw error;
    }
    coaster = data as Coaster;
  }

  const loggedAt = new Date().toISOString();
  const { data: rideData, error: rideError } = await supabase
    .from("ride_events")
    .insert({
      owner_id: userId,
      visit_id: activeVisit.visit.id,
      coaster_id: coaster.id,
      ridden_at: loggedAt,
    })
    .select("id")
    .single();
  if (rideError) {
    throw rideError;
  }

  const rideEventId = (rideData as { id: string }).id;
  const { error: riderError } = await supabase
    .from("ride_event_riders")
    .insert(
      riderIds.map((riderId) => ({
        owner_id: userId,
        ride_event_id: rideEventId,
        rider_id: riderId,
      })),
    );

  if (riderError) {
    await supabase
      .from("ride_events")
      .delete()
      .eq("owner_id", userId)
      .eq("id", rideEventId);
    throw riderError;
  }

  return {
    rideEventId,
    coasterName: coaster.name,
    loggedAt,
  };
}
