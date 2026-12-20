import { useCallback, useEffect, useRef, useState } from "react";
import { getVersion } from "@tauri-apps/api/app";
import { relaunch } from "@tauri-apps/plugin-process";
import { check, type Update } from "@tauri-apps/plugin-updater";

export type UpdaterPhase =
  | "idle"
  | "checking"
  | "available"
  | "upToDate"
  | "installing"
  | "error";

export interface AppUpdaterState {
  currentVersion: string;
  phase: UpdaterPhase;
  progress: number | null;
  availableVersion: string | null;
  error: string | null;
}

export interface AppUpdaterCallbacks {
  onUpdateFound?: (version: string, installNow: () => void) => void;
  onError?: (message: string) => void;
}

export function useAppUpdater(callbacks?: AppUpdaterCallbacks) {
  const [state, setState] = useState<AppUpdaterState>({
    currentVersion: "",
    phase: "idle",
    progress: null,
    availableVersion: null,
    error: null,
  });

  const phaseRef = useRef<UpdaterPhase>("idle");
  const pendingUpdateRef = useRef<Update | null>(null);
  const callbacksRef = useRef(callbacks);
  callbacksRef.current = callbacks;

  const setPhase = useCallback((patch: Partial<AppUpdaterState>) => {
    if (patch.phase) phaseRef.current = patch.phase;
    setState((prev) => ({ ...prev, ...patch }));
  }, []);

  const replacePendingUpdate = useCallback((next: Update | null) => {
    const prev = pendingUpdateRef.current;
    pendingUpdateRef.current = next;
    if (prev && prev !== next) {
      void prev.close().catch(() => {});
    }
  }, []);

  useEffect(() => {
    let active = true;
    getVersion()
      .then((v) => {
        if (active) setState((prev) => ({ ...prev, currentVersion: v }));
      })
      .catch(() => {});
    return () => {
      active = false;
      replacePendingUpdate(null);
    };
  }, [replacePendingUpdate]);

  const installUpdate = useCallback(async () => {
    const update = pendingUpdateRef.current;
    if (!update || phaseRef.current === "installing") return;

    setPhase({ phase: "installing", progress: 0, error: null });
    let downloaded = 0;
    let contentLength = 0;

    try {
      await update.downloadAndInstall((event) => {
        if (event.event === "Started") {
          contentLength = event.data.contentLength ?? 0;
        } else if (event.event === "Progress") {
          downloaded += event.data.chunkLength;
          if (contentLength > 0) {
            const pct = Math.min(100, Math.round((downloaded / contentLength) * 100));
            setState((prev) => ({ ...prev, progress: pct }));
          }
        } else if (event.event === "Finished") {
          setState((prev) => ({ ...prev, progress: 100 }));
        }
      });
      await relaunch();
    } catch (err) {
      const msg = `Update install failed: ${err}`;
      setPhase({
        phase: "error",
        progress: null,
        error: msg,
      });
      callbacksRef.current?.onError?.(msg);
    }
  }, [setPhase]);

  const checkForUpdate = useCallback(
    async (silent = false) => {
      if (
        phaseRef.current === "checking" ||
        phaseRef.current === "installing"
      ) {
        return;
      }

      if (silent) {
        setPhase({ phase: "checking" });
      } else {
        setPhase({ phase: "checking", error: null });
      }

      try {
        const update = await check();
        if (update) {
          replacePendingUpdate(update);
          setPhase({
            phase: "available",
            availableVersion: update.version,
            error: null,
          });
          callbacksRef.current?.onUpdateFound?.(update.version, () => {
            void installUpdate();
          });
        } else {
          replacePendingUpdate(null);
          setPhase({
            phase: silent ? "idle" : "upToDate",
            availableVersion: null,
            error: null,
          });
        }
      } catch (err) {
        if (silent) {
          setPhase({ phase: "idle" });
        } else {
          setPhase({ phase: "error", error: String(err) });
        }
      }
    },
    [installUpdate, replacePendingUpdate, setPhase]
  );

  // Silent check 4 seconds after launch
  useEffect(() => {
    const timer = window.setTimeout(() => {
      void checkForUpdate(true);
    }, 4000);
    return () => window.clearTimeout(timer);
  }, [checkForUpdate]);

  return {
    state,
    checkForUpdate,
    installUpdate,
  };
}

export type AppUpdater = ReturnType<typeof useAppUpdater>;
