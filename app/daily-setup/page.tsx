"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase";

const STORAGE_KEY = "coaster-log-daily-setup";

export default function DailySetupPage() {
  const router = useRouter();
  const [sessionReady, setSessionReady] = useState(false);
  const [parkName, setParkName] = useState("");
  const [riderInput, setRiderInput] = useState("");
  const [riders, setRiders] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const riderInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let active = true;

    const initialize = async () => {
      const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
      if (sessionError) {
        setError(sessionError.message);
        setSessionReady(true);
        return;
      }

      if (!sessionData.session?.user) {
        router.replace("/");
        return;
      }

      if (typeof window !== "undefined") {
        const stored = window.localStorage.getItem(STORAGE_KEY);
        if (stored) {
          try {
            const parsed = JSON.parse(stored) as { park?: string; riders?: string[] };
            if (parsed.park) setParkName(parsed.park);
            if (parsed.riders) setRiders(parsed.riders);
          } catch {
            window.localStorage.removeItem(STORAGE_KEY);
          }
        }
      }

      if (active) {
        setSessionReady(true);
      }
    };

    void initialize();

    const { data: authListener } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!session?.user && active) {
        router.replace("/");
      }
    });

    return () => {
      active = false;
      authListener.subscription.unsubscribe();
    };
  }, [router]);

  const addRider = () => {
    const trimmed = riderInput.trim();
    if (!trimmed) {
      setError("Enter a rider name before adding it.");
      return;
    }

    const duplicate = riders.some(
      (rider) => rider.trim().toLowerCase() === trimmed.toLowerCase(),
    );

    if (duplicate) {
      setError("That rider is already on the list.");
      return;
    }

    setRiders((current) => [...current, trimmed]);
    setRiderInput("");
    setError(null);
    window.requestAnimationFrame(() => riderInputRef.current?.focus());
  };

  const handleRiderKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter") {
      event.preventDefault();
      addRider();
    }
  };

  const removeRider = (name: string) => {
    setRiders((current) => current.filter((rider) => rider !== name));
  };

  const startLogging = () => {
    if (!parkName.trim() || riders.length === 0) {
      setError("Enter a park name and at least one rider to continue.");
      return;
    }

    const sessionValue = {
      park: parkName.trim(),
      riders,
    };

    if (typeof window !== "undefined") {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(sessionValue));
    }

    router.push("/ride-log");
  };

  if (!sessionReady) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-zinc-950 px-4">
        <div className="rounded-3xl border border-white/15 bg-black/50 px-6 py-8 text-center text-white shadow-2xl backdrop-blur-xl">
          <p className="text-sm font-semibold uppercase tracking-[0.24em] text-amber-300">Coaster Log</p>
          <h1 className="mt-2 text-xl font-semibold">Preparing your setup…</h1>
        </div>
      </div>
    );
  }

  return (
    <div className="relative min-h-screen overflow-hidden bg-zinc-950 text-white">
      <div
        className="absolute inset-0 bg-cover bg-center"
        style={{ backgroundImage: 'url("/coaster-log-background.png")' }}
      />
      <div className="absolute inset-0 bg-black/45" />
      <div className="absolute inset-0 bg-[radial-gradient(circle_at_top,rgba(255,255,255,0.18),transparent_60%)]" />

      <div className="relative z-10 flex min-h-screen items-center justify-center px-4 py-6 sm:px-6 lg:px-8">
        <div className="w-full max-w-md rounded-[28px] border border-white/15 bg-black/45 p-4 shadow-2xl shadow-black/45 backdrop-blur-xl sm:p-5">
          <div className="space-y-1">
            <p className="text-[11px] font-semibold uppercase tracking-[0.28em] text-amber-300">Coaster Log</p>
            <h1 className="text-2xl font-semibold">Daily setup</h1>
          </div>

          <div className="mt-5 space-y-4">
            <label className="block text-sm font-medium text-zinc-100">
              <span className="mb-1 block text-xs uppercase tracking-[0.2em] text-zinc-300">Park</span>
              <input
                value={parkName}
                onChange={(event) => setParkName(event.target.value)}
                className="w-full rounded-2xl border border-white/10 bg-white/10 px-3 py-3 text-base text-white outline-none placeholder:text-zinc-400"
                placeholder="Enter park name"
              />
            </label>

            <div>
              <label className="block text-sm font-medium text-zinc-100">
                <span className="mb-1 block text-xs uppercase tracking-[0.2em] text-zinc-300">Today&apos;s Riders</span>
                <div className="flex gap-2">
                  <input
                    ref={riderInputRef}
                    value={riderInput}
                    onChange={(event) => setRiderInput(event.target.value)}
                    onKeyDown={handleRiderKeyDown}
                    className="flex-1 rounded-2xl border border-white/10 bg-white/10 px-3 py-3 text-base text-white outline-none placeholder:text-zinc-400"
                    placeholder="Enter rider name"
                  />
                  <button
                    type="button"
                    onClick={addRider}
                    className="rounded-2xl bg-emerald-500 px-4 py-3 text-sm font-semibold text-zinc-950"
                  >
                    + Add
                  </button>
                </div>
              </label>

              {error ? <p className="mt-3 rounded-2xl bg-rose-500/15 p-3 text-sm text-rose-100">{error}</p> : null}

              {riders.length > 0 ? (
                <div className="mt-3 flex flex-wrap gap-2">
                  {riders.map((rider) => (
                    <div key={rider} className="flex items-center gap-2 rounded-full border border-white/10 bg-white/10 px-3 py-2 text-sm text-zinc-100">
                      <span>{rider}</span>
                      <button
                        type="button"
                        onClick={() => removeRider(rider)}
                        className="text-xs font-semibold text-rose-200"
                        aria-label={`Remove ${rider}`}
                      >
                        ×
                      </button>
                    </div>
                  ))}
                </div>
              ) : null}
            </div>

            <button
              type="button"
              onClick={startLogging}
              disabled={!parkName.trim() || riders.length === 0}
              className="w-full rounded-2xl bg-amber-500 px-4 py-3 text-base font-semibold text-zinc-950 transition hover:bg-amber-400 disabled:cursor-not-allowed disabled:opacity-60"
            >
              Start Logging
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
