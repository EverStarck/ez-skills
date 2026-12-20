import React, { useEffect, useRef, useState } from "react";
import { Check, Copy, Download, RefreshCw, Sparkles, Trash2 } from "lucide-react";
import type { AppUpdater } from "../hooks/useAppUpdater";
import type {
  AppState,
  InitialBackupInfo,
  SetupSnapshotInfo,
} from "../types";
import { formatRelativeTime } from "../utils";
import { HarnessIcon } from "../components/HarnessIcon";

export const SettingsView: React.FC<{
  state: AppState;
  vaultDir: string;
  mcpBinaryPath: string;
  initialBackup: InitialBackupInfo | null;
  savedSnapshots: SetupSnapshotInfo[];
  discoveredCount: number;
  theme: "system" | "light" | "dark";
  singleClickActivate: boolean;
  appUpdater: AppUpdater;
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
  onShowWelcome: () => void;
}> = ({
  state,
  vaultDir,
  mcpBinaryPath,
  initialBackup,
  savedSnapshots,
  discoveredCount,
  theme,
  singleClickActivate,
  appUpdater,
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
  onShowWelcome,
}) => {
  const [snapshotName, setSnapshotName] = useState("");
  const [savingSnap, setSavingSnap] = useState(false);
  const [copiedMcp, setCopiedMcp] = useState(false);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current);
    };
  }, []);

  const handleCopyMcpConfig = async () => {
    const snippet = JSON.stringify(
      { "ez-skills": { command: mcpBinaryPath, args: [] } },
      null,
      2
    );
    try {
      await navigator.clipboard?.writeText(snippet);
      setCopiedMcp(true);
      if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = window.setTimeout(() => setCopiedMcp(false), 1600);
    } catch {
      // clipboard unavailable
    }
  };

  const updater = appUpdater.state;
  const checkingApp = updater.phase === "checking";
  const installingApp = updater.phase === "installing";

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
            <span className="settings-row-title">
              Single-click activates profile
            </span>
            <span className="settings-row-desc">
              Activate a profile immediately when clicking it in the sidebar
              (off: click to browse, double-click or dot to activate)
            </span>
          </div>
          <input
            type="checkbox"
            checked={singleClickActivate}
            onChange={(e) => onChangeSingleClick(e.target.checked)}
          />
        </div>

        <div className="settings-row">
          <div className="settings-row-info">
            <span className="settings-row-title">Welcome Guide</span>
            <span className="settings-row-desc">
              Replay the quick tour of vaults, profiles, installing, saved
              setups, and the MCP server
            </span>
          </div>
          <button
            type="button"
            className="btn btn-bordered btn-sm"
            onClick={onShowWelcome}
          >
            <Sparkles size={12} strokeWidth={1.75} />
            Show Welcome Guide
          </button>
        </div>
      </div>

      <div>
        <div className="meta-group-title" style={{ marginBottom: 8 }}>
          AI Harnesses
        </div>
        <div className="settings-card">
          {state.harnesses.map((h) => (
            <div key={h.id} className="settings-row">
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 10,
                  minWidth: 0,
                }}
              >
                <span
                  style={{
                    color: "var(--label-secondary)",
                    display: "inline-flex",
                  }}
                >
                  <HarnessIcon id={h.id} name={h.name} size={16} />
                </span>
                <div className="settings-row-info">
                  <span className="settings-row-title">
                    {h.name}{" "}
                    {!h.installed && (
                      <span
                        style={{
                          color: "var(--label-tertiary)",
                          fontWeight: 400,
                        }}
                      >
                        (not detected)
                      </span>
                    )}
                  </span>
                  <span
                    className="settings-row-desc"
                    style={{ font: "var(--text-mono-small)" }}
                  >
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
            <button
              type="button"
              className="btn btn-bordered btn-sm"
              onClick={onSyncNow}
            >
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
                Captures all profiles, skills, customizations, history, and
                harness overrides so you can return to this exact state anytime.
              </span>
            </div>
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: 6,
                flexShrink: 0,
              }}
            >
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
                  Saved {formatRelativeTime(snap.createdAt)} ·{" "}
                  {snap.profilesCount}{" "}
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
          App Updates & MCP Server
        </div>
        <div id="settings-mcp" className="settings-card">
          <div className="settings-row">
            <div className="settings-row-info">
              <span className="settings-row-title">
                ez skills{updater.currentVersion ? ` v${updater.currentVersion}` : ""}
              </span>
              <span className="settings-row-desc">
                {installingApp
                  ? `Downloading & installing update${
                      updater.progress !== null ? ` (${updater.progress}%)` : "…"
                    }`
                  : updater.error
                  ? updater.error
                  : updater.phase === "available" && updater.availableVersion
                  ? `Version ${updater.availableVersion} is available`
                  : updater.phase === "upToDate"
                  ? "ez skills is up to date"
                  : "Checks GitHub Releases for signed desktop & MCP updates."}
              </span>
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
              {updater.availableVersion && (
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  disabled={installingApp}
                  onClick={() => void appUpdater.installUpdate()}
                >
                  <Download size={12} strokeWidth={1.8} />
                  {installingApp
                    ? "Installing…"
                    : `Install v${updater.availableVersion}`}
                </button>
              )}
              <button
                type="button"
                className="btn btn-bordered btn-sm"
                disabled={checkingApp || installingApp}
                onClick={() => void appUpdater.checkForUpdate(false)}
              >
                <RefreshCw
                  size={12}
                  strokeWidth={1.7}
                  className={checkingApp ? "spin" : ""}
                />
                {checkingApp ? "Checking…" : "Check for Updates"}
              </button>
            </div>
          </div>

          <div className="settings-row">
            <div className="settings-row-info">
              <span className="settings-row-title">MCP Server Binary</span>
              <span
                className="settings-row-desc selectable"
                style={{ font: "var(--text-mono-small)" }}
              >
                {mcpBinaryPath}
              </span>
            </div>
            <button
              type="button"
              className="btn btn-bordered btn-sm"
              onClick={() => void handleCopyMcpConfig()}
            >
              {copiedMcp ? (
                <>
                  <Check size={12} strokeWidth={2} />
                  Copied Config
                </>
              ) : (
                <>
                  <Copy size={12} strokeWidth={1.7} />
                  Copy MCP JSON
                </>
              )}
            </button>
          </div>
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
                  ? "Clear all current skills and discovered harness skills back to 0. A safety snapshot of your current work is saved automatically."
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
