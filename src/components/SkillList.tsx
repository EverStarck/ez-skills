import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowRightLeft,
  Check,
  ChevronDown,
  ChevronRight,
  FileText,
  Folder,
  FolderMinus,
  FolderPlus,
  GitBranch,
  Link2,
  Package,
  Pause,
  Pencil,
  Play,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import type { AppState, Harness, Profile, Skill } from "../types";
import { formatRelativeTime, formatScopeLabel, originBadgeInfo } from "../utils";

interface SkillListProps {
  state: AppState;
  title: string;
  profile?: Profile | null;
  harness?: Harness | null;
  skills: Skill[];
  selectedSkillId: string | null;
  checkingIds: Set<string>;
  searchQuery: string;
  onSelectSkill: (skillId: string) => void;
  onCustomizeSkill: (skillId: string) => void;
  onOpenUpdatesTab: (skillId: string) => void;
  onCheckUpdate: (skillId: string) => void;
  onMoveCopySkill: (skill: Skill) => void;
  onDeleteSkill: (skill: Skill) => void;
  onSetSkillGroup: (skillId: string, group: string | null) => Promise<void>;
  onSetSkillGroupBulk: (skillIds: string[], group: string | null) => Promise<void>;
  onDropSkillOnProfile: (
    skillIds: string[],
    targetProfileId: string,
    copy: boolean
  ) => Promise<void>;
  onRenameSkillGroup: (
    profileId: string,
    oldGroup: string,
    newGroup: string | null
  ) => Promise<void>;
  onToggleSkillGroup: (
    profileId: string,
    group: string,
    enabled: boolean
  ) => Promise<void>;
  onActivateProfile?: (profileId: string) => void;
  onSwitchHarnessProfile?: (harnessId: string, profileId: string | null) => void;
  onToggleHarness?: (harnessId: string, enabled: boolean) => void;
  onOpenInstall: () => void;
  onClearSearch: () => void;
}

function OriginGlyph({ kind }: { kind: "github" | "git" | "url" | "local" | "custom" }) {
  switch (kind) {
    case "github":
    case "git":
      return <GitBranch size={11} strokeWidth={1.8} />;
    case "url":
      return <Link2 size={11} strokeWidth={1.8} />;
    case "local":
      return <Folder size={11} strokeWidth={1.8} />;
    case "custom":
      return <Sparkles size={11} strokeWidth={1.8} />;
  }
}

