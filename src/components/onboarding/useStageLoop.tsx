import React, { createContext, useContext, useEffect, useRef } from "react";
import type { Transition } from "motion/react";

export const spring = {
  snappy: { type: "spring", stiffness: 520, damping: 34, mass: 0.7 } as Transition,
  soft: { type: "spring", stiffness: 300, damping: 30 } as Transition,
  pop: { type: "spring", stiffness: 600, damping: 22 } as Transition,
};

export const OnboardingMotionContext = createContext<{ reducedMotion: boolean }>({
  reducedMotion: false,
});

export function useOnboardingReducedMotion(): boolean {
  return useContext(OnboardingMotionContext).reducedMotion;
}

export function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(new DOMException("Aborted", "AbortError"));
      return;
    }
    const id = window.setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      window.clearTimeout(id);
      reject(new DOMException("Aborted", "AbortError"));
    };
    signal.addEventListener("abort", onAbort, { once: true });
  });
}

function waitForVisible(signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (!document.hidden) {
      resolve();
      return;
    }
    if (signal.aborted) {
      reject(new DOMException("Aborted", "AbortError"));
      return;
    }
    const onChange = () => {
      if (!document.hidden) {
        document.removeEventListener("visibilitychange", onChange);
        signal.removeEventListener("abort", onAbort);
        resolve();
      }
    };
    const onAbort = () => {
      document.removeEventListener("visibilitychange", onChange);
      reject(new DOMException("Aborted", "AbortError"));
    };
    document.addEventListener("visibilitychange", onChange);
    signal.addEventListener("abort", onAbort, { once: true });
  });
}

/**
 * Runs an animated stage choreography up to `maxLoops` times while the step is active
 * and the document is visible, then settles cleanly on its final frame.
 */
export function useStageLoop(
  active: boolean,
  run: (loopIndex: number, signal: AbortSignal) => Promise<void>,
  maxLoops = 3,
  restMs = 900
): void {
  const reducedMotion = useOnboardingReducedMotion();
  const runRef = useRef(run);
  runRef.current = run;

  useEffect(() => {
    if (!active || reducedMotion) return;
    const ctl = new AbortController();
    (async () => {
      for (let i = 0; i < maxLoops && !ctl.signal.aborted; i++) {
        if (document.hidden) {
          await waitForVisible(ctl.signal);
        }
        await runRef.current(i, ctl.signal);
        if (i < maxLoops - 1) {
          await sleep(restMs, ctl.signal);
        }
      }
    })().catch(() => {
      // Aborted on unmount or step change
    });
    return () => ctl.abort();
  }, [active, reducedMotion, maxLoops, restMs]);
}

/** Renders platform-appropriate keycaps, splitting Linux `Ctrl+K` into adjacent caps. */
export const KeycapCombo: React.FC<{
  mod: string;
  keyLabel: string;
  size?: "sm" | "lg";
  className?: string;
}> = ({ mod, keyLabel, size = "sm", className = "" }) => {
  const sizeClass = size === "lg" ? "lg" : "";
  if (mod.endsWith("+")) {
    const modText = mod.slice(0, -1);
    return (
      <span className={`wg-keycap-group ${className}`.trim()}>
        <kbd className={`wg-keycap ${sizeClass} linux-mod`.trim()}>{modText}</kbd>
        <kbd className={`wg-keycap ${sizeClass}`.trim()}>{keyLabel}</kbd>
      </span>
    );
  }
  return (
    <kbd className={`wg-keycap ${sizeClass} ${className}`.trim()}>
      {mod}
      {keyLabel}
    </kbd>
  );
};
