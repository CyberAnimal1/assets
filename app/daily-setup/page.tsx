"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/app/auth-provider";
import {
  assignVisitRiders,
  createParkDay,
  createRider,
  formatDataError,
  loadActiveParkDay,
  loadRiders,
  requireAuthenticatedOwner,
} from "@/lib/coaster-data";
import type { ActiveVisit, Rider } from "@/lib/coaster-data";

export default function DailySetupPage() {
  const router = useRouter();
  const { status, userId, error: authError, retry } = useAuth();
  const [parkName, setParkName] = useState("");
  const [riders, setRiders] = useState<Rider[]>([]);
  const [selectedRiderIds, setSelectedRiderIds] = useState<string[]>([]);
  const [newRiderName, setNewRiderName] = useState("");
  const [activeVisit, setActiveVisit] = useState<ActiveVisit | null>(null);
  const [isLoadingData, setIsLoadingData] = useState(true);
  const [isAddingRider, setIsAddingRider] = useState(false);
  const [isStarting, setIsStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const startingRef = useRef(false);

  useEffect(() => {
    if (status !== "signedIn" || !userId) {
      return;
    }

    let active = true;
    void requireAuthenticatedOwner(userId)
      .then(() =>
        Promise.allSettled([loadRiders(userId), loadActiveParkDay(userId)]),
      )
      .then(([riderResult, visitResult]) => {
        if (!active) {
          return;
        }

        const preparationErrors: string[] = [];
        const loadedRiders =
          riderResult.status === "fulfilled" ? riderResult.value : [];
        if (riderResult.status === "fulfilled") {
          setRiders(riderResult.value);
        } else {
          preparationErrors.push(
            `Existing riders could not be loaded: ${formatDataError(
              riderResult.reason,
              "Unknown riders query error.",
            )}`,
          );
        }

        if (visitResult.status === "fulfilled") {
          const nextActiveVisit = visitResult.value.activeVisit;
          setActiveVisit(nextActiveVisit);
          if (nextActiveVisit) {
            setParkName(nextActiveVisit.park.name);
          }
          setSelectedRiderIds(
            nextActiveVisit?.riders.length
              ? nextActiveVisit.riders.map((rider) => rider.id)
              : loadedRiders.map((rider) => rider.id),
          );
          if (visitResult.value.riderError) {
            preparationErrors.push(
              `The active park day loaded, but its riders did not: ${visitResult.value.riderError}`,
            );
          }
        } else {
          preparationErrors.push(
            `The active park day could not be checked: ${formatDataError(
              visitResult.reason,
              "Unknown active-visit query error.",
            )}`,
          );
        }

        setError(
          preparationErrors.length > 0
            ? preparationErrors.join(" ")
            : null,
        );
      })
      .catch((loadError: unknown) => {
        if (active) {
          setError(
            `Setup could not verify your account: ${formatDataError(
              loadError,
              "Unknown session error.",
            )}`,
          );
        }
      })
      .finally(() => {
        if (active) {
          setIsLoadingData(false);
        }
      });

    return () => {
      active = false;
    };
  }, [status, userId]);

  const toggleRider = (riderId: string) => {
    setSelectedRiderIds((current) =>
      current.includes(riderId)
        ? current.filter((id) => id !== riderId)
        : [...current, riderId],
    );
  };

  const handleAddRider = async () => {
    const cleanName = newRiderName.trim();
    if (!userId || !cleanName || isAddingRider) {
      return;
    }
    if (
      riders.some(
        (rider) =>
          rider.name.trim().toLocaleLowerCase() ===
          cleanName.toLocaleLowerCase(),
      )
    ) {
      setError("That rider is already available.");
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
      setSelectedRiderIds((current) =>
        current.includes(rider.id) ? current : [...current, rider.id],
      );
      setNewRiderName("");
      setError(null);
    } catch (addError) {
      setError(
        `The rider could not be added: ${formatDataError(
          addError,
          "Unknown rider insert error.",
        )}`,
      );
    } finally {
      setIsAddingRider(false);
    }
  };

  const handleStart = async () => {
    if (
      !userId ||
      !parkName.trim() ||
      selectedRiderIds.length === 0 ||
      startingRef.current
    ) {
      return;
    }

    startingRef.current = true;
    setIsStarting(true);
    setError(null);
    try {
      const visitId = await createParkDay({
        userId,
        parkName,
        riderIds: selectedRiderIds,
      });
      router.replace(`/ride-log?visit=${encodeURIComponent(visitId)}`);
    } catch (startError) {
      startingRef.current = false;
      setIsStarting(false);
      setError(
        `The park day could not be started: ${formatDataError(
          startError,
          "Unknown park-day creation error.",
        )}`,
      );
    }
  };

  const handleAssignRiders = async () => {
    if (
      !userId ||
      !activeVisit ||
      selectedRiderIds.length === 0 ||
      startingRef.current
    ) {
      return;
    }

    startingRef.current = true;
    setIsStarting(true);
    setError(null);
    try {
      await assignVisitRiders(
        userId,
        activeVisit.visit.id,
        selectedRiderIds,
      );
      router.replace(
        `/ride-log?visit=${encodeURIComponent(activeVisit.visit.id)}`,
      );
    } catch (assignError) {
      startingRef.current = false;
      setIsStarting(false);
      setError(
        `Riders could not be assigned to this park day: ${formatDataError(
          assignError,
          "Unknown visit-rider error.",
        )}`,
      );
    }
  };

  if (status === "initializing") {
    return (
      <main className="app-shell app-page flex items-center justify-center">
        <section className="app-surface max-w-md p-6 text-center">
          <p className="eyebrow">Coaster Log</p>
          <h1 className="mt-3 text-xl font-semibold">
            Preparing your setup…
          </h1>
        </section>
      </main>
    );
  }

  if (status === "error") {
    return (
      <main className="app-shell app-page flex items-center justify-center">
        <section className="app-surface max-w-md p-5 sm:p-6">
          <p className="eyebrow">Coaster Log</p>
          <h1 className="mt-3 text-2xl font-semibold">Session unavailable</h1>
          <p className="wrap-safe mt-3 text-sm text-rose-100">{authError}</p>
          <button
            type="button"
            onClick={retry}
            className="touch-button mt-5 bg-amber-500 text-zinc-950"
          >
            Retry session
          </button>
        </section>
      </main>
    );
  }

  if (status === "signedOut") {
    return (
      <main className="app-shell app-page flex items-center justify-center">
        <section className="app-surface max-w-md p-5 text-center sm:p-6">
          <p className="eyebrow">Coaster Log</p>
          <h1 className="mt-3 text-2xl font-semibold">Sign in required</h1>
          <button
            type="button"
            onClick={() => router.replace("/")}
            className="touch-button mt-5 bg-amber-500 text-zinc-950"
          >
            Return to sign in
          </button>
        </section>
      </main>
    );
  }

  return (
    <main className="app-shell app-page relative flex items-center justify-center">
      <section className="app-surface relative z-10 max-w-lg p-4 sm:p-6">
        <div className="flex flex-col gap-3 min-[390px]:flex-row min-[390px]:items-start min-[390px]:justify-between">
          <div>
            <p className="eyebrow">Coaster Log</p>
            <h1 className="mt-2 text-2xl font-semibold">Daily setup</h1>
          </div>
          <button
            type="button"
            onClick={() => router.push("/")}
            className="touch-target rounded-2xl border border-white/10 bg-zinc-950/80 px-4 text-sm font-semibold"
          >
            Home
          </button>
        </div>

        {isLoadingData ? (
          <p className="mt-5 text-sm text-zinc-300">
            Loading riders and checking for an active visit…
          </p>
        ) : activeVisit ? (
          <div className="mt-5 rounded-2xl border border-amber-500/30 bg-amber-500/10 p-4">
            <p className="eyebrow">Park day already active</p>
            <h2 className="wrap-safe mt-2 text-xl font-semibold">
              {activeVisit.park.name}
            </h2>
            <p className="wrap-safe mt-2 text-sm text-zinc-200">
              Riders:{" "}
              {activeVisit.riders.map((rider) => rider.name).join(", ") || "—"}
            </p>
            {activeVisit.riders.length > 0 ? (
              <button
                type="button"
                onClick={() =>
                  router.replace(
                    `/ride-log?visit=${encodeURIComponent(activeVisit.visit.id)}`,
                  )
                }
                className="touch-button mt-4 bg-amber-500 text-zinc-950"
              >
                Continue park day
              </button>
            ) : (
              <div className="mt-4 space-y-4">
                <p className="wrap-safe text-sm text-amber-100">
                  Choose at least one rider to finish preparing this park day.
                </p>
                <div>
                  <label
                    htmlFor="active-new-rider"
                    className="block text-xs font-semibold uppercase tracking-[0.2em] text-zinc-300"
                  >
                    Add a guest
                  </label>
                  <div className="guest-entry-row mt-2">
                    <input
                      id="active-new-rider"
                      value={newRiderName}
                      onChange={(event) => setNewRiderName(event.target.value)}
                      onKeyDown={(event) => {
                        if (event.key === "Enter") {
                          event.preventDefault();
                          void handleAddRider();
                        }
                      }}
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
                </div>
                <div className="grid gap-2 min-[390px]:grid-cols-2">
                  {riders.map((rider) => {
                    const selected = selectedRiderIds.includes(rider.id);
                    return (
                      <button
                        key={rider.id}
                        type="button"
                        aria-pressed={selected}
                        onClick={() => toggleRider(rider.id)}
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
                <button
                  type="button"
                  onClick={() => void handleAssignRiders()}
                  disabled={selectedRiderIds.length === 0 || isStarting}
                  className="touch-button bg-amber-500 text-zinc-950"
                >
                  {isStarting ? "Assigning riders…" : "Continue park day"}
                </button>
              </div>
            )}
          </div>
        ) : (
          <div className="mt-5 space-y-5">
            <label className="block text-sm font-medium">
              <span className="mb-2 block text-xs uppercase tracking-[0.2em] text-zinc-300">
                Park
              </span>
              <input
                value={parkName}
                onChange={(event) => setParkName(event.target.value)}
                className="form-input"
                placeholder="Enter park name"
                autoComplete="off"
              />
            </label>

            <div>
              <label
                htmlFor="new-rider"
                className="block text-xs font-semibold uppercase tracking-[0.2em] text-zinc-300"
              >
                Add a guest
              </label>
              <div className="guest-entry-row mt-2">
                <input
                  id="new-rider"
                  value={newRiderName}
                  onChange={(event) => setNewRiderName(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") {
                      event.preventDefault();
                      void handleAddRider();
                    }
                  }}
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
            </div>

            <fieldset>
              <legend className="text-xs font-semibold uppercase tracking-[0.2em] text-zinc-300">
                Today&apos;s riders
              </legend>
              {riders.length === 0 ? (
                <p className="mt-3 rounded-2xl border border-white/10 bg-zinc-950/70 p-4 text-sm text-zinc-300">
                  No riders are saved yet. Add a guest above to continue.
                </p>
              ) : (
                <div className="mt-3 grid gap-2 min-[390px]:grid-cols-2">
                  {riders.map((rider) => {
                    const selected = selectedRiderIds.includes(rider.id);
                    return (
                      <button
                        key={rider.id}
                        type="button"
                        aria-pressed={selected}
                        onClick={() => toggleRider(rider.id)}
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
              )}
            </fieldset>

            {error ? (
              <p className="wrap-safe rounded-2xl bg-rose-500/15 p-3 text-sm text-rose-100">
                {error}
              </p>
            ) : null}

            <button
              type="button"
              onClick={() => void handleStart()}
              disabled={
                !parkName.trim() ||
                selectedRiderIds.length === 0 ||
                isStarting
              }
              className="touch-button bg-amber-500 text-zinc-950"
            >
              {isStarting ? "Starting park day…" : "Start logging"}
            </button>
          </div>
        )}

        {activeVisit && error ? (
          <p className="wrap-safe mt-4 rounded-2xl bg-rose-500/15 p-3 text-sm text-rose-100">
            {error}
          </p>
        ) : null}
      </section>
    </main>
  );
}
