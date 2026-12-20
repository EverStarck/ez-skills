import React, { useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import {
  AlertTriangle,
  CheckCircle2,
  FolderOpen,
  HardDrive,
  Link2Off,
  RefreshCw,
  ScanSearch,
  Trash2,
} from "lucide-react";
import type {
  AppState,
  DiscoveredSkill,
  InitialBackupInfo,
  Profile,
  SetupSnapshotInfo,
  Skill,
  SkillScope,
} from "../types";
import { formatRelativeTime } from "../utils";
import { HarnessIcon } from "./HarnessIcon";
import { ScopePicker } from "./ScopePicker";

// ─── Move / Copy Sheet ───────────────────────────────────────────────────────

export const MoveCopyModal: React.FC<{
  state: AppState;
  skill: Skill;
  initialMode: "move" | "copy";
  onClose: () => void;
  onCommit: (
    mode: "move" | "copy",
    targetProfileId: string,
    targetScope: SkillScope
  ) => Promise<void>;
}> = ({ state, skill, initialMode, onClose, onCommit }) => {
  const [mode, setMode] = useState<"move" | "copy">(initialMode);
  const [targetProfileId, setTargetProfileId] = useState(
    state.profiles.find((p) => p.id !== skill.profileId)?.id ?? skill.profileId
  );
  const [scope, setScope] = useState<SkillScope>(skill.scope);
  const [busy, setBusy] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await onCommit(mode, targetProfileId, scope);
      onClose();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="backdrop">
      <form
        className="sheet sm"
        role="dialog"
        aria-modal="true"
        onSubmit={handleSubmit}
      >
        <div className="sheet-header">
          <h2 className="sheet-title">
            {mode === "move" ? "Move" : "Copy"} "{skill.name}"
          </h2>
        </div>

        <div className="sheet-body">
          <div className="segmented full" role="tablist">
            <button
              type="button"
              className={`segmented-item ${mode === "move" ? "active" : ""}`}
              onClick={() => setMode("move")}
            >
              Move
            </button>
            <button
              type="button"
              className={`segmented-item ${mode === "copy" ? "active" : ""}`}
              onClick={() => setMode("copy")}
            >
              Copy
            </button>
          </div>

          <div className="form-row">
            <label className="form-label">Profile</label>
            <select
              className="select-input"
              value={targetProfileId}
              onChange={(e) => setTargetProfileId(e.target.value)}
            >
              {state.profiles.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                  {p.id === skill.profileId ? " (current)" : ""}
                </option>
              ))}
            </select>
          </div>

          <div className="form-row" style={{ alignItems: "start" }}>
            <label className="form-label" style={{ paddingTop: 4 }}>
              Scope
            </label>
            <ScopePicker
              harnesses={state.harnesses}
              value={scope}
              onChange={setScope}
            />
          </div>
        </div>

        <div className="sheet-footer">
          <button
            type="button"
            className="btn btn-bordered"
            disabled={busy}
            onClick={onClose}
          >
            Cancel
          </button>
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {mode === "move" ? "Move" : "Copy"}
          </button>
        </div>
      </form>
    </div>
  );
};

// ─── Delete Confirmation Alert ───────────────────────────────────────────────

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
    <div className="backdrop centered" onClick={onCancel}>
      <div
        className="alert-dialog"
        style={{ width: 420, padding: 0, gap: 0, overflow: "hidden" }}
        role="alertdialog"
        aria-modal="true"
        onClick={(e) => e.stopPropagation()}
      >
        <div style={{ padding: "20px 22px 16px", display: "flex", flexDirection: "column", gap: 12 }}>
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
            <div style={{ display: "flex", flexDirection: "column", gap: 4, minWidth: 0 }}>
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
                  <div style={{ display: "flex", flexDirection: "column", gap: 1, minWidth: 0 }}>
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
    </div>
  );
};

// ─── Harness-Scoped Delete Alert (Remove from Harness vs Delete from Profile) ─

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
    <div className="backdrop centered">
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
    </div>
  );
};

