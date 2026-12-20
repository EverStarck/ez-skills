import { useCallback, useEffect, useRef, useState } from "react";

export interface ToastState {
  id: number;
  kind: "success" | "warn" | "error";
  message: string;
  timing?: string;
  actionLabel?: string;
  onAction?: () => void;
}

export type ShowToastFn = (
  message: string,
  opts?: {
    kind?: "success" | "warn" | "error";
    timing?: string;
    actionLabel?: string;
    onAction?: () => void;
    durationMs?: number;
  }
) => void;

export function useToast() {
  const [toast, setToast] = useState<ToastState | null>(null);
  const timerRef = useRef<number | null>(null);

  const dismissToast = useCallback(() => {
    if (timerRef.current) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    setToast(null);
  }, []);

  const showToast: ShowToastFn = useCallback((message, opts) => {
    if (timerRef.current) window.clearTimeout(timerRef.current);
    const next: ToastState = {
      id: Date.now(),
      kind: opts?.kind ?? "success",
      message,
      timing: opts?.timing,
      actionLabel: opts?.actionLabel,
      onAction: opts?.onAction,
    };
    setToast(next);
    if (next.kind !== "error") {
      timerRef.current = window.setTimeout(() => {
        setToast((curr) => (curr?.id === next.id ? null : curr));
      }, opts?.durationMs ?? (opts?.actionLabel ? 5000 : 2800));
    }
  }, []);

  useEffect(() => {
    return () => {
      if (timerRef.current) window.clearTimeout(timerRef.current);
    };
  }, []);

  return { toast, showToast, dismissToast };
}
