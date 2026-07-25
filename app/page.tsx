"use client";

import { useEffect, useRef, useState } from "react";
import type { FormEvent, MouseEvent as ReactMouseEvent } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/app/auth-provider";
import {
  createRider,
  deleteParkDay,
  endParkDay,
  ensureRiders,
  formatDataError,
  loadActiveParkDay,
  loadCompletedVisits,
  loadRiderRecords,
  loadRideEvents,
  loadSummary,
  manageRider,
  renameRider,
  updateParkDay,
  verifyVisitOwnership,
} from "@/lib/coaster-data";
import type {
  ActiveVisit,
  HistoryEntry,
  RideEvent,
  Rider,
  RiderRecord,
  Summary,
} from "@/lib/coaster-data";
import { supabase } from "@/lib/supabase";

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

function formatDateInput(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? ""
    : date.toISOString().slice(0, 10);
}

const emptySummary: Summary = {
  parksVisited: 0,
  coastersLogged: 0,
  totalRides: 0,
};

const SIGN_IN_TIMEOUT_MS = 15000;
const MUSIC_PREFERENCE_KEY = "assets-sign-in-music";
const SIGN_IN_MUSIC_PATH = "/log-in-music.mp3";

type RiderDeleteWorkflow = {
  source: Rider;
  stage: 1 | 2 | 3;
  mode: "transfer" | "delete" | null;
  destinationRiderId: string;
  confirmationName: string;
};

type SignInErrorLike = {
  code?: unknown;
  details?: unknown;
  message?: unknown;
  status?: unknown;
};

