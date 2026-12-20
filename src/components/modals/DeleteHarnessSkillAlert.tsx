import React, { useState } from "react";
import { ModalShell } from "./ModalShell";

export const DeleteHarnessSkillAlert: React.FC<{
  skillName: string;
  harnessName: string;
  profileName: string;
  onCancel: () => void;
  onRemoveFromHarness: () => Promise<void>;
  onDeleteFromProfile: () => Promise<void>;
}> = ({
  skillName,
  harnessName,
  profileName,
  onCancel,
  onRemoveFromHarness,
  onDeleteFromProfile,
}) => {
  const [choice, setChoice] = useState<"harness" | "profile">("harness");
  const [busy, setBusy] = useState(false);

  return (
    <ModalShell centered onClose={onCancel}>
      <div
        className="alert-dialog"
        style={{ width: 440 }}
        role="alertdialog"
        aria-modal="true"
      >
        <h3 style={{ font: "var(--text-title-3)", margin: 0 }}>
          Remove "{skillName}"?
        </h3>
        <p
          style={{
            font: "var(--text-body)",
            color: "var(--label-secondary)",
            margin: 0,
          }}
        >
          Choose whether to remove this skill only from {harnessName} or delete
          it from the "{profileName}" profile everywhere.
        </p>

        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <label
            style={{
              display: "flex",
              alignItems: "flex-start",
              gap: 9,
              padding: "10px 12px",
              borderRadius: "var(--radius-md)",
              background:
                choice === "harness"
                  ? "var(--accent-tint)"
                  : "var(--bg-control-sunken)",
              boxShadow:
                choice === "harness"
                  ? "inset 0 0 0 1px var(--accent)"
                  : "none",
            }}
          >
            <input
              type="radio"
              name="delete-scope"
              checked={choice === "harness"}
              onChange={() => setChoice("harness")}
              style={{ marginTop: 2 }}
            />
            <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
              <span style={{ font: "var(--text-headline)" }}>
                Remove from {harnessName} only
              </span>
              <span
                style={{
                  font: "var(--text-callout)",
                  color: "var(--label-secondary)",
                }}
              >
                Unlinks it from {harnessName} immediately. Keeps the skill in "
                {profileName}" and all other harnesses.
              </span>
            </div>
          </label>

          <label
            style={{
              display: "flex",
              alignItems: "flex-start",
              gap: 9,
              padding: "10px 12px",
              borderRadius: "var(--radius-md)",
              background:
                choice === "profile"
                  ? "var(--red-tint)"
                  : "var(--bg-control-sunken)",
              boxShadow:
                choice === "profile"
                  ? "inset 0 0 0 1px var(--red)"
                  : "none",
            }}
          >
            <input
              type="radio"
              name="delete-scope"
              checked={choice === "profile"}
              onChange={() => setChoice("profile")}
              style={{ marginTop: 2 }}
            />
            <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
              <span
                style={{
                  font: "var(--text-headline)",
                  color: choice === "profile" ? "var(--red-text)" : undefined,
                }}
              >
                Delete from "{profileName}" profile & vault
              </span>
              <span
                style={{
                  font: "var(--text-callout)",
                  color: "var(--label-secondary)",
                }}
              >
                Removes it from "{profileName}", unlinks all harnesses, and
                deletes ~/.ez-skills/vault files.
              </span>
            </div>
          </label>
        </div>

        <div
          style={{
            display: "flex",
            justifyContent: "flex-end",
            gap: 8,
            marginTop: 4,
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
            className={
              choice === "harness" ? "btn btn-primary" : "btn btn-destructive"
            }
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                if (choice === "harness") {
                  await onRemoveFromHarness();
                } else {
                  await onDeleteFromProfile();
                }
                onCancel();
              } finally {
                setBusy(false);
              }
            }}
          >
            {busy
              ? "Working…"
              : choice === "harness"
              ? `Remove from ${harnessName}`
              : "Delete from Profile & Vault"}
          </button>
        </div>
      </div>
    </ModalShell>
  );
};
