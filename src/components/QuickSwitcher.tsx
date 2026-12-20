import React, { useEffect, useRef, useState } from "react";
import { Check, Search } from "lucide-react";
import type { AppState } from "../types";
import { modKey } from "../utils";

interface QuickSwitcherProps {
  state: AppState;
  platform: string;
  defaultScope: string; // "global" or harnessId
  onClose: () => void;
  onSwitchGlobal: (profileId: string) => void;
  onSwitchHarness: (harnessId: string, profileId: string | null) => void;
}

export const QuickSwitcher: React.FC<QuickSwitcherProps> = ({
  state,
  platform,
  defaultScope,
  onClose,
  onSwitchGlobal,
  onSwitchHarness,
}) => {
  const [scope, setScope] = useState<string>(defaultScope);
  const [query, setQuery] = useState("");
  const [highlightIdx, setHighlightIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const mod = modKey(platform);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  const filtered = state.profiles.filter((p) =>
    p.name.toLowerCase().includes(query.trim().toLowerCase())
  );

  useEffect(() => {
    setHighlightIdx(0);
  }, [query, scope]);

  const currentActiveProfileId =
    scope === "global"
      ? state.activeGlobalProfileId
      : state.harnessProfileOverrides[scope] ?? state.activeGlobalProfileId;

  const commit = (profileId: string) => {
    if (scope === "global") {
      onSwitchGlobal(profileId);
    } else {
      onSwitchHarness(scope, profileId);
    }
    onClose();
  };

  const overriddenHarnesses = state.harnesses.filter(
    (h) => state.harnessProfileOverrides[h.id]
  );

  return (
    <div className="quick-switcher-backdrop" onClick={onClose}>
      <div
        className="quick-switcher"
        role="dialog"
        aria-label="Quick Profile Switcher"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="quick-switcher-top">
          <select
            className="select-input"
            style={{ width: 126, flexShrink: 0 }}
            value={scope}
            onChange={(e) => setScope(e.target.value)}
          >
            <option value="global">Global</option>
            {state.harnesses
              .filter((h) => h.installed || h.enabled || h.custom)
              .map((h) => (
                <option key={h.id} value={h.id}>
                  {h.name}
                </option>
              ))}
          </select>

          <div style={{ position: "relative", flex: 1 }}>
            <Search size={13} strokeWidth={1.7} className="search-icon" />
            <input
              ref={inputRef}
              type="text"
              className="search-input"
              placeholder="Switch to profile…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Escape") {
                  e.preventDefault();
                  onClose();
                } else if (e.key === "ArrowDown") {
                  e.preventDefault();
                  setHighlightIdx((i) => Math.min(filtered.length - 1, i + 1));
                } else if (e.key === "ArrowUp") {
                  e.preventDefault();
                  setHighlightIdx((i) => Math.max(0, i - 1));
                } else if (e.key === "Enter" && filtered[highlightIdx]) {
                  e.preventDefault();
                  commit(filtered[highlightIdx].id);
                }
              }}
            />
          </div>
        </div>

        <div className="quick-switcher-list">
          {filtered.length === 0 ? (
            <div
              style={{
                padding: "16px 12px",
                textAlign: "center",
                font: "var(--text-callout)",
                color: "var(--label-tertiary)",
              }}
            >
              No matching profiles
            </div>
          ) : (
            filtered.map((profile, idx) => {
              const isActive = profile.id === currentActiveProfileId;
              const skillCount = state.skills.filter(
                (s) => s.profileId === profile.id
              ).length;
              const globalIdx = state.profiles.findIndex((p) => p.id === profile.id);
              const shortcut = globalIdx >= 0 && globalIdx < 9 ? `${mod}${globalIdx + 1}` : null;

              return (
                <button
                  key={profile.id}
                  type="button"
                  className={`quick-switcher-row ${
                    idx === highlightIdx ? "highlighted" : ""
                  }`}
                  onMouseEnter={() => setHighlightIdx(idx)}
                  onClick={() => commit(profile.id)}
                >
                  <span
                    className={`profile-dot ${
                      isActive ? "active-global" : "inactive"
                    }`}
                  />
                  <span style={{ flex: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                    {profile.name}
                  </span>
                  {isActive && <Check size={14} strokeWidth={2.2} />}
                  <span className="quick-switcher-meta">
                    {skillCount} {skillCount === 1 ? "skill" : "skills"}
                  </span>
                  {shortcut && (
                    <span className="quick-switcher-meta">{shortcut}</span>
                  )}
                </button>
              );
            })
          )}
        </div>

        <div className="quick-switcher-footer">
          <span>
            {scope === "global" && overriddenHarnesses.length > 0
              ? `${overriddenHarnesses.length} harness override active`
              : "↵ Switch instantly"}
          </span>
          {scope !== "global" && state.harnessProfileOverrides[scope] && (
            <button
              type="button"
              className="btn btn-plain btn-sm"
              style={{ height: 18, padding: "0 4px" }}
              onClick={() => {
                onSwitchHarness(scope, null);
                onClose();
              }}
            >
              Follow Global
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
