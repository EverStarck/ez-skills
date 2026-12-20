import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ChevronDown,
  ChevronRight,
  FileText,
  Folder,
  FolderMinus,
  Package,
  Pause,
  Pencil,
  Play,
  Search,
} from "lucide-react";
import { usePointerDrag } from "../hooks/usePointerDrag";
import type { AppState, Harness, Profile, Skill } from "../types";
import { getEffectiveProfileId } from "../utils";
import { BulkFolderBar } from "./skill-list/BulkFolderBar";
import { SkillListHeader } from "./skill-list/SkillListHeader";
import { SkillRow } from "./skill-list/SkillRow";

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
  onSetSkillGroupBulk: (
    skillIds: string[],
    group: string | null
  ) => Promise<void>;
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
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [anchorSkillId, setAnchorSkillId] = useState<string | null>(null);
  const [collapsedFolders, setCollapsedFolders] = useState<Set<string>>(
    new Set()
  );
  const [renamingFolder, setRenamingFolder] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState("");
  const renameGuardRef = useRef(false);

  const clearSelection = useCallback(() => setSelectedIds(new Set()), []);

  const { dragState, dropFolder, suppressNextClickRef, startPendingDrag } =
    usePointerDrag({
      skills,
      onSetSkillGroup,
      onSetSkillGroupBulk,
      onDropSkillOnProfile,
      onClearSelection: clearSelection,
    });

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

  useEffect(() => {
    if (selectedIds.size <= 1) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") clearSelection();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selectedIds.size, clearSelection]);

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
        setSelectedIds(new Set(orderedVisualIds.slice(lo, hi + 1)));
      } else {
        setSelectedIds(new Set([skill.id]));
      }
      onSelectSkill(skill.id);
      return;
    }

    if (e.metaKey || e.ctrlKey) {
      e.preventDefault();
      setSelectedIds((prev) => {
        const next = new Set(
          prev.size > 0 ? prev : selectedSkillId ? [selectedSkillId] : []
        );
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

  // Use orderedVisualIds so ArrowUp/ArrowDown follow the rendered folder order accurately
  const handleKeyDown = (e: React.KeyboardEvent, skill: Skill) => {
    const visualIdx = orderedVisualIds.indexOf(skill.id);
    if (
      e.key === "ArrowDown" &&
      visualIdx !== -1 &&
      visualIdx < orderedVisualIds.length - 1
    ) {
      e.preventDefault();
      onSelectSkill(orderedVisualIds[visualIdx + 1]);
    } else if (e.key === "ArrowUp" && visualIdx > 0) {
      e.preventDefault();
      onSelectSkill(orderedVisualIds[visualIdx - 1]);
    } else if (e.key === "Enter") {
      e.preventDefault();
      onCustomizeSkill(skill.id);
    } else if (e.key === "Backspace" || e.key === "Delete") {
      e.preventDefault();
      onDeleteSkill(skill);
    }
  };

  const commitFolderRename = async (
    effectiveProfileId: string,
    oldName: string
  ) => {
    if (renameGuardRef.current) return;
    renameGuardRef.current = true;
    const nextName = renameDraft.trim();
    setRenamingFolder(null);
    if (nextName && nextName !== oldName) {
      await onRenameSkillGroup(effectiveProfileId, oldName, nextName);
    }
  };

  const multiCount = selectedIds.size > 1 ? selectedIds.size : 0;
  const anySelectedInFolder =
    multiCount > 0 &&
    skills.some((s) => selectedIds.has(s.id) && Boolean(s.group));

  const modifiedCount = skills.filter((s) => s.locallyModified).length;
  const updatesCount = skills.filter((s) => s.updateAvailable).length;

  const effectiveProfileId =
    profile?.id ??
    (harness
      ? getEffectiveProfileId(state, harness.id)
      : state.activeGlobalProfileId);

  const renderRow = (skill: Skill) => {
    const selected =
      selectedIds.size > 1
        ? selectedIds.has(skill.id)
        : skill.id === selectedSkillId;
    return (
      <SkillRow
        key={skill.id}
        skill={skill}
        harnesses={state.harnesses}
        selected={selected}
        checking={checkingIds.has(skill.id)}
        existingFolderNames={existingFolderNames}
        onClick={(e) => handleRowClick(e, skill)}
        onDoubleClick={() => onCustomizeSkill(skill.id)}
        onKeyDown={(e) => handleKeyDown(e, skill)}
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          const targetEl = e.target as HTMLElement | null;
          if (targetEl?.closest("button, input, select, textarea")) return;
          const dragIds =
            selectedIds.size > 1 && selectedIds.has(skill.id)
              ? Array.from(selectedIds)
              : [skill.id];
          startPendingDrag(
            dragIds,
            dragIds.length > 1 ? `${dragIds.length} skills` : skill.name,
            e.clientX,
            e.clientY
          );
        }}
        onOpenUpdatesTab={() => onOpenUpdatesTab(skill.id)}
        onSetSkillGroup={(group) => onSetSkillGroup(skill.id, group)}
        onMoveCopy={() => onMoveCopySkill(skill)}
        onCustomize={() => onCustomizeSkill(skill.id)}
        onCheckUpdate={() => onCheckUpdate(skill.id)}
        onDelete={() => onDeleteSkill(skill)}
      />
    );
  };

  return (
    <div>
      <SkillListHeader
        state={state}
        title={title}
        profile={profile}
        harness={harness}
        skillsCount={skills.length}
        modifiedCount={modifiedCount}
        updatesCount={updatesCount}
        onActivateProfile={onActivateProfile}
        onSwitchHarnessProfile={onSwitchHarnessProfile}
        onToggleHarness={onToggleHarness}
      />

      {multiCount > 0 && (
        <BulkFolderBar
          multiCount={multiCount}
          existingFolderNames={existingFolderNames}
          anySelectedInFolder={anySelectedInFolder}
          onAssignFolder={(folder) =>
            onSetSkillGroupBulk(Array.from(selectedIds), folder)
          }
          onClearSelection={clearSelection}
        />
      )}

      {skills.length === 0 ? (
        searchQuery ? (
          <div className="empty-state">
            <Search size={32} strokeWidth={1.25} className="empty-state-icon" />
            <h3 className="empty-state-title">No results for "{searchQuery}"</h3>
            <p className="empty-state-body">
              Try a different keyword or clear the search filter.
            </p>
            <button
              type="button"
              className="btn btn-plain"
              onClick={onClearSearch}
            >
              Clear Search
            </button>
          </div>
        ) : (
          <div className="empty-state">
            <Package size={32} strokeWidth={1.25} className="empty-state-icon" />
            <h3 className="empty-state-title">No skills in {title}</h3>
            <p className="empty-state-body">
              Install a skill from GitHub, a Git URL, a direct URL, or a local
              folder.
            </p>
            <button
              type="button"
              className="btn btn-bordered"
              onClick={onOpenInstall}
            >
              Install Skill
            </button>
          </div>
        )
      ) : (
        <div
          className="skill-list"
          role="listbox"
          aria-label={`Skills in ${title}`}
        >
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
                      onBlur={() =>
                        void commitFolderRename(effectiveProfileId, folderName)
                      }
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          void commitFolderRename(
                            effectiveProfileId,
                            folderName
                          );
                        } else if (e.key === "Escape") {
                          renameGuardRef.current = true;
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
                        renameGuardRef.current = false;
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
                    {groupSkills.map(renderRow)}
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
            {ungroupedSkills.map(renderRow)}
          </div>
        </div>
      )}

      {dragState && (
        <div
          className="drag-ghost"
          style={{ left: dragState.x + 12, top: dragState.y + 10 }}
        >
          <FileText
            size={13}
            strokeWidth={1.7}
            style={{ color: "var(--accent)" }}
          />
          <span>{dragState.label}</span>
        </div>
      )}
    </div>
  );
};
