import React from "react";
import { AlertTriangle, CheckCircle2, XOctagon } from "lucide-react";
import type { ToastState } from "../hooks/useToast";

interface ToastProps {
  toast: ToastState | null;
  onDismiss: () => void;
}

export const Toast: React.FC<ToastProps> = ({ toast, onDismiss }) => {
  if (!toast) return null;

  return (
    <div className="toast-container" aria-live="polite">
      <div className="toast">
        {toast.kind === "success" && (
          <CheckCircle2
            size={15}
            strokeWidth={1.9}
            style={{ color: "var(--green-text)", flexShrink: 0 }}
          />
        )}
        {toast.kind === "warn" && (
          <AlertTriangle
            size={15}
            strokeWidth={1.9}
            style={{ color: "var(--amber-text)", flexShrink: 0 }}
          />
        )}
        {toast.kind === "error" && (
          <XOctagon
            size={15}
            strokeWidth={1.9}
            style={{ color: "var(--red-text)", flexShrink: 0 }}
          />
        )}
        <span>{toast.message}</span>
        {toast.timing && (
          <span className="toast-timing">· {toast.timing}</span>
        )}
        {toast.actionLabel && toast.onAction && (
          <>
            <span className="toast-divider" />
            <button
              type="button"
              className="toast-action"
              onClick={() => {
                toast.onAction?.();
                onDismiss();
              }}
            >
              {toast.actionLabel}
            </button>
          </>
        )}
        {toast.kind === "error" && (
          <button type="button" className="toast-action" onClick={onDismiss}>
            Dismiss
          </button>
        )}
      </div>
    </div>
  );
};