export const SkillList: React.FC<SkillListProps> = ({
  state,
  title,
  profile,
  harness,
  skills,
  selectedSkillId,
  checkingIds,
  searchQuery,
  onSelectSkill,
  onCustomizeSkill,
  onOpenUpdatesTab,
  onCheckUpdate,
  onMoveCopySkill,
  onDeleteSkill,
  onSetSkillGroup,
  onSetSkillGroupBulk,
  onDropSkillOnProfile,
  onRenameSkillGroup,
  onToggleSkillGroup,
  onActivateProfile,
  onSwitchHarnessProfile,
  onToggleHarness,
  onOpenInstall,
  onClearSearch,
}) => {
  const [overrideMenuOpen, setOverrideMenuOpen] = useState(false);
  const overrideMenuRef = useRef<HTMLDivElement>(null);

  // Multi-selection (Shift-click range, Cmd/Ctrl-click toggle)
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [anchorSkillId, setAnchorSkillId] = useState<string | null>(null);
  const [bulkFolderName, setBulkFolderName] = useState("");
  const [bulkBusy, setBulkBusy] = useState(false);
  const [bulkFolderMenuOpen, setBulkFolderMenuOpen] = useState(false);
  const bulkFolderMenuRef = useRef<HTMLDivElement>(null);

  // Grouping folders state
  const [collapsedFolders, setCollapsedFolders] = useState<Set<string>>(new Set());
  const [dropFolder, setDropFolder] = useState<string | "__ungrouped__" | null>(null);
  const [renamingFolder, setRenamingFolder] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState("");
  const [folderMenuSkillId, setFolderMenuSkillId] = useState<string | null>(null);
  const [newFolderInput, setNewFolderInput] = useState("");
  const folderMenuRef = useRef<HTMLDivElement>(null);

  // Pointer-based drag-and-drop (reliable in Tauri WKWebView / WebKitGTK)
  const [dragState, setDragState] = useState<{
    ids: string[];
    label: string;
    x: number;
    y: number;
  } | null>(null);
  const dragPendingRef = useRef<{
    ids: string[];
    label: string;
    startX: number;
    startY: number;
    active: boolean;
  } | null>(null);
  const suppressNextClickRef = useRef(false);
  const highlightedProfileElRef = useRef<Element | null>(null);

  useEffect(() => {
    const clearProfileHighlight = () => {
      if (highlightedProfileElRef.current) {
        highlightedProfileElRef.current.classList.remove("drop-target");
        highlightedProfileElRef.current = null;
      }
    };

    const onPointerMove = (e: PointerEvent) => {
      const pending = dragPendingRef.current;
      if (!pending) return;

      if (!pending.active) {
        const dx = e.clientX - pending.startX;
        const dy = e.clientY - pending.startY;
        if (Math.hypot(dx, dy) < 5) return;
        pending.active = true;
        document.body.classList.add("is-dragging-skill");
      }

      setDragState({
        ids: pending.ids,
        label: pending.label,
        x: e.clientX,
        y: e.clientY,
      });

      const el = document.elementFromPoint(e.clientX, e.clientY);
      const folderEl = el?.closest("[data-drop-folder]") as HTMLElement | null;
      const ungroupedEl = el?.closest("[data-drop-ungrouped]") as HTMLElement | null;
      const profileEl = el?.closest("[data-drop-profile]") as HTMLElement | null;

      clearProfileHighlight();
      if (folderEl) {
        setDropFolder(folderEl.dataset.dropFolder ?? null);
      } else if (profileEl) {
        setDropFolder(null);
        profileEl.classList.add("drop-target");
        highlightedProfileElRef.current = profileEl;
      } else if (ungroupedEl) {
        setDropFolder("__ungrouped__");
      } else {
        setDropFolder(null);
      }
    };

    const onPointerUp = async (e: PointerEvent) => {
      const pending = dragPendingRef.current;
      dragPendingRef.current = null;
      document.body.classList.remove("is-dragging-skill");
      clearProfileHighlight();

      if (!pending || !pending.active) {
        setDragState(null);
        setDropFolder(null);
        return;
      }

      suppressNextClickRef.current = true;
      window.setTimeout(() => {
        suppressNextClickRef.current = false;
      }, 60);

      const el = document.elementFromPoint(e.clientX, e.clientY);
      const folderEl = el?.closest("[data-drop-folder]") as HTMLElement | null;
      const ungroupedEl = el?.closest("[data-drop-ungrouped]") as HTMLElement | null;
      const profileEl = el?.closest("[data-drop-profile]") as HTMLElement | null;

      const ids = pending.ids;
      setDragState(null);
      setDropFolder(null);

      if (folderEl && folderEl.dataset.dropFolder) {
        const targetFolder = folderEl.dataset.dropFolder;
        if (ids.length > 1) {
          await onSetSkillGroupBulk(ids, targetFolder);
          setSelectedIds(new Set());
        } else {
          await onSetSkillGroup(ids[0], targetFolder);
        }
      } else if (profileEl && profileEl.dataset.dropProfile) {
        await onDropSkillOnProfile(ids, profileEl.dataset.dropProfile, e.altKey);
        if (ids.length > 1) setSelectedIds(new Set());
      } else if (ungroupedEl) {
        const groupedIds = ids.filter((id) =>
          skills.some((s) => s.id === id && Boolean(s.group))
        );
        if (groupedIds.length > 1) {
          await onSetSkillGroupBulk(groupedIds, null);
          setSelectedIds(new Set());
        } else if (groupedIds.length === 1) {
          await onSetSkillGroup(groupedIds[0], null);
        }
      }
    };

    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
    return () => {
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
      document.body.classList.remove("is-dragging-skill");
      clearProfileHighlight();
    };
  }, [skills, onSetSkillGroup, onSetSkillGroupBulk, onDropSkillOnProfile]);

  useEffect(() => {
    if (!folderMenuSkillId) return;
    const onDocClick = (e: MouseEvent) => {
      if (
        folderMenuRef.current &&
        !folderMenuRef.current.contains(e.target as Node)
      ) {
        setFolderMenuSkillId(null);
        setNewFolderInput("");
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setFolderMenuSkillId(null);
        setNewFolderInput("");
      }
    };
    document.addEventListener("mousedown", onDocClick);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDocClick);
      document.removeEventListener("keydown", onKey);
    };
  }, [folderMenuSkillId]);

  const { folderGroups, ungroupedSkills, existingFolderNames } = useMemo(() => {
    const groupsMap = new Map<string, Skill[]>();
    const ungrouped: Skill[] = [];
    for (const s of skills) {
      const g = s.group?.trim();
      if (g) {
        const arr = groupsMap.get(g) ?? [];
        arr.push(s);
        groupsMap.set(g, arr);
      } else {
        ungrouped.push(s);
      }
    }
    const sortedGroups = Array.from(groupsMap.entries()).sort(([a], [b]) =>
      a.localeCompare(b)
    );
    return {
      folderGroups: sortedGroups,
      ungroupedSkills: ungrouped,
      existingFolderNames: sortedGroups.map(([name]) => name),
    };
  }, [skills]);

  // Flat visual order matching what is currently rendered so Shift-click selects contiguous ranges
  const orderedVisualIds = useMemo(() => {
    const ids: string[] = [];
    for (const [fname, groupSkills] of folderGroups) {
      if (!collapsedFolders.has(fname)) {
        for (const s of groupSkills) ids.push(s.id);
      }
    }
    for (const s of ungroupedSkills) ids.push(s.id);
    return ids;
  }, [folderGroups, ungroupedSkills, collapsedFolders]);

  // Prune stale IDs if skills list changes (e.g., switching profile)
  useEffect(() => {
    const valid = new Set(skills.map((s) => s.id));
    setSelectedIds((prev) => {
      if (prev.size === 0) return prev;
      let changed = false;
      const next = new Set<string>();
      for (const id of prev) {
        if (valid.has(id)) next.add(id);
        else changed = true;
      }
      return changed ? next : prev;
    });
  }, [skills]);

  // Escape clears multi-selection
  useEffect(() => {
    if (selectedIds.size <= 1) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setSelectedIds(new Set());
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selectedIds.size]);

  const handleRowClick = (e: React.MouseEvent, skill: Skill) => {
    if (suppressNextClickRef.current) return;
    if (e.shiftKey) {
      e.preventDefault();
      const anchor = anchorSkillId ?? selectedSkillId ?? skill.id;
      const startIdx = orderedVisualIds.indexOf(anchor);
      const endIdx = orderedVisualIds.indexOf(skill.id);
      if (startIdx !== -1 && endIdx !== -1) {
        const lo = Math.min(startIdx, endIdx);
        const hi = Math.max(startIdx, endIdx);
        const range = new Set(orderedVisualIds.slice(lo, hi + 1));
        setSelectedIds(range);
      } else {
        setSelectedIds(new Set([skill.id]));
      }
      onSelectSkill(skill.id);
      return;
    }

    if (e.metaKey || e.ctrlKey) {
      e.preventDefault();
      setSelectedIds((prev) => {
        const next = new Set(prev.size > 0 ? prev : selectedSkillId ? [selectedSkillId] : []);
        if (next.has(skill.id)) next.delete(skill.id);
        else next.add(skill.id);
        return next;
      });
      setAnchorSkillId(skill.id);
      onSelectSkill(skill.id);
      return;
    }

    setSelectedIds(new Set([skill.id]));
    setAnchorSkillId(skill.id);
    onSelectSkill(skill.id);
  };

  const multiCount = selectedIds.size > 1 ? selectedIds.size : 0;
  const anySelectedInFolder =
    multiCount > 0 &&
    skills.some((s) => selectedIds.has(s.id) && Boolean(s.group));

  const handleBulkCreateFolder = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const name = bulkFolderName.trim();
    if (!name || selectedIds.size === 0 || bulkBusy) return;
    setBulkBusy(true);
    try {
      await onSetSkillGroupBulk(Array.from(selectedIds), name);
      setBulkFolderName("");
      setSelectedIds(new Set());
    } finally {
      setBulkBusy(false);
    }
  };

  useEffect(() => {
    if (!bulkFolderMenuOpen) return;
    const onDocClick = (e: MouseEvent) => {
      if (
        bulkFolderMenuRef.current &&
        !bulkFolderMenuRef.current.contains(e.target as Node)
      ) {
        setBulkFolderMenuOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setBulkFolderMenuOpen(false);
    };
    document.addEventListener("mousedown", onDocClick);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDocClick);
      document.removeEventListener("keydown", onKey);
    };
  }, [bulkFolderMenuOpen]);

  useEffect(() => {
    if (!overrideMenuOpen) return;
    const onDocClick = (e: MouseEvent) => {
      if (
        overrideMenuRef.current &&
        !overrideMenuRef.current.contains(e.target as Node)
      ) {
        setOverrideMenuOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOverrideMenuOpen(false);
    };
    document.addEventListener("mousedown", onDocClick);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDocClick);
      document.removeEventListener("keydown", onKey);
    };
  }, [overrideMenuOpen]);

  const modifiedCount = skills.filter((s) => s.locallyModified).length;
  const updatesCount = skills.filter((s) => s.updateAvailable).length;

  const isProfileActiveGlobally =
    profile && state.activeGlobalProfileId === profile.id;

  const globalProfile = state.profiles.find(
    (p) => p.id === state.activeGlobalProfileId
  );
  const harnessOverridePid = harness
    ? state.harnessProfileOverrides[harness.id] ?? null
    : null;

  const handleKeyDown = (e: React.KeyboardEvent, idx: number, skill: Skill) => {
    if (e.key === "ArrowDown" && idx < skills.length - 1) {
      e.preventDefault();
      onSelectSkill(skills[idx + 1].id);
    } else if (e.key === "ArrowUp" && idx > 0) {
      e.preventDefault();
      onSelectSkill(skills[idx - 1].id);
    } else if (e.key === "Enter") {
      e.preventDefault();
      onCustomizeSkill(skill.id);
    } else if (e.key === "Backspace" || e.key === "Delete") {
      e.preventDefault();
      onDeleteSkill(skill);
    }
  };

  return (
    <div>
      {/* List Header */}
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
                      state.profiles.find((p) => p.id === harnessOverridePid)?.name ??
                      harnessOverridePid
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
              <div
                ref={overrideMenuRef}
                style={{ position: "relative" }}
              >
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
              {skills.length} {skills.length === 1 ? "skill" : "skills"}
              {modifiedCount > 0 ? ` · ${modifiedCount} modified` : ""}
              {updatesCount > 0 ? ` · ${updatesCount} updates` : ""}
            </span>
          )}
        </div>
      </div>

      {/* Multi-Select Bulk Folder Bar */}
      {multiCount > 0 && (
        <div className="multi-select-bar" role="region" aria-label="Bulk folder actions">
          <div className="multi-select-left">
            <div className="multi-select-count">
              <span className="count-badge accent">{multiCount}</span>
              <span>selected</span>
            </div>

            <span className="multi-select-divider" aria-hidden="true" />

            <form
              className="multi-select-capsule"
              onSubmit={handleBulkCreateFolder}
            >
              <FolderPlus
                size={13}
                strokeWidth={1.8}
                className="multi-select-capsule-icon"
              />
              <input
                type="text"
                className="multi-select-capsule-input"
                placeholder="New folder…"
                value={bulkFolderName}
                onChange={(e) => setBulkFolderName(e.target.value)}
                disabled={bulkBusy}
              />
              <button
                type="submit"
                className={`multi-select-capsule-btn ${
                  bulkFolderName.trim() ? "ready" : ""
                }`}
                disabled={!bulkFolderName.trim() || bulkBusy}
              >
                {bulkBusy ? "Creating…" : "Create"}
              </button>
            </form>

            {existingFolderNames.length > 0 && (
              <div ref={bulkFolderMenuRef} style={{ position: "relative" }}>
                <button
                  type="button"
                  className="btn btn-bordered btn-sm"
                  disabled={bulkBusy}
                  aria-expanded={bulkFolderMenuOpen}
                  onClick={() => setBulkFolderMenuOpen((v) => !v)}
                >
                  <Folder size={12} strokeWidth={1.8} />
                  <span>Move to…</span>
                  <ChevronDown size={11} strokeWidth={2} />
                </button>

                {bulkFolderMenuOpen && (
                  <div
                    className="menu-popover"
                    role="menu"
                    style={{ left: 0, right: "auto", minWidth: 168 }}
                  >
                    {existingFolderNames.map((fname) => (
                      <button
                        key={fname}
                        type="button"
                        role="menuitem"
                        className="menu-popover-item"
                        onClick={async () => {
                          setBulkFolderMenuOpen(false);
                          setBulkBusy(true);
                          try {
                            await onSetSkillGroupBulk(
                              Array.from(selectedIds),
                              fname
                            );
                            setSelectedIds(new Set());
                          } finally {
                            setBulkBusy(false);
                          }
                        }}
                      >
                        <span
                          style={{
                            display: "inline-flex",
                            alignItems: "center",
                            gap: 7,
                            minWidth: 0,
                          }}
                        >
                          <Folder size={13} strokeWidth={1.7} />
                          <span
                            style={{
                              overflow: "hidden",
                              textOverflow: "ellipsis",
                              whiteSpace: "nowrap",
                            }}
                          >
                            {fname}
                          </span>
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            {anySelectedInFolder && (
              <button
                type="button"
                className="btn btn-bordered btn-sm"
                disabled={bulkBusy}
                onClick={async () => {
                  setBulkBusy(true);
                  try {
                    await onSetSkillGroupBulk(Array.from(selectedIds), null);
                    setSelectedIds(new Set());
                  } finally {
                    setBulkBusy(false);
                  }
                }}
              >
                <FolderMinus size={12} strokeWidth={1.8} />
                <span>Ungroup</span>
              </button>
            )}
          </div>

          <button
            type="button"
            className="icon-btn icon-btn-sm"
            title="Clear selection (Esc)"
            aria-label="Clear selection"
            onClick={() => {
              setBulkFolderMenuOpen(false);
              setSelectedIds(new Set());
            }}
          >
            <X size={13} strokeWidth={2} />
          </button>
        </div>
      )}

      {/* Empty States */}
      {skills.length === 0 ? (
        searchQuery ? (
          <div className="empty-state">
            <Search size={32} strokeWidth={1.25} className="empty-state-icon" />
            <h3 className="empty-state-title">No results for "{searchQuery}"</h3>
            <p className="empty-state-body">
              Try a different keyword or clear the search filter.
            </p>
            <button type="button" className="btn btn-plain" onClick={onClearSearch}>
              Clear Search
            </button>
          </div>
        ) : (
          <div className="empty-state">
            <Package size={32} strokeWidth={1.25} className="empty-state-icon" />
            <h3 className="empty-state-title">No skills in {title}</h3>
            <p className="empty-state-body">
              Install a skill from GitHub, a Git URL, a direct URL, or a local folder.
            </p>
            <button type="button" className="btn btn-bordered" onClick={onOpenInstall}>
              Install Skill
            </button>
          </div>
        )
      ) : (
        <div className="skill-list" role="listbox" aria-label={`Skills in ${title}`}>
          {(() => {
            const renderSkillRow = (skill: Skill, idx: number) => {
              const selected =
                selectedIds.size > 1
                  ? selectedIds.has(skill.id)
                  : skill.id === selectedSkillId;
              const badge = originBadgeInfo(skill.origin);
              const checking = checkingIds.has(skill.id);
              const scopeBadge = formatScopeLabel(skill.scope, state.harnesses);
              const folderMenuOpen = folderMenuSkillId === skill.id;

              return (
                <div
                  key={skill.id}
                  role="option"
                  aria-selected={selected}
                  tabIndex={selected ? 0 : -1}
                  className={`skill-row ${selected ? "selected" : ""} ${
                    !skill.enabled ? "disabled" : ""
                  }`}
                  onClick={(e) => handleRowClick(e, skill)}
                  onDoubleClick={() => onCustomizeSkill(skill.id)}
                  onKeyDown={(e) => handleKeyDown(e, idx, skill)}
                  onPointerDown={(e) => {
                    if (e.button !== 0) return;
                    const targetEl = e.target as HTMLElement | null;
                    if (targetEl?.closest("button, input, select, textarea")) return;
                    const dragIds =
                      selectedIds.size > 1 && selectedIds.has(skill.id)
                        ? Array.from(selectedIds)
                        : [skill.id];
                    dragPendingRef.current = {
                      ids: dragIds,
                      label:
                        dragIds.length > 1
                          ? `${dragIds.length} skills`
                          : skill.name,
                      startX: e.clientX,
                      startY: e.clientY,
                      active: false,
                    };
                  }}
                >
                  <span className="skill-row-icon">
                    <FileText size={18} strokeWidth={1.5} />
                  </span>

                  <div className="skill-row-body">
                    <div className="skill-row-line1">
                      <span className="skill-row-name">{skill.name}</span>
                      {skill.locallyModified && (
                        <span
                          className="modified-dot"
                          title="Modified locally from upstream"
                        />
                      )}
                      <span className="origin-badge" title={badge.tooltip}>
                        <OriginGlyph kind={badge.kind} />
                        {badge.label}
                      </span>
                      {scopeBadge && (
                        <span className="origin-badge" title={scopeBadge.full}>
                          {scopeBadge.short}
                        </span>
                      )}
                      {checking ? (
                        <RefreshCw
                          size={12}
                          strokeWidth={1.8}
                          className="spin"
                          style={{ color: "var(--label-tertiary)" }}
                        />
                      ) : (
                        skill.updateAvailable && (
                          <button
                            type="button"
                            className="status-pill update"
                            onClick={(e) => {
                              e.stopPropagation();
                              onOpenUpdatesTab(skill.id);
                            }}
                          >
                            Update
                          </button>
                        )
                      )}
                    </div>
                    <div className="skill-row-desc">
                      {skill.description || `Slug: ${skill.slug}`}
                    </div>
                  </div>

                  <div className="skill-row-right" style={{ minWidth: 138 }}>
                    <span className="skill-row-meta">
                      {formatRelativeTime(skill.updatedAt)}
                    </span>
                    <div className="skill-row-actions">
                      <div
                        style={{ position: "relative" }}
                        ref={folderMenuOpen ? folderMenuRef : undefined}
                      >
                        <button
                          type="button"
                          className={`icon-btn icon-btn-sm ${
                            folderMenuOpen ? "active" : ""
                          }`}
                          title={
                            skill.group
                              ? `Folder: ${skill.group} (change…)`
                              : "Add to Folder…"
                          }
                          onClick={(e) => {
                            e.stopPropagation();
                            setFolderMenuSkillId(folderMenuOpen ? null : skill.id);
                            setNewFolderInput("");
                          }}
                        >
                          <FolderPlus size={14} strokeWidth={1.6} />
                        </button>

                        {folderMenuOpen && (
                          <div
                            className="menu-popover"
                            style={{ width: 210 }}
                            onClick={(e) => e.stopPropagation()}
                          >
                            <div style={{ padding: "4px 4px 6px" }}>
                              <input
                                type="text"
                                className="text-input"
                                style={{ height: 24, font: "var(--text-callout)" }}
                                placeholder="New folder name…"
                                autoFocus
                                value={newFolderInput}
                                onChange={(e) => setNewFolderInput(e.target.value)}
                                onKeyDown={async (e) => {
                                  if (e.key === "Enter" && newFolderInput.trim()) {
                                    e.preventDefault();
                                    const name = newFolderInput.trim();
                                    setFolderMenuSkillId(null);
                                    setNewFolderInput("");
                                    await onSetSkillGroup(skill.id, name);
                                  }
                                }}
                              />
                            </div>
                            {existingFolderNames.length > 0 && (
                              <>
                                <div className="menu-popover-sep" />
                                {existingFolderNames.map((fname) => {
                                  const isCurrent = skill.group === fname;
                                  return (
                                    <button
                                      key={fname}
                                      type="button"
                                      className="menu-popover-item"
                                      onClick={async () => {
                                        setFolderMenuSkillId(null);
                                        await onSetSkillGroup(skill.id, fname);
                                      }}
                                    >
                                      <span
                                        style={{
                                          display: "inline-flex",
                                          alignItems: "center",
                                          gap: 6,
                                          overflow: "hidden",
                                          textOverflow: "ellipsis",
                                        }}
                                      >
                                        <Folder size={12} strokeWidth={1.6} />
                                        {fname}
                                      </span>
                                      {isCurrent && <Check size={12} strokeWidth={2.2} />}
                                    </button>
                                  );
                                })}
                              </>
                            )}
                            {skill.group && (
                              <>
                                <div className="menu-popover-sep" />
                                <button
                                  type="button"
                                  className="menu-popover-item"
                                  onClick={async () => {
                                    setFolderMenuSkillId(null);
                                    await onSetSkillGroup(skill.id, null);
                                  }}
                                >
                                  <span>Remove from folder</span>
                                </button>
                              </>
                            )}
                          </div>
                        )}
                      </div>

                      <button
                        type="button"
                        className="icon-btn icon-btn-sm"
                        title="Move or Copy to Profile… (⇧⌘M)"
                        onClick={(e) => {
                          e.stopPropagation();
                          onMoveCopySkill(skill);
                        }}
                      >
                        <ArrowRightLeft size={14} strokeWidth={1.6} />
                      </button>
                      <button
                        type="button"
                        className="icon-btn icon-btn-sm"
                        title="Customize Skill (⌘E)"
                        onClick={(e) => {
                          e.stopPropagation();
                          onCustomizeSkill(skill.id);
                        }}
                      >
                        <Pencil size={14} strokeWidth={1.6} />
                      </button>
                      <button
                        type="button"
                        className="icon-btn icon-btn-sm"
                        title="Check for Update"
                        onClick={(e) => {
                          e.stopPropagation();
                          onCheckUpdate(skill.id);
                        }}
                      >
                        <RefreshCw
                          size={14}
                          strokeWidth={1.6}
                          className={checking ? "spin" : ""}
                        />
                      </button>
                      <button
                        type="button"
                        className="icon-btn icon-btn-sm"
                        title="Delete Skill…"
                        onClick={(e) => {
                          e.stopPropagation();
                          onDeleteSkill(skill);
                        }}
                      >
                        <Trash2 size={14} strokeWidth={1.6} />
                      </button>
                    </div>
                  </div>
                </div>
              );
            };

            const effectiveProfileId =
              profile?.id ??
              (harness
                ? state.harnessProfileOverrides[harness.id] ??
                  state.activeGlobalProfileId
                : state.activeGlobalProfileId);

            return (
              <>
                {folderGroups.map(([folderName, groupSkills]) => {
                  const collapsed = collapsedFolders.has(folderName);
                  const allEnabled = groupSkills.every((s) => s.enabled);
                  const isRenaming = renamingFolder === folderName;

                  return (
                    <div
                      key={folderName}
                      data-drop-folder={folderName}
                      className={`folder-block ${
                        dropFolder === folderName ? "drop-target" : ""
                      }`}
                    >
                      <div
                        className="folder-header"
                        onClick={() => {
                          if (isRenaming) return;
                          setCollapsedFolders((prev) => {
                            const next = new Set(prev);
                            if (next.has(folderName)) next.delete(folderName);
                            else next.add(folderName);
                            return next;
                          });
                        }}
                      >
                        {collapsed ? (
                          <ChevronRight
                            size={14}
                            strokeWidth={1.8}
                            style={{ color: "var(--label-tertiary)" }}
                          />
                        ) : (
                          <ChevronDown
                            size={14}
                            strokeWidth={1.8}
                            style={{ color: "var(--label-tertiary)" }}
                          />
                        )}
                        <Folder
                          size={15}
                          strokeWidth={1.6}
                          style={{ color: "var(--accent)", flexShrink: 0 }}
                        />
                        {isRenaming ? (
                          <input
                            type="text"
                            className="sidebar-inline-input"
                            style={{ width: 180, height: 22 }}
                            autoFocus
                            value={renameDraft}
                            onClick={(e) => e.stopPropagation()}
                            onChange={(e) => setRenameDraft(e.target.value)}
                            onBlur={async () => {
                              const nextName = renameDraft.trim();
                              setRenamingFolder(null);
                              if (nextName && nextName !== folderName) {
                                await onRenameSkillGroup(
                                  effectiveProfileId,
                                  folderName,
                                  nextName
                                );
                              }
                            }}
                            onKeyDown={async (e) => {
                              if (e.key === "Enter") {
                                const nextName = renameDraft.trim();
                                setRenamingFolder(null);
                                if (nextName && nextName !== folderName) {
                                  await onRenameSkillGroup(
                                    effectiveProfileId,
                                    folderName,
                                    nextName
                                  );
                                }
                              } else if (e.key === "Escape") {
                                setRenamingFolder(null);
                              }
                            }}
                          />
                        ) : (
                          <span>{folderName}</span>
                        )}
                        <span className="count-badge neutral">
                          {groupSkills.length}
                        </span>

                        <div
                          className="folder-header-actions"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <button
                            type="button"
                            className="icon-btn icon-btn-sm"
                            title={
                              allEnabled
                                ? "Disable all skills in folder"
                                : "Enable all skills in folder"
                            }
                            onClick={() =>
                              onToggleSkillGroup(
                                effectiveProfileId,
                                folderName,
                                !allEnabled
                              )
                            }
                          >
                            {allEnabled ? (
                              <Pause size={13} strokeWidth={1.6} />
                            ) : (
                              <Play size={13} strokeWidth={1.6} />
                            )}
                          </button>
                          <button
                            type="button"
                            className="icon-btn icon-btn-sm"
                            title="Rename folder"
                            onClick={() => {
                              setRenamingFolder(folderName);
                              setRenameDraft(folderName);
                            }}
                          >
                            <Pencil size={13} strokeWidth={1.6} />
                          </button>
                          <button
                            type="button"
                            className="icon-btn icon-btn-sm"
                            title="Ungroup folder (keeps all skills)"
                            onClick={() =>
                              onRenameSkillGroup(effectiveProfileId, folderName, null)
                            }
                          >
                            <FolderMinus size={13} strokeWidth={1.6} />
                          </button>
                        </div>
                      </div>

                      {!collapsed && (
                        <div className="folder-children">
                          {groupSkills.map((s, idx) => renderSkillRow(s, idx))}
                        </div>
                      )}
                    </div>
                  );
                })}

                <div
                  data-drop-ungrouped="true"
                  className={`ungrouped-zone ${
                    dropFolder === "__ungrouped__" ? "drop-target" : ""
                  }`}
                >
                  {ungroupedSkills.map((s, idx) => renderSkillRow(s, idx))}
                </div>
              </>
            );
          })()}
        </div>
      )}

      {dragState && (
        <div
          className="drag-ghost"
          style={{ left: dragState.x + 12, top: dragState.y + 10 }}
        >
          <FileText size={13} strokeWidth={1.7} style={{ color: "var(--accent)" }} />
          <span>{dragState.label}</span>
        </div>
      )}
    </div>
  );
};
