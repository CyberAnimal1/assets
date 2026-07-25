"use client";

import { useEffect } from "react";

const CLEANUP_VERSION_KEY = "assets-obsolete-cache-cleanup-v1";

function cacheLog(step: string, details?: Record<string, unknown>) {
  console.info(`[APP CACHE ${new Date().toISOString()}] ${step}`, details ?? {});
}

export function CacheCleanup() {
  useEffect(() => {
    let active = true;

    const removeObsoleteCaches = async () => {
      if (window.localStorage.getItem(CLEANUP_VERSION_KEY) === "complete") {
        cacheLog("cleanup already completed");
        return;
      }

      cacheLog("cleanup started");

      if ("serviceWorker" in navigator) {
        const registrations = await navigator.serviceWorker.getRegistrations();
        const sameOriginRegistrations = registrations.filter(
          (registration) =>
            new URL(registration.scope).origin === window.location.origin,
        );
        await Promise.all(
          sameOriginRegistrations.map((registration) =>
            registration.unregister(),
          ),
        );
        cacheLog("service workers checked", {
          removed: sameOriginRegistrations.length,
        });
      }

      if ("caches" in window) {
        const cacheNames = await window.caches.keys();
        await Promise.all(
          cacheNames.map((cacheName) => window.caches.delete(cacheName)),
        );
        cacheLog("Cache Storage checked", { removed: cacheNames.length });
      }

      window.localStorage.setItem(CLEANUP_VERSION_KEY, "complete");
      cacheLog("cleanup completed");
    };

    void removeObsoleteCaches().catch((error: unknown) => {
      if (active) {
        console.warn(
          `[APP CACHE ${new Date().toISOString()}] cleanup failed`,
          error,
        );
      }
    });

    return () => {
      active = false;
    };
  }, []);

  return null;
}
