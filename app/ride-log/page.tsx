"use client";

import Image from "next/image";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/app/auth-provider";
import {
  formatDataError,
  loadActiveParkDay,
  loadRideEvents,
  saveRide,
} from "@/lib/coaster-data";
import type { ActiveVisit, RideEvent } from "@/lib/coaster-data";

type WorkflowStep = "photo" | "confirmName" | "confirmRiders" | "success";
type CameraStatus =
  | "idle"
  | "requesting"
  | "active"
  | "unavailable"
  | "captured";

type TextResult = {
  rawValue?: string;
  text?: string;
};

type TextDetectorInstance = {
  detect: (source: ImageBitmap) => Promise<TextResult[]>;
};

type TextDetectorConstructor = new () => TextDetectorInstance;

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

function normalizeRideName(value: string) {
  return value.trim().replace(/\s+/g, " ");
}

async function detectText(file: File) {
  const Detector = (
    window as Window & { TextDetector?: TextDetectorConstructor }
  ).TextDetector;
  if (!Detector) {
    return "";
  }

  try {
    const bitmap = await createImageBitmap(file);
    try {
      const detector = new Detector();
      const results = await detector.detect(bitmap);
      return normalizeRideName(
        results
          .map((item) => item.rawValue ?? item.text ?? "")
          .filter(Boolean)
          .join(" "),
      );
    } finally {
      bitmap.close();
    }
  } catch {
    return "";
  }
}

