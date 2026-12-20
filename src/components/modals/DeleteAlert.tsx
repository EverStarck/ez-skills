import React, { useState } from "react";
import { AlertTriangle, CheckCircle2, HardDrive, Link2Off } from "lucide-react";
import { ModalShell } from "./ModalShell";

export interface AlertDetailItem {
  icon: "unlink" | "vault" | "safe";
  label: string;
  text: string;
}

export const DeleteAlert: React.FC<{
  title: string;
  body: string;
  details?: AlertDetailItem[];
  confirmLabel?: string;
  onCancel: () => void;
  onConfirm: () => Promise<void>;
}> = ({ title, body, details, confirmLabel = "Delete", onCancel, onConfirm }) => {
  const [busy, setBusy] = useState(false);

  const renderIcon = (kind: AlertDetailItem["icon"]) => {
    switch (kind) {
      case "unlink":
        return (
          <Link2Off
            size={14}
            strokeWidth={1.7}
            style={{ color: "var(--label-secondary)", flexShrink: 0, marginTop: 1 }}
          />
        );
      case "vault":
        return (
          <HardDrive
            size={14}
            strokeWidth={1.7}
            style={{ color: "var(--red-text)", flexShrink: 0, marginTop: 1 }}
          />
        );
      case "safe":
        return (
          <CheckCircle2
            size={14}
            strokeWidth={1.7}
            style={{ color: "var(--green-text)", flexShrink: 0, marginTop: 1 }}
          />
        );
    }
  };

  return (
    <ModalShell centered onClose={onCancel}>
      <div
        className="alert-dialog"
        style={{ width: 420, padding: 0, gap: 0, overflow: "hidden" }}
        role="alertdialog"
        aria-modal="true"
      >
        <div
          style={{
            padding: "20px 22px 16px",
            display: "flex",
            flexDirection: "column",
            gap: 12,
          }}
        >
          <div style={{ display: "flex", alignItems: "flex-start", gap: 12 }}>
            <div
              style={{
                width: 32,
                height: 32,
                borderRadius: "var(--radius-md)",
                background: "var(--red-tint)",
                color: "var(--red-text)",
                display: "inline-flex",
                alignItems: "center",
                justifyContent: "center",
                flexShrink: 0,
              }}
            >
              <AlertTriangle size={16} strokeWidth={1.8} />
            </div>
            <div
              style={{ display: "flex", flexDirection: "column", gap: 4, minWidth: 0 }}
            >
              <h3 style={{ font: "var(--text-title-3)", margin: 0 }}>{title}</h3>
              <p
                style={{
                  font: "var(--text-callout)",
                  color: "var(--label-secondary)",
                  margin: 0,
                  lineHeight: "17px",
                }}
              >
                {body}
              </p>
            </div>
          </div>

          {details && details.length > 0 && (
            <div
              style={{
                borderRadius: "var(--radius-md)",
                background: "var(--bg-control-sunken)",
                boxShadow: "inset 0 0 0 var(--hairline-w) var(--separator)",
                overflow: "hidden",
              }}
            >
              {details.map((item, idx) => (
                <div
                  key={idx}
                  style={{
                    display: "flex",
                    alignItems: "flex-start",
                    gap: 10,
                    padding: "9px 12px",
                    boxShadow:
                      idx < details.length - 1
                        ? "inset 0 calc(-1 * var(--hairline-w)) 0 var(--separator)"
                        : "none",
                  }}
                >
                  {renderIcon(item.icon)}
                  <div
                    style={{
                      display: "flex",
                      flexDirection: "column",
                      gap: 1,
                      minWidth: 0,
                    }}
                  >
                    <span
                      style={{
                        font: "var(--text-callout)",
                        fontWeight: 600,
                        color: "var(--label-primary)",
                      }}
                    >
                      {item.label}
                    </span>
                    <span
                      style={{
                        font: "var(--text-subheadline)",
                        color: "var(--label-secondary)",
                        lineHeight: "15px",
                      }}
                    >
                      {item.text}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div
          style={{
            padding: "12px 22px",
            boxShadow: "inset 0 var(--hairline-w) 0 var(--separator)",
            display: "flex",
            justifyContent: "flex-end",
            gap: 8,
          }}
        >
          <button
            type="button"
            className="btn btn-bordered"
            disabled={busy}
            onClick={onCancel}
          >
            Cancel
          </button>
          <button
            type="button"
            className="btn btn-destructive"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                await onConfirm();
                onCancel();
              } finally {
                setBusy(false);
              }
            }}
          >
            {busy ? "Deleting…" : confirmLabel}
          </button>
        </div>
      </div>
    </ModalShell>
  );
};
