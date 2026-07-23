"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { useRouter } from "next/navigation";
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
  ended_at: string | null;
};

type HistoryEntry = {
  id: string;
  visit_date: string;
  park_name: string;
  rider_names: string[];
  ride_count: number;
};

type Summary = {
  parksVisited: number;
  coastersLogged: number;
  totalRides: number;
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
  const router = useRouter();
  const [authChecked, setAuthChecked] = useState(false);
  const [appLoading, setAppLoading] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [initError, setInitError] = useState<string | null>(null);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [userId, setUserId] = useState<string | null>(null);
  const [riders, setRiders] = useState<Rider[]>([]);
  const [selectedRiderIds, setSelectedRiderIds] = useState<string[]>([]);
  const [activeVisit, setActiveVisit] = useState<ParkVisit | null>(null);
  const [activePark, setActivePark] = useState<Park | null>(null);
  const [activeVisitRiderNames, setActiveVisitRiderNames] = useState<string[]>([]);
  const [activeVisitRideCount, setActiveVisitRideCount] = useState(0);
  const [completedVisits, setCompletedVisits] = useState<HistoryEntry[]>([]);
  const [showAllHistory, setShowAllHistory] = useState(false);
  const [summary, setSummary] = useState<Summary>({
    parksVisited: 0,
    coastersLogged: 0,
    totalRides: 0,
  });
  const [showMenu, setShowMenu] = useState(false);
  const [showManageRiders, setShowManageRiders] = useState(false);
  const [viewingRideLogging, setViewingRideLogging] = useState(false);
  const [newRiderName, setNewRiderName] = useState("");
  const [coasterName, setCoasterName] = useState("");
  const [coasterSuggestions, setCoasterSuggestions] = useState<Coaster[]>([]);
  const [selectedCoaster, setSelectedCoaster] = useState<Coaster | null>(null);
  const [lastLoggedMessage, setLastLoggedMessage] = useState<string | null>(null);
  const [isSigningIn, setIsSigningIn] = useState(false);
  const [isLoggingRide, setIsLoggingRide] = useState(false);
  const [isEndingVisit, setIsEndingVisit] = useState(false);
  const [isLoadingHistory, setIsLoadingHistory] = useState(false);
  const [addCoasterStep, setAddCoasterStep] = useState<"photo" | "confirmName" | "confirmRiders" | "success" | null>(null);
  const menuButtonRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const [selectedPhotoFile, setSelectedPhotoFile] = useState<File | null>(null);
  const [photoPreviewUrl, setPhotoPreviewUrl] = useState<string | null>(null);
  const [isOcrLoading, setIsOcrLoading] = useState(false);
  const [ocrSuggestion, setOcrSuggestion] = useState("");
  const [rideNameStage, setRideNameStage] = useState<"suggestion" | "manual">("suggestion");
  const [rideNameDraft, setRideNameDraft] = useState("");
  const [confirmedRideName, setConfirmedRideName] = useState<string | null>(null);
  const [confirmedCoaster, setConfirmedCoaster] = useState<Coaster | null>(null);
  const [activeVisitRiderIds, setActiveVisitRiderIds] = useState<string[]>([]);
  const [activeVisitRiders, setActiveVisitRiders] = useState<Rider[]>([]);
  const [selectedConfirmRiderIds, setSelectedConfirmRiderIds] = useState<string[]>([]);
  const [isSavingRideEvent, setIsSavingRideEvent] = useState(false);
  const [workflowError, setWorkflowError] = useState<string | null>(null);
  const [rideLogSuccess, setRideLogSuccess] = useState<{
    coasterName: string;
    parkName: string;
    loggedAt: string;
    confirmedRiders: string[];
  } | null>(null);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (!showMenu) {
        return;
      }

      const target = event.target as Node;
      if (
        menuRef.current?.contains(target) ||
        menuButtonRef.current?.contains(target)
      ) {
        return;
      }

      setShowMenu(false);
    };

    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [showMenu]);

  const resetAppState = useCallback(() => {
    setUserId(null);
    setRiders([]);
    setSelectedRiderIds([]);
    setActiveVisit(null);
    setActivePark(null);
    setActiveVisitRiderNames([]);
    setActiveVisitRideCount(0);
    setCompletedVisits([]);
    setShowAllHistory(false);
    setSummary({ parksVisited: 0, coastersLogged: 0, totalRides: 0 });
    setShowMenu(false);
    setShowManageRiders(false);
    setViewingRideLogging(false);
    setNewRiderName("");
    setCoasterName("");
    setCoasterSuggestions([]);
    setSelectedCoaster(null);
    setLastLoggedMessage(null);
    setAddCoasterStep(null);
    setSelectedPhotoFile(null);
    setPhotoPreviewUrl(null);
    setOcrSuggestion("");
    setRideNameStage("suggestion");
    setRideNameDraft("");
    setConfirmedRideName(null);
    setConfirmedCoaster(null);
    setActiveVisitRiderIds([]);
    setActiveVisitRiders([]);
    setSelectedConfirmRiderIds([]);
    setIsSavingRideEvent(false);
    setWorkflowError(null);
    setRideLogSuccess(null);
    setError(null);
    setLoading(false);
  }, []);

  const refreshRideHistory = useCallback(
    async (visitId: string) => {
      if (!userId) {
        return [] as string[];
      }

      const { data, error } = await supabase
        .from("ride_events")
        .select("id, ride_at, coaster_id, coasters(name)")
        .eq("owner_id", userId)
        .eq("visit_id", visitId)
        .order("ride_at", { ascending: false });

      if (error) {
        setError(error.message);
        return [] as string[];
      }

      const events = (data ?? []) as Array<{
        id: string;
        ride_at: string;
        coasters: Array<{ name: string }> | { name: string } | null;
      }>;

      setActiveVisitRideCount(events.length);
      return events.map((event) => {
        const coasterName = Array.isArray(event.coasters)
          ? event.coasters[0]?.name
          : event.coasters?.name;
        return coasterName ?? "Unknown coaster";
      });
    },
    [userId],
  );

  const loadCompletedVisits = useCallback(
    async (currentUserId: string, loadAll = false) => {
      setIsLoadingHistory(true);
      setError(null);

      try {
        let query = supabase
          .from("park_visits")
          .select("id, visit_date, parks(name), visit_riders(riders(name))")
          .eq("owner_id", currentUserId)
          .not("ended_at", "is", null)
          .order("visit_date", { ascending: false });

        if (!loadAll) {
          query = query.limit(3);
        }

        const { data, error } = await query;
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

        const mapped = visits.map((visit) => {
          const parkName = Array.isArray(visit.parks)
            ? visit.parks[0]?.name
            : visit.parks?.name;

          const riderNames = visit.visit_riders
            .flatMap((item) => {
              const riders = item.riders;
              if (!riders) {
                return [];
              }
              if (Array.isArray(riders)) {
                return riders.map((rider) => rider?.name).filter((name): name is string => Boolean(name));
              }
              return riders.name ? [riders.name] : [];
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
          } else {
            const counts = new Map<string, number>();
            for (const row of rideCountsData ?? []) {
              const visitId = (row as { visit_id: string }).visit_id;
              counts.set(visitId, (counts.get(visitId) ?? 0) + 1);
            }
            mapped.forEach((visit) => {
              visit.ride_count = counts.get(visit.id) ?? 0;
            });
          }
        }

        setCompletedVisits(mapped);
        setShowAllHistory(loadAll);
      } finally {
        setIsLoadingHistory(false);
      }
    },
    [],
  );

  const loadSummary = useCallback(async (currentUserId: string) => {
    setError(null);

    try {
      const { data: visitsData, error: visitsError } = await supabase
        .from("park_visits")
        .select("park_id")
        .eq("owner_id", currentUserId);

      if (visitsError) {
        throw visitsError;
      }

      const parkIds = new Set((visitsData ?? []).map((row) => (row as { park_id: string }).park_id));
      const { data: ridesData, error: ridesError } = await supabase
        .from("ride_events")
        .select("id, coaster_id")
        .eq("owner_id", currentUserId);

      if (ridesError) {
        throw ridesError;
      }

      const coasterIds = new Set((ridesData ?? []).map((row) => (row as { coaster_id: string }).coaster_id));
      setSummary({
        parksVisited: parkIds.size,
        coastersLogged: coasterIds.size,
        totalRides: (ridesData ?? []).length,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to load summary.");
    }
  }, []);

  const loadActiveVisit = useCallback(
    async (currentUserId: string) => {
      setError(null);
      setActiveVisit(null);
      setActivePark(null);
      setActiveVisitRiderNames([]);
      setActiveVisitRideCount(0);

      type ActiveVisitResponse = {
        id: string;
        owner_id: string;
        park_id: string;
        visit_date: string;
        created_at: string;
        ended_at: string | null;
        parks: Array<{ name: string }> | { name: string } | null;
        visit_riders: Array<{
          riders: Array<{ name: string }> | { name: string } | null;
        }>;
      };

      const { data: rawData, error } = await supabase
        .from("park_visits")
        .select("id, owner_id, park_id, visit_date, created_at, ended_at, parks(name), visit_riders(riders(id, name))")
        .eq("owner_id", currentUserId)
        .is("ended_at", null)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();

      const data = rawData as ActiveVisitResponse | null;

      if (error) {
        setError(error.message);
        return;
      }

      if (!data) {
        return;
      }

      const park = Array.isArray(data.parks) ? data.parks[0] : data.parks;
      if (!park || !park.name) {
        setError("Unable to resolve the active park.");
        return;
      }

      const visitRiders = (data.visit_riders ?? [])
        .flatMap((item) => {
          const riders = item.riders;
          if (!riders) {
            return [];
          }
          const riderArray = Array.isArray(riders) ? riders : [riders];
          return riderArray
            .filter((rider): rider is { id: string; name: string } =>
              Boolean(rider && typeof rider === "object" && "id" in rider && "name" in rider && typeof (rider as any).id === "string" && typeof (rider as any).name === "string"),
            )
            .map((rider) => ({ id: rider.id, owner_id: data.owner_id, name: rider.name, created_at: "" }));
        });

      const visitRiderNames = visitRiders.map((rider) => rider.name);

      setActiveVisit(data);
      setActivePark(park as Park);
      setActiveVisitRiderNames(visitRiderNames);
      setActiveVisitRiderIds(visitRiders.map((rider) => rider.id));
      setActiveVisitRiders(visitRiders);
      setActiveVisitRiderIds(visitRiders.map((rider) => rider.id));
      setActiveVisitRiders(visitRiders);
      await refreshRideHistory(data.id);
    },
    [refreshRideHistory],
  );

  const normalizeRideName = (value: string) => value.trim().replace(/\s+/g, " ");

  const detectTextFromPhoto = async (file: File) => {
    if (typeof window === "undefined" || !("TextDetector" in window)) {
      return "";
    }

    try {
      const bitmap = await createImageBitmap(file);
      const detector = new (window as any).TextDetector();
      const detected = await detector.detect(bitmap);
      const text = (detected ?? [])
        .map((item: any) => item.rawValue || item.text || "")
        .filter(Boolean)
        .join(" ")
        .trim();
      return normalizeRideName(text);
    } catch {
      return "";
    }
  };

  const startAddCoaster = useCallback(() => {
    setWorkflowError(null);
    setSelectedPhotoFile(null);
    if (photoPreviewUrl) {
      URL.revokeObjectURL(photoPreviewUrl);
    }
    setPhotoPreviewUrl(null);
    setOcrSuggestion("");
    setRideNameStage("suggestion");
    setRideNameDraft("");
    setConfirmedRideName(null);
    setConfirmedCoaster(null);
    setSelectedConfirmRiderIds(activeVisitRiderIds);
    setAddCoasterStep("photo");
  }, [activeVisitRiderIds, photoPreviewUrl]);

  const handlePhotoFileChange = async (file: File | null) => {
    if (!file) {
      return;
    }

    if (photoPreviewUrl) {
      URL.revokeObjectURL(photoPreviewUrl);
    }

    setSelectedPhotoFile(file);
    setPhotoPreviewUrl(URL.createObjectURL(file));
    setOcrSuggestion("");
    setRideNameDraft("");
    setRideNameStage("suggestion");
    setWorkflowError(null);
  };

  const handleRetakePhoto = () => {
    if (photoPreviewUrl) {
      URL.revokeObjectURL(photoPreviewUrl);
    }
    setSelectedPhotoFile(null);
    setPhotoPreviewUrl(null);
    setOcrSuggestion("");
    setRideNameDraft("");
    setRideNameStage("suggestion");
    setWorkflowError(null);
  };

  const handleContinueFromPhoto = async () => {
    if (!selectedPhotoFile) {
      setWorkflowError("Please choose or take a photo first.");
      return;
    }

    setWorkflowError(null);
    setIsOcrLoading(true);
    try {
      const suggested = await detectTextFromPhoto(selectedPhotoFile);
      setOcrSuggestion(suggested);
      setRideNameDraft(suggested);
      setRideNameStage(suggested ? "suggestion" : "manual");
      setAddCoasterStep("confirmName");
    } finally {
      setIsOcrLoading(false);
    }
  };

  const confirmRideName = () => {
    const normalized = normalizeRideName(rideNameDraft);
    if (!normalized) {
      setWorkflowError("Enter the ride name.");
      return;
    }

    setConfirmedRideName(normalized);
    setSelectedConfirmRiderIds(activeVisitRiderIds);
    setWorkflowError(null);
    setAddCoasterStep("confirmRiders");
  };

  const handleRejectSuggestion = () => {
    setRideNameStage("manual");
    setWorkflowError(null);
  };

  const toggleConfirmRider = (riderId: string) => {
    setSelectedConfirmRiderIds((current) =>
      current.includes(riderId) ? current.filter((id) => id !== riderId) : [...current, riderId],
    );
  };

  const handleConfirmAllRiders = async () => {
    if (!activeVisit || isSavingRideEvent) {
      return;
    }
    setSelectedConfirmRiderIds(activeVisitRiderIds);
    await saveRideWithSelectedRiders(activeVisitRiderIds);
  };

  const handleLogSelectedRiders = async () => {
    if (isSavingRideEvent) {
      return;
    }
    if (selectedConfirmRiderIds.length === 0) {
      setWorkflowError("Select at least one rider.");
      return;
    }
    await saveRideWithSelectedRiders(selectedConfirmRiderIds);
  };

  const saveRideWithSelectedRiders = async (riderIds: string[]) => {
    if (!userId || !activeVisit || !activePark || !confirmedRideName) {
      setWorkflowError("Unable to save the ride. Please try again.");
      return;
    }

    setIsSavingRideEvent(true);
    setWorkflowError(null);

    try {
      const normalizedName = normalizeRideName(confirmedRideName);
      const { data: coasterList, error: coasterQueryError } = await supabase
        .from("coasters")
        .select("*")
        .eq("owner_id", userId)
        .eq("park_id", activePark.id);

      if (coasterQueryError) {
        throw coasterQueryError;
      }

      const existingCoaster = (coasterList ?? []).find((coaster) =>
        normalizeRideName(coaster.name).toLowerCase() === normalizedName.toLowerCase(),
      );

      let coaster = existingCoaster as Coaster | null;
      if (!coaster) {
        const { data: inserted, error: coasterInsertError } = await supabase
          .from("coasters")
          .insert({ owner_id: userId, park_id: activePark.id, name: normalizedName })
          .select("*")
          .single();

        if (coasterInsertError) {
          throw coasterInsertError;
        }

        coaster = inserted as Coaster;
      }

      if (!coaster) {
        throw new Error("Unable to determine coaster record.");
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

      if (rideError) {
        throw rideError;
      }

      const rideEventId = (rideData as { id: string }).id;
      const rideEventRiderRows = riderIds.map((riderId) => ({
        owner_id: userId,
        ride_event_id: rideEventId,
        rider_id: riderId,
      }));

      const { error: rideEventRidersError } = await supabase.from("ride_event_riders").insert(rideEventRiderRows);
      if (rideEventRidersError) {
        throw rideEventRidersError;
      }

      setConfirmedCoaster(coaster);
      setRideLogSuccess({
        coasterName: coaster.name,
        parkName: activePark.name,
        loggedAt: new Date().toISOString(),
        confirmedRiders: activeVisitRiders.filter((rider) => riderIds.includes(rider.id)).map((rider) => rider.name),
      });
      setAddCoasterStep("success");
      await refreshRideHistory(activeVisit.id);
      await loadCompletedVisits(userId, false);
      await loadSummary(userId);
    } catch (err) {
      setWorkflowError(err instanceof Error ? err.message : "Unable to save the ride.");
    } finally {
      setIsSavingRideEvent(false);
    }
  };

  const resetAddCoasterFlow = () => {
    setAddCoasterStep(null);
    setSelectedPhotoFile(null);
    if (photoPreviewUrl) {
      URL.revokeObjectURL(photoPreviewUrl);
    }
    setPhotoPreviewUrl(null);
    setOcrSuggestion("");
    setRideNameStage("suggestion");
    setRideNameDraft("");
    setConfirmedRideName(null);
    setConfirmedCoaster(null);
    setSelectedConfirmRiderIds(activeVisitRiderIds);
    setIsSavingRideEvent(false);
    setWorkflowError(null);
    setRideLogSuccess(null);
  };

  const finishInitialization = useCallback(() => {
    setAuthChecked(true);
    setLoading(false);
  }, []);

  const loadAppData = useCallback(
    async (currentUserId: string) => {
      setInitError(null);
      setAppLoading(true);
      setError(null);

      try {
        const { data: ridersData, error: ridersError } = await supabase
          .from("riders")
          .select("*")
          .eq("owner_id", currentUserId)
          .order("name", { ascending: true });

        if (ridersError) {
          throw ridersError;
        }

        let riderList = (ridersData ?? []) as Rider[];
        if (riderList.length === 0) {
          const { error: createError } = await supabase.from("riders").insert(
            initialRiderNames.map((name) => ({ owner_id: currentUserId, name })),
          );
          if (createError) {
            throw createError;
          }

          const { data: refreshedRiders, error: refreshedError } = await supabase
            .from("riders")
            .select("*")
            .eq("owner_id", currentUserId)
            .order("name", { ascending: true });

          if (refreshedError) {
            throw refreshedError;
          }

          riderList = (refreshedRiders ?? []) as Rider[];
        }

        setRiders(riderList);
        setSelectedRiderIds(riderList.map((rider) => rider.id));
        setViewingRideLogging(false);

        await loadActiveVisit(currentUserId);
        await loadCompletedVisits(currentUserId, false);
        await loadSummary(currentUserId);
      } catch (err) {
        const message = err instanceof Error ? err.message : "Unable to load your data.";
        setError(message);
        setInitError(message);
      } finally {
        setAppLoading(false);
      }
    },
    [loadActiveVisit, loadCompletedVisits, loadSummary],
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
            setAuthChecked(true);
            setLoading(false);
            void loadAppData(sessionData.session.user.id);
          } else {
            setAuthChecked(true);
            setLoading(false);
          }
        }
      } catch (err) {
        if (!cancelled) {
          const message = err instanceof Error ? err.message : "Unable to initialize auth.";
          setError(message);
          setInitError(message);
          setAuthChecked(true);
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
          finishInitialization();
        } else {
          resetAppState();
          finishInitialization();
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
    setInitError(null);

    try {
      const { data, error: signInError } = await supabase.auth.signInWithPassword({
        email,
        password,
      });
      if (signInError) throw signInError;
      if (!data.user) throw new Error("Sign in succeeded but no user was returned.");

      setUserId(data.user.id);
      setAuthChecked(true);
      setLoading(false);
      void loadAppData(data.user.id);
      router.replace("/");
    } catch (err) {
      const message = err instanceof Error ? err.message : "Unable to sign in.";
      setError(message);
      setInitError(message);
      setAuthChecked(true);
      setLoading(false);
    } finally {
      setIsSigningIn(false);
    }
  };

  const handleLogout = async () => {
    setError(null);
    await supabase.auth.signOut();
    resetAppState();
  };

  const toggleRiderSelection = (riderId: string) => {
    setSelectedRiderIds((current) =>
      current.includes(riderId) ? current.filter((id) => id !== riderId) : [...current, riderId],
    );
  };

  const handleAddRider = async () => {
    const trimmedName = newRiderName.trim();
    if (!trimmedName || !userId) {
      return;
    }

    try {
      const { data, error } = await supabase
        .from("riders")
        .insert({ owner_id: userId, name: trimmedName })
        .select("*")
        .single();

      if (error) {
        throw error;
      }

      setRiders((prev) => [...prev, data as Rider]);
      setSelectedRiderIds((prev) => (prev.includes((data as Rider).id) ? prev : [...prev, (data as Rider).id]));
      setNewRiderName("");
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to add rider.");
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

    setCoasterSuggestions((data ?? []) as {
      id: string;
      owner_id: string;
      park_id: string;
      name: string;
      created_at: string;
    }[]);
  };

  const handleSelectCoaster = (coaster: {
    id: string;
    owner_id: string;
    park_id: string;
    name: string;
    created_at: string;
  }) => {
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
      let coaster: Coaster | null = selectedCoaster;
      if (!coaster) {
        const { data, error: coasterInsertError } = await supabase
          .from("coasters")
          .insert({ owner_id: userId, park_id: activePark.id, name: coasterName.trim() })
          .select("*")
          .single();

        if (coasterInsertError) throw coasterInsertError;
        coaster = data as Coaster | null;
      }

      if (!coaster) {
        throw new Error("Unable to resolve coaster.");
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
      await loadCompletedVisits(userId, showAllHistory);
      await loadSummary(userId);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to log ride.");
    } finally {
      setIsLoggingRide(false);
    }
  };

  const handleEndVisit = async () => {
    if (!activeVisit || !userId) return;
    if (!window.confirm("End this park day and return to the home screen?")) {
      return;
    }

    setIsEndingVisit(true);
    setError(null);

    try {
      const { error } = await supabase
        .from("park_visits")
        .update({ ended_at: new Date().toISOString() })
        .eq("owner_id", userId)
        .eq("id", activeVisit.id);

      if (error) {
        throw error;
      }

      setActiveVisit(null);
      setActivePark(null);
      setActiveVisitRiderNames([]);
      setViewingRideLogging(false);
      setCoasterName("");
      setSelectedCoaster(null);
      setCoasterSuggestions([]);
      setLastLoggedMessage("Park day ended.");
      await loadCompletedVisits(userId, false);
      await loadSummary(userId);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to end park day.");
    } finally {
      setIsEndingVisit(false);
    }
  };

  const handleContinueVisit = () => {
    setViewingRideLogging(true);
    setShowMenu(false);
  };

  const handleViewAllHistory = async () => {
    if (!userId) return;
    await loadCompletedVisits(userId, true);
  };

  if (!authChecked || loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-zinc-950 px-4 text-white">
        <div className="rounded-3xl border border-white/10 bg-black/60 px-6 py-8 text-center shadow-2xl backdrop-blur-xl">
          <p className="text-sm font-semibold uppercase tracking-[0.24em] text-amber-300">ASSETS</p>
          <h1 className="mt-3 text-2xl font-semibold">Preparing your log…</h1>
          <p className="mt-2 text-sm text-zinc-300">Loading your session and park history.</p>
          {initError ? (
            <div className="mt-5 rounded-3xl border border-rose-500/20 bg-rose-500/10 p-4 text-left text-sm text-rose-100">
              <p className="font-semibold">Initialization failed</p>
              <p className="mt-2">{initError}</p>
              <button
                type="button"
                onClick={() => {
                  setInitError(null);
                  setError(null);
                  setLoading(true);
                  void (async () => {
                    const { data: sessionData, error: sessionDataError } = await supabase.auth.getSession();
                    if (sessionDataError) {
                      setInitError(sessionDataError.message);
                      setLoading(false);
                      return;
                    }
                    if (!sessionData.session?.user) {
                      setAuthChecked(true);
                      setLoading(false);
                      return;
                    }
                    setUserId(sessionData.session.user.id);
                    await loadAppData(sessionData.session.user.id);
                  })();
                }}
                className="mt-4 rounded-3xl bg-amber-500 px-4 py-3 text-sm font-semibold text-zinc-950 transition hover:bg-amber-400"
              >
                Retry initialization
              </button>
            </div>
          ) : null}
        </div>
      </div>
    );
  }

  if (!userId) {
    return (
      <div className="relative flex min-h-screen items-center justify-center overflow-hidden bg-zinc-950 px-4 py-6 text-white sm:px-6 lg:px-8">
        <div className="absolute inset-0 bg-cover bg-center" style={{ backgroundImage: 'url("/coaster-splash.png")' }} />
        <div className="relative z-10 w-full max-w-md rounded-[28px] border border-white/10 bg-black/70 p-6 shadow-2xl backdrop-blur-xl">
          <div className="space-y-3 text-center">
            <p className="text-xs font-semibold uppercase tracking-[0.32em] text-amber-300">ASSETS</p>
            <h1 className="text-3xl font-semibold">Sign In</h1>
            <p className="text-sm text-zinc-300">Continue to your coaster and park log.</p>
          </div>

          <form onSubmit={handleLogin} className="mt-6 space-y-4">
            <label className="block text-sm font-medium text-zinc-100">
              <span className="mb-2 block text-xs uppercase tracking-[0.2em] text-zinc-400">Email</span>
              <input
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                className="w-full rounded-3xl border border-white/10 bg-white/10 px-4 py-3 text-base text-white outline-none placeholder:text-zinc-500"
                type="email"
                autoComplete="email"
                placeholder="name@example.com"
                required
              />
            </label>
            <label className="block text-sm font-medium text-zinc-100">
              <span className="mb-2 block text-xs uppercase tracking-[0.2em] text-zinc-400">Password</span>
              <input
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                className="w-full rounded-3xl border border-white/10 bg-white/10 px-4 py-3 text-base text-white outline-none placeholder:text-zinc-500"
                type="password"
                autoComplete="current-password"
                placeholder="••••••••"
                required
              />
            </label>
            {error ? (
              <p className="rounded-3xl bg-rose-500/15 px-4 py-3 text-sm text-rose-100">{error}</p>
            ) : null}
            <button
              type="submit"
              disabled={isSigningIn}
              className="w-full rounded-3xl bg-amber-500 px-4 py-3 text-base font-semibold text-zinc-950 transition hover:bg-amber-400 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {isSigningIn ? "Signing in…" : "Sign In"}
            </button>
          </form>
        </div>
      </div>
    );
  }

  return (
    <div className="relative min-h-screen overflow-visible bg-zinc-950 text-white">
      <div className="absolute inset-0 bg-[radial-gradient(circle_at_top,rgba(255,156,64,0.16),transparent_30%),radial-gradient(circle_at_bottom,rgba(120,71,58,0.18),transparent_35%)]" />
      <div className="absolute inset-0 bg-[linear-gradient(180deg,rgba(15,23,42,0.85),rgba(15,23,42,0.95))]" />
      <div className="relative z-10 mx-auto flex max-w-6xl flex-col gap-5 px-4 py-6 sm:px-6 lg:px-8">
        <header className="relative z-30 flex flex-col gap-4 rounded-[32px] border border-white/10 bg-zinc-900/70 p-5 shadow-2xl shadow-black/30 backdrop-blur-xl sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.32em] text-amber-300">ASSETS</p>
            <h1 className="mt-2 text-3xl font-semibold tracking-tight text-white">Coaster & Park Log</h1>
          </div>
          <div className="relative z-40">
            <button
              type="button"
              ref={menuButtonRef}
              aria-expanded={showMenu}
              onClick={() => setShowMenu((current) => !current)}
              className="inline-flex items-center gap-2 rounded-3xl border border-white/10 bg-zinc-950/80 px-4 py-3 text-sm font-semibold text-white shadow-sm transition hover:border-amber-400/40 hover:bg-zinc-900/90"
            >
              Menu
              <span className="rounded-full bg-amber-500 px-2 py-1 text-[11px] font-bold text-zinc-950">3</span>
            </button>

            {showMenu ? (
              <div
                ref={menuRef}
                className="absolute right-0 top-full z-50 mt-3 w-56 min-w-[14rem] overflow-visible rounded-3xl border border-white/10 bg-zinc-950/95 p-3 shadow-2xl shadow-black/40 backdrop-blur-xl"
                style={{ maxWidth: "calc(100vw - 1rem)" }}
              >
                <button
                  type="button"
                  onClick={() => {
                    setShowMenu(false);
                    document.getElementById("visit-history")?.scrollIntoView({ behavior: "smooth" });
                  }}
                  className="w-full rounded-2xl px-3 py-3 text-left text-sm font-medium text-white transition hover:bg-white/10"
                >
                  Visit History
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowMenu(false);
                    setShowManageRiders(true);
                  }}
                  className="mt-2 w-full rounded-2xl px-3 py-3 text-left text-sm font-medium text-white transition hover:bg-white/10"
                >
                  Manage Riders
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowMenu(false);
                    handleLogout();
                  }}
                  className="mt-2 w-full rounded-2xl px-3 py-3 text-left text-sm font-medium text-white transition hover:bg-white/10"
                >
                  Log Out
                </button>
              </div>
            ) : null}
          </div>
        </header>

        <main className="grid gap-5 xl:grid-cols-[1.2fr_0.8fr]">
          <section className="space-y-5">
            {activeVisit ? (
              <div className="rounded-[32px] border border-amber-500/20 bg-white/5 p-5 shadow-2xl shadow-black/20 backdrop-blur-xl">
                <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <p className="text-sm uppercase tracking-[0.28em] text-amber-300">Active park day</p>
                    <h2 className="mt-3 text-2xl font-semibold text-white">{activePark?.name}</h2>
                    <p className="mt-2 text-sm text-zinc-300">{formatDate(activeVisit.visit_date)}</p>
                  </div>
                  <div className="flex flex-col items-start gap-3 sm:items-end">
                    <span className="rounded-full bg-zinc-950/70 px-4 py-2 text-sm font-semibold text-white">
                      {activeVisitRideCount} ride{activeVisitRideCount === 1 ? "" : "s"}
                    </span>
                    <div className="rounded-full bg-zinc-950/70 px-4 py-2 text-sm text-zinc-300">
                      {activeVisitRiderNames.length} rider{activeVisitRiderNames.length === 1 ? "" : "s"}
                    </div>
                  </div>
                </div>
                <div className="mt-4 rounded-3xl border border-white/10 bg-zinc-950/60 p-4">
                  <p className="text-sm font-semibold uppercase tracking-[0.2em] text-zinc-300">Riders</p>
                  <p className="mt-3 text-base text-zinc-100">{activeVisitRiderNames.join(", ") || "No riders assigned"}</p>
                </div>
                <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center">
                  <button
                    type="button"
                    onClick={handleContinueVisit}
                    className="w-full rounded-3xl bg-amber-500 px-5 py-4 text-base font-semibold text-zinc-950 transition hover:bg-amber-400 sm:w-auto"
                  >
                    CONTINUE PARK DAY
                  </button>
                  <button
                    type="button"
                    onClick={startAddCoaster}
                    className="w-full rounded-3xl border border-amber-500/20 bg-amber-500/10 px-5 py-4 text-base font-semibold text-amber-200 transition hover:border-amber-400/40 sm:w-auto"
                  >
                    + ADD COASTER
                  </button>
                  <button
                    type="button"
                    onClick={handleEndVisit}
                    disabled={isEndingVisit}
                    className="w-full rounded-3xl border border-white/10 bg-zinc-950/80 px-5 py-4 text-base font-semibold text-white transition hover:border-amber-400/40 sm:w-auto"
                  >
                    {isEndingVisit ? "Ending…" : "End Park Day"}
                  </button>
                </div>
              </div>
            ) : null}

            <section className="rounded-[32px] border border-white/10 bg-zinc-900/70 p-6 shadow-2xl shadow-black/20 backdrop-blur-xl">
              <div className="space-y-3">
                <p className="text-sm uppercase tracking-[0.28em] text-amber-300">Ready to ride</p>
                <h2 className="text-3xl font-semibold text-white">Start a park day</h2>
                <p className="max-w-2xl text-sm text-zinc-300">
                  Use the existing park setup workflow to choose a park, select riders, add guests, and start your visit.
                </p>
              </div>

              <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:items-center">
                <button
                  type="button"
                  onClick={() => router.push("/daily-setup")}
                  disabled={Boolean(activeVisit)}
                  className="w-full rounded-3xl bg-amber-500 px-5 py-5 text-base font-semibold text-zinc-950 transition hover:bg-amber-400 disabled:cursor-not-allowed disabled:opacity-60 sm:w-auto"
                >
                  START A PARK DAY
                </button>
                {activeVisit ? (
                  <p className="text-sm text-zinc-300">
                    Finish or continue your current park day before starting a new one.
                  </p>
                ) : null}
              </div>
            </section>

            <section className="rounded-[32px] border border-white/10 bg-white/5 p-5 shadow-sm backdrop-blur-xl">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <p className="text-sm uppercase tracking-[0.28em] text-amber-300">Lifetime summary</p>
                  <h3 className="mt-2 text-xl font-semibold text-white">Your log at a glance</h3>
                </div>
              </div>

              <div className="mt-5 grid gap-4 sm:grid-cols-3">
                <div className="rounded-3xl border border-white/10 bg-zinc-950/70 p-4">
                  <p className="text-sm text-zinc-400">Parks Visited</p>
                  <p className="mt-3 text-3xl font-semibold text-white">{summary.parksVisited}</p>
                </div>
                <div className="rounded-3xl border border-white/10 bg-zinc-950/70 p-4">
                  <p className="text-sm text-zinc-400">Coasters Logged</p>
                  <p className="mt-3 text-3xl font-semibold text-white">{summary.coastersLogged}</p>
                </div>
                <div className="rounded-3xl border border-white/10 bg-zinc-950/70 p-4">
                  <p className="text-sm text-zinc-400">Total Rides</p>
                  <p className="mt-3 text-3xl font-semibold text-white">{summary.totalRides}</p>
                </div>
              </div>
            </section>

            <section id="visit-history" className="rounded-[32px] border border-white/10 bg-zinc-900/80 p-5 shadow-sm backdrop-blur-xl">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <p className="text-sm uppercase tracking-[0.28em] text-amber-300">Recent visits</p>
                  <h3 className="mt-2 text-xl font-semibold text-white">Completed park days</h3>
                </div>
                {!showAllHistory && completedVisits.length >= 3 ? (
                  <button
                    type="button"
                    onClick={handleViewAllHistory}
                    className="rounded-3xl border border-white/10 bg-zinc-950/70 px-4 py-2 text-sm font-semibold text-white transition hover:border-amber-400/40"
                  >
                    View All History
                  </button>
                ) : null}
              </div>

              {error ? (
                <div className="mt-4 rounded-3xl border border-rose-500/20 bg-rose-500/10 p-4 text-sm text-rose-100">
                  {error}
                </div>
              ) : null}

              {isLoadingHistory ? (
                <p className="mt-4 text-sm text-zinc-300">Loading history…</p>
              ) : completedVisits.length === 0 ? (
                <p className="mt-4 rounded-3xl border border-white/10 bg-white/5 p-4 text-sm text-zinc-300">
                  Your completed park visits will appear here.
                </p>
              ) : (
                <div className="mt-4 space-y-4">
                  {completedVisits.map((visit) => (
                    <div key={visit.id} className="rounded-3xl border border-white/10 bg-zinc-950/70 p-4">
                      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                        <div>
                          <p className="text-sm text-amber-300">{visit.park_name}</p>
                          <p className="mt-1 text-base font-semibold text-white">{formatDate(visit.visit_date)}</p>
                        </div>
                        <div className="rounded-full bg-zinc-900/80 px-3 py-1 text-sm text-zinc-300">
                          {visit.ride_count} rides
                        </div>
                      </div>
                      <p className="mt-3 text-sm text-zinc-400">Riders: {visit.rider_names.join(", ") || "—"}</p>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {viewingRideLogging && activeVisit ? (
              <section className="rounded-[32px] border border-white/10 bg-white/5 p-5 shadow-sm backdrop-blur-xl">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <p className="text-sm uppercase tracking-[0.28em] text-amber-300">Continue ride logging</p>
                    <h3 className="mt-2 text-xl font-semibold text-white">{activePark?.name}</h3>
                  </div>
                  <button
                    type="button"
                    onClick={() => setViewingRideLogging(false)}
                    className="rounded-3xl border border-white/10 bg-zinc-950/70 px-4 py-3 text-sm font-semibold text-white transition hover:border-amber-400/40"
                  >
                    Close logging
                  </button>
                </div>

                <div className="mt-5 space-y-4">
                  <div>
                    <label className="block text-sm font-medium text-zinc-200">Coaster</label>
                    <input
                      value={coasterName}
                      onChange={(event) => void handleCoasterSearch(event.target.value)}
                      className="mt-2 w-full rounded-3xl border border-white/10 bg-zinc-950/80 px-4 py-3 text-base text-white outline-none"
                      placeholder="Type or select a coaster"
                    />
                  </div>

                  {coasterSuggestions.length > 0 ? (
                    <div className="space-y-2 rounded-3xl border border-white/10 bg-zinc-950/80 p-3">
                      {coasterSuggestions.map((item) => (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => handleSelectCoaster(item)}
                          className="w-full rounded-2xl px-3 py-2 text-left text-sm text-white transition hover:bg-white/10"
                        >
                          {item.name}
                        </button>
                      ))}
                    </div>
                  ) : null}

                  <div>
                    <p className="text-sm font-medium text-zinc-200">Riders</p>
                    <div className="mt-3 flex flex-wrap gap-2">
                      {riders.map((rider) => (
                        <button
                          key={rider.id}
                          type="button"
                          onClick={() => toggleRiderSelection(rider.id)}
                          className={`rounded-full border px-4 py-2 text-sm font-medium transition ${selectedRiderIds.includes(rider.id)
                            ? "border-amber-400 bg-amber-500/15 text-amber-200"
                            : "border-white/10 text-zinc-300"
                          }`}
                        >
                          {rider.name}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="grid gap-3 sm:grid-cols-2">
                    <button
                      type="button"
                      onClick={() => void handleLogRide(false)}
                      disabled={isLoggingRide}
                      className="rounded-3xl bg-amber-500 px-4 py-4 text-base font-semibold text-zinc-950 transition hover:bg-amber-400 disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      {isLoggingRide ? "Logging ride…" : "Log Ride"}
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleLogRide(true)}
                      disabled={isLoggingRide}
                      className="rounded-3xl border border-white/10 bg-zinc-950/80 px-4 py-4 text-base font-semibold text-white transition hover:border-amber-400/40 disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      {isLoggingRide ? "Logging again…" : "Ride Again"}
                    </button>
                  </div>

                  {lastLoggedMessage ? (
                    <div className="rounded-3xl border border-emerald-500/20 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-100">
                      {lastLoggedMessage}
                    </div>
                  ) : null}
                </div>
              </section>
            ) : null}
          </section>

          <aside className="space-y-5">
            <section className="rounded-[32px] border border-white/10 bg-zinc-900/80 p-5 shadow-sm backdrop-blur-xl">
              <p className="text-sm uppercase tracking-[0.28em] text-amber-300">Need help?</p>
              <h3 className="mt-3 text-xl font-semibold text-white">Quick access</h3>
              <p className="mt-3 text-sm leading-6 text-zinc-300">
                Use the menu to jump to visit history, manage riders, or sign out. Starting a new park day is blocked when a current visit is open.
              </p>
            </section>
            <section className="rounded-[32px] border border-white/10 bg-zinc-900/80 p-5 shadow-sm backdrop-blur-xl">
              <p className="text-sm uppercase tracking-[0.28em] text-amber-300">Coaster credits</p>
              <div className="mt-4 grid gap-3 sm:grid-cols-2">
                <div className="rounded-3xl border border-white/10 bg-zinc-950/80 p-4">
                  <p className="text-sm text-zinc-400">Dennis</p>
                  <p className="mt-2 text-3xl font-semibold text-white">160</p>
                </div>
                <div className="rounded-3xl border border-white/10 bg-zinc-950/80 p-4">
                  <p className="text-sm text-zinc-400">Derrick</p>
                  <p className="mt-2 text-3xl font-semibold text-white">59</p>
                </div>
              </div>
            </section>
            <section className="rounded-[32px] border border-white/10 bg-zinc-900/80 p-5 shadow-sm backdrop-blur-xl">
              <p className="text-sm uppercase tracking-[0.28em] text-amber-300">Coaster credits</p>
              <div className="mt-4 grid gap-3 sm:grid-cols-2">
                <div className="rounded-3xl border border-white/10 bg-zinc-950/80 p-4">
                  <p className="text-sm text-zinc-400">Dennis</p>
                  <p className="mt-2 text-3xl font-semibold text-white">160</p>
                </div>
                <div className="rounded-3xl border border-white/10 bg-zinc-950/80 p-4">
                  <p className="text-sm text-zinc-400">Derrick</p>
                  <p className="mt-2 text-3xl font-semibold text-white">59</p>
                </div>
              </div>
            </section>

            <section className="rounded-[32px] border border-white/10 bg-zinc-900/80 p-5 shadow-sm backdrop-blur-xl">
              <p className="text-sm uppercase tracking-[0.28em] text-amber-300">Active visit</p>
              <div className="mt-4 space-y-3">
                <div className="rounded-3xl border border-white/10 bg-zinc-950/80 p-4 text-sm text-zinc-300">
                  <p className="font-semibold text-white">{activeVisit ? "Current park day" : "No active visit"}</p>
                  <p className="mt-2">{activeVisit ? `${activeVisitRiderNames.length} riders • ${activeVisitRideCount} rides` : "Start a park day to track rides."}</p>
                </div>
                <div className="rounded-3xl border border-white/10 bg-zinc-950/80 p-4 text-sm text-zinc-300">
                  <p className="font-semibold text-white">Lifetime pace</p>
                  <p className="mt-2">{summary.totalRides} logged rides</p>
                </div>
              </div>
            </section>
          </aside>
        </main>
      </div>

      {showManageRiders ? (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 p-4 backdrop-blur-sm sm:items-center">
          <div className="w-full max-w-md rounded-[32px] border border-white/10 bg-zinc-950/95 p-6 shadow-2xl shadow-black/40">
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="text-xs uppercase tracking-[0.3em] text-amber-300">Manage Riders</p>
                <h2 className="mt-2 text-2xl font-semibold text-white">Riders</h2>
              </div>
              <button
                type="button"
                onClick={() => setShowManageRiders(false)}
                className="rounded-full border border-white/10 bg-zinc-900/80 px-3 py-2 text-sm font-semibold text-white"
              >
                Close
              </button>
            </div>

            <div className="mt-5 space-y-4">
              <div>
                <label className="block text-sm font-medium text-zinc-200">Add a rider</label>
                <div className="mt-2 flex gap-2">
                  <input
                    value={newRiderName}
                    onChange={(event) => setNewRiderName(event.target.value)}
                    className="flex-1 rounded-3xl border border-white/10 bg-zinc-950/80 px-4 py-3 text-base text-white outline-none"
                    placeholder="Rider name"
                  />
                  <button
                    type="button"
                    onClick={handleAddRider}
                    className="rounded-3xl bg-amber-500 px-4 py-3 text-sm font-semibold text-zinc-950"
                  >
                    Add
                  </button>
                </div>
              </div>

              {riders.length === 0 ? (
                <p className="rounded-3xl border border-white/10 bg-zinc-950/80 p-4 text-sm text-zinc-300">
                  No riders are available yet. Add your first rider to get started.
                </p>
              ) : (
                <div className="grid gap-3">
                  {riders.map((rider) => (
                    <div key={rider.id} className="rounded-3xl border border-white/10 bg-zinc-950/80 p-4">
                      <p className="text-base font-medium text-white">{rider.name}</p>
                      <p className="mt-1 text-sm text-zinc-400">Added {new Date(rider.created_at).toLocaleDateString()}</p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      ) : null}

      {addCoasterStep ? (
        <div className="fixed inset-0 z-50 overflow-auto">
          <div className="absolute inset-0 bg-cover bg-center" style={{ backgroundImage: 'url("/coaster-log-background.png")' }} />
          <div className="relative mx-auto mt-10 mb-10 max-w-3xl px-4">
            <div className="relative rounded-[32px] border border-white/10 bg-zinc-950/95 p-6 shadow-2xl backdrop-blur-xl">
              <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                <div>
                  <p className="text-xs uppercase tracking-[0.32em] text-amber-300">Add coaster</p>
                  <h2 className="mt-2 text-3xl font-semibold text-white">
                    {addCoasterStep === "photo"
                      ? "Take a photo of the ride entrance sign"
                      : addCoasterStep === "confirmName"
                      ? "Confirm the ride name"
                      : addCoasterStep === "confirmRiders"
                      ? "Confirm riders"
                      : "Ride logged"}
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => resetAddCoasterFlow()}
                  className="rounded-3xl border border-white/10 bg-zinc-950/80 px-4 py-2 text-sm font-semibold text-white transition hover:border-amber-400/40"
                >
                  Cancel
                </button>
              </div>

              <div className="mt-6 space-y-5">
                {addCoasterStep === "photo" ? (
                  <div className="space-y-5">
                    <p className="text-sm text-zinc-300">Use the camera or select a photo of the ride entrance sign. This image is used only to suggest the coaster name.</p>
                    <div className="rounded-3xl border border-white/10 bg-zinc-950/80 p-4">
                      {photoPreviewUrl ? (
                        <img src={photoPreviewUrl} alt="Entrance sign preview" className="w-full rounded-3xl object-cover" />
                      ) : (
                        <div className="flex min-h-[200px] items-center justify-center rounded-3xl border border-dashed border-white/20 bg-black/40 text-center text-sm text-zinc-400">
                          No photo selected yet.
                        </div>
                      )}
                    </div>

                    <div className="flex flex-col gap-3 sm:flex-row">
                      <label className="w-full sm:w-auto">
                        <span className="sr-only">Choose photo</span>
                        <input
                          type="file"
                          accept="image/*"
                          capture="environment"
                          onChange={(event) => handlePhotoFileChange(event.target.files?.[0] ?? null)}
                          className="hidden"
                          id="add-coaster-photo-input"
                        />
                        <button
                          type="button"
                          onClick={() => document.getElementById("add-coaster-photo-input")?.click()}
                          className="w-full rounded-3xl bg-amber-500 px-4 py-3 text-base font-semibold text-zinc-950 transition hover:bg-amber-400"
                        >
                          {photoPreviewUrl ? "Choose another photo" : "Take photo or choose file"}
                        </button>
                      </label>
                    </div>

                    {workflowError ? (
                      <p className="rounded-3xl bg-rose-500/15 px-4 py-3 text-sm text-rose-100">{workflowError}</p>
                    ) : null}

                    <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
                      <button
                        type="button"
                        onClick={handleContinueFromPhoto}
                        disabled={!selectedPhotoFile || isOcrLoading}
                        className="w-full rounded-3xl bg-amber-500 px-4 py-4 text-base font-semibold text-zinc-950 transition hover:bg-amber-400 disabled:cursor-not-allowed disabled:opacity-60 sm:w-auto"
                      >
                        {isOcrLoading ? "Reading photo…" : "Continue"}
                      </button>
                      {photoPreviewUrl ? (
                        <button
                          type="button"
                          onClick={handleRetakePhoto}
                          className="w-full rounded-3xl border border-white/10 bg-zinc-950/80 px-4 py-4 text-base font-semibold text-white transition hover:border-amber-400/40 sm:w-auto"
                        >
                          Retake Photo
                        </button>
                      ) : null}
                    </div>
                  </div>
                ) : addCoasterStep === "confirmName" ? (
                  <div className="space-y-5">
                    {ocrSuggestion ? (
                      <div className="rounded-3xl border border-white/10 bg-zinc-950/80 p-4">
                        <p className="text-sm uppercase tracking-[0.2em] text-amber-300">Detected ride name</p>
                        <p className="mt-3 text-xl font-semibold text-white">{ocrSuggestion}</p>
                      </div>
                    ) : (
                      <p className="text-sm text-zinc-300">No ride name could be detected. Enter the ride name manually.</p>
                    )}

                    <div className="space-y-3">
                      {rideNameStage === "suggestion" && ocrSuggestion ? (
                        <div className="grid gap-3 sm:grid-cols-2">
                          <button
                            type="button"
                            onClick={() => {
                              setRideNameDraft(ocrSuggestion);
                              confirmRideName();
                            }}
                            className="w-full rounded-3xl bg-amber-500 px-4 py-4 text-base font-semibold text-zinc-950 transition hover:bg-amber-400"
                          >
                            Yes, use this name
                          </button>
                          <button
                            type="button"
                            onClick={handleRejectSuggestion}
                            className="w-full rounded-3xl border border-white/10 bg-zinc-950/80 px-4 py-4 text-base font-semibold text-white transition hover:border-amber-400/40"
                          >
                            No, enter manually
                          </button>
                        </div>
                      ) : null}

                      {(rideNameStage === "manual" || !ocrSuggestion) && (
                        <div className="space-y-3">
                          <label className="block text-sm font-medium text-zinc-100">Enter the ride name</label>
                          <input
                            value={rideNameDraft}
                            onChange={(event) => setRideNameDraft(event.target.value)}
                            className="w-full rounded-3xl border border-white/10 bg-zinc-950/80 px-4 py-3 text-base text-white outline-none"
                            placeholder="Ride name"
                          />
                          {workflowError ? (
                            <p className="rounded-3xl bg-rose-500/15 px-4 py-3 text-sm text-rose-100">{workflowError}</p>
                          ) : null}
                          <button
                            type="button"
                            onClick={confirmRideName}
                            className="w-full rounded-3xl bg-amber-500 px-4 py-4 text-base font-semibold text-zinc-950 transition hover:bg-amber-400"
                          >
                            Confirm name
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                ) : addCoasterStep === "confirmRiders" ? (
                  <div className="space-y-5">
                    <div className="rounded-3xl border border-white/10 bg-zinc-950/80 p-4">
                      <p className="text-sm uppercase tracking-[0.2em] text-amber-300">Ride</p>
                      <p className="mt-3 text-xl font-semibold text-white">{confirmedRideName}</p>
                    </div>
                    <div className="space-y-3">
                      <p className="text-sm uppercase tracking-[0.2em] text-amber-300">Confirm riders riding</p>
                      <div className="grid gap-3">
                        {activeVisitRiders.map((rider) => (
                          <button
                            key={rider.id}
                            type="button"
                            onClick={() => toggleConfirmRider(rider.id)}
                            className={`w-full rounded-3xl border px-4 py-4 text-left text-sm font-semibold transition ${selectedConfirmRiderIds.includes(rider.id)
                              ? "border-amber-400 bg-amber-500/15 text-amber-100"
                              : "border-white/10 bg-zinc-950/80 text-white"
                            }`}
                          >
                            {rider.name}
                          </button>
                        ))}
                      </div>
                    </div>

                    {workflowError ? (
                      <p className="rounded-3xl bg-rose-500/15 px-4 py-3 text-sm text-rose-100">{workflowError}</p>
                    ) : null}

                    <div className="grid gap-3 sm:grid-cols-2">
                      <button
                        type="button"
                        onClick={handleConfirmAllRiders}
                        disabled={isSavingRideEvent}
                        className="w-full rounded-3xl bg-amber-500 px-4 py-4 text-base font-semibold text-zinc-950 transition hover:bg-amber-400 disabled:cursor-not-allowed disabled:opacity-60"
                      >
                        {isSavingRideEvent ? "Logging…" : "+ CONFIRM ALL RIDERS"}
                      </button>
                      <button
                        type="button"
                        onClick={handleLogSelectedRiders}
                        disabled={isSavingRideEvent}
                        className="w-full rounded-3xl border border-white/10 bg-zinc-950/80 px-4 py-4 text-base font-semibold text-white transition hover:border-amber-400/40 disabled:cursor-not-allowed disabled:opacity-60"
                      >
                        {isSavingRideEvent ? "Logging…" : "LOG SELECTED RIDERS"}
                      </button>
                    </div>
                  </div>
                ) : addCoasterStep === "success" && rideLogSuccess ? (
                  <div className="space-y-5">
                    <div className="rounded-3xl border border-emerald-500/20 bg-emerald-500/10 p-5 text-white">
                      <p className="text-sm uppercase tracking-[0.2em] text-emerald-200">Ride logged successfully</p>
                      <h3 className="mt-2 text-2xl font-semibold">{rideLogSuccess.coasterName}</h3>
                    </div>
                    <div className="grid gap-3 sm:grid-cols-2">
                      <div className="rounded-3xl border border-white/10 bg-zinc-950/80 p-4">
                        <p className="text-sm text-zinc-400">Park</p>
                        <p className="mt-2 text-base font-semibold text-white">{rideLogSuccess.parkName}</p>
                      </div>
                      <div className="rounded-3xl border border-white/10 bg-zinc-950/80 p-4">
                        <p className="text-sm text-zinc-400">Time logged</p>
                        <p className="mt-2 text-base font-semibold text-white">{formatDate(rideLogSuccess.loggedAt)} {formatTime(rideLogSuccess.loggedAt)}</p>
                      </div>
                    </div>
                    <div className="rounded-3xl border border-white/10 bg-zinc-950/80 p-4">
                      <p className="text-sm text-zinc-400">Riders</p>
                      <p className="mt-2 text-base font-semibold text-white">{rideLogSuccess.confirmedRiders.join(", ")}</p>
                    </div>
                    <div className="grid gap-3 sm:grid-cols-2">
                      <button
                        type="button"
                        onClick={() => {
                          resetAddCoasterFlow();
                          startAddCoaster();
                        }}
                        className="w-full rounded-3xl bg-amber-500 px-4 py-4 text-base font-semibold text-zinc-950 transition hover:bg-amber-400"
                      >
                        + ADD ANOTHER COASTER
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setAddCoasterStep(null);
                          setViewingRideLogging(true);
                        }}
                        className="w-full rounded-3xl border border-white/10 bg-zinc-950/80 px-4 py-4 text-base font-semibold text-white transition hover:border-amber-400/40"
                      >
                        View Today&apos;s Ride Log
                      </button>
                    </div>
                  </div>
                ) : null}
              </div>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
