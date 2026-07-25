"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/app/auth-provider";
import {
  formatDataError,
  loadRiderRecords,
} from "@/lib/coaster-data";
import type { RiderRecord } from "@/lib/coaster-data";

export default function RecordsPage() {
  const router = useRouter();
  const { authState, userId, error: authError, retry } = useAuth();
  const [records, setRecords] = useState<RiderRecord[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    if (authState !== "signed_in" || !userId) {
      return;
    }

    let active = true;
    const loadRecords = async () => {
      await Promise.resolve();
      if (!active) {
        return;
      }
      setIsLoading(true);
      setLoadError(null);
      try {
        const nextRecords = await loadRiderRecords(userId);
        if (active) {
          setRecords(nextRecords);
        }
      } catch (error: unknown) {
        if (active) {
          setLoadError(
            formatDataError(
              error,
              "Unable to load rider records from Supabase.",
            ),
          );
        }
      } finally {
        if (active) {
          setIsLoading(false);
        }
      }
    };

    void loadRecords();

    return () => {
      active = false;
    };
  }, [authState, userId]);

  if (authState === "loading") {
    return (
      <main className="app-shell app-page flex items-center justify-center">
        <section className="app-surface max-w-md p-6 text-center">
          <p className="eyebrow">Records</p>
          <h1 className="mt-3 text-xl font-semibold">
            Loading rider records…
          </h1>
        </section>
      </main>
    );
  }

  if (authState === "error") {
    return (
      <main className="app-shell app-page flex items-center justify-center">
        <section className="app-surface max-w-md p-5 sm:p-6">
          <p className="eyebrow">Records</p>
          <h1 className="mt-3 text-2xl font-semibold">
            Session unavailable
          </h1>
          <p className="wrap-safe mt-3 text-sm text-rose-100">{authError}</p>
          <button
            type="button"
            onClick={retry}
            className="touch-button mt-5 bg-amber-500 text-zinc-950"
          >
            RETRY
          </button>
        </section>
      </main>
    );
  }

  if (authState === "signed_out") {
    return (
      <main className="app-shell app-page flex items-center justify-center">
        <section className="app-surface max-w-md p-5 text-center sm:p-6">
          <p className="eyebrow">Records</p>
          <h1 className="mt-3 text-2xl font-semibold">Sign in required</h1>
          <button
            type="button"
            onClick={() => router.replace("/")}
            className="touch-button mt-5 bg-amber-500 text-zinc-950"
          >
            RETURN TO SIGN IN
          </button>
        </section>
      </main>
    );
  }

  const hasPendingHistoricalCutoff = records.some(
    (record) =>
      record.startingTrackCount > 0 && !record.baselineEffectiveAt,
  );

  return (
    <main className="app-shell app-page relative">
      <div className="relative z-10 mx-auto flex w-full max-w-5xl flex-col gap-5">
        <header className="app-surface flex max-w-none flex-col gap-4 p-4 min-[390px]:flex-row min-[390px]:items-start min-[390px]:justify-between sm:p-5">
          <div className="min-w-0">
            <p className="eyebrow">ASSETS</p>
            <h1 className="wrap-safe mt-2 text-2xl font-semibold tracking-tight sm:text-3xl">
              Rider Records
            </h1>
            <p className="mt-2 text-sm leading-6 text-zinc-300">
              Lifetime coaster tracks and rides logged in this app.
            </p>
          </div>
          <button
            type="button"
            onClick={() => router.push("/")}
            className="touch-target shrink-0 rounded-2xl border border-white/10 bg-zinc-950/80 px-4 text-sm font-semibold"
          >
            HOME
          </button>
        </header>

        {loadError ? (
          <section className="app-panel p-4 sm:p-5">
            <p className="eyebrow">Records setup required</p>
            <p
              role="alert"
              className="wrap-safe mt-3 rounded-2xl bg-rose-500/15 p-4 text-sm leading-6 text-rose-100"
            >
              {loadError}
            </p>
          </section>
        ) : null}

        {hasPendingHistoricalCutoff ? (
          <p className="wrap-safe rounded-2xl border border-amber-500/20 bg-amber-500/10 p-4 text-sm leading-6 text-amber-100">
            Historical starting track counts are active. New unique-track
            additions for those riders remain paused until the historical
            baseline cutoff is confirmed.
          </p>
        ) : null}

        {isLoading ? (
          <section className="app-panel p-5 text-sm text-zinc-300">
            Calculating rider records…
          </section>
        ) : !loadError && records.length === 0 ? (
          <section className="app-panel p-5 text-sm text-zinc-300">
            No saved riders were found for this account.
          </section>
        ) : !loadError ? (
          <section className="grid min-w-0 gap-4 md:grid-cols-2">
            {records.map((record) => (
              <article
                key={record.riderId}
                className="app-panel min-w-0 p-4 sm:p-5"
              >
                <p className="eyebrow">Rider name</p>
                <h2 className="wrap-safe mt-2 text-2xl font-semibold">
                  {record.riderName}
                </h2>
                <div className="mt-5 grid min-w-0 gap-3 min-[390px]:grid-cols-2">
                  <div className="min-w-0 rounded-2xl border border-white/10 bg-zinc-950/70 p-4">
                    <p className="wrap-safe text-xs font-semibold uppercase tracking-[0.16em] text-zinc-400">
                      Track Count
                    </p>
                    <p className="wrap-safe mt-2 text-3xl font-semibold text-amber-200">
                      {record.trackCount}
                    </p>
                  </div>
                  <div className="min-w-0 rounded-2xl border border-white/10 bg-zinc-950/70 p-4">
                    <p className="wrap-safe text-xs font-semibold uppercase tracking-[0.16em] text-zinc-400">
                      Total Rides Logged
                    </p>
                    <p className="wrap-safe mt-2 text-3xl font-semibold">
                      {record.totalRidesLogged}
                    </p>
                  </div>
                </div>
              </article>
            ))}
          </section>
        ) : null}
      </div>
    </main>
  );
}
