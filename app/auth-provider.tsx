"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { ReactNode } from "react";
import {
  clearPersistedSupabaseSession,
  supabase,
} from "@/lib/supabase";

export type AuthState = "loading" | "signed_out" | "signed_in" | "error";
type LegacyAuthStatus = "initializing" | "signedOut" | "signedIn" | "error";

type AuthContextValue = {
  authState: AuthState;
  status: LegacyAuthStatus;
  userId: string | null;
  error: string | null;
  errorStep: string | null;
  retry: () => void;
  returnToSignIn: () => Promise<void>;
  completeSignIn: (nextUserId: string) => void;
};

type ErrorLike = {
  message?: unknown;
  name?: unknown;
};

const AuthContext = createContext<AuthContextValue | null>(null);
const AUTH_TIMEOUT_MS = 10000;
const SIGN_OUT_TIMEOUT_MS = 5000;
let initialSessionRequest:
  | ReturnType<typeof supabase.auth.getSession>
  | null = null;

function authLog(step: string, details?: Record<string, unknown>) {
  console.info(`[AUTH ${new Date().toISOString()}] ${step}`, details ?? {});
}

function errorMessage(error: unknown, fallback: string) {
  if (error instanceof Error) {
    return error.message;
  }
  if (error && typeof error === "object") {
    const message = (error as ErrorLike).message;
    if (typeof message === "string" && message.trim()) {
      return message;
    }
  }
  return fallback;
}

function requestInitialSession() {
  if (!initialSessionRequest) {
    authLog("supabase.auth.getSession() called");
    initialSessionRequest = supabase.auth.getSession();
  } else {
    authLog("reusing in-flight initial getSession() request");
  }
  return initialSessionRequest;
}

async function getSessionWithTimeout() {
  let timeoutId: ReturnType<typeof setTimeout> | undefined;
  const startedAt = Date.now();
  authLog("getSession timeout armed", { timeoutMs: AUTH_TIMEOUT_MS });

  try {
    return await Promise.race([
      requestInitialSession(),
      new Promise<never>((_, reject) => {
        timeoutId = setTimeout(() => {
          const elapsedMs = Date.now() - startedAt;
          authLog("getSession timeout fired", { elapsedMs });
          reject(
            new Error(
              `supabase.auth.getSession() did not settle within ${AUTH_TIMEOUT_MS / 1000} seconds. The browser may have a stale stored session or may be unable to reach Supabase Auth.`,
            ),
          );
        }, AUTH_TIMEOUT_MS);
      }),
    ]);
  } finally {
    if (timeoutId) {
      clearTimeout(timeoutId);
    }
    authLog("getSession race finished", {
      elapsedMs: Date.now() - startedAt,
    });
  }
}

function toLegacyStatus(authState: AuthState): LegacyAuthStatus {
  if (authState === "loading") {
    return "initializing";
  }
  if (authState === "signed_out") {
    return "signedOut";
  }
  if (authState === "signed_in") {
    return "signedIn";
  }
  return "error";
}

