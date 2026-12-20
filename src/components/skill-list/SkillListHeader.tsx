import React, { useCallback, useRef, useState } from "react";
import { Check, ChevronDown } from "lucide-react";
import { useDismissablePopover } from "../../hooks/useDismissablePopover";
import type { AppState, Harness, Profile } from "../../types";

interface SkillListHeaderProps {
  state: AppState;
  title: string;
  profile?: Profile | null;
  harness?: Harness | null;
  skillsCount: number;
  modifiedCount: number;
  updatesCount: number;
  onActivateProfile?: (profileId: string) => void;
  onSwitchHarnessProfile?: (harnessId: string, profileId: string | null) => void;
  onToggleHarness?: (harnessId: string, enabled: boolean) => void;
}

export const SkillListHeader: React.FC<SkillListHeaderProps> = ({
  state,
  title,
  profile,
  harness,
  skillsCount,
  modifiedCount,
  updatesCount,
  onActivateProfile,
  onSwitchHarnessProfile,
  onToggleHarness,
}) => {
  const [overrideMenuOpen, setOverrideMenuOpen] = useState(false);
  const overrideMenuRef = useRef<HTMLDivElement>(null);
  const closeMenu = useCallback(() => setOverrideMenuOpen(false), []);
  useDismissablePopover(overrideMenuRef, overrideMenuOpen, closeMenu);

  const isProfileActiveGlobally =
    profile && state.activeGlobalProfileId === profile.id;
  const globalProfile = state.profiles.find(
    (p) => p.id === state.activeGlobalProfileId
  );
  const harnessOverridePid = harness
    ? state.harnessProfileOverrides[harness.id] ?? null
    : null;

  return (
    <div className="list-header">
      <div className="list-header-left">
        <h2 className="list-title">{title}</h2>
        {harness && (
          <div className="list-subtitle">
            <span style={{ font: "var(--text-mono-small)" }}>
              {harness.skillsDir}
            </span>
            <span>·</span>
            <span>
              {!harness.enabled
                ? "Paused (excluded from syncing)"
                : harnessOverridePid
                ? `Override → ${
                    state.profiles.find((p) => p.id === harnessOverridePid)
                      ?.name ?? harnessOverridePid
                  }`
                : `Following Global → ${globalProfile?.name ?? "Default"}`}
            </span>
          </div>
        )}
        {profile && profile.description && (
          <div className="list-subtitle">{profile.description}</div>
        )}
      </div>

      <div className="list-header-right">
        {profile && !isProfileActiveGlobally && onActivateProfile && (
          <button
            type="button"
            className="btn btn-bordered btn-sm"
            onClick={() => onActivateProfile(profile.id)}
          >
            Activate Globally
          </button>
        )}
        {profile && isProfileActiveGlobally && (
          <span className="status-pill live">
            <Check size={11} strokeWidth={2.2} />
            Active Globally
          </span>
        )}

        {harness && onSwitchHarnessProfile && onToggleHarness && (
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <div ref={overrideMenuRef} style={{ position: "relative" }}>
              <div className="segmented sm" role="tablist">
                <button
                  type="button"
                  role="tab"
                  aria-selected={!harnessOverridePid}
                  className={`segmented-item ${!harnessOverridePid ? "active" : ""}`}
                  onClick={() => {
                    setOverrideMenuOpen(false);
                    onSwitchHarnessProfile(harness.id, null);
                  }}
                >
                  Use Global
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={Boolean(harnessOverridePid)}
                  aria-expanded={overrideMenuOpen}
                  className={`segmented-item ${harnessOverridePid ? "active" : ""}`}
                  onClick={() => setOverrideMenuOpen((v) => !v)}
                >
                  <span>
                    {harnessOverridePid
                      ? state.profiles.find((p) => p.id === harnessOverridePid)
                          ?.name ?? "Override"
                      : "Override"}
                  </span>
                  <ChevronDown size={11} strokeWidth={2} />
                </button>
              </div>

              {overrideMenuOpen && (
                <div className="menu-popover" role="menu">
                  {state.profiles.map((p) => {
                    const active = harnessOverridePid === p.id;
                    return (
                      <button
                        key={p.id}
                        type="button"
                        role="menuitemradio"
                        aria-checked={active}
                        className="menu-popover-item"
                        onClick={() => {
                          setOverrideMenuOpen(false);
                          onSwitchHarnessProfile(harness.id, p.id);
                        }}
                      >
                        <span>{p.name}</span>
                        {active && <Check size={13} strokeWidth={2.2} />}
                      </button>
                    );
                  })}
                  {harnessOverridePid && (
                    <>
                      <div className="menu-popover-sep" />
                      <button
                        type="button"
                        role="menuitem"
                        className="menu-popover-item"
                        onClick={() => {
                          setOverrideMenuOpen(false);
                          onSwitchHarnessProfile(harness.id, null);
                        }}
                      >
                        <span>Follow Global</span>
                      </button>
                    </>
                  )}
                </div>
              )}
            </div>

            <button
              type="button"
              className="btn btn-bordered btn-sm"
              onClick={() => onToggleHarness(harness.id, !harness.enabled)}
            >
              {harness.enabled ? "Pause" : "Enable"}
            </button>
          </div>
        )}

        {!harness && (
          <span className="list-stats">
            {skillsCount} {skillsCount === 1 ? "skill" : "skills"}
            {modifiedCount > 0 ? ` · ${modifiedCount} modified` : ""}
            {updatesCount > 0 ? ` · ${updatesCount} updates` : ""}
          </span>
        )}
      </div>
    </div>
  );
};
