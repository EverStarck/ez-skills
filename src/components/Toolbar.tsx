import React from "react";
import {
  ChevronDown,
  PanelLeft,
  PanelRight,
  Plus,
  RefreshCw,
  Search,
  XCircle,
} from "lucide-react";
import type { AppState } from "../types";
import type { ActiveView } from "./Sidebar";
import { modKey } from "../utils";

interface ToolbarProps {
  state: AppState;
  platform: string;
  activeView: ActiveView;
  sidebarCollapsed: boolean;
  inspectorOpen: boolean;
  scrolled: boolean;
  searchQuery: string;
  searchInputRef: React.RefObject<HTMLInputElement | null>;
  checkingUpdates: boolean;
  onToggleSidebar: () => void;
  onToggleInspector: () => void;
  onOpenQuickSwitcher: () => void;
  onSearchChange: (q: string) => void;
  onCheckUpdates: () => void;
  onOpenInstall: () => void;
}

export const Toolbar: React.FC<ToolbarProps> = ({
  state,
  platform,
  activeView,
  sidebarCollapsed,
  inspectorOpen,
  scrolled,
  searchQuery,
  searchInputRef,
  checkingUpdates,
  onToggleSidebar,
  onToggleInspector,
  onOpenQuickSwitcher,
  onSearchChange,
  onCheckUpdates,
  onOpenInstall,
}) => {
  const mod = modKey(platform);
  const globalProfile = state.profiles.find(
    (p) => p.id === state.activeGlobalProfileId
  );

  let pillLeading = "Global";
  let pillProfileName = globalProfile?.name ?? "Default";
  let pillActive = true;

  if (activeView.type === "harness") {
    const harness = state.harnesses.find((h) => h.id === activeView.harnessId);
    const effPid =
      state.harnessProfileOverrides[activeView.harnessId] ??
      state.activeGlobalProfileId;
    const effProfile = state.profiles.find((p) => p.id === effPid);
    pillLeading = harness?.name ?? "Harness";
    pillProfileName = effProfile?.name ?? "Default";
    pillActive = harness?.enabled ?? false;
  } else if (activeView.type === "profile") {
    const p = state.profiles.find((x) => x.id === activeView.profileId);
    pillLeading = "Global";
    pillProfileName = globalProfile?.name ?? p?.name ?? "Default";
    pillActive = true;
  }

  return (
    <header
      className={`toolbar ${scrolled ? "scrolled" : ""}`}
      data-sidebar-collapsed={sidebarCollapsed ? "true" : "false"}
      data-tauri-drag-region
    >
      {sidebarCollapsed && (
        <button
          type="button"
          className="icon-btn"
          title={`Show Sidebar (⌃${mod}S)`}
          onClick={onToggleSidebar}
        >
          <PanelLeft size={16} strokeWidth={1.6} />
        </button>
      )}

      <button
        type="button"
        className="scope-pill"
        title={`Switch Profile (${mod}K)`}
        onClick={onOpenQuickSwitcher}
      >
        <span
          className={`profile-dot ${pillActive ? "active-global" : "inactive"}`}
        />
        <span className="scope-pill-text">
          {pillLeading}
          <span className="scope-pill-sep"> · </span>
          {pillProfileName}
        </span>
        <ChevronDown
          size={13}
          strokeWidth={1.8}
          style={{ color: "var(--label-tertiary)", flexShrink: 0 }}
        />
      </button>

      <div className="toolbar-spacer" data-tauri-drag-region />

      <div className="search-wrap">
        <Search size={14} strokeWidth={1.6} className="search-icon" />
        <input
          ref={searchInputRef}
          type="text"
          className="search-input"
          placeholder="Search skills"
          value={searchQuery}
          onChange={(e) => onSearchChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              if (searchQuery) {
                onSearchChange("");
              } else {
                e.currentTarget.blur();
              }
            }
          }}
        />
        {searchQuery ? (
          <button
            type="button"
            className="search-clear"
            aria-label="Clear search"
            onClick={() => onSearchChange("")}
          >
            <XCircle size={13} strokeWidth={1.8} />
          </button>
        ) : (
          <span className="search-hint">{mod}F</span>
        )}
      </div>

      <button
        type="button"
        className="icon-btn"
        title={`Check for Updates (${mod}R)`}
        disabled={checkingUpdates}
        onClick={onCheckUpdates}
      >
        <RefreshCw
          size={15}
          strokeWidth={1.6}
          className={checkingUpdates ? "spin" : ""}
        />
      </button>

      <button
        type="button"
        className={`icon-btn ${inspectorOpen ? "active" : ""}`}
        title={`Toggle Inspector (⌥${mod}I)`}
        onClick={onToggleInspector}
      >
        <PanelRight size={16} strokeWidth={1.6} />
      </button>

      <button
        type="button"
        className="btn btn-primary"
        title={`Install Skill (${mod}N)`}
        onClick={onOpenInstall}
      >
        <Plus size={14} strokeWidth={2} />
        <span>Install Skill</span>
      </button>
    </header>
  );
};