export function AuthProvider({ children }: { children: ReactNode }) {
  // Signed out is the safe prerendered fallback. If hydration or an obsolete
  // script fails on a device, the static page remains actionable instead of
  // displaying an infinite loading screen.
  const [authState, setAuthState] = useState<AuthState>("signed_out");
  const [userId, setUserId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [errorStep, setErrorStep] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const authEventVersionRef = useRef(0);

  const applySession = useCallback(
    (nextUserId: string | null, source: string) => {
      authLog("auth state applied", {
        source,
        state: nextUserId ? "signed_in" : "signed_out",
      });
      setUserId(nextUserId);
      setError(null);
      setErrorStep(null);
      setAuthState(nextUserId ? "signed_in" : "signed_out");
    },
    [],
  );

  useEffect(() => {
    authLog("onAuthStateChange subscribing");
    const { data } = supabase.auth.onAuthStateChange((event, session) => {
      authLog("onAuthStateChange event", {
        event,
        hasSession: Boolean(session),
      });

      // getSession() is the sole owner of initial restoration. Ignoring this
      // duplicate initial event prevents it from racing or restarting init.
      if (event === "INITIAL_SESSION") {
        return;
      }

      authEventVersionRef.current += 1;
      applySession(session?.user.id ?? null, `auth event ${event}`);
    });

    return () => {
      authLog("onAuthStateChange unsubscribing");
      data.subscription.unsubscribe();
    };
  }, [applySession]);

  useEffect(() => {
    let active = true;
    const eventVersionAtStart = authEventVersionRef.current;

    const initialize = async () => {
      // Defer this state change so the server-rendered fallback stays Sign In
      // until the client is hydrated and initialization is actually running.
      await Promise.resolve();
      if (!active) {
        return;
      }

      authLog("initialization started", { attempt: attempt + 1 });
      setAuthState("loading");
      setError(null);
      setErrorStep(null);
      let outcomeApplied = false;

      try {
        const { data, error: sessionError } =
          await getSessionWithTimeout();
        if (!active) {
          return;
        }
        if (sessionError) {
          throw sessionError;
        }

        outcomeApplied = true;
        applySession(
          data.session?.user.id ?? null,
          "supabase.auth.getSession()",
        );
      } catch (sessionError: unknown) {
        if (!active) {
          return;
        }

        // A real auth event that arrived during restoration is newer than
        // this request and has already supplied the correct finite state.
        if (authEventVersionRef.current !== eventVersionAtStart) {
          outcomeApplied = true;
          authLog("initialization error ignored after newer auth event");
          return;
        }

        outcomeApplied = true;
        const message = errorMessage(
          sessionError,
          "Unable to initialize the Supabase session.",
        );
        console.error(
          `[AUTH ${new Date().toISOString()}] initialization failed`,
          {
            step: "supabase.auth.getSession()",
            message,
          },
        );
        setUserId(null);
        setErrorStep("supabase.auth.getSession()");
        setError(message);
        setAuthState("error");
      } finally {
        if (active && !outcomeApplied) {
          setUserId(null);
          setErrorStep("authentication initialization");
          setError(
            "Authentication initialization ended without a session result.",
          );
          setAuthState("error");
        }
        authLog("initialization finished", {
          attempt: attempt + 1,
          outcomeApplied,
        });
      }
    };

    void initialize();
    return () => {
      active = false;
      authLog("initialization effect cleaned up", { attempt: attempt + 1 });
    };
  }, [applySession, attempt]);

  const retry = useCallback(() => {
    authLog("retry requested");
    initialSessionRequest = null;
    setAuthState("loading");
    setUserId(null);
    setError(null);
    setErrorStep(null);
    setAttempt((current) => current + 1);
  }, []);

  const completeSignIn = useCallback(
    (nextUserId: string) => {
      authEventVersionRef.current += 1;
      applySession(nextUserId, "signInWithPassword response");
    },
    [applySession],
  );

  const returnToSignIn = useCallback(async () => {
    authLog("return to sign in requested");
    let timeoutId: ReturnType<typeof setTimeout> | undefined;

    try {
      const result = await Promise.race([
        supabase.auth.signOut({ scope: "local" }),
        new Promise<never>((_, reject) => {
          timeoutId = setTimeout(
            () =>
              reject(
                new Error(
                  "Local Supabase sign-out did not settle within 5 seconds.",
                ),
              ),
            SIGN_OUT_TIMEOUT_MS,
          );
        }),
      ]);
      if (result.error) {
        throw result.error;
      }
      authLog("local Supabase sign-out completed");
    } catch (signOutError) {
      console.warn(
        `[AUTH ${new Date().toISOString()}] local sign-out fallback`,
        {
          message: errorMessage(
            signOutError,
            "Unknown local sign-out error.",
          ),
        },
      );
    } finally {
      if (timeoutId) {
        clearTimeout(timeoutId);
      }
      clearPersistedSupabaseSession();
      initialSessionRequest = null;
      applySession(null, "return to sign in");
      window.location.replace("/");
    }
  }, [applySession]);

  const value = useMemo(
    () => ({
      authState,
      status: toLegacyStatus(authState),
      userId,
      error,
      errorStep,
      retry,
      returnToSignIn,
      completeSignIn,
    }),
    [
      authState,
      error,
      errorStep,
      completeSignIn,
      retry,
      returnToSignIn,
      userId,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth must be used within AuthProvider.");
  }
  return context;
}