// ─── Add Custom Harness Sheet ────────────────────────────────────────────────

export const AddHarnessSheet: React.FC<{
  onClose: () => void;
  onAdd: (name: string, skillsDir: string) => Promise<void>;
}> = ({ onClose, onAdd }) => {
  const [name, setName] = useState("");
  const [skillsDir, setSkillsDir] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const handleBrowse = async () => {
    try {
      const selected = await open({ directory: true, multiple: false });
      if (typeof selected === "string") setSkillsDir(selected);
    } catch {
      // cancelled
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !skillsDir.trim()) {
      setError("Name and skills directory are required");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await onAdd(name.trim(), skillsDir.trim());
      onClose();
    } catch (err) {
      setError(String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="backdrop">
      <form
        className="sheet sm"
        role="dialog"
        aria-modal="true"
        onSubmit={handleSubmit}
      >
        <div className="sheet-header">
          <h2 className="sheet-title">Add Custom Harness</h2>
        </div>

        <div className="sheet-body">
          <div className="form-row">
            <label className="form-label">Harness name</label>
            <input
              type="text"
              className="text-input"
              autoFocus
              placeholder="e.g. Amp, Copilot, My Agent"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </div>
          <div className="form-row">
            <label className="form-label">Skills folder</label>
            <div className="input-row">
              <input
                type="text"
                className="text-input mono"
                placeholder="~/.my-agent/skills"
                value={skillsDir}
                onChange={(e) => setSkillsDir(e.target.value)}
              />
              <button type="button" className="btn btn-bordered" onClick={handleBrowse}>
                <FolderOpen size={14} strokeWidth={1.6} />
              </button>
            </div>
          </div>
          {error && (
            <div style={{ color: "var(--red-text)", font: "var(--text-callout)" }}>
              {error}
            </div>
          )}
        </div>

        <div className="sheet-footer">
          <button
            type="button"
            className="btn btn-bordered"
            disabled={busy}
            onClick={onClose}
          >
            Cancel
          </button>
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {busy ? "Adding…" : "Add Harness"}
          </button>
        </div>
      </form>
    </div>
  );
};

// ─── Updates View ────────────────────────────────────────────────────────────

export const UpdatesView: React.FC<{
  state: AppState;
  checking: boolean;
  onCheckAll: () => void;
  onSelectSkillForUpdate: (skillId: string) => void;
}> = ({ state, checking, onCheckAll, onSelectSkillForUpdate }) => {
  const skillsWithUpdates = state.skills.filter((s) => s.updateAvailable);

  return (
    <div>
      <div className="list-header">
        <div className="list-header-left">
          <h2 className="list-title">Updates</h2>
          <div className="list-subtitle">
            Skills with upstream changes from their saved origin
          </div>
        </div>
        <div className="list-header-right">
          <button
            type="button"
            className="btn btn-bordered btn-sm"
            disabled={checking}
            onClick={onCheckAll}
          >
            <RefreshCw size={12} strokeWidth={1.7} className={checking ? "spin" : ""} />
            {checking ? "Checking…" : "Check All"}
          </button>
        </div>
      </div>

      {skillsWithUpdates.length === 0 ? (
        <div className="empty-state">
          <CheckCircle2 size={32} strokeWidth={1.25} className="empty-state-icon" />
          <h3 className="empty-state-title">Everything is up to date</h3>
          <p className="empty-state-body">
            Check your installed skills against their Git, URL, or local origins.
          </p>
          <button
            type="button"
            className="btn btn-bordered"
            disabled={checking}
            onClick={onCheckAll}
          >
            Check Again
          </button>
        </div>
      ) : (
        <div className="skill-list">
          {skillsWithUpdates.map((skill) => {
            const profile = state.profiles.find((p) => p.id === skill.profileId);
            return (
              <div
                key={skill.id}
                className="skill-row"
                onClick={() => onSelectSkillForUpdate(skill.id)}
              >
                <div className="skill-row-body">
                  <div className="skill-row-line1">
                    <span className="skill-row-name">{skill.name}</span>
                    {skill.locallyModified && (
                      <span className="modified-dot" title="Modified locally" />
                    )}
                    <span className="origin-badge">{profile?.name ?? skill.profileId}</span>
                  </div>
                  <div className="skill-row-desc">
                    {skill.latestRef
                      ? `Latest ref: ${skill.latestRef}`
                      : skill.description}
                  </div>
                </div>
                <button
                  type="button"
                  className="status-pill update"
                  onClick={(e) => {
                    e.stopPropagation();
                    onSelectSkillForUpdate(skill.id);
                  }}
                >
                  Review Diff
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

// ─── Discovered Unmanaged Skills View ────────────────────────────────────────

export const DiscoveredView: React.FC<{
  profiles: Profile[];
  discovered: DiscoveredSkill[];
  onRefresh: () => void;
  onImport: (item: DiscoveredSkill, profileId: string) => Promise<void>;
}> = ({ profiles, discovered, onRefresh, onImport }) => {
  const [targetProfileId, setTargetProfileId] = useState(
    profiles[0]?.id ?? "default"
  );
  const [importingKey, setImportingKey] = useState<string | null>(null);

  return (
    <div>
      <div className="list-header">
        <div className="list-header-left">
          <h2 className="list-title">Discovered</h2>
          <div className="list-subtitle">
            Unmanaged skills found in your AI harness directories
          </div>
        </div>
        <div className="list-header-right">
          <select
            className="select-input"
            style={{ width: 150, height: 24, font: "var(--text-callout)" }}
            value={targetProfileId}
            onChange={(e) => setTargetProfileId(e.target.value)}
          >
            {profiles.map((p) => (
              <option key={p.id} value={p.id}>
                Import to: {p.name}
              </option>
            ))}
          </select>
          <button type="button" className="btn btn-bordered btn-sm" onClick={onRefresh}>
            <RefreshCw size={12} strokeWidth={1.7} />
            Rescan
          </button>
        </div>
      </div>

      {discovered.length === 0 ? (
        <div className="empty-state">
          <ScanSearch size={32} strokeWidth={1.25} className="empty-state-icon" />
          <h3 className="empty-state-title">No unmanaged skills</h3>
          <p className="empty-state-body">
            Skills installed outside ez skills in Claude Code, Codex, Cursor, or OpenCode will appear here for one-click import.
          </p>
        </div>
      ) : (
        <div className="skill-list">
          {discovered.map((item) => {
            const key = `${item.harnessId}:${item.path}`;
            const busy = importingKey === key;
            return (
              <div key={key} className="skill-row">
                <div className="skill-row-body">
                  <div className="skill-row-line1">
                    <span className="skill-row-name">{item.name}</span>
                    <span className="origin-badge">{item.harnessName}</span>
                  </div>
                  <div className="skill-row-desc" style={{ font: "var(--text-mono-small)" }}>
                    {item.path}
                  </div>
                </div>
                <button
                  type="button"
                  className="btn btn-bordered btn-sm"
                  disabled={busy}
                  onClick={async () => {
                    setImportingKey(key);
                    try {
                      await onImport(item, targetProfileId);
                    } finally {
                      setImportingKey(null);
                    }
                  }}
                >
                  {busy ? "Importing…" : "Import"}
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

// ─── Settings View ───────────────────────────────────────────────────────────

export const SettingsView: React.FC<{
  state: AppState;
  vaultDir: string;
  initialBackup: InitialBackupInfo | null;
  savedSnapshots: SetupSnapshotInfo[];
  discoveredCount: number;
  theme: "system" | "light" | "dark";
  singleClickActivate: boolean;
  onChangeTheme: (t: "system" | "light" | "dark") => void;
  onChangeSingleClick: (v: boolean) => void;
  onToggleHarness: (harnessId: string, enabled: boolean) => void;
  onRemoveCustomHarness: (harnessId: string) => void;
  onSyncNow: () => void;
  onSaveSnapshot: (name: string) => Promise<void>;
  onRequestRestoreSnapshot: (snap: SetupSnapshotInfo) => void;
  onDeleteSnapshot: (snap: SetupSnapshotInfo) => Promise<void>;
  onRequestStartFromScratch: () => void;
  onRequestRestoreInitial: () => void;
}> = ({
  state,
  vaultDir,
  initialBackup,
  savedSnapshots,
  discoveredCount,
  theme,
  singleClickActivate,
  onChangeTheme,
  onChangeSingleClick,
  onToggleHarness,
  onRemoveCustomHarness,
  onSyncNow,
  onSaveSnapshot,
  onRequestRestoreSnapshot,
  onDeleteSnapshot,
  onRequestStartFromScratch,
  onRequestRestoreInitial,
}) => {
  const [snapshotName, setSnapshotName] = useState("");
  const [savingSnap, setSavingSnap] = useState(false);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const label =
      snapshotName.trim() ||
      `Setup ${new Date().toLocaleDateString(undefined, {
        month: "short",
        day: "numeric",
      })}`;
    setSavingSnap(true);
    try {
      await onSaveSnapshot(label);
      setSnapshotName("");
    } finally {
      setSavingSnap(false);
    }
  };
  return (
    <div className="settings-page">
      <div>
        <h2 className="list-title" style={{ marginBottom: 4 }}>
          Settings
        </h2>
        <div className="list-subtitle">
          Preferences, harness paths, and local vault configuration
        </div>
      </div>

      <div className="settings-card">
        <div className="settings-row">
          <div className="settings-row-info">
            <span className="settings-row-title">Appearance</span>
            <span className="settings-row-desc">
              Match macOS / Linux system appearance or pick a fixed theme
            </span>
          </div>
          <div className="segmented sm" style={{ width: 200 }}>
            {(["system", "light", "dark"] as const).map((t) => (
              <button
                key={t}
                type="button"
                className={`segmented-item ${theme === t ? "active" : ""}`}
                onClick={() => onChangeTheme(t)}
              >
                {t[0].toUpperCase() + t.slice(1)}
              </button>
            ))}
          </div>
        </div>

        <div className="settings-row">
          <div className="settings-row-info">
            <span className="settings-row-title">Single-click activates profile</span>
            <span className="settings-row-desc">
              Activate a profile immediately when clicking it in the sidebar (off: click to browse, double-click or dot to activate)
            </span>
          </div>
          <input
            type="checkbox"
            checked={singleClickActivate}
            onChange={(e) => onChangeSingleClick(e.target.checked)}
          />
        </div>
      </div>

      <div>
        <div className="meta-group-title" style={{ marginBottom: 8 }}>
          AI Harnesses
        </div>
        <div className="settings-card">
          {state.harnesses.map((h) => (
            <div key={h.id} className="settings-row">
              <div style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0 }}>
                <span style={{ color: "var(--label-secondary)", display: "inline-flex" }}>
                  <HarnessIcon id={h.id} name={h.name} size={16} />
                </span>
                <div className="settings-row-info">
                  <span className="settings-row-title">
                    {h.name}{" "}
                    {!h.installed && (
                      <span style={{ color: "var(--label-tertiary)", fontWeight: 400 }}>
                        (not detected)
                      </span>
                    )}
                  </span>
                  <span className="settings-row-desc" style={{ font: "var(--text-mono-small)" }}>
                    {h.skillsDir}
                  </span>
                </div>
              </div>
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                {h.custom && (
                  <button
                    type="button"
                    className="icon-btn icon-btn-sm"
                    title="Remove custom harness"
                    onClick={() => onRemoveCustomHarness(h.id)}
                  >
                    <Trash2 size={13} strokeWidth={1.6} />
                  </button>
                )}
                <input
                  type="checkbox"
                  checked={h.enabled}
                  onChange={(e) => onToggleHarness(h.id, e.target.checked)}
                />
              </div>
            </div>
          ))}
        </div>
      </div>

      <div>
        <div className="meta-group-title" style={{ marginBottom: 8 }}>
          Storage & Sync
        </div>
        <div className="settings-card">
          <div className="settings-row">
            <div className="settings-row-info">
              <span className="settings-row-title">Skill Vault</span>
              <span
                className="settings-row-desc selectable"
                style={{ font: "var(--text-mono-small)" }}
              >
                {vaultDir}
              </span>
            </div>
            <button type="button" className="btn btn-bordered btn-sm" onClick={onSyncNow}>
              Re-sync Links
            </button>
          </div>
        </div>
      </div>

      <div>
        <div className="meta-group-title" style={{ marginBottom: 8 }}>
          Saved Setups
        </div>
        <div className="settings-card">
          <form className="settings-row" onSubmit={handleSave}>
            <div className="settings-row-info" style={{ flex: 1, minWidth: 0 }}>
              <span className="settings-row-title">Save Current Setup</span>
              <span className="settings-row-desc">
                Captures all profiles, skills, customizations, history, and harness overrides so you can return to this exact state anytime.
              </span>
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 6, flexShrink: 0 }}>
              <input
                type="text"
                className="text-input"
                style={{ width: 170, height: 24, font: "var(--text-callout)" }}
                placeholder="Snapshot name…"
                value={snapshotName}
                onChange={(e) => setSnapshotName(e.target.value)}
              />
              <button
                type="submit"
                className="btn btn-bordered btn-sm"
                disabled={savingSnap}
              >
                {savingSnap ? "Saving…" : "Save Setup"}
              </button>
            </div>
          </form>

          {savedSnapshots.map((snap) => (
            <div key={snap.id} className="settings-row">
              <div className="settings-row-info">
                <span className="settings-row-title">{snap.name}</span>
                <span className="settings-row-desc">
                  Saved {formatRelativeTime(snap.createdAt)} · {snap.profilesCount}{" "}
                  {snap.profilesCount === 1 ? "profile" : "profiles"} ·{" "}
                  {snap.managedSkillsCount} managed
                  {snap.discoveredSkillsCount > 0
                    ? ` · ${snap.discoveredSkillsCount} discovered`
                    : ""}
                </span>
              </div>
              <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                <button
                  type="button"
                  className="btn btn-bordered btn-sm"
                  onClick={() => onRequestRestoreSnapshot(snap)}
                >
                  Restore…
                </button>
                <button
                  type="button"
                  className="icon-btn icon-btn-sm"
                  title="Delete saved setup"
                  onClick={() => onDeleteSnapshot(snap)}
                >
                  <Trash2 size={13} strokeWidth={1.6} />
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>

      <div>
        <div className="meta-group-title" style={{ marginBottom: 8 }}>
          Clean Slate & Recovery
        </div>
        <div className="settings-card">
          <div className="settings-row">
            <div className="settings-row-info">
              <span className="settings-row-title">Start from Scratch</span>
              <span className="settings-row-desc">
                {initialBackup
                  ? "Clear all current skills and discovered harness skills back to 0. Your original initial snapshot stays safe."
                  : `Back up your ${state.skills.length} managed and ${discoveredCount} discovered skills to an initial snapshot, then clear all harnesses to 0 skills.`}
              </span>
            </div>
            <button
              type="button"
              className="btn btn-destructive btn-sm"
              onClick={onRequestStartFromScratch}
            >
              Start from Scratch…
            </button>
          </div>

          <div className="settings-row">
            <div className="settings-row-info">
              <span className="settings-row-title">Restore Initial State</span>
              <span className="settings-row-desc">
                {initialBackup
                  ? `Snapshot saved ${formatRelativeTime(initialBackup.createdAt)} · ${initialBackup.profilesCount} profiles, ${initialBackup.managedSkillsCount} managed, ${initialBackup.discoveredSkillsCount} discovered skills.`
                  : "No initial snapshot yet. One is created automatically when you Start from Scratch."}
              </span>
            </div>
            <button
              type="button"
              className="btn btn-bordered btn-sm"
              disabled={!initialBackup}
              onClick={onRequestRestoreInitial}
            >
              Restore Initial…
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
