"use client";

import { useCallback, useEffect, useState } from "react";
import type { FormEvent } from "react";
import { supabase } from "@/lib/supabase";

type Rider = {
  id: string;
  owner_id: string;
  name: string;
  created_at: string;
};

type Park = {
  id: string;
  owner_id: string;
  name: string;
  created_at: string;
};

type Coaster = {
  id: string;
  owner_id: string;
  park_id: string;
  name: string;
  created_at: string;
};

type ParkVisit = {
  id: string;
  owner_id: string;
  park_id: string;
  visit_date: string;
  created_at: string;
};

type HistoryEntry = {
  id: string;
  visit_date: string;
  park_name: string;
  rider_names: string[];
  ride_count: number;
};

type RideHistoryEntry = {
  id: string;
  coaster_name: string;
  ride_at: string;
  rider_names: string[];
};

const initialRiderNames = ["Dennis", "Derrick"];

function formatDate(value: string) {
  return new Date(value).toLocaleDateString([], {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

function formatTime(value: string) {
  return new Date(value).toLocaleTimeString([], {
    hour: "numeric",
    minute: "2-digit",
  });
}

export default function Home() {
  const [sessionReady, setSessionReady] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [userId, setUserId] = useState<string | null>(null);
  const [riders, setRiders] = useState<Rider[]>([]);
  const [selectedRiderIds, setSelectedRiderIds] = useState<string[]>([]);
  const [newRiderName, setNewRiderName] = useState("");
  const [parkName, setParkName] = useState("");
  const [parkSuggestions, setParkSuggestions] = useState<Park[]>([]);
  const [activeVisit, setActiveVisit] = useState<ParkVisit | null>(null);
  const [activePark, setActivePark] = useState<Park | null>(null);
  const [coasterName, setCoasterName] = useState("");
  const [coasterSuggestions, setCoasterSuggestions] = useState<Coaster[]>([]);
  const [selectedCoaster, setSelectedCoaster] = useState<Coaster | null>(null);
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [rideHistory, setRideHistory] = useState<RideHistoryEntry[]>([]);
  const [lastLoggedMessage, setLastLoggedMessage] = useState<string | null>(null);
  const [isSigningIn, setIsSigningIn] = useState(false);
  const [isStartingVisit, setIsStartingVisit] = useState(false);
  const [isLoggingRide, setIsLoggingRide] = useState(false);
  const [isEndingVisit, setIsEndingVisit] = useState(false);

  const clearActiveVisitStorage = useCallback(() => {
    if (typeof window !== "undefined") {
      window.localStorage.removeItem("active-visit-id");
    }
  }, []);

  const setActiveVisitStorage = useCallback((visitId: string) => {
    if (typeof window !== "undefined") {
      window.localStorage.setItem("active-visit-id", visitId);
    }
  }, []);

  const resetVisitFlow = useCallback(() => {
    setParkName("");
    setParkSuggestions([]);
    setActiveVisit(null);
    setActivePark(null);
    setCoasterName("");
    setCoasterSuggestions([]);
    setSelectedCoaster(null);
    setRideHistory([]);
    setLastLoggedMessage(null);
  }, []);

  const resetAppState = useCallback(() => {
    setUserId(null);
    setRiders([]);
    setSelectedRiderIds([]);
    setNewRiderName("");
    resetVisitFlow();
    setHistory([]);
    setError(null);
    setLoading(false);
    clearActiveVisitStorage();
  }, [clearActiveVisitStorage, resetVisitFlow]);

  const loadHistory = useCallback(async (currentUserId: string) => {
    const { data, error } = await supabase
      .from("park_visits")
      .select("id, visit_date, parks(name), visit_riders(riders(name))")
      .eq("owner_id", currentUserId)
      .order("visit_date", { ascending: false });

    if (error) {
      setError(error.message);
      return;
    }

    const visits = (data ?? []) as Array<{
      id: string;
      visit_date: string;
      parks: Array<{ name: string }> | { name: string } | null;
      visit_riders: Array<{ riders: Array<{ name: string }> | { name: string } | null }>;
    }>;

    const mapped: HistoryEntry[] = visits.map((visit) => {
      const parkName = Array.isArray(visit.parks)
        ? visit.parks[0]?.name
        : visit.parks?.name;
      const riderNames = visit.visit_riders
        .flatMap((item) => {
          if (Array.isArray(item.riders)) {
            return item.riders.map((rider) => rider?.name).filter((name): name is string => Boolean(name));
          }
          return item.riders?.name ? [item.riders.name] : [];
        })
        .filter((name): name is string => Boolean(name));

      return {
        id: visit.id,
        visit_date: visit.visit_date,
        park_name: parkName ?? "Unknown park",
        rider_names: riderNames,
        ride_count: 0,
      };
    });

    const visitIds = mapped.map((visit) => visit.id);
    if (visitIds.length > 0) {
      const { data: rideCountsData, error: rideCountError } = await supabase
        .from("ride_events")
        .select("visit_id")
        .eq("owner_id", currentUserId)
        .in("visit_id", visitIds);

      if (rideCountError) {
        setError(rideCountError.message);
        return;
      }

      const counts = new Map<string, number>();
      for (const row of rideCountsData ?? []) {
        const visitId = (row as { visit_id: string }).visit_id;
        counts.set(visitId, (counts.get(visitId) ?? 0) + 1);
      }

      mapped.forEach((visit) => {
        visit.ride_count = counts.get(visit.id) ?? 0;
      });
    }

    setHistory(mapped);
  }, []);

  const refreshRideHistory = useCallback(async (visitId: string) => {
    if (!userId) {
      return;
    }

    const { data, error } = await supabase
      .from("ride_events")
      .select("id, ride_at, coaster_id, coasters(name)")
      .eq("owner_id", userId)
      .eq("visit_id", visitId)
      .order("ride_at", { ascending: false });

    if (error) {
      setError(error.message);
      return;
    }

    const historyRows = (data ?? []) as Array<{
      id: string;
      ride_at: string;
      coasters: Array<{ name: string }> | { name: string } | null;
    }>;
    const rideEventIds = historyRows.map((row) => row.id);

    if (rideEventIds.length === 0) {
      setRideHistory([]);
      return;
    }

    const { data: riderData, error: riderError } = await supabase
      .from("ride_event_riders")
      .select("ride_event_id, riders(name)")
      .eq("owner_id", userId)
      .in("ride_event_id", rideEventIds);

    if (riderError) {
      setError(riderError.message);
      return;
    }

    const ridersByEvent = new Map<string, string[]>();
    for (const row of riderData ?? []) {
      const entry = row as { ride_event_id: string; riders: Array<{ name: string }> | { name: string } | null };
      const names = ridersByEvent.get(entry.ride_event_id) ?? [];
      const riderName = Array.isArray(entry.riders)
        ? entry.riders[0]?.name
        : entry.riders?.name;
      if (riderName) {
        names.push(riderName);
      }
      ridersByEvent.set(entry.ride_event_id, names);
    }

    const mapped = historyRows.map((row) => ({
      id: row.id,
      coaster_name: Array.isArray(row.coasters)
        ? row.coasters[0]?.name ?? "Unknown coaster"
        : row.coasters?.name ?? "Unknown coaster",
      ride_at: row.ride_at,
      rider_names: ridersByEvent.get(row.id) ?? [],
    }));

    setRideHistory(mapped);
  }, [userId]);

  const restoreActiveVisit = useCallback(
    async (visit: ParkVisit, currentUserId: string) => {
      const { data: parkData, error: parkError } = await supabase
        .from("parks")
        .select("*")
        .eq("owner_id", currentUserId)
        .eq("id", visit.park_id)
        .single();

      if (parkError) {
        throw parkError;
      }

      const park = parkData as Park;

      const { data: visitRidersData, error: visitRidersError } = await supabase
        .from("visit_riders")
        .select("rider_id")
        .eq("owner_id", currentUserId)
        .eq("visit_id", visit.id);

      if (visitRidersError) {
        throw visitRidersError;
      }

      const visitRiderIds = (visitRidersData ?? []).map((row) => (row as { rider_id: string }).rider_id);
      const { data: ridersData, error: ridersError } = await supabase
        .from("riders")
        .select("*")
        .eq("owner_id", currentUserId)
        .in("id", visitRiderIds);

      if (ridersError) {
        throw ridersError;
      }

      setActiveVisit(visit);
      setActivePark(park);
      setParkName(park.name);
      setSelectedRiderIds(visitRiderIds);
      setSelectedCoaster(null);
      setCoasterName("");
      setRideHistory([]);
      setLastLoggedMessage("Restored your open park day.");
      setRiders((ridersData ?? []) as Rider[]);
      setActiveVisitStorage(visit.id);
      await refreshRideHistory(visit.id);
    },
    [refreshRideHistory, setActiveVisitStorage],
  );

  const loadAppData = useCallback(
    async (currentUserId: string) => {
      setLoading(true);
      setError(null);

      try {
        const { data: ridersData, error: ridersError } = await supabase
          .from("riders")
          .select("*")
          .eq("owner_id", currentUserId)
          .order("name", { ascending: true });

        if (ridersError) throw ridersError;

        let riderList = (ridersData ?? []) as Rider[];
        if (riderList.length === 0) {
          await supabase.from("riders").insert(initialRiderNames.map((name) => ({ owner_id: currentUserId, name })));
          const { data: refreshedRiders, error: refreshedError } = await supabase
            .from("riders")
            .select("*")
            .eq("owner_id", currentUserId)
            .order("name", { ascending: true });
          if (refreshedError) throw refreshedError;
          riderList = (refreshedRiders ?? []) as Rider[];
        }

        setRiders(riderList);
        setSelectedRiderIds((current) => (current.length > 0 ? current : riderList.map((rider) => rider.id)));

        const storedVisitId = typeof window !== "undefined" ? window.localStorage.getItem("active-visit-id") : null;
        if (storedVisitId) {
          const { data: storedVisitData, error: storedVisitError } = await supabase
            .from("park_visits")
            .select("*")
            .eq("owner_id", currentUserId)
            .eq("id", storedVisitId)
            .single();

          if (!storedVisitError && storedVisitData) {
            await restoreActiveVisit(storedVisitData as ParkVisit, currentUserId);
            await loadHistory(currentUserId);
            return;
          }
        }

        const today = new Date().toISOString().slice(0, 10);
        const { data: visitsData, error: visitsError } = await supabase
          .from("park_visits")
          .select("*")
          .eq("owner_id", currentUserId)
          .eq("visit_date", today)
          .order("created_at", { ascending: false });

        if (visitsError) throw visitsError;

        const activeVisitData = (visitsData ?? [])[0] as ParkVisit | undefined;
        if (activeVisitData) {
          await restoreActiveVisit(activeVisitData, currentUserId);
        } else {
          resetVisitFlow();
        }

        await loadHistory(currentUserId);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Unable to load your data.");
      } finally {
        setLoading(false);
      }
    },
    [loadHistory, resetVisitFlow, restoreActiveVisit],
  );

  useEffect(() => {
    let cancelled = false;

    const initialize = async () => {
      try {
        const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
        if (sessionError) throw sessionError;

        if (!cancelled) {
          if (sessionData.session?.user) {
            setUserId(sessionData.session.user.id);
            await loadAppData(sessionData.session.user.id);
          }
          setSessionReady(true);
          setLoading(false);
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Unable to initialize auth.");
          setSessionReady(true);
          setLoading(false);
        }
      }
    };

    void initialize();

    const { data: authListener } = supabase.auth.onAuthStateChange(async (_event, session) => {
      if (!cancelled) {
        if (session?.user) {
          setUserId(session.user.id);
          await loadAppData(session.user.id);
        } else {
          resetAppState();
        }
      }
    });

    return () => {
      cancelled = true;
      authListener.subscription.unsubscribe();
    };
  }, [loadAppData, resetAppState]);

  const handleLogin = async (event: FormEvent) => {
    event.preventDefault();
    setIsSigningIn(true);
    setLoading(true);
    setError(null);

    try {
      const { data, error: signInError } = await supabase.auth.signInWithPassword({ email, password });
      if (signInError) throw signInError;
      if (!data.user) throw new Error("Sign in succeeded but no user was returned.");

      setUserId(data.user.id);
      await loadAppData(data.user.id);
      window.location.assign("/daily-setup");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to sign in.");
    } finally {
      setIsSigningIn(false);
    }
  };

  const handleLogout = async () => {
    setError(null);
    await supabase.auth.signOut();
    resetAppState();
  };

  const handleParkSearch = async (value: string) => {
    setParkName(value);
    if (!value.trim() || !userId) {
      setParkSuggestions([]);
      return;
    }

    const { data, error } = await supabase
      .from("parks")
      .select("*")
      .eq("owner_id", userId)
      .ilike("name", `%${value}%`)
      .order("name", { ascending: true })
      .limit(5);

    if (error) {
      setError(error.message);
      return;
    }

    setParkSuggestions((data ?? []) as Park[]);
  };

  const handleAddRider = async () => {
    const trimmedName = newRiderName.trim();
    if (!trimmedName || !userId) return;

    try {
      const { data, error } = await supabase
        .from("riders")
        .insert({ owner_id: userId, name: trimmedName })
        .select("*")
        .single();

      if (error) throw error;
      setRiders((prev) => [...prev, data as Rider]);
      setSelectedRiderIds((prev) => (prev.includes(data.id) ? prev : [...prev, data.id]));
      setNewRiderName("");
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to add rider.");
    }
  };

  const toggleRiderSelection = (riderId: string) => {
    if (selectedRiderIds.includes(riderId)) {
      setSelectedRiderIds((prev) => prev.filter((current) => current !== riderId));
      return;
    }

    setSelectedRiderIds((prev) => [...prev, riderId]);
  };

  const handleStartParkDay = async () => {
    if (!userId) return;
    if (!parkName.trim()) {
      setError("Please enter a park name.");
      return;
    }
    if (selectedRiderIds.length === 0) {
      setError("Choose at least one rider.");
      return;
    }

    setIsStartingVisit(true);
    setError(null);

    try {
      let park = parkSuggestions.find((item) => item.name.toLowerCase() === parkName.trim().toLowerCase());
      if (!park) {
        const { data, error: parkInsertError } = await supabase
          .from("parks")
          .insert({ owner_id: userId, name: parkName.trim() })
          .select("*")
          .single();

        if (parkInsertError) throw parkInsertError;
        park = data as Park;
      }

      const visitDate = new Date().toISOString().slice(0, 10);
      const { data: visitData, error: visitError } = await supabase
        .from("park_visits")
        .insert({ owner_id: userId, park_id: park.id, visit_date: visitDate })
        .select("*")
        .single();

      if (visitError) throw visitError;
      const visitRecord = visitData as ParkVisit;

      const visitRiderRows = selectedRiderIds.map((riderId) => ({
        owner_id: userId,
        visit_id: visitRecord.id,
        rider_id: riderId,
      }));

      const { error: visitRiderError } = await supabase.from("visit_riders").insert(visitRiderRows);
      if (visitRiderError) throw visitRiderError;

      setActiveVisit(visitRecord);
      setActivePark(park);
      setParkName(park.name);
      setLastLoggedMessage("Park day started. Log your first ride.");
      setActiveVisitStorage(visitRecord.id);
      await loadHistory(userId);
      await refreshRideHistory(visitRecord.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to start park day.");
    } finally {
      setIsStartingVisit(false);
    }
  };

  const handleCoasterSearch = async (value: string) => {
    setCoasterName(value);
    if (!value.trim() || !activeVisit || !activePark || !userId) {
      setCoasterSuggestions([]);
      return;
    }

    const { data, error } = await supabase
      .from("coasters")
      .select("*")
      .eq("owner_id", userId)
      .eq("park_id", activePark.id)
      .ilike("name", `%${value}%`)
      .order("name", { ascending: true })
      .limit(5);

    if (error) {
      setError(error.message);
      return;
    }

    setCoasterSuggestions((data ?? []) as Coaster[]);
  };

  const handleSelectCoaster = (coaster: Coaster) => {
    setSelectedCoaster(coaster);
    setCoasterName(coaster.name);
    setCoasterSuggestions([]);
  };

  const handleLogRide = async (repeat = false) => {
    if (!userId || !activeVisit || !activePark) return;
    if (!coasterName.trim()) {
      setError("Choose or enter a coaster name first.");
      return;
    }
    if (selectedRiderIds.length === 0) {
      setError("Choose at least one rider.");
      return;
    }

    setIsLoggingRide(true);
    setError(null);

    try {
      let coaster = selectedCoaster;
      if (!coaster) {
        const { data, error: coasterInsertError } = await supabase
          .from("coasters")
          .insert({ owner_id: userId, park_id: activePark.id, name: coasterName.trim() })
          .select("*")
          .single();

        if (coasterInsertError) throw coasterInsertError;
        coaster = data as Coaster;
      }

      const { data: rideData, error: rideError } = await supabase
        .from("ride_events")
        .insert({
          owner_id: userId,
          visit_id: activeVisit.id,
          coaster_id: coaster.id,
          ride_at: new Date().toISOString(),
        })
        .select("*")
        .single();

      if (rideError) throw rideError;
      const rideRecord = rideData as { id: string };

      const rideRiderRows = selectedRiderIds.map((riderId) => ({
        owner_id: userId,
        ride_event_id: rideRecord.id,
        rider_id: riderId,
      }));

      const { error: rideRiderError } = await supabase.from("ride_event_riders").insert(rideRiderRows);
      if (rideRiderError) throw rideRiderError;

      setSelectedCoaster(coaster);
      setCoasterName(coaster.name);
      setCoasterSuggestions([]);
      setLastLoggedMessage(repeat ? "Ride logged again." : "Ride logged successfully.");
      await refreshRideHistory(activeVisit.id);
      if (!repeat) {
        await loadHistory(userId);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to log ride.");
    } finally {
      setIsLoggingRide(false);
    }
  };

  const handleEndVisit = async () => {
    if (!activeVisit) return;
    setIsEndingVisit(true);
    setError(null);

    try {
      clearActiveVisitStorage();
      setActiveVisit(null);
      setActivePark(null);
      setParkName("");
      setCoasterName("");
      setSelectedCoaster(null);
      setCoasterSuggestions([]);
      setRideHistory([]);
      setLastLoggedMessage("Park day ended.");
      if (userId) {
        await loadHistory(userId);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to end park day.");
    } finally {
      setIsEndingVisit(false);
    }
  };

  if (!sessionReady || loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-zinc-50 px-4">
        <div className="rounded-3xl border border-zinc-200 bg-white px-6 py-8 text-center shadow-sm">
          <p className="text-sm font-semibold uppercase tracking-[0.2em] text-amber-600">Coaster log</p>
          <h1 className="mt-2 text-xl font-semibold text-zinc-900">Loading your park day…</h1>
        </div>
      </div>
    );
  }

  if (!userId) {
    return (
      <div className="relative flex min-h-screen items-center justify-center overflow-hidden bg-zinc-950 px-4 py-6 sm:px-6 lg:px-8">
        <div
          className="absolute inset-0 bg-cover bg-center"
          style={{ backgroundImage: 'url("/coaster-splash.png")' }}
        />
        <div className="absolute inset-0 bg-black/45" />
        <div className="absolute inset-0 bg-[radial-gradient(circle_at_top,rgba(255,255,255,0.12),transparent_55%)]" />

        <div className="relative z-10 flex w-full max-w-5xl items-start justify-center pt-6 sm:pt-10 lg:justify-end lg:pr-8 lg:pt-10">
          <form
            onSubmit={handleLogin}
            className="w-full max-w-sm rounded-[28px] border border-white/20 bg-black/45 px-4 py-4 shadow-2xl shadow-black/40 backdrop-blur-xl sm:px-5 sm:py-5"
          >
            <div className="space-y-2">
              <p className="text-[11px] font-semibold uppercase tracking-[0.3em] text-amber-300">Coaster Log</p>
              <h1 className="text-2xl font-semibold text-white">Sign In</h1>
            </div>

            <div className="mt-4 space-y-3">
              <label className="block text-sm font-medium text-zinc-100">
                <span className="mb-1 block text-xs uppercase tracking-[0.2em] text-zinc-300">Email</span>
                <input
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  className="w-full rounded-2xl border border-white/10 bg-white/10 px-3 py-3 text-base text-white outline-none placeholder:text-zinc-400"
                  type="email"
                  autoComplete="email"
                  placeholder="name@example.com"
                  required
                />
              </label>
              <label className="block text-sm font-medium text-zinc-100">
                <span className="mb-1 block text-xs uppercase tracking-[0.2em] text-zinc-300">Password</span>
                <input
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  className="w-full rounded-2xl border border-white/10 bg-white/10 px-3 py-3 text-base text-white outline-none placeholder:text-zinc-400"
                  type="password"
                  autoComplete="current-password"
                  placeholder="••••••••"
                  required
                />
              </label>
            </div>

            {error ? <p className="mt-4 rounded-2xl bg-rose-500/15 p-3 text-sm text-rose-100">{error}</p> : null}

            <button
              type="submit"
              className="mt-5 w-full rounded-2xl bg-amber-500 px-4 py-3 text-base font-semibold text-zinc-950 transition hover:bg-amber-400 disabled:cursor-not-allowed disabled:opacity-70"
              disabled={isSigningIn}
            >
              {isSigningIn ? "Signing in…" : "Sign In"}
            </button>
          </form>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-zinc-50 px-3 py-4 text-zinc-900">
      <div className="mx-auto flex max-w-5xl flex-col gap-4">
        <header className="flex items-center justify-between rounded-3xl border border-zinc-200 bg-white p-4 shadow-sm">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.24em] text-amber-600">Coaster log</p>
            <h1 className="text-lg font-semibold">{activePark ? activePark.name : "Start park day"}</h1>
          </div>
          <button onClick={handleLogout} className="rounded-2xl border border-zinc-300 px-3 py-2 text-sm font-medium">
            Logout
          </button>
        </header>

        {error ? <div className="rounded-2xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">{error}</div> : null}
        {lastLoggedMessage ? <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-700">{lastLoggedMessage}</div> : null}

        {!activeVisit ? (
          <section className="rounded-3xl border border-zinc-200 bg-white p-4 shadow-sm">
            <div className="space-y-2">
              <h2 className="text-xl font-semibold">Start Park Day</h2>
              <p className="text-sm text-zinc-600">Choose a park, pick riders, and begin your visit.</p>
            </div>

            <div className="mt-4 space-y-4">
              <label className="block text-sm font-medium text-zinc-700">
                What park are you visiting today?
                <input
                  value={parkName}
                  onChange={(event) => handleParkSearch(event.target.value)}
                  className="mt-1 w-full rounded-2xl border border-zinc-300 px-3 py-3 text-base outline-none"
                  placeholder="Type park name"
                />
              </label>

              {parkSuggestions.length > 0 ? (
                <div className="rounded-2xl border border-zinc-200 p-2">
                  {parkSuggestions.map((park) => (
                    <button
                      key={park.id}
                      type="button"
                      className="flex w-full items-center justify-between rounded-xl px-3 py-2 text-left text-sm hover:bg-zinc-50"
                      onClick={() => {
                        setParkName(park.name);
                        setParkSuggestions([]);
                      }}
                    >
                      <span>{park.name}</span>
                    </button>
                  ))}
                </div>
              ) : null}

              <div className="space-y-2">
                <h3 className="text-sm font-semibold text-zinc-700">Riders</h3>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => setSelectedRiderIds(riders.map((rider) => rider.id))}
                    className="rounded-full border border-zinc-300 px-3 py-2 text-sm font-medium"
                  >
                    All Riders
                  </button>
                  {riders.map((rider) => (
                    <button
                      key={rider.id}
                      type="button"
                      onClick={() => toggleRiderSelection(rider.id)}
                      className={`rounded-full border px-3 py-2 text-sm font-medium ${selectedRiderIds.includes(rider.id) ? "border-zinc-900 bg-zinc-900 text-white" : "border-zinc-300 text-zinc-700"}`}
                    >
                      {rider.name}
                    </button>
                  ))}
                </div>

                <div className="flex gap-2">
                  <input
                    value={newRiderName}
                    onChange={(event) => setNewRiderName(event.target.value)}
                    className="flex-1 rounded-2xl border border-zinc-300 px-3 py-3 text-base outline-none"
                    placeholder="Add rider or guest"
                  />
                  <button type="button" onClick={handleAddRider} className="rounded-2xl border border-zinc-300 px-3 py-2 text-sm font-medium">
                    Add
                  </button>
                </div>
              </div>

              <button onClick={() => void handleStartParkDay()} className="w-full rounded-2xl bg-amber-600 px-4 py-3 text-base font-semibold text-white" disabled={isStartingVisit}>
                {isStartingVisit ? "Starting park day…" : "Start park day"}
              </button>
            </div>
          </section>
        ) : (
          <section className="rounded-3xl border border-zinc-200 bg-white p-4 shadow-sm">
            <div className="flex items-center justify-between gap-2">
              <div>
                <p className="text-sm text-zinc-500">{formatDate(new Date().toISOString())}</p>
                <h2 className="text-xl font-semibold">{activePark?.name}</h2>
              </div>
              <button onClick={() => void handleEndVisit()} className="rounded-2xl border border-zinc-300 px-3 py-2 text-sm font-medium" disabled={isEndingVisit}>
                {isEndingVisit ? "Ending…" : "End visit"}
              </button>
            </div>

            <div className="mt-4 rounded-2xl bg-zinc-50 p-3">
              <p className="text-sm font-semibold text-zinc-700">Today’s riders</p>
              <div className="mt-2 flex flex-wrap gap-2">
                {riders.filter((rider) => selectedRiderIds.includes(rider.id)).map((rider) => (
                  <span key={rider.id} className="rounded-full bg-white px-3 py-1 text-sm shadow-sm">
                    {rider.name}
                  </span>
                ))}
              </div>
            </div>

            <div className="mt-4 space-y-3">
              <label className="block text-sm font-medium text-zinc-700">
                Coaster at this park
                <input
                  value={coasterName}
                  onChange={(event) => handleCoasterSearch(event.target.value)}
                  className="mt-1 w-full rounded-2xl border border-zinc-300 px-3 py-3 text-base outline-none"
                  placeholder="Type coaster name"
                />
              </label>

              {coasterSuggestions.length > 0 ? (
                <div className="rounded-2xl border border-zinc-200 p-2">
                  {coasterSuggestions.map((coaster) => (
                    <button
                      key={coaster.id}
                      type="button"
                      className="flex w-full items-center justify-between rounded-xl px-3 py-2 text-left text-sm hover:bg-zinc-50"
                      onClick={() => handleSelectCoaster(coaster)}
                    >
                      <span>{coaster.name}</span>
                    </button>
                  ))}
                </div>
              ) : null}

              <div className="space-y-2">
                <h3 className="text-sm font-semibold text-zinc-700">Riders for this ride</h3>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => setSelectedRiderIds(riders.map((rider) => rider.id))}
                    className="rounded-full border border-zinc-300 px-3 py-2 text-sm font-medium"
                  >
                    All Riders
                  </button>
                  {riders.map((rider) => (
                    <button
                      key={rider.id}
                      type="button"
                      onClick={() => toggleRiderSelection(rider.id)}
                      className={`rounded-full border px-3 py-2 text-sm font-medium ${selectedRiderIds.includes(rider.id) ? "border-zinc-900 bg-zinc-900 text-white" : "border-zinc-300 text-zinc-700"}`}
                    >
                      {rider.name}
                    </button>
                  ))}
                </div>
              </div>

              <button onClick={() => void handleLogRide(false)} className="w-full rounded-2xl bg-amber-600 px-4 py-4 text-lg font-semibold text-white" disabled={isLoggingRide}>
                {isLoggingRide ? "Logging ride…" : "Log Ride"}
              </button>

              <button onClick={() => void handleLogRide(true)} className="w-full rounded-2xl border border-zinc-300 px-4 py-3 text-base font-medium" disabled={isLoggingRide}>
                Ride Again
              </button>
            </div>
          </section>
        )}

        <section className="rounded-3xl border border-zinc-200 bg-white p-4 shadow-sm">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-semibold">Today’s ride history</h2>
            <span className="text-sm text-zinc-500">Newest first</span>
          </div>

          {rideHistory.length === 0 ? (
            <p className="mt-3 text-sm text-zinc-600">No rides logged yet.</p>
          ) : (
            <div className="mt-3 space-y-2">
              {rideHistory.map((entry) => (
                <div key={entry.id} className="rounded-2xl border border-zinc-200 p-3">
                  <div className="flex items-center justify-between gap-2">
                    <p className="font-semibold text-zinc-900">{entry.coaster_name}</p>
                    <p className="text-sm text-zinc-500">{formatTime(entry.ride_at)}</p>
                  </div>
                  <p className="mt-1 text-sm text-zinc-600">{entry.rider_names.join(", ") || "No riders"}</p>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="rounded-3xl border border-zinc-200 bg-white p-4 shadow-sm">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-semibold">Visit history</h2>
            <span className="text-sm text-zinc-500">Previous visits</span>
          </div>

          {history.length === 0 ? (
            <p className="mt-3 text-sm text-zinc-600">No history yet.</p>
          ) : (
            <div className="mt-3 space-y-2">
              {history.map((entry) => (
                <div key={entry.id} className="rounded-2xl border border-zinc-200 p-3">
                  <div className="flex items-center justify-between gap-2">
                    <p className="font-semibold text-zinc-900">{entry.park_name}</p>
                    <p className="text-sm text-zinc-500">{formatDate(entry.visit_date)}</p>
                  </div>
                  <p className="mt-1 text-sm text-zinc-600">Riders: {entry.rider_names.join(", ") || "—"}</p>
                  <p className="mt-1 text-sm text-zinc-600">Rides: {entry.ride_count}</p>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