export default function RideLogPage() {
  const router = useRouter();
  const { status, userId, error: authError, retry } = useAuth();
  const [activeVisit, setActiveVisit] = useState<ActiveVisit | null>(null);
  const [rides, setRides] = useState<RideEvent[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [secondaryLoadError, setSecondaryLoadError] = useState<string | null>(
    null,
  );
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [step, setStep] = useState<WorkflowStep>("photo");
  const [cameraStatus, setCameraStatus] = useState<CameraStatus>("idle");
  const [cameraMessage, setCameraMessage] = useState<string | null>(null);
  const [cameraAttempt, setCameraAttempt] = useState(0);
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [photoPreviewUrl, setPhotoPreviewUrl] = useState<string | null>(null);
  const [isReadingPhoto, setIsReadingPhoto] = useState(false);
  const [ocrSuggestion, setOcrSuggestion] = useState("");
  const [rideNameDraft, setRideNameDraft] = useState("");
  const [isManualName, setIsManualName] = useState(false);
  const [isDirectName, setIsDirectName] = useState(false);
  const [isContinuingManually, setIsContinuingManually] = useState(false);
  const [confirmedRideName, setConfirmedRideName] = useState("");
  const [selectedRiderIds, setSelectedRiderIds] = useState<string[]>([]);
  const [workflowError, setWorkflowError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [success, setSuccess] = useState<{
    coasterName: string;
    loggedAt: string;
    riderNames: string[];
  } | null>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const cameraStreamRef = useRef<MediaStream | null>(null);
  const manualContinueRef = useRef(false);
  const savingRef = useRef(false);

  const stopCamera = useCallback(() => {
    cameraStreamRef.current?.getTracks().forEach((track) => track.stop());
    cameraStreamRef.current = null;
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  }, []);

  useEffect(() => {
    if (status !== "signedIn" || !userId) {
      return;
    }

    let active = true;
    const requestedVisitId = new URLSearchParams(window.location.search).get(
      "visit",
    );

    void loadActiveParkDay(userId, requestedVisitId)
      .then(async ({ activeVisit: nextVisit, riderError }) => {
        if (!active) {
          return;
        }

        if (!nextVisit) {
          setActiveVisit(null);
          setRides([]);
          setLoadError(
            requestedVisitId
              ? "That park day is no longer active or does not belong to this account. Open Daily Setup to restore or start the correct park day."
              : "No active park day was found for this account. Start one in Daily Setup.",
          );
          return;
        }

        setActiveVisit(nextVisit);
        setSelectedRiderIds(
          nextVisit?.riders.map((rider) => rider.id) ?? [],
        );
        setLoadError(null);

        if (riderError) {
          setSecondaryLoadError(
            `The park day loaded, but its assigned riders could not be loaded: ${riderError}`,
          );
        } else if (nextVisit.riders.length === 0) {
          setLoadError(
            "This active park day has no assigned riders. Open Daily Setup to choose at least one rider before logging a ride.",
          );
          return;
        }

        try {
          const nextRides = await loadRideEvents(userId, nextVisit.visit.id);
          if (active) {
            setRides(nextRides);
          }
        } catch (error) {
          if (active) {
            setSecondaryLoadError(
              `The park day loaded, but its ride history could not be loaded: ${formatDataError(
                error,
                "Unknown ride-history query error.",
              )}`,
            );
          }
        }
      })
      .catch((error: unknown) => {
        if (active) {
          setLoadError(
            formatDataError(
              error,
              "Unable to load the active park day. Check your connection and retry.",
            ),
          );
        }
      })
      .finally(() => {
        if (active) {
          setIsLoading(false);
        }
      });

    return () => {
      active = false;
    };
  }, [loadAttempt, status, userId]);

  useEffect(() => {
    if (!activeVisit || step !== "photo" || photoPreviewUrl) {
      return;
    }

    let active = true;

    const startCamera = async () => {
      await Promise.resolve();
      if (!active) {
        return;
      }

      if (!window.isSecureContext) {
        setCameraStatus("unavailable");
        setCameraMessage(
          "Live camera preview requires HTTPS. You can still use UPLOAD PHOTO to open your device's photo picker or camera.",
        );
        return;
      }

      if (!navigator.mediaDevices?.getUserMedia) {
        setCameraStatus("unavailable");
        setCameraMessage(
          "Live camera preview is not supported in this browser. You can still use UPLOAD PHOTO.",
        );
        return;
      }

      setCameraStatus("requesting");
      setCameraMessage("Requesting rear-camera access…");

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: {
            facingMode: { ideal: "environment" },
            width: { ideal: 1920 },
            height: { ideal: 1080 },
          },
        });

        if (!active) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }

        cameraStreamRef.current = stream;
        if (!videoRef.current) {
          stream.getTracks().forEach((track) => track.stop());
          throw new Error("Camera preview could not be attached.");
        }

        videoRef.current.srcObject = stream;
        await videoRef.current.play();
        setCameraStatus("active");
        setCameraMessage(null);
      } catch (error) {
        if (!active) {
          return;
        }
        stopCamera();
        setCameraStatus("unavailable");
        if (error instanceof DOMException && error.name === "NotAllowedError") {
          setCameraMessage(
            "Camera permission was denied. Allow camera access in browser settings or use UPLOAD PHOTO.",
          );
        } else {
          setCameraMessage(
            "The rear camera could not be opened. You can still use UPLOAD PHOTO.",
          );
        }
      }
    };

    void startCamera();

    return () => {
      active = false;
      stopCamera();
    };
  }, [
    activeVisit,
    cameraAttempt,
    photoPreviewUrl,
    step,
    stopCamera,
  ]);

  useEffect(
    () => () => {
      if (photoPreviewUrl) {
        URL.revokeObjectURL(photoPreviewUrl);
      }
    },
    [photoPreviewUrl],
  );

  useEffect(() => () => stopCamera(), [stopCamera]);

  const acceptPhoto = (file: File) => {
    stopCamera();
    setPhotoFile(file);
    setPhotoPreviewUrl(URL.createObjectURL(file));
    setCameraStatus("captured");
    setCameraMessage(null);
    setWorkflowError(null);
  };

  const handleCapture = async () => {
    const video = videoRef.current;
    if (
      !video ||
      cameraStatus !== "active" ||
      video.videoWidth === 0 ||
      video.videoHeight === 0
    ) {
      setWorkflowError("The camera is not ready. Try again or upload a photo.");
      return;
    }

    const canvas = document.createElement("canvas");
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const context = canvas.getContext("2d");
    if (!context) {
      setWorkflowError("Unable to capture this photo.");
      return;
    }

    context.drawImage(video, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/jpeg", 0.9),
    );
    if (!blob) {
      setWorkflowError("Unable to capture this photo.");
      return;
    }

    acceptPhoto(
      new File([blob], `coaster-${Date.now()}.jpg`, {
        type: "image/jpeg",
      }),
    );
  };

  const handleUpload = (file: File | null) => {
    if (!file) {
      return;
    }
    if (!file.type.startsWith("image/")) {
      setWorkflowError("Choose an image file.");
      return;
    }
    acceptPhoto(file);
  };

  const handleRetake = () => {
    setPhotoFile(null);
    setPhotoPreviewUrl(null);
    setOcrSuggestion("");
    setRideNameDraft("");
    setIsManualName(false);
    setIsDirectName(false);
    setWorkflowError(null);
    setCameraStatus("idle");
    setCameraMessage(null);
    setCameraAttempt((current) => current + 1);
  };

  const handleUsePhoto = async () => {
    if (!photoFile || isReadingPhoto) {
      return;
    }

    setIsReadingPhoto(true);
    setWorkflowError(null);
    try {
      const suggestion = await detectText(photoFile);
      setOcrSuggestion(suggestion);
      setRideNameDraft(suggestion);
      setIsManualName(!suggestion);
      setIsDirectName(false);
      setStep("confirmName");
    } finally {
      setIsReadingPhoto(false);
    }
  };

  const confirmName = (value = rideNameDraft) => {
    const cleanName = normalizeRideName(value);
    if (!cleanName) {
      setWorkflowError("Enter the ride name to continue.");
      return;
    }
    setRideNameDraft(cleanName);
    setConfirmedRideName(cleanName);
    setWorkflowError(null);
    setStep("confirmRiders");
  };

  const handleManualNameSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    if (
      step !== "photo" ||
      manualContinueRef.current ||
      isReadingPhoto
    ) {
      return;
    }

    const cleanName = normalizeRideName(rideNameDraft);
    if (!cleanName) {
      setWorkflowError("Enter the ride name to continue.");
      return;
    }

    manualContinueRef.current = true;
    setIsContinuingManually(true);
    stopCamera();
    setPhotoFile(null);
    setPhotoPreviewUrl(null);
    setOcrSuggestion("");
    setIsManualName(false);
    setIsDirectName(true);
    setRideNameDraft(cleanName);
    setConfirmedRideName(cleanName);
    setWorkflowError(null);
    setStep("confirmRiders");
  };

  const handleBackFromRiders = () => {
    setWorkflowError(null);
    manualContinueRef.current = false;
    setIsContinuingManually(false);
    setStep(isDirectName ? "photo" : "confirmName");
  };

  const toggleRider = (riderId: string) => {
    setSelectedRiderIds((current) =>
      current.includes(riderId)
        ? current.filter((id) => id !== riderId)
        : [...current, riderId],
    );
  };

  const handleSave = async (riderIds: string[]) => {
    if (
      !userId ||
      !activeVisit ||
      !confirmedRideName ||
      riderIds.length === 0 ||
      savingRef.current
    ) {
      if (riderIds.length === 0) {
        setWorkflowError("Select at least one rider.");
      }
      return;
    }

    savingRef.current = true;
    setIsSaving(true);
    setWorkflowError(null);
    try {
      const result = await saveRide({
        userId,
        activeVisit,
        rideName: confirmedRideName,
        riderIds,
      });
      const riderNames = activeVisit.riders
        .filter((rider) => riderIds.includes(rider.id))
        .map((rider) => rider.name);
      setSuccess({
        coasterName: result.coasterName,
        loggedAt: result.loggedAt,
        riderNames,
      });
      setStep("success");
      try {
        setRides(await loadRideEvents(userId, activeVisit.visit.id));
      } catch (historyError) {
        setSecondaryLoadError(
          `The ride was saved, but the refreshed ride history could not be loaded: ${formatDataError(
            historyError,
            "Unknown ride-history query error.",
          )}`,
        );
      }
    } catch (error) {
      setWorkflowError(
        error instanceof Error ? error.message : "Unable to save the ride.",
      );
    } finally {
      savingRef.current = false;
      setIsSaving(false);
    }
  };

  const resetWorkflow = () => {
    stopCamera();
    setPhotoFile(null);
    setPhotoPreviewUrl(null);
    setOcrSuggestion("");
    setRideNameDraft("");
    setIsManualName(false);
    setIsDirectName(false);
    setIsContinuingManually(false);
    setConfirmedRideName("");
    setSelectedRiderIds(
      activeVisit?.riders.map((rider) => rider.id) ?? [],
    );
    setWorkflowError(null);
    setSuccess(null);
    setCameraStatus("idle");
    setCameraMessage(null);
    manualContinueRef.current = false;
    setStep("photo");
    setCameraAttempt((current) => current + 1);
  };

  if (status === "initializing") {
    return (
      <main className="app-shell app-page flex items-center justify-center">
        <section className="app-surface max-w-md p-6 text-center">
          <p className="eyebrow">Coaster Log</p>
          <h1 className="mt-3 text-xl font-semibold">
            Preparing ride logging…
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
          <h1 className="text-2xl font-semibold">Sign in required</h1>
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

  if (isLoading) {
    return (
      <main className="app-shell app-page flex items-center justify-center">
        <section className="app-surface max-w-md p-6 text-center">
          <p className="eyebrow">Coaster Log</p>
          <h1 className="mt-3 text-xl font-semibold">
            Loading your active park day…
          </h1>
        </section>
      </main>
    );
  }

  if (loadError || !activeVisit) {
    return (
      <main className="app-shell app-page relative flex items-center justify-center">
        <section className="app-surface relative z-10 max-w-md p-5 sm:p-6">
          <p className="eyebrow">Coaster Log</p>
          <h1 className="mt-3 text-2xl font-semibold">
            {loadError ? "Unable to load park day" : "No active park day"}
          </h1>
          <p className="wrap-safe mt-3 text-sm text-zinc-300">
            {loadError ??
              "Start a park day before adding a coaster to your log."}
          </p>
          <div className="mt-5 grid gap-3 min-[390px]:grid-cols-3">
            <button
              type="button"
              onClick={() => {
                setIsLoading(true);
                setLoadError(null);
                setSecondaryLoadError(null);
                setLoadAttempt((current) => current + 1);
              }}
              className="touch-button bg-amber-500 text-zinc-950"
            >
              Retry
            </button>
            <button
              type="button"
              onClick={() =>
                router.replace(
                  activeVisit
                    ? `/daily-setup?visit=${encodeURIComponent(activeVisit.visit.id)}&reason=missing-riders`
                    : "/daily-setup",
                )
              }
              className="touch-button border border-amber-500/30 bg-amber-500/10 text-amber-100"
            >
              Daily setup
            </button>
            <button
              type="button"
              onClick={() => router.replace("/")}
              className="touch-button border border-white/10 bg-zinc-950/80"
            >
              Home
            </button>
          </div>
        </section>
      </main>
    );
  }

  return (
    <main className="app-shell app-page relative">
      <div className="relative z-10 mx-auto grid w-full max-w-6xl min-w-0 gap-5 lg:grid-cols-[minmax(0,1.25fr)_minmax(18rem,0.75fr)]">
        <section className="app-surface max-w-none min-w-0 p-4 sm:p-6">
          {secondaryLoadError ? (
            <p className="wrap-safe mb-4 rounded-2xl border border-amber-500/20 bg-amber-500/10 p-4 text-sm text-amber-100">
              {secondaryLoadError}
            </p>
          ) : null}
          <header className="flex flex-col gap-3 min-[390px]:flex-row min-[390px]:items-start min-[390px]:justify-between">
            <div className="min-w-0">
              <p className="eyebrow">Add coaster</p>
              <h1 className="wrap-safe mt-2 text-2xl font-semibold sm:text-3xl">
                {step === "photo"
                  ? "Photograph the ride sign"
                  : step === "confirmName"
                    ? "Confirm the ride name"
                    : step === "confirmRiders"
                      ? "Confirm riders"
                      : "Ride logged"}
              </h1>
              <p className="wrap-safe mt-2 text-sm text-zinc-300">
                {activeVisit.park.name}
              </p>
            </div>
            <button
              type="button"
              onClick={() => router.push("/")}
              className="touch-target shrink-0 rounded-2xl border border-white/10 bg-zinc-950/80 px-4 text-sm font-semibold"
            >
              Home
            </button>
          </header>

          <div className="mt-6">
            {step === "photo" ? (
              <div className="space-y-4">
                <p className="text-sm leading-6 text-zinc-300">
                  Take or upload a photo of the entrance sign. The image stays
                  in this browser and is used only to suggest the ride name.
                </p>

                <div className="relative aspect-[4/3] w-full overflow-hidden rounded-2xl border border-white/15 bg-black">
                  {photoPreviewUrl ? (
                    <Image
                      src={photoPreviewUrl}
                      alt="Captured ride entrance sign"
                      fill
                      unoptimized
                      sizes="(max-width: 1024px) calc(100vw - 3rem), 720px"
                      className="object-cover"
                    />
                  ) : (
                    <>
                      <video
                        ref={videoRef}
                        autoPlay
                        muted
                        playsInline
                        aria-label="Live rear-camera preview"
                        className={`h-full w-full object-cover ${
                          cameraStatus === "active"
                            ? "opacity-100"
                            : "opacity-0"
                        }`}
                      />
                      {cameraStatus !== "active" ? (
                        <div className="absolute inset-0 flex items-center justify-center p-4 text-center text-sm leading-6 text-zinc-300">
                          {cameraMessage ?? "Preparing camera preview…"}
                        </div>
                      ) : null}
                    </>
                  )}
                </div>

                {photoPreviewUrl ? (
                  <div className="grid gap-3 min-[390px]:grid-cols-2">
                    <button
                      type="button"
                      onClick={() => void handleUsePhoto()}
                      disabled={isReadingPhoto}
                      className="touch-button bg-amber-500 text-zinc-950"
                    >
                      {isReadingPhoto ? "Reading photo…" : "USE PHOTO"}
                    </button>
                    <button
                      type="button"
                      onClick={handleRetake}
                      className="touch-button border border-white/10 bg-zinc-950/80"
                    >
                      RETAKE PHOTO
                    </button>
                  </div>
                ) : (
                  <div className="grid gap-3 min-[390px]:grid-cols-2">
                    <button
                      type="button"
                      onClick={() => void handleCapture()}
                      disabled={cameraStatus !== "active"}
                      className="touch-button bg-amber-500 text-zinc-950"
                    >
                      TAKE PHOTO
                    </button>
                    <label className="touch-button flex cursor-pointer items-center justify-center border border-white/10 bg-zinc-950/80 text-center">
                      <span>UPLOAD PHOTO</span>
                      <input
                        type="file"
                        accept="image/*"
                        onChange={(event) => {
                          handleUpload(event.target.files?.[0] ?? null);
                          event.target.value = "";
                        }}
                        className="sr-only"
                      />
                    </label>
                  </div>
                )}

                <div
                  className="flex items-center gap-3 py-1"
                  aria-hidden="true"
                >
                  <span className="h-px flex-1 bg-white/15" />
                  <span className="shrink-0 text-xs font-semibold tracking-[0.16em] text-zinc-300">
                    OR ENTER RIDE NAME
                  </span>
                  <span className="h-px flex-1 bg-white/15" />
                </div>

                <form
                  onSubmit={handleManualNameSubmit}
                  className="min-w-0 space-y-3"
                  noValidate
                >
                  <label
                    htmlFor="direct-ride-name"
                    className="block text-sm font-medium"
                  >
                    Ride Name
                  </label>
                  <input
                    id="direct-ride-name"
                    name="rideName"
                    value={rideNameDraft}
                    onChange={(event) => {
                      setRideNameDraft(event.target.value);
                      if (workflowError) {
                        setWorkflowError(null);
                      }
                    }}
                    className="form-input min-w-0 text-base"
                    placeholder="Enter ride name"
                    autoComplete="off"
                    enterKeyHint="go"
                  />
                  <button
                    type="submit"
                    disabled={
                      !rideNameDraft.trim() ||
                      isContinuingManually ||
                      isReadingPhoto
                    }
                    className="touch-button bg-amber-500 text-zinc-950"
                  >
                    CONTINUE
                  </button>
                </form>

                {workflowError ? (
                  <p
                    role="alert"
                    className="wrap-safe rounded-2xl bg-rose-500/15 p-3 text-sm text-rose-100"
                  >
                    {workflowError}
                  </p>
                ) : null}
              </div>
            ) : step === "confirmName" ? (
              <div className="space-y-5">
                {ocrSuggestion && !isManualName ? (
                  <>
                    <div className="rounded-2xl border border-amber-500/20 bg-amber-500/10 p-4">
                      <p className="eyebrow">Detected ride name</p>
                      <p className="wrap-safe mt-3 text-xl font-semibold">
                        {ocrSuggestion}
                      </p>
                    </div>
                    <div className="grid gap-3 min-[390px]:grid-cols-2">
                      <button
                        type="button"
                        onClick={() => confirmName(ocrSuggestion)}
                        className="touch-button bg-amber-500 text-zinc-950"
                      >
                        USE THIS NAME
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setRideNameDraft("");
                          setIsManualName(true);
                          setWorkflowError(null);
                        }}
                        className="touch-button border border-white/10 bg-zinc-950/80"
                      >
                        ENTER MANUALLY
                      </button>
                    </div>
                  </>
                ) : (
                  <div className="space-y-3">
                    <p className="text-sm leading-6 text-zinc-300">
                      {ocrSuggestion
                        ? "Enter the correct ride name."
                        : "No reliable ride name was detected. Enter it manually to continue."}
                    </p>
                    <label
                      htmlFor="ride-name"
                      className="block text-sm font-medium"
                    >
                      Ride name
                    </label>
                    <input
                      id="ride-name"
                      value={rideNameDraft}
                      onChange={(event) =>
                        setRideNameDraft(event.target.value)
                      }
                      className="form-input"
                      placeholder="Enter ride name"
                      autoFocus
                    />
                    {workflowError ? (
                      <p className="wrap-safe rounded-2xl bg-rose-500/15 p-3 text-sm text-rose-100">
                        {workflowError}
                      </p>
                    ) : null}
                    <button
                      type="button"
                      onClick={() => confirmName()}
                      className="touch-button bg-amber-500 text-zinc-950"
                    >
                      CONFIRM NAME
                    </button>
                  </div>
                )}
                <button
                  type="button"
                  onClick={() => setStep("photo")}
                  className="touch-target rounded-2xl px-3 text-sm font-semibold text-zinc-300 underline"
                >
                  Back to photo
                </button>
              </div>
            ) : step === "confirmRiders" ? (
              <div className="space-y-5">
                <div className="rounded-2xl border border-white/10 bg-zinc-950/70 p-4">
                  <p className="eyebrow">Ride</p>
                  <p className="wrap-safe mt-2 text-xl font-semibold">
                    {confirmedRideName}
                  </p>
                </div>
                <fieldset>
                  <legend className="text-sm font-semibold">
                    Who rode?
                  </legend>
                  <div className="mt-3 grid gap-3 min-[390px]:grid-cols-2">
                    {activeVisit.riders.map((rider) => {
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
                              : "border-white/10 bg-zinc-950/80"
                          }`}
                        >
                          {rider.name}
                        </button>
                      );
                    })}
                  </div>
                </fieldset>
                {workflowError ? (
                  <p className="wrap-safe rounded-2xl bg-rose-500/15 p-3 text-sm text-rose-100">
                    {workflowError}
                  </p>
                ) : null}
                <div className="grid gap-3 min-[390px]:grid-cols-2">
                  <button
                    type="button"
                    onClick={() =>
                      void handleSave(
                        activeVisit.riders.map((rider) => rider.id),
                      )
                    }
                    disabled={isSaving}
                    className="touch-button bg-amber-500 text-zinc-950"
                  >
                    {isSaving ? "Logging…" : "CONFIRM ALL RIDERS"}
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleSave(selectedRiderIds)}
                    disabled={isSaving || selectedRiderIds.length === 0}
                    className="touch-button border border-white/10 bg-zinc-950/80"
                  >
                    {isSaving ? "Logging…" : "LOG SELECTED RIDERS"}
                  </button>
                </div>
                <button
                  type="button"
                  onClick={handleBackFromRiders}
                  className="touch-target rounded-2xl px-3 text-sm font-semibold text-zinc-300 underline"
                >
                  Back to ride name
                </button>
              </div>
            ) : success ? (
              <div className="space-y-5">
                <div className="rounded-2xl border border-emerald-500/30 bg-emerald-500/10 p-5">
                  <p className="text-sm font-semibold uppercase tracking-[0.2em] text-emerald-200">
                    Ride logged successfully
                  </p>
                  <h2 className="wrap-safe mt-2 text-2xl font-semibold">
                    {success.coasterName}
                  </h2>
                </div>
                <div className="grid gap-3 min-[390px]:grid-cols-2">
                  <div className="rounded-2xl border border-white/10 bg-zinc-950/70 p-4">
                    <p className="text-sm text-zinc-400">Park</p>
                    <p className="wrap-safe mt-2 font-semibold">
                      {activeVisit.park.name}
                    </p>
                  </div>
                  <div className="rounded-2xl border border-white/10 bg-zinc-950/70 p-4">
                    <p className="text-sm text-zinc-400">Time</p>
                    <p className="mt-2 font-semibold">
                      {formatTime(success.loggedAt)}
                    </p>
                  </div>
                </div>
                <div className="rounded-2xl border border-white/10 bg-zinc-950/70 p-4">
                  <p className="text-sm text-zinc-400">Riders</p>
                  <p className="wrap-safe mt-2 font-semibold">
                    {success.riderNames.join(", ")}
                  </p>
                </div>
                <div className="grid gap-3 min-[390px]:grid-cols-2">
                  <button
                    type="button"
                    onClick={resetWorkflow}
                    className="touch-button bg-amber-500 text-zinc-950"
                  >
                    ADD ANOTHER COASTER
                  </button>
                  <button
                    type="button"
                    onClick={() => router.push("/")}
                    className="touch-button border border-white/10 bg-zinc-950/80"
                  >
                    RETURN HOME
                  </button>
                </div>
              </div>
            ) : null}
          </div>
        </section>

        <aside className="app-panel min-w-0 self-start p-4 sm:p-5 lg:sticky lg:top-[calc(1rem+env(safe-area-inset-top))]">
          <p className="eyebrow">Today&apos;s log</p>
          <h2 className="wrap-safe mt-2 text-xl font-semibold">
            {activeVisit.park.name}
          </h2>
          <p className="mt-2 text-sm text-zinc-400">
            {formatDate(activeVisit.visit.visit_date)}
          </p>
          {rides.length === 0 ? (
            <p className="mt-4 rounded-2xl border border-white/10 bg-zinc-950/70 p-4 text-sm text-zinc-300">
              No rides logged yet.
            </p>
          ) : (
            <div className="mt-4 space-y-3">
              {rides.map((ride) => (
                <article
                  key={ride.id}
                  className="rounded-2xl border border-white/10 bg-zinc-950/70 p-4"
                >
                  <div className="flex items-start justify-between gap-3">
                    <h3 className="wrap-safe min-w-0 font-semibold">
                      {ride.coasterName}
                    </h3>
                    <time className="shrink-0 text-sm text-zinc-400">
                      {formatTime(ride.ride_at)}
                    </time>
                  </div>
                  <p className="wrap-safe mt-2 text-sm text-zinc-400">
                    {ride.riderNames.join(", ") || "—"}
                  </p>
                </article>
              ))}
            </div>
          )}
        </aside>
      </div>
    </main>
  );
}
