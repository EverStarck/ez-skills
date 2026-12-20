import React, { useCallback, useRef, useState } from "react";
import {
  ArrowRightLeft,
  Check,
  FileText,
  Folder,
  FolderPlus,
  GitBranch,
  Link2,
  Pencil,
  RefreshCw,
  Sparkles,
  Trash2,
} from "lucide-react";
import { useDismissablePopover } from "../../hooks/useDismissablePopover";
import type { Harness, Skill } from "../../types";
import {
  formatRelativeTime,
  formatScopeLabel,
  originBadgeInfo,
} from "../../utils";

function OriginGlyph({
  kind,
}: {
  kind: "github" | "git" | "url" | "local" | "custom";
}) {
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

interface SkillRowProps {
  skill: Skill;
  harnesses: Harness[];
  selected: boolean;
  checking: boolean;
  existingFolderNames: string[];
  onClick: (e: React.MouseEvent) => void;
  onDoubleClick: () => void;
  onKeyDown: (e: React.KeyboardEvent) => void;
  onPointerDown: (e: React.PointerEvent) => void;
  onOpenUpdatesTab: () => void;
  onSetSkillGroup: (group: string | null) => Promise<void>;
  onMoveCopy: () => void;
  onCustomize: () => void;
  onCheckUpdate: () => void;
  onDelete: () => void;
}

export const SkillRow: React.FC<SkillRowProps> = ({
  skill,
  harnesses,
  selected,
  checking,
  existingFolderNames,
  onClick,
  onDoubleClick,
  onKeyDown,
  onPointerDown,
  onOpenUpdatesTab,
  onSetSkillGroup,
  onMoveCopy,
  onCustomize,
  onCheckUpdate,
  onDelete,
}) => {
  const [folderMenuOpen, setFolderMenuOpen] = useState(false);
  const [newFolderInput, setNewFolderInput] = useState("");
  const folderMenuRef = useRef<HTMLDivElement>(null);

  const closeMenu = useCallback(() => {
    setFolderMenuOpen(false);
    setNewFolderInput("");
  }, []);
  useDismissablePopover(folderMenuRef, folderMenuOpen, closeMenu);

  const badge = originBadgeInfo(skill.origin);
  const scopeBadge = formatScopeLabel(skill.scope, harnesses);

  return (
    <div
      role="option"
      aria-selected={selected}
      tabIndex={selected ? 0 : -1}
      className={`skill-row ${selected ? "selected" : ""} ${
        !skill.enabled ? "disabled" : ""
      }`}
      onClick={onClick}
      onDoubleClick={onDoubleClick}
      onKeyDown={onKeyDown}
      onPointerDown={onPointerDown}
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
                  onOpenUpdatesTab();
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
          <div style={{ position: "relative" }} ref={folderMenuRef}>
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
                setFolderMenuOpen((v) => !v);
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
                        closeMenu();
                        await onSetSkillGroup(name);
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
                            closeMenu();
                            await onSetSkillGroup(fname);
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
                        closeMenu();
                        await onSetSkillGroup(null);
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
              onMoveCopy();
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
              onCustomize();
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
              onCheckUpdate();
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
              onDelete();
            }}
          >
            <Trash2 size={14} strokeWidth={1.6} />
          </button>
        </div>
      </div>
    </div>
  );
};
