import React, { useRef, useState } from "react";
import {
  ArrowUpCircle,
  Plus,
  RefreshCw,
  ScanSearch,
  Settings,
  Pause,
  Trash2,
} from "lucide-react";
import type { AppUpdater } from "../hooks/useAppUpdater";
import type { AppState, Harness, Profile } from "../types";
import {
  getEffectiveProfileId,
  getVisibleHarnesses,
  modKey,
  scopeMatchesHarness,
} from "../utils";
import { HarnessIcon } from "./HarnessIcon";

export type ActiveView =
  | { type: "profile"; profileId: string }
  | { type: "harness"; harnessId: string }
  | { type: "updates" }
  | { type: "discovered" }
  | { type: "settings" };

interface SidebarProps {
  state: AppState;
  platform: string;
  activeView: ActiveView;
  discoveredCount: number;
  singleClickActivate: boolean;
  onSelectView: (view: ActiveView) => void;
  onActivateGlobalProfile: (profileId: string) => void;
  onCreateProfile: (name: string) => Promise<void>;
  onDeleteProfile: (profile: Profile) => void;
  onOpenAddHarness: () => void;
  appUpdater: AppUpdater;
}

export const Sidebar: React.FC<SidebarProps> = ({
  state,
  platform,
  activeView,
  discoveredCount,
  singleClickActivate,
  onSelectView,
  onActivateGlobalProfile,
  onCreateProfile,
  onDeleteProfile,
  onOpenAddHarness,
  appUpdater,
}) => {
  const [creatingProfile, setCreatingProfile] = useState(false);
  const [newProfileName, setNewProfileName] = useState("");
  const commitGuardRef = useRef(false);

  const updatesCount = state.skills.filter((s) => s.updateAvailable).length;
  const mod = modKey(platform);

  const profileDotState = (profileId: string): "active-global" | "active-override" | "inactive" => {
    if (state.activeGlobalProfileId === profileId) return "active-global";
    if (Object.values(state.harnessProfileOverrides).includes(profileId)) {
      return "active-override";
    }
    return "inactive";
  };

  const countSkillsInProfile = (profileId: string) =>
    state.skills.filter((s) => s.profileId === profileId).length;

  const countLiveSkillsInHarness = (harness: Harness) => {
    if (!harness.enabled) return 0;
    const effectivePid = getEffectiveProfileId(state, harness.id);
    return state.skills.filter(
      (s) =>
        s.enabled &&
        s.profileId === effectivePid &&
        scopeMatchesHarness(s.scope, harness.id)
    ).length;
  };

  const handleCommitNewProfile = async () => {
    if (commitGuardRef.current) return;
    commitGuardRef.current = true;
    const trimmed = newProfileName.trim();
    setCreatingProfile(false);
    setNewProfileName("");
    if (!trimmed) return;
    await onCreateProfile(trimmed);
  };

  const visibleHarnesses = getVisibleHarnesses(state.harnesses);

  return (
    <aside className="sidebar" role="navigation" aria-label="Sidebar">
      <div className="sidebar-drag-header" data-tauri-drag-region>
        {platform !== "macos" && (
          <span className="sidebar-app-title" data-tauri-drag-region>
            ez skills
          </span>
        )}
      </div>

      <div className="sidebar-scroll">
        {/* PROFILES */}
        <div className="sidebar-section">
          <div className="sidebar-section-header">
            <span>Profiles</span>
            <button
              type="button"
              className="sidebar-section-add"
              title="New Profile (⇧⌘N)"
              onClick={() => {
                commitGuardRef.current = false;
                setCreatingProfile(true);
              }}
            >
              <Plus size={13} strokeWidth={1.8} />
            </button>
          </div>

          {state.profiles.map((profile, idx) => {
            const dot = profileDotState(profile.id);
            const selected =
              activeView.type === "profile" && activeView.profileId === profile.id;
            const count = countSkillsInProfile(profile.id);
            const shortcut = idx < 9 ? `${mod}${idx + 1}` : null;

            return (
              <div
                key={profile.id}
                role="button"
                tabIndex={0}
                data-drop-profile={profile.id}
                className={`sidebar-item ${selected ? "selected" : ""}`}
                onClick={() => {
                  onSelectView({ type: "profile", profileId: profile.id });
                  if (singleClickActivate && dot !== "active-global") {
                    onActivateGlobalProfile(profile.id);
                  }
                }}
                onDoubleClick={() => onActivateGlobalProfile(profile.id)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    onSelectView({ type: "profile", profileId: profile.id });
                  }
                }}
                aria-label={`${profile.name}, ${
                  dot === "active-global"
                    ? "active globally"
                    : dot === "active-override"
                    ? "active on harness override"
                    : "inactive"
                }, ${count} skills`}
              >
                <button
                  type="button"
                  className="profile-dot-btn"
                  title={
                    dot === "active-global"
                      ? "Active globally"
                      : "Click to activate globally"
                  }
                  onClick={(e) => {
                    e.stopPropagation();
                    onActivateGlobalProfile(profile.id);
                  }}
                >
                  <span className={`profile-dot ${dot}`} />
                </button>
                <span className="sidebar-label">{profile.name}</span>
                <span className="sidebar-trailing">
                  {state.profiles.length > 1 && selected && (
                    <button
                      type="button"
                      className="icon-btn icon-btn-sm"
                      style={{ width: 18, height: 18 }}
                      title="Delete Profile…"
                      onClick={(e) => {
                        e.stopPropagation();
                        onDeleteProfile(profile);
                      }}
                    >
                      <Trash2 size={12} strokeWidth={1.6} />
                    </button>
                  )}
                  <span className={`sidebar-count ${shortcut ? "has-shortcut" : ""}`}>
                    {count}
                  </span>
                  {shortcut && (
                    <span className="sidebar-shortcut-hint">{shortcut}</span>
                  )}
                </span>
              </div>
            );
          })}

          {creatingProfile ? (
            <div style={{ padding: "2px 4px" }}>
              <input
                type="text"
                className="sidebar-inline-input"
                placeholder="Profile name…"
                autoFocus
                value={newProfileName}
                onChange={(e) => setNewProfileName(e.target.value)}
                onBlur={handleCommitNewProfile}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    void handleCommitNewProfile();
                  }
                  if (e.key === "Escape") {
                    commitGuardRef.current = true;
                    setCreatingProfile(false);
                    setNewProfileName("");
                  }
                }}
              />
            </div>
          ) : (
            <button
              type="button"
              className="sidebar-add-btn"
              onClick={() => {
                commitGuardRef.current = false;
                setCreatingProfile(true);
              }}
            >
              <span className="sidebar-glyph">
                <Plus size={14} strokeWidth={1.6} />
              </span>
              <span className="sidebar-label">New Profile</span>
            </button>
          )}
        </div>

        {/* HARNESSES */}
        <div className="sidebar-section">
          <div className="sidebar-section-header">
            <span>Harnesses</span>
            <button
              type="button"
              className="sidebar-section-add"
              title="Add Custom Harness…"
              onClick={onOpenAddHarness}
            >
              <Plus size={13} strokeWidth={1.8} />
            </button>
          </div>

          {visibleHarnesses.map((harness) => {
            const selected =
              activeView.type === "harness" && activeView.harnessId === harness.id;
            const overridePid = state.harnessProfileOverrides[harness.id];
            const overrideProfile = overridePid
              ? state.profiles.find((p) => p.id === overridePid)
              : null;
            const count = countLiveSkillsInHarness(harness);

            return (
              <button
                key={harness.id}
                type="button"
                className={`sidebar-item ${selected ? "selected" : ""} ${
                  !harness.enabled ? "muted" : ""
                }`}
                onClick={() =>
                  onSelectView({ type: "harness", harnessId: harness.id })
                }
              >
                <span className="sidebar-glyph">
                  <HarnessIcon id={harness.id} name={harness.name} size={15} />
                </span>
                <span className="sidebar-label">{harness.name}</span>
                <span className="sidebar-trailing">
                  {overrideProfile && (
                    <span
                      className="override-badge"
                      title={`Overrides Global with ${overrideProfile.name}`}
                    >
                      {overrideProfile.name}
                    </span>
                  )}
                  {!harness.enabled ? (
                    <Pause size={12} strokeWidth={1.6} style={{ color: "var(--label-tertiary)" }} />
                  ) : (
                    <span className="sidebar-count">{count}</span>
                  )}
                </span>
              </button>
            );
          })}

          <button
            type="button"
            className="sidebar-add-btn"
            onClick={onOpenAddHarness}
          >
            <span className="sidebar-glyph">
              <Plus size={14} strokeWidth={1.6} />
            </span>
            <span className="sidebar-label">Add Harness</span>
          </button>
        </div>

        {/* LIBRARY */}
        <div className="sidebar-section">
          <div className="sidebar-section-header">
            <span>Library</span>
          </div>

          <button
            type="button"
            className={`sidebar-item ${
              activeView.type === "updates" ? "selected" : ""
            }`}
            onClick={() => onSelectView({ type: "updates" })}
          >
            <span className="sidebar-glyph">
              <RefreshCw size={15} strokeWidth={1.6} />
            </span>
            <span className="sidebar-label">Updates</span>
            {updatesCount > 0 && (
              <span className="count-badge accent">{updatesCount}</span>
            )}
          </button>

          <button
            type="button"
            className={`sidebar-item ${
              activeView.type === "discovered" ? "selected" : ""
            }`}
            onClick={() => onSelectView({ type: "discovered" })}
          >
            <span className="sidebar-glyph">
              <ScanSearch size={15} strokeWidth={1.6} />
            </span>
            <span className="sidebar-label">Discovered</span>
            {discoveredCount > 0 && (
              <span className="count-badge neutral">{discoveredCount}</span>
            )}
          </button>
        </div>
      </div>

      {/* FOOTER */}
      <div className="sidebar-footer">
        <button
          type="button"
          className={`sidebar-item ${
            activeView.type === "settings" ? "selected" : ""
          }`}
          style={{ flex: 1, minWidth: 0 }}
          onClick={() => onSelectView({ type: "settings" })}
        >
          <span className="sidebar-glyph">
            <Settings size={15} strokeWidth={1.6} />
          </span>
          <span className="sidebar-label">Settings</span>
        </button>

        {appUpdater.state.availableVersion && (
          <button
            type="button"
            className="sidebar-update-btn"
            disabled={appUpdater.state.phase === "installing"}
            title={`Update ez skills to v${appUpdater.state.availableVersion}`}
            onClick={() => void appUpdater.installUpdate()}
          >
            <ArrowUpCircle
              size={13}
              strokeWidth={2}
              className={appUpdater.state.phase === "installing" ? "spin" : ""}
            />
            <span>
              {appUpdater.state.phase === "installing"
                ? appUpdater.state.progress !== null
                  ? `${appUpdater.state.progress}%`
                  : "…"
                : "Update"}
            </span>
          </button>
        )}
      </div>
    </aside>
  );
};