function stringValue(value: unknown) {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function detailsValue(value: unknown) {
  const text = stringValue(value);
  if (text) {
    return text;
  }
  if (value && typeof value === "object") {
    try {
      return JSON.stringify(value);
    } catch {
      return String(value);
    }
  }
  return null;
}

function formatSignInError(error: unknown) {
  const candidate =
    error && typeof error === "object"
      ? (error as SignInErrorLike)
      : {};
  const message =
    stringValue(candidate.message) ??
    (error instanceof Error ? error.message : "Unable to sign in.");
  const code = stringValue(candidate.code);
  const details = detailsValue(candidate.details);
  const status =
    typeof candidate.status === "number" ? candidate.status : null;

  return [
    message,
    code ? `Code: ${code}` : null,
    status ? `Status: ${status}` : null,
    details ? `Details: ${details}` : null,
  ]
    .filter(Boolean)
    .join(" | ");
}

function canRetrySignIn(error: unknown) {
  const candidate =
    error && typeof error === "object"
      ? (error as SignInErrorLike)
      : {};
  const code = stringValue(candidate.code)?.toLocaleLowerCase();
  const message = (
    stringValue(candidate.message) ??
    (error instanceof Error ? error.message : "")
  ).toLocaleLowerCase();
  const status =
    typeof candidate.status === "number" ? candidate.status : null;

  return (
    code === "request_timeout" ||
    status === null ||
    status >= 500 ||
    message.includes("fetch") ||
    message.includes("network") ||
    message.includes("timed out")
  );
}

async function signInWithTimeout(email: string, password: string) {
  let timeoutId: ReturnType<typeof setTimeout> | undefined;
  const signInRequest = supabase.auth.signInWithPassword({ email, password });

  try {
    return await Promise.race([
      signInRequest,
      new Promise<never>((_, reject) => {
        timeoutId = setTimeout(() => {
          reject(
            Object.assign(
              new Error(
                "The sign-in request timed out. Check the phone's connection and retry.",
              ),
              { code: "request_timeout", status: 408 },
            ),
          );
        }, SIGN_IN_TIMEOUT_MS);
      }),
    ]);
  } finally {
    if (timeoutId) {
      clearTimeout(timeoutId);
    }
  }
}

export default function Home() {
  const router = useRouter();
  const {
    authState,
    userId,
    error: authError,
    errorStep,
    retry,
    returnToSignIn,
    completeSignIn,
  } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [isSigningIn, setIsSigningIn] = useState(false);
  const [loginError, setLoginError] = useState<string | null>(null);
  const [canRetryLogin, setCanRetryLogin] = useState(false);
  const [signInFormReady, setSignInFormReady] = useState(false);
  const [musicEnabled, setMusicEnabled] = useState(true);
  const [musicPreferenceReady, setMusicPreferenceReady] = useState(false);
  const [musicNeedsInteraction, setMusicNeedsInteraction] = useState(false);
  const [showMenu, setShowMenu] = useState(false);
  const [showManageRiders, setShowManageRiders] = useState(false);
  const [newRiderName, setNewRiderName] = useState("");
  const [riders, setRiders] = useState<Rider[]>([]);
  const [riderRecords, setRiderRecords] = useState<RiderRecord[]>([]);
  const [isLoadingRiderRecords, setIsLoadingRiderRecords] = useState(false);
  const [riderManagementError, setRiderManagementError] = useState<
    string | null
  >(null);
  const [openRiderMenuId, setOpenRiderMenuId] = useState<string | null>(null);
  const [renamingRider, setRenamingRider] = useState<Rider | null>(null);
  const [renameDraft, setRenameDraft] = useState("");
  const [isRenamingRider, setIsRenamingRider] = useState(false);
  const [riderDeleteWorkflow, setRiderDeleteWorkflow] =
    useState<RiderDeleteWorkflow | null>(null);
  const [isProcessingRider, setIsProcessingRider] = useState(false);
  const [activeVisit, setActiveVisit] = useState<ActiveVisit | null>(null);
  const [todayRides, setTodayRides] = useState<RideEvent[]>([]);
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [summary, setSummary] = useState<Summary>(emptySummary);
  const [isCoreLoading, setIsCoreLoading] = useState(true);
  const [isHistoryLoading, setIsHistoryLoading] = useState(true);
  const [coreDataUserId, setCoreDataUserId] = useState<string | null>(null);
  const [historyDataUserId, setHistoryDataUserId] = useState<string | null>(
    null,
  );
  const [showAllHistory, setShowAllHistory] = useState(false);
  const [coreError, setCoreError] = useState<string | null>(null);
  const [currentDayNotice, setCurrentDayNotice] = useState<string | null>(null);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [isAddingRider, setIsAddingRider] = useState(false);
  const [isEndingVisit, setIsEndingVisit] = useState(false);
  const [historyMenu, setHistoryMenu] = useState<{
    visit: HistoryEntry;
    top: number;
    left: number;
    width: number;
  } | null>(null);
  const [editingVisit, setEditingVisit] = useState<HistoryEntry | null>(null);
  const [deletingVisit, setDeletingVisit] = useState<HistoryEntry | null>(
    null,
  );
  const [editParkName, setEditParkName] = useState("");
  const [editVisitDate, setEditVisitDate] = useState("");
  const [editRiderIds, setEditRiderIds] = useState<string[]>([]);
  const [visitActionError, setVisitActionError] = useState<string | null>(
    null,
  );
  const [isSavingVisit, setIsSavingVisit] = useState(false);
  const [isDeletingVisit, setIsDeletingVisit] = useState(false);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const historyMenuRef = useRef<HTMLDivElement>(null);
  const loginFormRef = useRef<HTMLFormElement>(null);
  const signingInRef = useRef(false);
  const savingVisitRef = useRef(false);
  const deletingVisitRef = useRef(false);
  const renamingRiderRef = useRef(false);
  const processingRiderRef = useRef(false);
  const signInAudioRef = useRef<HTMLAudioElement>(null);

  useEffect(() => {
    let active = true;

    void Promise.resolve().then(() => {
      if (!active) {
        return;
      }

      let enabled = true;
      try {
        enabled =
          window.sessionStorage.getItem(MUSIC_PREFERENCE_KEY) !== "off";
      } catch {
        // Session storage can be unavailable in privacy-restricted browsers.
      }
      const navigationEntry = performance.getEntriesByType(
        "navigation",
      )[0] as PerformanceNavigationTiming | undefined;
      console.info(`[AUTH ${new Date().toISOString()}] sign-in hydrated`, {
        navigationType: navigationEntry?.type ?? "unknown",
      });
      setMusicEnabled(enabled);
      setMusicPreferenceReady(true);
      setSignInFormReady(true);
    });

    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const audio = signInAudioRef.current;
    if (!audio) {
      return;
    }

    audio.loop = true;
    audio.volume = 0.25;

    const stopAndReset = () => {
      audio.pause();
      audio.currentTime = 0;
    };

    if (
      authState !== "signed_out" ||
      !musicPreferenceReady ||
      !musicEnabled
    ) {
      stopAndReset();
      return;
    }

    let disposed = false;
    let listenersAdded = false;
    const interactionEvents = [
      "pointerdown",
      "touchstart",
      "click",
      "keydown",
    ] as const;

    const removeInteractionListeners = () => {
      if (!listenersAdded) {
        return;
      }
      listenersAdded = false;
      interactionEvents.forEach((eventName) => {
        document.removeEventListener(eventName, startAfterInteraction, true);
      });
    };

    const attemptPlayback = (fromInteraction: boolean) => {
      void audio
        .play()
        .then(() => {
          if (disposed) {
            return;
          }
          setMusicNeedsInteraction(false);
          removeInteractionListeners();
        })
        .catch(() => {
          if (disposed) {
            return;
          }
          setMusicNeedsInteraction(true);
          if (fromInteraction || listenersAdded) {
            return;
          }
          listenersAdded = true;
          interactionEvents.forEach((eventName) => {
            document.addEventListener(eventName, startAfterInteraction, true);
          });
        });
    };

    function startAfterInteraction() {
      if (disposed) {
        return;
      }
      removeInteractionListeners();
      attemptPlayback(true);
    }

    // Install the fallback before attempting autoplay so an immediate mobile
    // interaction cannot occur before the rejected play promise settles.
    listenersAdded = true;
    interactionEvents.forEach((eventName) => {
      document.addEventListener(eventName, startAfterInteraction, true);
    });
    attemptPlayback(false);

    return () => {
      disposed = true;
      removeInteractionListeners();
      stopAndReset();
    };
  }, [authState, musicEnabled, musicPreferenceReady]);

  useEffect(() => {
    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (
        menuRef.current?.contains(target) ||
        menuButtonRef.current?.contains(target)
      ) {
        return;
      }
      setShowMenu(false);
    };

    document.addEventListener("pointerdown", handlePointerDown);
    return () => document.removeEventListener("pointerdown", handlePointerDown);
  }, []);

  useEffect(() => {
    const closeHistoryMenu = (event: PointerEvent) => {
      if (historyMenuRef.current?.contains(event.target as Node)) {
        return;
      }
      setHistoryMenu(null);
    };
    const closeForViewportChange = () => setHistoryMenu(null);

    document.addEventListener("pointerdown", closeHistoryMenu);
    window.addEventListener("resize", closeForViewportChange);
    window.addEventListener("scroll", closeForViewportChange, true);
    return () => {
      document.removeEventListener("pointerdown", closeHistoryMenu);
      window.removeEventListener("resize", closeForViewportChange);
      window.removeEventListener("scroll", closeForViewportChange, true);
    };
  }, []);

  useEffect(() => {
    if (authState !== "signed_in" || !userId) {
      return;
    }

    let active = true;

    void ensureRiders(userId)
      .then((nextRiders) => {
        if (active) {
          setRiders(nextRiders);
        }
      })
      .catch((dataError: unknown) => {
        if (active) {
          setCurrentDayNotice(
            `Saved riders could not be loaded: ${formatDataError(
              dataError,
              "Unknown riders query error.",
            )}`,
          );
        }
      });

    void loadActiveParkDay(userId)
      .then(async ({ activeVisit: nextVisit, riderError }) => {
        if (!active) {
          return;
        }
        setActiveVisit(nextVisit);
        setCoreError(null);
        setCurrentDayNotice(
          riderError
            ? `This park day loaded, but its riders could not be loaded: ${riderError}`
            : null,
        );
        setIsCoreLoading(false);
        setCoreDataUserId(userId);

        if (!nextVisit) {
          setTodayRides([]);
          return;
        }

        try {
          const rides = await loadRideEvents(userId, nextVisit.visit.id);
          if (active) {
            setTodayRides(rides);
          }
        } catch (dataError) {
          if (active) {
            setCurrentDayNotice(
              `The park day loaded, but today's ride history did not: ${formatDataError(
                dataError,
                "Unknown ride-history query error.",
              )}`,
            );
          }
        }
      })
      .catch((dataError: unknown) => {
        if (active) {
          setCoreError(
            formatDataError(
              dataError,
              "Unable to load the current park day.",
            ),
          );
        }
      })
      .finally(() => {
        if (active) {
          setIsCoreLoading(false);
          setCoreDataUserId(userId);
        }
      });

    void Promise.all([
      loadCompletedVisits(userId, false),
      loadSummary(userId),
    ])
      .then(([nextHistory, nextSummary]) => {
        if (!active) {
          return;
        }
        setHistory(nextHistory);
        setSummary(nextSummary);
        setHistoryError(null);
      })
      .catch((dataError: unknown) => {
        if (active) {
          setHistoryError(
            dataError instanceof Error
              ? dataError.message
              : "Unable to load park history.",
          );
        }
      })
      .finally(() => {
        if (active) {
          setIsHistoryLoading(false);
          setHistoryDataUserId(userId);
        }
      });

    return () => {
      active = false;
    };
  }, [authState, userId]);

  const handleLogin = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (signingInRef.current) {
      return;
    }

    const formData = new FormData(event.currentTarget);
    const submittedEmail = String(formData.get("email") ?? "")
      .trim()
      .toLowerCase();
    const submittedPassword = String(formData.get("password") ?? "");

    signingInRef.current = true;
    setIsSigningIn(true);
    setLoginError(null);
    setCanRetryLogin(false);
    setEmail(submittedEmail);
    setPassword(submittedPassword);
    console.info(`[AUTH ${new Date().toISOString()}] submit start`, {
      defaultPrevented: event.defaultPrevented,
    });

    try {
      console.info(`[AUTH ${new Date().toISOString()}] request start`, {
        method: "supabase.auth.signInWithPassword",
      });
      const { data, error } = await signInWithTimeout(
        submittedEmail,
        submittedPassword,
      );
      console.info(`[AUTH ${new Date().toISOString()}] request result`, {
        hasSession: Boolean(data.session),
        hasError: Boolean(error),
        errorCode: error?.code ?? null,
        errorStatus: error?.status ?? null,
      });
      if (error) {
        throw error;
      }
      const signedInUserId = data.session?.user.id;
      if (!signedInUserId) {
        throw Object.assign(
          new Error(
            "Supabase accepted the sign-in request but did not return a session.",
          ),
          { code: "missing_session" },
        );
      }

      console.info(`[AUTH ${new Date().toISOString()}] sign-in succeeded`, {
        hasSession: true,
      });
      signInAudioRef.current?.pause();
      if (signInAudioRef.current) {
        signInAudioRef.current.currentTime = 0;
      }
      completeSignIn(signedInUserId);
      console.info(`[AUTH ${new Date().toISOString()}] navigation`, {
        destination: "authenticated Home",
        mechanism: "auth state render",
        pageReload: false,
      });
    } catch (signInError) {
      const formattedError = formatSignInError(signInError);
      const errorFields =
        signInError && typeof signInError === "object"
          ? (signInError as SignInErrorLike)
          : {};
      console.error(`[AUTH ${new Date().toISOString()}] sign-in failed`, {
        message: stringValue(errorFields.message) ?? formattedError,
        code: stringValue(errorFields.code),
        status:
          typeof errorFields.status === "number"
            ? errorFields.status
            : null,
        details: detailsValue(errorFields.details),
      });
      setLoginError(formattedError);
      setCanRetryLogin(canRetrySignIn(signInError));
    } finally {
      signingInRef.current = false;
      setIsSigningIn(false);
    }
  };

  const handleLogout = async () => {
    setLoginError(null);
    const { error } = await supabase.auth.signOut();
    if (error) {
      setCoreError(error.message);
      return;
    }
    setShowMenu(false);
    setShowManageRiders(false);
  };

  const handleMusicToggle = () => {
    const next = !musicEnabled;
    setMusicEnabled(next);
    try {
      window.sessionStorage.setItem(
        MUSIC_PREFERENCE_KEY,
        next ? "on" : "off",
      );
    } catch {
      // The control still works when session storage is unavailable.
    }

    const audio = signInAudioRef.current;
    if (!audio) {
      return;
    }

    audio.loop = true;
    audio.volume = 0.25;
    if (next) {
      // Keep this call directly inside the trusted control interaction.
      void audio
        .play()
        .then(() => setMusicNeedsInteraction(false))
        .catch(() => setMusicNeedsInteraction(true));
    } else {
      audio.pause();
      audio.currentTime = 0;
      setMusicNeedsInteraction(false);
    }
  };

  const handleAddRider = async () => {
    const cleanName = newRiderName.trim().replace(/\s+/g, " ");
    if (!userId || !cleanName || isAddingRider) {
      return;
    }

    if (
      riders.some(
        (rider) =>
          rider.name.trim().replace(/\s+/g, " ").toLocaleLowerCase() ===
          cleanName.toLocaleLowerCase(),
      )
    ) {
      setCoreError("That rider already exists.");
      return;
    }

    setIsAddingRider(true);
    try {
      const rider = await createRider(userId, cleanName);
      setRiders((current) =>
        current.some((item) => item.id === rider.id)
          ? current
          : [...current, rider].sort((a, b) =>
              a.name.localeCompare(b.name),
            ),
      );
      if (showManageRiders) {
        setRiderRecords(await loadRiderRecords(userId));
      }
      setNewRiderName("");
      setCoreError(null);
      setRiderManagementError(null);
    } catch (riderError) {
      const message = formatDataError(
        riderError,
        "Unable to add the rider.",
      );
      setCoreError(message);
      if (showManageRiders) {
        setRiderManagementError(message);
      }
    } finally {
      setIsAddingRider(false);
    }
  };

  const refreshRiderManagementData = async () => {
    if (!userId) {
      return;
    }

    const [nextRiders, nextRecords, activeResult, nextHistory, nextSummary] =
      await Promise.all([
        ensureRiders(userId),
        loadRiderRecords(userId),
        loadActiveParkDay(userId),
        loadCompletedVisits(userId, showAllHistory),
        loadSummary(userId),
      ]);
    setRiders(nextRiders);
    setRiderRecords(nextRecords);
    setActiveVisit(activeResult.activeVisit);
    setHistory(nextHistory);
    setSummary(nextSummary);
    setHistoryError(null);
    setCoreError(null);
    setCurrentDayNotice(activeResult.riderError);

    if (activeResult.activeVisit) {
      if (activeResult.activeVisit.riders.length === 0) {
        setTodayRides([]);
        router.push(
          `/daily-setup?visit=${encodeURIComponent(activeResult.activeVisit.visit.id)}&reason=missing-riders`,
        );
        return;
      }
      setTodayRides(
        await loadRideEvents(userId, activeResult.activeVisit.visit.id),
      );
    } else {
      setTodayRides([]);
    }
  };

  const handleOpenManageRiders = async () => {
    setShowMenu(false);
    setShowManageRiders(true);
    setOpenRiderMenuId(null);
    setRiderManagementError(null);
    if (!userId || isLoadingRiderRecords) {
      return;
    }

    setIsLoadingRiderRecords(true);
    try {
      setRiderRecords(await loadRiderRecords(userId));
    } catch (error) {
      setRiderManagementError(
        formatDataError(error, "Unable to load rider records."),
      );
    } finally {
      setIsLoadingRiderRecords(false);
    }
  };

  const handleRenameRider = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (
      !userId ||
      !renamingRider ||
      renamingRiderRef.current
    ) {
      return;
    }

    const cleanName = renameDraft.trim().replace(/\s+/g, " ");
    if (!cleanName) {
      setRiderManagementError("Enter a rider name.");
      return;
    }
    const normalizedName = cleanName.toLocaleLowerCase();
    if (
      riders.some(
        (rider) =>
          rider.id !== renamingRider.id &&
          rider.name.trim().replace(/\s+/g, " ").toLocaleLowerCase() ===
            normalizedName,
      )
    ) {
      setRiderManagementError(
        "A rider with that normalized name already exists.",
      );
      return;
    }

    renamingRiderRef.current = true;
    setIsRenamingRider(true);
    setRiderManagementError(null);
    try {
      await renameRider(userId, renamingRider.id, cleanName);
      await refreshRiderManagementData();
      setRenamingRider(null);
      setRenameDraft("");
    } catch (error) {
      setRiderManagementError(
        formatDataError(error, "Unable to rename this rider."),
      );
    } finally {
      renamingRiderRef.current = false;
      setIsRenamingRider(false);
    }
  };

  const beginRiderDelete = (rider: Rider) => {
    setOpenRiderMenuId(null);
    setRiderManagementError(null);
    setRiderDeleteWorkflow({
      source: rider,
      stage: 1,
      mode: null,
      destinationRiderId: "",
      confirmationName: "",
    });
  };

  const handleFinalRiderAction = async () => {
    if (
      !userId ||
      !riderDeleteWorkflow ||
      riderDeleteWorkflow.stage !== 3 ||
      !riderDeleteWorkflow.mode ||
      riderDeleteWorkflow.confirmationName !==
        riderDeleteWorkflow.source.name ||
      processingRiderRef.current
    ) {
      return;
    }
    if (
      riderDeleteWorkflow.mode === "transfer" &&
      !riderDeleteWorkflow.destinationRiderId
    ) {
      setRiderManagementError("Choose a destination rider.");
      return;
    }

    processingRiderRef.current = true;
    setIsProcessingRider(true);
    setRiderManagementError(null);
    try {
      await manageRider({
        userId,
        sourceRiderId: riderDeleteWorkflow.source.id,
        operation: riderDeleteWorkflow.mode,
        destinationRiderId:
          riderDeleteWorkflow.mode === "transfer"
            ? riderDeleteWorkflow.destinationRiderId
            : null,
      });
      await refreshRiderManagementData();
      setRiderDeleteWorkflow(null);
    } catch (error) {
      setRiderManagementError(
        formatDataError(error, "Unable to complete the rider operation."),
      );
    } finally {
      processingRiderRef.current = false;
      setIsProcessingRider(false);
    }
  };

  const handleEndVisit = async () => {
    if (!userId || !activeVisit || isEndingVisit) {
      return;
    }
    if (!window.confirm("End this park day and return to the home screen?")) {
      return;
    }

    setIsEndingVisit(true);
    try {
      await endParkDay(userId, activeVisit.visit.id);
      setActiveVisit(null);
      setTodayRides([]);
      const [nextHistory, nextSummary] = await Promise.all([
        loadCompletedVisits(userId, false),
        loadSummary(userId),
      ]);
      setHistory(nextHistory);
      setSummary(nextSummary);
      setCoreError(null);
    } catch (endError) {
      setCoreError(
        endError instanceof Error
          ? endError.message
          : "Unable to end the park day.",
      );
    } finally {
      setIsEndingVisit(false);
    }
  };

  const handleViewAllHistory = async () => {
    if (!userId || isHistoryLoading) {
      return;
    }
    setIsHistoryLoading(true);
    try {
      setHistory(await loadCompletedVisits(userId, true));
      setShowAllHistory(true);
      setHistoryError(null);
    } catch (loadError) {
      setHistoryError(
        loadError instanceof Error
          ? loadError.message
          : "Unable to load complete history.",
      );
    } finally {
      setIsHistoryLoading(false);
    }
  };

  const refreshHistoryAndSummary = async () => {
    if (!userId) {
      return;
    }
    const [nextHistory, nextSummary] = await Promise.all([
      loadCompletedVisits(userId, showAllHistory),
      loadSummary(userId),
    ]);
    setHistory(nextHistory);
    setSummary(nextSummary);
    setHistoryError(null);
    setHistoryDataUserId(userId);
  };

  const handleHistoryMenuToggle = (
    event: ReactMouseEvent<HTMLButtonElement>,
    visit: HistoryEntry,
  ) => {
    event.stopPropagation();
    if (historyMenu?.visit.id === visit.id) {
      setHistoryMenu(null);
      return;
    }

    const rect = event.currentTarget.getBoundingClientRect();
    const viewportPadding = 8;
    const menuGap = 8;
    const menuHeight = 112;
    const menuWidth = Math.min(224, window.innerWidth - viewportPadding * 2);
    const left = Math.min(
      window.innerWidth - menuWidth - viewportPadding,
      Math.max(viewportPadding, rect.right - menuWidth),
    );
    const fitsBelow =
      rect.bottom + menuGap + menuHeight <=
      window.innerHeight - viewportPadding;
    const top = fitsBelow
      ? rect.bottom + menuGap
      : Math.max(viewportPadding, rect.top - menuGap - menuHeight);

    setHistoryMenu({
      visit,
      top,
      left,
      width: menuWidth,
    });
  };

  const handleOpenEditVisit = async (visit: HistoryEntry) => {
    setHistoryMenu(null);
    setVisitActionError(null);
    if (!userId) {
      return;
    }

    try {
      await verifyVisitOwnership(userId, visit.id);
      setEditParkName(visit.park_name);
      setEditVisitDate(formatDateInput(visit.visit_date));
      setEditRiderIds(visit.rider_ids);
      setEditingVisit(visit);
    } catch (error) {
      setHistoryError(
        formatDataError(error, "Unable to verify this park day."),
      );
    }
  };

  const handleOpenDeleteVisit = async (visit: HistoryEntry) => {
    setHistoryMenu(null);
    setVisitActionError(null);
    if (!userId) {
      return;
    }

    try {
      await verifyVisitOwnership(userId, visit.id);
      setDeletingVisit(visit);
    } catch (error) {
      setHistoryError(
        formatDataError(error, "Unable to verify this park day."),
      );
    }
  };

  const toggleEditRider = (riderId: string) => {
    setEditRiderIds((current) =>
      current.includes(riderId)
        ? current.filter((id) => id !== riderId)
        : [...current, riderId],
    );
  };

  const handleSaveVisit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (
      !userId ||
      !editingVisit ||
      savingVisitRef.current
    ) {
      return;
    }
    if (!editParkName.trim()) {
      setVisitActionError("Enter a park name.");
      return;
    }
    if (!editVisitDate) {
      setVisitActionError("Choose a visit date.");
      return;
    }
    if (editRiderIds.length === 0) {
      setVisitActionError("Select at least one rider.");
      return;
    }

    savingVisitRef.current = true;
    setIsSavingVisit(true);
    setVisitActionError(null);
    try {
      await updateParkDay({
        userId,
        visitId: editingVisit.id,
        parkName: editParkName,
        visitDate: editVisitDate,
        riderIds: editRiderIds,
      });
      await refreshHistoryAndSummary();
      setEditingVisit(null);
    } catch (error) {
      setVisitActionError(
        formatDataError(error, "Unable to save park-day changes."),
      );
    } finally {
      savingVisitRef.current = false;
      setIsSavingVisit(false);
    }
  };

  const handleDeleteVisit = async () => {
    if (
      !userId ||
      !deletingVisit ||
      deletingVisitRef.current
    ) {
      return;
    }

    deletingVisitRef.current = true;
    setIsDeletingVisit(true);
    setVisitActionError(null);
    try {
      await deleteParkDay(userId, deletingVisit.id);
      if (activeVisit?.visit.id === deletingVisit.id) {
        setActiveVisit(null);
        setTodayRides([]);
      }
      await refreshHistoryAndSummary();
      setDeletingVisit(null);
      window.requestAnimationFrame(() =>
        document
          .getElementById("visit-history")
          ?.scrollIntoView({ block: "start" }),
      );
    } catch (error) {
      setVisitActionError(
        formatDataError(error, "Unable to delete this park day."),
      );
    } finally {
      deletingVisitRef.current = false;
      setIsDeletingVisit(false);
    }
  };

  const corePending = isCoreLoading || coreDataUserId !== userId;
  const historyPending =
    isHistoryLoading || historyDataUserId !== userId;
  const riderDeleteRecord = riderDeleteWorkflow
    ? riderRecords.find(
        (record) => record.riderId === riderDeleteWorkflow.source.id,
      ) ?? null
    : null;
  const riderDeleteDestination = riderDeleteWorkflow?.destinationRiderId
    ? riders.find(
        (rider) => rider.id === riderDeleteWorkflow.destinationRiderId,
      ) ?? null
    : null;

  if (authState === "loading") {
    return (
      <main className="app-shell app-page flex items-center justify-center">
        <section className="app-surface max-w-md px-5 py-8 text-center sm:px-6">
          <p className="eyebrow">ASSETS</p>
          <h1 className="mt-3 text-2xl font-semibold">Preparing your log…</h1>
          <p className="mt-2 text-sm text-zinc-300">
            Restoring your secure session.
          </p>
        </section>
      </main>
    );
  }

  if (authState === "error") {
    return (
      <main className="app-shell app-page flex items-center justify-center">
        <section className="app-surface max-w-md p-5 sm:p-6">
          <p className="eyebrow">ASSETS</p>
          <h1 className="mt-3 text-2xl font-semibold">
            We couldn&apos;t prepare your log
          </h1>
          <p className="wrap-safe mt-3 rounded-xl border border-white/10 bg-zinc-950/70 p-3 text-sm text-zinc-200">
            Failed step: {errorStep ?? "authentication initialization"}
          </p>
          <p className="wrap-safe mt-3 text-sm leading-6 text-rose-100">
            {authError}
          </p>
          <div className="mt-5 grid gap-3 min-[390px]:grid-cols-2">
            <button
              type="button"
              onClick={retry}
              className="touch-button bg-amber-500 text-zinc-950"
            >
              RETRY
            </button>
            <button
              type="button"
              onClick={() => void returnToSignIn()}
              className="touch-button border border-white/10 bg-zinc-950/80"
            >
              RETURN TO SIGN IN
            </button>
          </div>
        </section>
      </main>
    );
  }

  if (authState === "signed_out") {
    return (
      <main className="app-shell app-page relative flex items-center justify-center">
        <section className="relative z-10 w-full max-w-md rounded-[28px] border border-white/15 bg-black/70 p-5 shadow-2xl backdrop-blur-xl sm:p-6">
          <audio
            ref={signInAudioRef}
            src={SIGN_IN_MUSIC_PATH}
            loop
            preload="auto"
          />
          <div className="text-center">
            <p className="eyebrow">ASSETS</p>
            <h1 className="mt-3 text-3xl font-semibold">Sign In</h1>
            <p className="mt-2 text-sm text-zinc-300">
              Continue to your coaster and park log.
            </p>
            <button
              type="button"
              aria-pressed={musicEnabled}
              aria-label={`Turn sign-in music ${musicEnabled ? "off" : "on"}`}
              onClick={handleMusicToggle}
              className="touch-target mt-3 inline-flex items-center justify-center rounded-full border border-white/15 bg-zinc-950/75 px-3 text-xs font-semibold text-zinc-200"
            >
              Music {musicEnabled ? "On" : "Off"}
            </button>
            {musicEnabled && musicNeedsInteraction ? (
              <p role="status" className="mt-2 text-xs text-zinc-300">
                Tap to start music.
              </p>
            ) : null}
          </div>

          <form
            ref={loginFormRef}
            onSubmit={handleLogin}
            className="mt-6 space-y-4"
          >
            <label className="block text-sm font-medium">
              <span className="mb-2 block text-xs uppercase tracking-[0.2em] text-zinc-300">
                Email
              </span>
              <input
                name="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                className="form-input"
                type="email"
                autoComplete="email"
                inputMode="email"
                placeholder="name@example.com"
                disabled={!signInFormReady}
                required
              />
            </label>
            <label className="block text-sm font-medium">
              <span className="mb-2 block text-xs uppercase tracking-[0.2em] text-zinc-300">
                Password
              </span>
              <input
                name="password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                className="form-input"
                type="password"
                autoComplete="current-password"
                disabled={!signInFormReady}
                placeholder="••••••••"
                required
              />
            </label>
            {loginError ? (
              <p className="wrap-safe rounded-2xl bg-rose-500/15 p-3 text-sm text-rose-100">
                {loginError}
              </p>
            ) : null}
            {canRetryLogin ? (
              <button
                type="button"
                onClick={() => loginFormRef.current?.requestSubmit()}
                disabled={isSigningIn}
                className="touch-button border border-white/10 bg-zinc-950/80"
              >
                RETRY
              </button>
            ) : null}
            <button
              type="submit"
              disabled={!signInFormReady || isSigningIn}
              className="touch-button bg-amber-500 text-zinc-950"
            >
              {isSigningIn ? "Signing in…" : "Sign In"}
            </button>
          </form>
        </section>
      </main>
    );
  }

  return (
    <main className="app-shell app-page relative">
      <div className="pointer-events-none fixed inset-0 bg-[radial-gradient(circle_at_top,rgba(255,156,64,0.16),transparent_34%),radial-gradient(circle_at_bottom,rgba(120,71,58,0.16),transparent_36%)]" />
      <div className="relative z-10 mx-auto flex w-full max-w-6xl flex-col gap-5">
        <header className="app-surface relative z-30 flex max-w-none flex-col gap-4 p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5">
          <div className="min-w-0">
            <p className="eyebrow">ASSETS</p>
            <h1 className="wrap-safe mt-2 text-2xl font-semibold tracking-tight sm:text-3xl">
              Coaster &amp; Park Log
            </h1>
          </div>
          <div className="relative z-40 flex self-start gap-2 sm:self-auto">
            <button
              type="button"
              onClick={() => router.push("/records")}
              className="touch-target inline-flex items-center rounded-2xl border border-amber-500/30 bg-amber-500/10 px-4 text-sm font-semibold text-amber-100"
            >
              RECORDS
            </button>
            <button
              ref={menuButtonRef}
              type="button"
              aria-expanded={showMenu}
              aria-controls="app-menu"
              onClick={() => setShowMenu((current) => !current)}
              className="touch-target inline-flex items-center gap-2 rounded-2xl border border-white/10 bg-zinc-950/90 px-4 text-sm font-semibold"
            >
              Menu
            </button>
            {showMenu ? (
              <div
                id="app-menu"
                ref={menuRef}
                className="absolute right-0 top-full z-[70] mt-2 w-64 max-w-[calc(100vw-2rem)] rounded-2xl border border-white/15 bg-zinc-950 p-2 shadow-2xl"
              >
                <button
                  type="button"
                  onClick={() => {
                    setShowMenu(false);
                    document
                      .getElementById("visit-history")
                      ?.scrollIntoView({ behavior: "smooth" });
                  }}
                  className="touch-target w-full rounded-xl px-3 text-left text-sm font-medium hover:bg-white/10"
                >
                  Visit History
                </button>
                <button
                  type="button"
                  onClick={() => void handleOpenManageRiders()}
                  className="touch-target mt-1 w-full rounded-xl px-3 text-left text-sm font-medium hover:bg-white/10"
                >
                  Manage Riders
                </button>
                <button
                  type="button"
                  onClick={() => void handleLogout()}
                  className="touch-target mt-1 w-full rounded-xl px-3 text-left text-sm font-medium hover:bg-white/10"
                >
                  Log Out
                </button>
              </div>
            ) : null}
          </div>
        </header>

        {coreError ? (
          <div className="wrap-safe rounded-2xl border border-rose-500/20 bg-rose-500/10 p-4 text-sm text-rose-100">
            {coreError}
          </div>
        ) : null}
        {currentDayNotice ? (
          <div className="wrap-safe rounded-2xl border border-amber-500/20 bg-amber-500/10 p-4 text-sm text-amber-100">
            {currentDayNotice}
          </div>
        ) : null}

        <div className="grid min-w-0 gap-5 xl:grid-cols-[1.2fr_0.8fr]">
          <div className="min-w-0 space-y-5">
            <section className="app-panel p-4 sm:p-5">
              {corePending ? (
                <div>
                  <p className="eyebrow">Current park day</p>
                  <p className="mt-3 text-sm text-zinc-300">
                    Checking for an active visit…
                  </p>
                </div>
              ) : activeVisit ? (
                <>
                  <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                    <div className="min-w-0">
                      <p className="eyebrow">Active park day</p>
                      <h2 className="wrap-safe mt-3 text-2xl font-semibold">
                        {activeVisit.park.name}
                      </h2>
                      <p className="mt-2 text-sm text-zinc-300">
                        {formatDate(activeVisit.visit.visit_date)}
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-2 text-sm sm:justify-end">
                      <span className="rounded-full bg-zinc-950/80 px-3 py-2">
                        {todayRides.length} ride
                        {todayRides.length === 1 ? "" : "s"}
                      </span>
                      <span className="rounded-full bg-zinc-950/80 px-3 py-2">
                        {activeVisit.riders.length} rider
                        {activeVisit.riders.length === 1 ? "" : "s"}
                      </span>
                    </div>
                  </div>
                  <p className="wrap-safe mt-4 rounded-2xl border border-white/10 bg-zinc-950/60 p-4 text-sm text-zinc-200">
                    Riders:{" "}
                    {activeVisit.riders.map((rider) => rider.name).join(", ") ||
                      "No riders assigned"}
                  </p>
                  <div className="mt-4 grid gap-3 sm:grid-cols-3">
                    <button
                      type="button"
                      onClick={() =>
                        router.push(
                          `/ride-log?visit=${encodeURIComponent(activeVisit.visit.id)}`,
                        )
                      }
                      className="touch-button bg-amber-500 text-zinc-950"
                    >
                      ADD COASTER
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        router.push(
                          `/ride-log?visit=${encodeURIComponent(activeVisit.visit.id)}`,
                        )
                      }
                      className="touch-button border border-amber-500/30 bg-amber-500/10 text-amber-100"
                    >
                      TODAY&apos;S LOG
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleEndVisit()}
                      disabled={isEndingVisit}
                      className="touch-button border border-white/10 bg-zinc-950/80"
                    >
                      {isEndingVisit ? "Ending…" : "End Park Day"}
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <p className="eyebrow">Ready to ride</p>
                  <h2 className="mt-3 text-2xl font-semibold sm:text-3xl">
                    Start a park day
                  </h2>
                  <p className="mt-3 max-w-2xl text-sm leading-6 text-zinc-300">
                    Choose a park and the riders joining today. Your visit will
                    be saved to this same coaster log on desktop and mobile.
                  </p>
                  <button
                    type="button"
                    onClick={() => router.push("/daily-setup")}
                    className="touch-button mt-5 bg-amber-500 text-zinc-950 sm:w-auto"
                  >
                    START A PARK DAY
                  </button>
                </>
              )}
            </section>

            {activeVisit ? (
              <section className="app-panel p-4 sm:p-5">
                <p className="eyebrow">Today&apos;s ride log</p>
                <h2 className="mt-2 text-xl font-semibold">
                  {activeVisit.park.name}
                </h2>
                {todayRides.length === 0 ? (
                  <p className="mt-4 rounded-2xl border border-white/10 bg-white/5 p-4 text-sm text-zinc-300">
                    No rides logged yet today.
                  </p>
                ) : (
                  <div className="mt-4 space-y-3">
                    {todayRides.map((ride) => (
                      <article
                        key={ride.id}
                        className="rounded-2xl border border-white/10 bg-zinc-950/70 p-4"
                      >
                        <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
                          <h3 className="wrap-safe font-semibold">
                            {ride.coasterName}
                          </h3>
                          <time className="text-sm text-zinc-400">
                            {formatTime(ride.ride_at)}
                          </time>
                        </div>
                        <p className="wrap-safe mt-2 text-sm text-zinc-400">
                          Riders: {ride.riderNames.join(", ") || "—"}
                        </p>
                      </article>
                    ))}
                  </div>
                )}
              </section>
            ) : null}

            <section id="visit-history" className="app-panel p-4 sm:p-5">
              <div className="flex flex-col gap-3 min-[390px]:flex-row min-[390px]:items-center min-[390px]:justify-between">
                <div>
                  <p className="eyebrow">Recent visits</p>
                  <h2 className="mt-2 text-xl font-semibold">
                    Completed park days
                  </h2>
                </div>
                {!showAllHistory && history.length >= 3 ? (
                  <button
                    type="button"
                    onClick={() => void handleViewAllHistory()}
                    className="touch-target rounded-2xl border border-white/10 bg-zinc-950/70 px-4 text-sm font-semibold"
                  >
                    View all
                  </button>
                ) : null}
              </div>
              {historyError ? (
                <p className="wrap-safe mt-4 rounded-2xl bg-rose-500/10 p-4 text-sm text-rose-100">
                  {historyError}
                </p>
              ) : null}
              {historyPending ? (
                <p className="mt-4 text-sm text-zinc-300">Loading history…</p>
              ) : history.length === 0 ? (
                <p className="mt-4 rounded-2xl border border-white/10 bg-white/5 p-4 text-sm text-zinc-300">
                  Completed park visits will appear here.
                </p>
              ) : (
                <div className="mt-4 space-y-3">
                  {history.map((visit) => (
                    <article
                      key={visit.id}
                      className="relative overflow-visible rounded-2xl border border-white/10 bg-zinc-950/70 p-4"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <h3 className="wrap-safe font-semibold text-amber-200">
                            {visit.park_name}
                          </h3>
                          <p className="mt-1 text-sm text-zinc-300">
                            {formatDate(visit.visit_date)}
                          </p>
                        </div>
                        <div className="flex shrink-0 items-start gap-1">
                          <span className="pt-3 text-sm text-zinc-300">
                            {visit.ride_count} rides
                          </span>
                          <button
                            type="button"
                            aria-label={`Actions for ${visit.park_name} on ${formatDate(visit.visit_date)}`}
                            aria-haspopup="menu"
                            aria-expanded={
                              historyMenu?.visit.id === visit.id
                            }
                            onClick={(event) =>
                              handleHistoryMenuToggle(event, visit)
                            }
                            className="touch-target inline-flex w-12 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-white/5 text-zinc-200 hover:bg-white/10"
                          >
                            <svg
                              aria-hidden="true"
                              viewBox="0 0 24 24"
                              className="h-5 w-5"
                              fill="currentColor"
                            >
                              <circle cx="12" cy="5" r="1.8" />
                              <circle cx="12" cy="12" r="1.8" />
                              <circle cx="12" cy="19" r="1.8" />
                            </svg>
                          </button>
                        </div>
                      </div>
                      <p className="wrap-safe mt-3 text-sm text-zinc-400">
                        Riders: {visit.rider_names.join(", ") || "—"}
                      </p>
                    </article>
                  ))}
                </div>
              )}
            </section>
          </div>

          <aside className="min-w-0 space-y-5">
            <section className="app-panel p-4 sm:p-5">
              <p className="eyebrow">Lifetime summary</p>
              <div className="mt-4 grid gap-3 min-[390px]:grid-cols-3 xl:grid-cols-1">
                {[
                  ["Parks visited", summary.parksVisited],
                  ["Coasters logged", summary.coastersLogged],
                  ["Total rides", summary.totalRides],
                ].map(([label, value]) => (
                  <div
                    key={label}
                    className="rounded-2xl border border-white/10 bg-zinc-950/70 p-4"
                  >
                    <p className="text-sm text-zinc-400">{label}</p>
                    <p className="wrap-safe mt-2 text-3xl font-semibold">
                      {value}
                    </p>
                  </div>
                ))}
              </div>
            </section>
            <section className="app-panel p-4 sm:p-5">
              <p className="eyebrow">Quick access</p>
              <p className="mt-3 text-sm leading-6 text-zinc-300">
                Use the menu to view history, manage riders, or sign out. An
                active visit is restored automatically after refresh.
              </p>
            </section>
          </aside>
        </div>
      </div>

      {historyMenu ? (
        <div
          ref={historyMenuRef}
          role="menu"
          aria-label={`Park-day actions for ${historyMenu.visit.park_name}`}
          className="fixed z-[90] rounded-2xl border border-white/15 bg-zinc-950 p-2 shadow-2xl"
          style={{
            top: historyMenu.top,
            left: historyMenu.left,
            width: historyMenu.width,
          }}
        >
          <button
            type="button"
            role="menuitem"
            onClick={() => void handleOpenEditVisit(historyMenu.visit)}
            className="touch-target w-full rounded-xl px-3 text-left text-sm font-semibold text-zinc-100 hover:bg-white/10"
          >
            Edit Park Day
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => void handleOpenDeleteVisit(historyMenu.visit)}
            className="touch-target mt-1 w-full rounded-xl px-3 text-left text-sm font-semibold text-rose-200 hover:bg-rose-500/10"
          >
            Delete Park Day
          </button>
        </div>
      ) : null}

      {editingVisit ? (
        <div className="dialog-backdrop" role="presentation">
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="edit-park-day-title"
            className="app-surface max-h-[calc(100dvh-2rem)] max-w-lg overflow-y-auto p-4 sm:p-6"
          >
            <form onSubmit={handleSaveVisit}>
              <p className="eyebrow">Visit history</p>
              <h2
                id="edit-park-day-title"
                className="wrap-safe mt-2 text-2xl font-semibold"
              >
                Edit Park Day
              </h2>

              <div className="mt-5 space-y-5">
                <label className="block text-sm font-medium">
                  <span className="mb-2 block">Park name</span>
                  <input
                    value={editParkName}
                    onChange={(event) => setEditParkName(event.target.value)}
                    className="form-input"
                    autoComplete="off"
                    required
                  />
                </label>

                <label className="block text-sm font-medium">
                  <span className="mb-2 block">Visit date</span>
                  <input
                    type="date"
                    value={editVisitDate}
                    onChange={(event) => setEditVisitDate(event.target.value)}
                    className="form-input"
                    required
                  />
                </label>

                <fieldset>
                  <legend className="text-sm font-medium">
                    Riders assigned to this park day
                  </legend>
                  <div className="mt-3 grid gap-2 min-[390px]:grid-cols-2">
                    {riders.map((rider) => {
                      const selected = editRiderIds.includes(rider.id);
                      return (
                        <button
                          key={rider.id}
                          type="button"
                          aria-pressed={selected}
                          onClick={() => toggleEditRider(rider.id)}
                          className={`touch-target wrap-safe rounded-2xl border px-4 text-left text-sm font-semibold ${
                            selected
                              ? "border-amber-400 bg-amber-500/15 text-amber-100"
                              : "border-white/10 bg-zinc-950/70 text-zinc-200"
                          }`}
                        >
                          {rider.name}
                        </button>
                      );
                    })}
                  </div>
                </fieldset>

                {visitActionError ? (
                  <p
                    role="alert"
                    className="wrap-safe rounded-2xl bg-rose-500/15 p-3 text-sm text-rose-100"
                  >
                    {visitActionError}
                  </p>
                ) : null}

                <div className="grid gap-3 min-[390px]:grid-cols-2">
                  <button
                    type="button"
                    onClick={() => {
                      setEditingVisit(null);
                      setVisitActionError(null);
                    }}
                    disabled={isSavingVisit}
                    className="touch-button border border-white/10 bg-zinc-950/80"
                  >
                    CANCEL
                  </button>
                  <button
                    type="submit"
                    disabled={
                      isSavingVisit ||
                      !editParkName.trim() ||
                      !editVisitDate ||
                      editRiderIds.length === 0
                    }
                    className="touch-button bg-amber-500 text-zinc-950"
                  >
                    {isSavingVisit ? "SAVING…" : "SAVE CHANGES"}
                  </button>
                </div>
              </div>
            </form>
          </section>
        </div>
      ) : null}

      {deletingVisit ? (
        <div className="dialog-backdrop" role="presentation">
          <section
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="delete-park-day-title"
            aria-describedby="delete-park-day-warning"
            className="app-surface max-h-[calc(100dvh-2rem)] max-w-lg overflow-y-auto p-4 sm:p-6"
          >
            <p className="eyebrow">Destructive action</p>
            <h2
              id="delete-park-day-title"
              className="wrap-safe mt-2 text-2xl font-semibold"
            >
              Delete Park Day
            </h2>

            <dl className="mt-5 grid gap-3 rounded-2xl border border-white/10 bg-zinc-950/70 p-4 text-sm">
              <div>
                <dt className="text-zinc-400">Park</dt>
                <dd className="wrap-safe mt-1 font-semibold">
                  {deletingVisit.park_name}
                </dd>
              </div>
              <div>
                <dt className="text-zinc-400">Visit date</dt>
                <dd className="mt-1 font-semibold">
                  {formatDate(deletingVisit.visit_date)}
                </dd>
              </div>
              <div>
                <dt className="text-zinc-400">Logged rides</dt>
                <dd className="mt-1 font-semibold">
                  {deletingVisit.ride_count}
                </dd>
              </div>
            </dl>

            <p
              id="delete-park-day-warning"
              className="wrap-safe mt-4 rounded-2xl border border-rose-500/30 bg-rose-500/10 p-4 text-sm leading-6 text-rose-100"
            >
              Delete this park day and all associated ride logs? This will
              permanently remove every ride entry associated with this visit.
            </p>

            {visitActionError ? (
              <p
                role="alert"
                className="wrap-safe mt-4 rounded-2xl bg-rose-500/15 p-3 text-sm text-rose-100"
              >
                {visitActionError}
              </p>
            ) : null}

            <div className="mt-5 grid gap-3 min-[390px]:grid-cols-2">
              <button
                type="button"
                onClick={() => {
                  setDeletingVisit(null);
                  setVisitActionError(null);
                }}
                disabled={isDeletingVisit}
                className="touch-button border border-white/10 bg-zinc-950/80"
              >
                CANCEL
              </button>
              <button
                type="button"
                onClick={() => void handleDeleteVisit()}
                disabled={isDeletingVisit}
                className="touch-button border border-rose-400/40 bg-rose-500/20 text-rose-100"
              >
                {isDeletingVisit ? "DELETING…" : "DELETE PARK DAY"}
              </button>
            </div>
          </section>
        </div>
      ) : null}

      {showManageRiders ? (
        <div className="dialog-backdrop" role="presentation">
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="manage-riders-title"
            className="app-surface max-h-[calc(100dvh-2rem)] max-w-md overflow-y-auto p-4 sm:p-6"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="eyebrow">Manage riders</p>
                <h2
                  id="manage-riders-title"
                  className="wrap-safe mt-2 text-2xl font-semibold"
                >
                  Your riders
                </h2>
              </div>
              <button
                type="button"
                onClick={() => {
                  setShowManageRiders(false);
                  setOpenRiderMenuId(null);
                  setRiderManagementError(null);
                }}
                className="touch-target shrink-0 rounded-2xl border border-white/10 bg-zinc-900 px-3 text-sm font-semibold"
              >
                Close
              </button>
            </div>
            <div className="guest-entry-row mt-5">
              <input
                value={newRiderName}
                onChange={(event) => setNewRiderName(event.target.value)}
                className="form-input guest-entry-input"
                placeholder="Rider name"
              />
              <button
                type="button"
                onClick={() => void handleAddRider()}
                disabled={!newRiderName.trim() || isAddingRider}
                className="touch-button guest-add-button bg-emerald-500 text-zinc-950"
              >
                {isAddingRider ? "Adding…" : "+ Add"}
              </button>
            </div>
            {riderManagementError ? (
              <p
                role="alert"
                className="wrap-safe mt-4 rounded-2xl bg-rose-500/15 p-3 text-sm text-rose-100"
              >
                {riderManagementError}
              </p>
            ) : null}
            {corePending ? (
              <p className="mt-4 text-sm text-zinc-300">Loading riders…</p>
            ) : (
              <div className="mt-4 grid gap-3">
                {riders.map((rider) => {
                  const record = riderRecords.find(
                    (candidate) => candidate.riderId === rider.id,
                  );
                  const isThisRiderProcessing =
                    isProcessingRider &&
                    riderDeleteWorkflow?.source.id === rider.id;
                  return (
                    <article
                      key={rider.id}
                      className="relative overflow-visible rounded-2xl border border-white/10 bg-zinc-950/80 p-3"
                    >
                      <div className="flex min-w-0 items-center gap-2">
                        <div className="min-w-0 flex-1">
                          <p className="wrap-safe font-medium">{rider.name}</p>
                          {isLoadingRiderRecords ? (
                            <p className="mt-1 text-xs text-zinc-400">
                              Loading records…
                            </p>
                          ) : record ? (
                            <p className="wrap-safe mt-1 text-xs text-zinc-400">
                              {record.trackCount} tracks ·{" "}
                              {record.totalRidesLogged} rides
                            </p>
                          ) : null}
                        </div>
                        <button
                          type="button"
                          aria-label={`Actions for ${rider.name}`}
                          aria-expanded={openRiderMenuId === rider.id}
                          onClick={() =>
                            setOpenRiderMenuId((current) =>
                              current === rider.id ? null : rider.id,
                            )
                          }
                          disabled={isThisRiderProcessing}
                          className="touch-target inline-flex w-11 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-white/5 text-xl"
                        >
                          ⋮
                        </button>
                        <button
                          type="button"
                          aria-label={`Delete ${rider.name}.`}
                          onClick={() => beginRiderDelete(rider)}
                          disabled={isThisRiderProcessing}
                          className="touch-target inline-flex w-11 shrink-0 items-center justify-center rounded-xl border border-rose-400/25 bg-rose-500/10 text-xl leading-none text-rose-200"
                        >
                          ×
                        </button>
                      </div>

                      {openRiderMenuId === rider.id ? (
                        <div className="mt-2 grid gap-1 rounded-xl border border-white/10 bg-zinc-950 p-2">
                          <button
                            type="button"
                            onClick={() => {
                              setOpenRiderMenuId(null);
                              setRiderManagementError(null);
                              setRenameDraft(rider.name);
                              setRenamingRider(rider);
                            }}
                            className="touch-target w-full rounded-lg px-3 text-left text-sm font-medium hover:bg-white/10"
                          >
                            Rename Rider
                          </button>
                          <button
                            type="button"
                            onClick={() => beginRiderDelete(rider)}
                            className="touch-target w-full rounded-lg px-3 text-left text-sm font-medium hover:bg-white/10"
                          >
                            Transfer/Merge Records
                          </button>
                          <button
                            type="button"
                            onClick={() => beginRiderDelete(rider)}
                            className="touch-target w-full rounded-lg px-3 text-left text-sm font-medium text-rose-200 hover:bg-rose-500/10"
                          >
                            Delete Rider
                          </button>
                        </div>
                      ) : null}
                    </article>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      ) : null}

      {renamingRider ? (
        <div className="dialog-backdrop" role="presentation">
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="rename-rider-title"
            className="app-surface max-w-md p-4 sm:p-6"
          >
            <form onSubmit={handleRenameRider}>
              <p className="eyebrow">Manage riders</p>
              <h2
                id="rename-rider-title"
                className="wrap-safe mt-2 text-2xl font-semibold"
              >
                Rename {renamingRider.name}
              </h2>
              <label className="mt-5 block text-sm font-medium">
                <span className="mb-2 block">Rider name</span>
                <input
                  value={renameDraft}
                  onChange={(event) => setRenameDraft(event.target.value)}
                  className="form-input"
                  autoComplete="off"
                  autoFocus
                />
              </label>
              {riderManagementError ? (
                <p
                  role="alert"
                  className="wrap-safe mt-4 rounded-2xl bg-rose-500/15 p-3 text-sm text-rose-100"
                >
                  {riderManagementError}
                </p>
              ) : null}
              <div className="mt-5 grid gap-3 min-[390px]:grid-cols-2">
                <button
                  type="button"
                  onClick={() => {
                    setRenamingRider(null);
                    setRenameDraft("");
                    setRiderManagementError(null);
                  }}
                  disabled={isRenamingRider}
                  className="touch-button border border-white/10 bg-zinc-950/80"
                >
                  CANCEL
                </button>
                <button
                  type="submit"
                  disabled={!renameDraft.trim() || isRenamingRider}
                  className="touch-button bg-amber-500 text-zinc-950"
                >
                  {isRenamingRider ? "SAVING…" : "SAVE NAME"}
                </button>
              </div>
            </form>
          </section>
        </div>
      ) : null}

      {riderDeleteWorkflow ? (
        <div className="dialog-backdrop" role="presentation">
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="rider-delete-title"
            className="app-surface max-h-[calc(100dvh-2rem)] max-w-lg overflow-y-auto p-4 sm:p-6"
          >
            <p className="eyebrow">
              Confirmation {riderDeleteWorkflow.stage} of 3
            </p>
            <h2
              id="rider-delete-title"
              className="wrap-safe mt-2 text-2xl font-semibold"
            >
              {riderDeleteWorkflow.stage === 1
                ? `Delete ${riderDeleteWorkflow.source.name}?`
                : riderDeleteWorkflow.stage === 2
                  ? "Choose how to handle their records"
                  : "Final confirmation"}
            </h2>

            {riderDeleteWorkflow.stage === 1 ? (
              <>
                <dl className="mt-5 grid gap-3 rounded-2xl border border-white/10 bg-zinc-950/70 p-4 text-sm min-[390px]:grid-cols-2">
                  <div>
                    <dt className="text-zinc-400">Rider name</dt>
                    <dd className="wrap-safe mt-1 font-semibold">
                      {riderDeleteWorkflow.source.name}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-zinc-400">Track count</dt>
                    <dd className="mt-1 font-semibold">
                      {riderDeleteRecord?.trackCount ?? "Unavailable"}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-zinc-400">Total rides logged</dt>
                    <dd className="mt-1 font-semibold">
                      {riderDeleteRecord?.totalRidesLogged ?? "Unavailable"}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-zinc-400">Park-day assignments</dt>
                    <dd className="mt-1 font-semibold">
                      {riderDeleteRecord?.parkDayAssignments ?? "Unavailable"}
                    </dd>
                  </div>
                </dl>
                <p className="wrap-safe mt-4 rounded-2xl border border-amber-500/25 bg-amber-500/10 p-4 text-sm leading-6 text-amber-100">
                  This rider may have associated park days, ride assignments,
                  and historical Records metadata.
                </p>
                <div className="mt-5 grid gap-3 min-[390px]:grid-cols-2">
                  <button
                    type="button"
                    onClick={() => {
                      setRiderDeleteWorkflow(null);
                      setRiderManagementError(null);
                    }}
                    className="touch-button border border-white/10 bg-zinc-950/80"
                  >
                    CANCEL
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setRiderDeleteWorkflow((current) =>
                        current ? { ...current, stage: 2 } : null,
                      )
                    }
                    className="touch-button bg-amber-500 text-zinc-950"
                  >
                    CONTINUE
                  </button>
                </div>
              </>
            ) : riderDeleteWorkflow.stage === 2 ? (
              <>
                <p className="mt-4 text-sm leading-6 text-zinc-200">
                  Should this rider&apos;s records be transferred to another
                  rider account before deletion?
                </p>

                {riderDeleteWorkflow.mode === "transfer" ? (
                  <div className="mt-5">
                    <label className="block text-sm font-medium">
                      <span className="mb-2 block">
                        Transfer from {riderDeleteWorkflow.source.name} to
                      </span>
                      <select
                        value={riderDeleteWorkflow.destinationRiderId}
                        onChange={(event) =>
                          setRiderDeleteWorkflow((current) =>
                            current
                              ? {
                                  ...current,
                                  destinationRiderId: event.target.value,
                                }
                              : null,
                          )
                        }
                        className="form-input"
                      >
                        <option value="">Select destination rider</option>
                        {riders
                          .filter(
                            (rider) =>
                              rider.id !== riderDeleteWorkflow.source.id,
                          )
                          .map((rider) => (
                            <option key={rider.id} value={rider.id}>
                              {rider.name}
                            </option>
                          ))}
                      </select>
                    </label>
                    <button
                      type="button"
                      onClick={() =>
                        setRiderDeleteWorkflow((current) =>
                          current ? { ...current, stage: 3 } : null,
                        )
                      }
                      disabled={!riderDeleteWorkflow.destinationRiderId}
                      className="touch-button mt-4 bg-amber-500 text-zinc-950"
                    >
                      CONTINUE TO FINAL CONFIRMATION
                    </button>
                  </div>
                ) : (
                  <div className="mt-5 grid gap-3">
                    <button
                      type="button"
                      onClick={() =>
                        setRiderDeleteWorkflow((current) =>
                          current
                            ? { ...current, mode: "transfer" }
                            : null,
                        )
                      }
                      className="touch-button bg-amber-500 text-zinc-950"
                    >
                      TRANSFER RECORDS
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setRiderDeleteWorkflow((current) =>
                          current
                            ? { ...current, mode: "delete", stage: 3 }
                            : null,
                        )
                      }
                      className="touch-button border border-rose-400/30 bg-rose-500/10 text-rose-100"
                    >
                      DELETE RECORDS
                    </button>
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => {
                    setRiderDeleteWorkflow(null);
                    setRiderManagementError(null);
                  }}
                  className="touch-button mt-3 border border-white/10 bg-zinc-950/80"
                >
                  CANCEL
                </button>
              </>
            ) : (
              <>
                <p className="wrap-safe mt-4 rounded-2xl border border-rose-500/30 bg-rose-500/10 p-4 text-sm leading-6 text-rose-100">
                  {riderDeleteWorkflow.mode === "transfer"
                    ? `Transfer all records from ${riderDeleteWorkflow.source.name} to ${riderDeleteDestination?.name ?? "the selected rider"}, then permanently delete ${riderDeleteWorkflow.source.name}?`
                    : `Permanently delete ${riderDeleteWorkflow.source.name} and remove their rider-specific records? Shared visits and ride entries will remain.`}
                </p>
                <label className="mt-5 block text-sm font-medium">
                  <span className="mb-2 block">
                    Type {riderDeleteWorkflow.source.name} exactly to confirm
                  </span>
                  <input
                    value={riderDeleteWorkflow.confirmationName}
                    onChange={(event) =>
                      setRiderDeleteWorkflow((current) =>
                        current
                          ? {
                              ...current,
                              confirmationName: event.target.value,
                            }
                          : null,
                      )
                    }
                    className="form-input"
                    autoComplete="off"
                    autoFocus
                  />
                </label>

                {riderManagementError ? (
                  <p
                    role="alert"
                    className="wrap-safe mt-4 rounded-2xl bg-rose-500/15 p-3 text-sm text-rose-100"
                  >
                    {riderManagementError}
                  </p>
                ) : null}

                <div className="mt-5 grid gap-3 min-[390px]:grid-cols-2">
                  <button
                    type="button"
                    onClick={() => {
                      setRiderDeleteWorkflow(null);
                      setRiderManagementError(null);
                    }}
                    disabled={isProcessingRider}
                    className="touch-button border border-white/10 bg-zinc-950/80"
                  >
                    CANCEL
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleFinalRiderAction()}
                    disabled={
                      isProcessingRider ||
                      riderDeleteWorkflow.confirmationName !==
                        riderDeleteWorkflow.source.name
                    }
                    className="touch-button border border-rose-400/40 bg-rose-500/20 text-rose-100"
                  >
                    {isProcessingRider
                      ? "PROCESSING…"
                      : riderDeleteWorkflow.mode === "transfer"
                        ? "TRANSFER AND DELETE"
                        : "PERMANENTLY DELETE"}
                  </button>
                </div>
              </>
            )}
          </section>
        </div>
      ) : null}
    </main>
  );
}
