"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase";

const STORAGE_KEY = "coaster-log-daily-setup";

type SetupState = {
  park: string;
  riders: string[];
};

export default function RideLogPage() {
  const router = useRouter();
  const [setup, setSetup] = useState<SetupState | null>(null);
  const [sessionReady, setSessionReady] = useState(false);

  useEffect(() => {
    let active = true;

    const initialize = async () => {
      const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
      if (sessionError) {
        router.replace("/");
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
            const parsed = JSON.parse(stored) as SetupState;
            setSetup(parsed);
          } catch {
            router.replace("/daily-setup");
            return;
          }
        } else {
          router.replace("/daily-setup");
          return;
        }
      }

      if (active) {
        setSessionReady(true);
      }
    };

    void initialize();

    return () => {
      active = false;
    };
  }, [router]);

  if (!sessionReady) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-zinc-950 px-4 text-white">
        <div className="rounded-3xl border border-white/15 bg-black/50 px-6 py-8 text-center shadow-2xl backdrop-blur-xl">
          <p className="text-sm font-semibold uppercase tracking-[0.24em] text-amber-300">Coaster Log</p>
          <h1 className="mt-2 text-xl font-semibold">Preparing ride logging…</h1>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-zinc-950 px-4 py-6 text-white sm:px-6 lg:px-8">
      <div className="mx-auto flex max-w-3xl flex-col gap-4 rounded-[28px] border border-white/15 bg-black/45 p-5 shadow-2xl shadow-black/45 backdrop-blur-xl">
        <div className="space-y-1">
          <p className="text-[11px] font-semibold uppercase tracking-[0.28em] text-amber-300">Coaster Log</p>
          <h1 className="text-2xl font-semibold">Ride logging</h1>
          <p className="text-sm text-zinc-300">Park: {setup?.park ?? "—"}</p>
          <p className="text-sm text-zinc-300">Riders: {setup?.riders.join(", ") ?? "—"}</p>
        </div>

        <div className="rounded-2xl border border-white/10 bg-white/10 p-4 text-sm text-zinc-200">
          This route is ready for the next ride logging experience. The park and rider session is available from local state and can be expanded here.
        </div>
      </div>
    </div>
  );
}
