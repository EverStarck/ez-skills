import React, { useEffect, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  Check,
  CheckCircle2,
  Copy,
  FileText,
  GitCommitHorizontal,
  History,
  Maximize2,
  Minimize2,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
} from "lucide-react";
import { api } from "../api";
import type {
  AppState,
  FileDiff,
  Skill,
  SkillFileEntry,
  SkillVersion,
  UpdateCheckResult,
} from "../types";
import {
  formatBytes,
  formatRelativeTime,
  formatScopeLabel,
  originBadgeInfo,
  scopeMatchesHarness,
} from "../utils";

export type InspectorTab = "overview" | "customize" | "history" | "updates";

interface InspectorProps {
  state: AppState;
  skill: Skill | null;
  tab: InspectorTab;
  expanded: boolean;
  updateResult: UpdateCheckResult | null;
  checkingUpdate: boolean;
  applyingUpdate: boolean;
  onChangeTab: (tab: InspectorTab) => void;
  onToggleExpand: () => void;
  onMoveCopy: (skill: Skill, mode: "move" | "copy") => void;
  onDelete: (skill: Skill) => void;
  onToggleSkillEnabled: (skill: Skill, enabled: boolean) => void;
  onCheckUpdate: (skillId: string) => void;
  onApplyUpdate: (skillId: string) => void;
  onSaveCopyAndUpdate: (skill: Skill) => void;
  onSkillMutated: (toastMsg?: string) => Promise<void>;
}

export const Inspector: React.FC<InspectorProps> = ({
  state,
  skill,
  tab,
  expanded,
  updateResult,
  checkingUpdate,
  applyingUpdate,
  onChangeTab,
  onToggleExpand,
  onMoveCopy,
  onDelete,
  onToggleSkillEnabled,
  onCheckUpdate,
  onApplyUpdate,
  onSaveCopyAndUpdate,
  onSkillMutated,
}) => {
  const [files, setFiles] = useState<SkillFileEntry[]>([]);
  const [activeFile, setActiveFile] = useState<string>("SKILL.md");
  const [fileContent, setFileContent] = useState<string>("");
  const [savedContent, setSavedContent] = useState<string>("");
  const [saving, setSaving] = useState(false);
  const [commitMessage, setCommitMessage] = useState("");
  const [creatingFile, setCreatingFile] = useState(false);
  const [newFileName, setNewFileName] = useState("");
  const [copiedSha, setCopiedSha] = useState(false);
  const [activeDiffFile, setActiveDiffFile] = useState<string | null>(null);
  const [diffMode, setDiffMode] = useState<"upstream" | "local">("upstream");
  const [localDiffs, setLocalDiffs] = useState<FileDiff[]>([]);

  // Version history state
  const [versions, setVersions] = useState<SkillVersion[]>([]);
  const [selectedVersionId, setSelectedVersionId] = useState<string | null>(null);
  const [versionDiffs, setVersionDiffs] = useState<FileDiff[]>([]);
  const [compareToCurrent, setCompareToCurrent] = useState(false);
  const [restoringVersion, setRestoringVersion] = useState(false);

  const isDirty = fileContent !== savedContent;

  // Load files when skill changes
  useEffect(() => {
    if (!skill) {
      setFiles([]);
      setFileContent("");
      setSavedContent("");
      return;
    }
    let cancelled = false;
    api
      .listSkillFiles(skill.id)
      .then((list) => {
        if (cancelled) return;
        setFiles(list);
        const first =
          list.find((f) => f.relativePath.toLowerCase() === "skill.md")
            ?.relativePath ??
          list[0]?.relativePath ??
          "SKILL.md";
        setActiveFile(first);
      })
      .catch(() => {
        if (!cancelled) setFiles([]);
      });
    return () => {
      cancelled = true;
    };
  }, [skill?.id]);

  // Load active file content when activeFile or skill changes
  useEffect(() => {
    if (!skill || !activeFile) return;
    let cancelled = false;
    api
      .readSkillFile(skill.id, activeFile)
      .then((content) => {
        if (cancelled) return;
        setFileContent(content);
        setSavedContent(content);
      })
      .catch(() => {
        if (!cancelled) {
          setFileContent("");
          setSavedContent("");
        }
      });
    return () => {
      cancelled = true;
    };
  }, [skill?.id, activeFile]);

  // Load local diffs when viewing local changes
  useEffect(() => {
    if (!skill || tab !== "updates" || diffMode !== "local") return;
    api
      .localDiff(skill.id)
      .then(setLocalDiffs)
      .catch(() => setLocalDiffs([]));
  }, [skill?.id, tab, diffMode, skill?.locallyModified]);

  // Load version history when History tab is active or skill updates
  useEffect(() => {
    if (!skill || tab !== "history") return;
    let cancelled = false;
    api
      .listSkillVersions(skill.id)
      .then((list) => {
        if (cancelled) return;
        setVersions(list);
        setSelectedVersionId((prev) =>
          prev && list.some((v) => v.id === prev) ? prev : list[0]?.id ?? null
        );
      })
      .catch(() => {
        if (!cancelled) {
          setVersions([]);
          setSelectedVersionId(null);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [skill?.id, skill?.updatedAt, tab]);

  // Load diff for selected version
  useEffect(() => {
    if (!skill || tab !== "history" || !selectedVersionId) {
      setVersionDiffs([]);
      return;
    }
    let cancelled = false;
    api
      .getSkillVersionDiff(skill.id, selectedVersionId, compareToCurrent)
      .then((diffs) => {
        if (!cancelled) setVersionDiffs(diffs);
      })
      .catch(() => {
        if (!cancelled) setVersionDiffs([]);
      });
    return () => {
      cancelled = true;
    };
  }, [skill?.id, tab, selectedVersionId, compareToCurrent]);

  const handleSaveFile = async () => {
    if (!skill || !activeFile || saving) return;
    setSaving(true);
    try {
      await api.writeSkillFile(
        skill.id,
        activeFile,
        fileContent,
        commitMessage.trim() || null
      );
      setSavedContent(fileContent);
      setCommitMessage("");
      await onSkillMutated(`Saved ${activeFile} · live in active harnesses`);
    } finally {
      setSaving(false);
    }
  };

  const handleRestoreVersion = async (versionId: string) => {
    if (!skill || restoringVersion) return;
    setRestoringVersion(true);
    try {
      await api.restoreSkillVersion(skill.id, versionId);
      const list = await api.listSkillFiles(skill.id);
      setFiles(list);
      if (activeFile) {
        const content = await api.readSkillFile(skill.id, activeFile).catch(() => "");
        setFileContent(content);
        setSavedContent(content);
      }
      const nextVersions = await api.listSkillVersions(skill.id);
      setVersions(nextVersions);
      setSelectedVersionId(nextVersions[0]?.id ?? null);
      await onSkillMutated(`Restored ${skill.name} to version ${versionId}`);
    } finally {
      setRestoringVersion(false);
    }
  };

  const handleCreateFile = async () => {
    if (!skill) return;
    const trimmed = newFileName.trim();
    setCreatingFile(false);
    setNewFileName("");
    if (!trimmed) return;
    await api.writeSkillFile(skill.id, trimmed, "");
    const list = await api.listSkillFiles(skill.id);
    setFiles(list);
    setActiveFile(trimmed);
    await onSkillMutated(`Created ${trimmed}`);
  };

  const handleRevertAll = async () => {
    if (!skill) return;
    await api.revertLocalChanges(skill.id);
    const list = await api.listSkillFiles(skill.id);
    setFiles(list);
    if (activeFile) {
      const content = await api.readSkillFile(skill.id, activeFile).catch(() => "");
      setFileContent(content);
      setSavedContent(content);
    }
    await onSkillMutated(`Reverted ${skill.name} to upstream baseline`);
  };

  const innerContent = !skill ? (
    <div className="empty-state">
      <p className="empty-state-body" style={{ margin: 0 }}>
        Select a skill to see details, customize files, or inspect updates.
      </p>
    </div>
  ) : (
    <>
      {/* Sticky Header */}
      <div className="inspector-header">
        <div className="inspector-title-row">
          <h2 className="inspector-title selectable">{skill.name}</h2>
          <button
            type="button"
            className="icon-btn icon-btn-sm"
            title={expanded ? "Restore Inspector (⇧⌘E)" : "Expand to Sheet (⇧⌘E)"}
            onClick={onToggleExpand}
          >
            {expanded ? (
              <Minimize2 size={14} strokeWidth={1.6} />
            ) : (
              <Maximize2 size={14} strokeWidth={1.6} />
            )}
          </button>
        </div>

        <div className="inspector-badges">
          <span className="origin-badge" title={originBadgeInfo(skill.origin).tooltip}>
            {originBadgeInfo(skill.origin).label}
          </span>
          {skill.locallyModified && (
            <span className="status-pill modified">Modified</span>
          )}
          {skill.updateAvailable && (
            <button
              type="button"
              className="status-pill update"
              onClick={() => onChangeTab("updates")}
            >
              Update available
            </button>
          )}
        </div>

        <div className="segmented full" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={tab === "overview"}
            className={`segmented-item ${tab === "overview" ? "active" : ""}`}
            onClick={() => onChangeTab("overview")}
          >
            Overview
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "customize"}
            className={`segmented-item ${tab === "customize" ? "active" : ""}`}
            onClick={() => onChangeTab("customize")}
          >
            Customize
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "history"}
            className={`segmented-item ${tab === "history" ? "active" : ""}`}
            onClick={() => onChangeTab("history")}
          >
            History
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "updates"}
            className={`segmented-item ${tab === "updates" ? "active" : ""}`}
            onClick={() => onChangeTab("updates")}
          >
            Updates
            {skill.updateAvailable && <span className="segment-dot" />}
          </button>
        </div>
      </div>

      {/* Body */}
      <div className="inspector-body">
        {tab === "overview" && (
          <OverviewTab
            state={state}
            skill={skill}
            files={files}
            copiedSha={copiedSha}
            onCopySha={(sha) => {
              navigator.clipboard?.writeText(sha);
              setCopiedSha(true);
              setTimeout(() => setCopiedSha(false), 1200);
            }}
            onToggleEnabled={(enabled) => onToggleSkillEnabled(skill, enabled)}
            onSelectFile={(rel) => {
              setActiveFile(rel);
              onChangeTab("customize");
            }}
          />
        )}

        {tab === "customize" && (
          <div className="customize-layout">
            <div className="customize-split">
              <div className="file-tree">
                <div className="file-tree-header">
                  <span>Files</span>
                  <button
                    type="button"
                    className="icon-btn icon-btn-sm"
                    style={{ width: 18, height: 18 }}
                    title="New File"
                    onClick={() => setCreatingFile(true)}
                  >
                    <Plus size={12} strokeWidth={1.8} />
                  </button>
                </div>

                {files.map((f) => (
                  <button
                    key={f.relativePath}
                    type="button"
                    className={`file-tree-item ${
                      activeFile === f.relativePath ? "active" : ""
                    }`}
                    onClick={() => setActiveFile(f.relativePath)}
                  >
                    <FileText size={13} strokeWidth={1.5} style={{ flexShrink: 0 }} />
                    <span className="file-tree-name">{f.relativePath}</span>
                  </button>
                ))}

                {creatingFile && (
                  <input
                    type="text"
                    className="sidebar-inline-input"
                    placeholder="notes.md"
                    autoFocus
                    value={newFileName}
                    onChange={(e) => setNewFileName(e.target.value)}
                    onBlur={handleCreateFile}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") handleCreateFile();
                      if (e.key === "Escape") {
                        setCreatingFile(false);
                        setNewFileName("");
                      }
                    }}
                  />
                )}
              </div>

              <div className="editor-pane">
                <div className="editor-header">
                  <span>{activeFile}</span>
                  {isDirty && (
                    <span style={{ color: "var(--accent)", fontWeight: 500 }}>
                      • Unsaved
                    </span>
                  )}
                </div>
                <textarea
                  className="code-editor"
                  spellCheck={false}
                  value={fileContent}
                  onChange={(e) => setFileContent(e.target.value)}
                  onKeyDown={(e) => {
                    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s") {
                      e.preventDefault();
                      handleSaveFile();
                    }
                  }}
                />
              </div>
            </div>

            <div className="customize-bar" style={{ flexWrap: "wrap", gap: 8 }}>
              <input
                type="text"
                className="text-input"
                style={{ flex: 1, minWidth: 140, height: 24, font: "var(--text-callout)" }}
                placeholder="Version note (optional, e.g. tighten prompt)"
                value={commitMessage}
                onChange={(e) => setCommitMessage(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && isDirty) {
                    e.preventDefault();
                    handleSaveFile();
                  }
                }}
              />
              <div style={{ display: "flex", gap: 6 }}>
                {skill.locallyModified && skill.origin.type !== "custom" && (
                  <button
                    type="button"
                    className="btn btn-bordered btn-sm"
                    onClick={handleRevertAll}
                  >
                    <RotateCcw size={12} strokeWidth={1.7} />
                    Revert
                  </button>
                )}
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  disabled={!isDirty || saving}
                  onClick={handleSaveFile}
                >
                  <Save size={12} strokeWidth={1.8} />
                  {saving ? "Saving…" : "Save"}
                </button>
              </div>
            </div>
          </div>
        )}

        {tab === "history" && (
          <HistoryTab
            versions={versions}
            selectedVersionId={selectedVersionId}
            diffs={versionDiffs}
            compareToCurrent={compareToCurrent}
            restoring={restoringVersion}
            onSelectVersion={setSelectedVersionId}
            onToggleCompare={setCompareToCurrent}
            onRestore={handleRestoreVersion}
          />
        )}

        {tab === "updates" && (
          <UpdatesTab
            skill={skill}
            updateResult={updateResult}
            checkingUpdate={checkingUpdate}
            applyingUpdate={applyingUpdate}
            diffMode={diffMode}
            localDiffs={localDiffs}
            activeDiffFile={activeDiffFile}
            onChangeDiffMode={setDiffMode}
            onSelectDiffFile={setActiveDiffFile}
            onCheckUpdate={() => onCheckUpdate(skill.id)}
            onApplyUpdate={() => onApplyUpdate(skill.id)}
            onSaveCopyAndUpdate={() => onSaveCopyAndUpdate(skill)}
          />
        )}
      </div>

      {/* Footer (Overview only) */}
      {tab === "overview" && (
        <div className="inspector-footer">
          <div className="inspector-footer-group">
            <button
              type="button"
              className="btn btn-bordered btn-sm"
              onClick={() => onMoveCopy(skill, "move")}
            >
              Move…
            </button>
            <button
              type="button"
              className="btn btn-bordered btn-sm"
              onClick={() => onMoveCopy(skill, "copy")}
            >
              Copy…
            </button>
          </div>
          <button
            type="button"
            className="btn btn-destructive-plain btn-sm"
            onClick={() => onDelete(skill)}
          >
            Delete…
          </button>
        </div>
      )}
    </>
  );

  if (expanded && skill) {
    return (
      <div className="backdrop" onClick={onToggleExpand}>
        <div
          className="sheet lg"
          role="dialog"
          aria-modal="true"
          onClick={(e) => e.stopPropagation()}
        >
          {innerContent}
        </div>
      </div>
    );
  }

  return (
    <aside
      className={`inspector ${
        tab === "customize" || tab === "history" || tab === "updates"
          ? "wide"
          : ""
      }`}
      aria-label="Skill Inspector"
    >
      {innerContent}
    </aside>
  );
};

// ─── History Sub-component ───────────────────────────────────────────────────

const HistoryTab: React.FC<{
  versions: SkillVersion[];
  selectedVersionId: string | null;
  diffs: FileDiff[];
  compareToCurrent: boolean;
  restoring: boolean;
  onSelectVersion: (id: string) => void;
  onToggleCompare: (compareToCurrent: boolean) => void;
  onRestore: (id: string) => void;
}> = ({
  versions,
  selectedVersionId,
  diffs,
  compareToCurrent,
  restoring,
  onSelectVersion,
  onToggleCompare,
  onRestore,
}) => {
  if (versions.length === 0) {
    return (
      <div className="empty-state">
        <History size={28} strokeWidth={1.3} className="empty-state-icon" />
        <h3 className="empty-state-title">No version history yet</h3>
        <p className="empty-state-body">
          Edits saved in Customize and upstream updates are automatically recorded as versions here.
        </p>
      </div>
    );
  }

  const headId = versions[0]?.id;
  const selected = versions.find((v) => v.id === selectedVersionId) ?? versions[0];
  const isHead = selected?.id === headId;

  return (
    <div style={{ display: "flex", flexDirection: "column", flex: 1, minHeight: 0 }}>
      {/* Version list */}
      <div
        style={{
          maxHeight: 200,
          overflowY: "auto",
          padding: "8px 10px",
          display: "flex",
          flexDirection: "column",
          gap: 2,
          boxShadow: "inset 0 calc(-1 * var(--hairline-w)) 0 var(--separator)",
          flexShrink: 0,
        }}
      >
        {versions.map((v, idx) => {
          const active = v.id === selected?.id;
          return (
            <button
              key={v.id}
              type="button"
              onClick={() => onSelectVersion(v.id)}
              style={{
                display: "flex",
                alignItems: "center",
                gap: 8,
                padding: "6px 8px",
                borderRadius: "var(--radius-sm)",
                border: "none",
                background: active ? "var(--accent-tint)" : "transparent",
                color: "var(--label-primary)",
                textAlign: "left",
                width: "100%",
              }}
            >
              <GitCommitHorizontal
                size={14}
                strokeWidth={1.7}
                style={{
                  color: active ? "var(--accent)" : "var(--label-tertiary)",
                  flexShrink: 0,
                }}
              />
              <span
                style={{
                  font: "var(--text-mono-small)",
                  color: active ? "var(--accent)" : "var(--label-secondary)",
                  flexShrink: 0,
                }}
              >
                {v.id}
              </span>
              <span
                style={{
                  flex: 1,
                  minWidth: 0,
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap",
                  font: "var(--text-body)",
                  fontWeight: active ? 500 : 400,
                }}
              >
                {v.message}
              </span>
              {idx === 0 && (
                <span className="status-pill live" style={{ height: 17, fontSize: 10 }}>
                  Current
                </span>
              )}
              <span
                style={{
                  font: "var(--text-subheadline)",
                  color: "var(--label-tertiary)",
                  flexShrink: 0,
                }}
              >
                {formatRelativeTime(v.createdAt)}
              </span>
            </button>
          );
        })}
      </div>

      {/* Diff controls */}
      {selected && (
        <div className="update-version-bar">
          <div className="segmented sm" style={{ width: 230 }}>
            <button
              type="button"
              className={`segmented-item ${!compareToCurrent ? "active" : ""}`}
              onClick={() => onToggleCompare(false)}
            >
              Changes in {selected.id}
            </button>
            <button
              type="button"
              className={`segmented-item ${compareToCurrent ? "active" : ""}`}
              onClick={() => onToggleCompare(true)}
            >
              Diff vs Current
            </button>
          </div>
          {!isHead && (
            <button
              type="button"
              className="btn btn-bordered btn-sm"
              disabled={restoring}
              onClick={() => onRestore(selected.id)}
            >
              <RotateCcw size={12} strokeWidth={1.7} />
              {restoring ? "Restoring…" : `Reset to ${selected.id}`}
            </button>
          )}
        </div>
      )}

      {/* Diff viewer */}
      {diffs.length === 0 ? (
        <div className="empty-state">
          <CheckCircle2 size={24} strokeWidth={1.3} className="empty-state-icon" />
          <h3 className="empty-state-title">No differences</h3>
          <p className="empty-state-body">
            {compareToCurrent
              ? "This version matches your current files."
              : "No file changes recorded in this snapshot."}
          </p>
        </div>
      ) : (
        <div className="diff">
          {diffs.map((fileDiff) => (
            <div key={fileDiff.path}>
              <div className="diff-file-header">
                <span>{fileDiff.path}</span>
                <span style={{ display: "inline-flex", gap: 6 }}>
                  {fileDiff.additions > 0 && (
                    <span className="diff-add-count">+{fileDiff.additions}</span>
                  )}
                  {fileDiff.deletions > 0 && (
                    <span className="diff-del-count">−{fileDiff.deletions}</span>
                  )}
                </span>
              </div>
              {fileDiff.hunks.map((hunk, hIdx) => (
                <div key={hIdx}>
                  <div className="diff-hunk">{hunk.header}</div>
                  {hunk.lines.map((line, lIdx) => (
                    <div
                      key={lIdx}
                      className={`diff-line ${
                        line.kind === "add"
                          ? "add"
                          : line.kind === "delete"
                          ? "del"
                          : ""
                      }`}
                    >
                      <span className="ln">{line.oldLine ?? ""}</span>
                      <span className="ln">{line.newLine ?? ""}</span>
                      <span className="sign">
                        {line.kind === "add"
                          ? "+"
                          : line.kind === "delete"
                          ? "−"
                          : " "}
                      </span>
                      <span className="code">{line.content || " "}</span>
                    </div>
                  ))}
                </div>
              ))}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

// ─── Overview Sub-component ──────────────────────────────────────────────────

const OverviewTab: React.FC<{
  state: AppState;
  skill: Skill;
  files: SkillFileEntry[];
  copiedSha: boolean;
  onCopySha: (sha: string) => void;
  onToggleEnabled: (enabled: boolean) => void;
  onSelectFile: (rel: string) => void;
}> = ({ state, skill, files, copiedSha, onCopySha, onToggleEnabled, onSelectFile }) => {
  const profile = state.profiles.find((p) => p.id === skill.profileId);

  const liveHarnesses = state.harnesses.filter((h) => {
    if (!h.enabled || !skill.enabled) return false;
    const effPid =
      state.harnessProfileOverrides[h.id] ?? state.activeGlobalProfileId;
    if (effPid !== skill.profileId) return false;
    return scopeMatchesHarness(skill.scope, h.id);
  });

  const totalBytes = files.reduce((acc, f) => acc + f.sizeBytes, 0);

  return (
    <div className="meta-groups">
      <div className="meta-group">
        <div className="meta-group-title">About</div>
        <div className="meta-row">
          <span className="meta-key">Description</span>
          <span className="meta-val selectable">
            {skill.description || "No description in SKILL.md"}
          </span>
        </div>
        <div className="meta-row">
          <span className="meta-key">Slug</span>
          <span className="meta-val mono selectable">{skill.slug}</span>
        </div>
        <div className="meta-row">
          <span className="meta-key">Status</span>
          <span className="meta-val">
            <label style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
              <input
                type="checkbox"
                checked={skill.enabled}
                onChange={(e) => onToggleEnabled(e.target.checked)}
              />
              <span>{skill.enabled ? "Enabled in profile" : "Disabled"}</span>
            </label>
          </span>
        </div>
      </div>

      <div className="meta-group">
        <div className="meta-group-title">Origin</div>
        {skill.origin.type === "git" && (
          <>
            <div className="meta-row">
              <span className="meta-key">Repository</span>
              <span className="meta-val mono selectable">
                {skill.origin.displayRepo}
              </span>
            </div>
            {skill.origin.branch && (
              <div className="meta-row">
                <span className="meta-key">Branch</span>
                <span className="meta-val mono">{skill.origin.branch}</span>
              </div>
            )}
            {skill.origin.subpath && (
              <div className="meta-row">
                <span className="meta-key">Subpath</span>
                <span className="meta-val mono selectable">
                  /{skill.origin.subpath}
                </span>
              </div>
            )}
            {skill.origin.commitSha && (
              <div className="meta-row">
                <span className="meta-key">Commit</span>
                <span
                  className="meta-val mono"
                  style={{ display: "inline-flex", alignItems: "center", gap: 6 }}
                >
                  <span>{skill.origin.commitSha.slice(0, 7)}</span>
                  <button
                    type="button"
                    className="icon-btn icon-btn-sm"
                    style={{ width: 20, height: 20 }}
                    title="Copy full commit SHA"
                    onClick={() => onCopySha(skill.origin.type === "git" ? skill.origin.commitSha ?? "" : "")}
                  >
                    {copiedSha ? (
                      <Check size={12} style={{ color: "var(--green-text)" }} />
                    ) : (
                      <Copy size={12} />
                    )}
                  </button>
                </span>
              </div>
            )}
          </>
        )}
        {skill.origin.type === "url" && (
          <div className="meta-row">
            <span className="meta-key">Source URL</span>
            <span className="meta-val mono selectable">{skill.origin.url}</span>
          </div>
        )}
        {skill.origin.type === "local" && (
          <div className="meta-row">
            <span className="meta-key">Source Path</span>
            <span className="meta-val mono selectable">
              {skill.origin.sourcePath}
            </span>
          </div>
        )}
        {skill.origin.type === "custom" && (
          <div className="meta-row">
            <span className="meta-key">Source</span>
            <span className="meta-val">Created locally in ez skills</span>
          </div>
        )}
        <div className="meta-row">
          <span className="meta-key">Installed</span>
          <span className="meta-val">{formatRelativeTime(skill.installedAt)}</span>
        </div>
        <div className="meta-row">
          <span className="meta-key">Checked</span>
          <span className="meta-val">
            {formatRelativeTime(skill.lastCheckedAt)}
          </span>
        </div>
      </div>

      <div className="meta-group">
        <div className="meta-group-title">Availability</div>
        <div className="meta-row">
          <span className="meta-key">Profile</span>
          <span className="meta-val">
            <span className="chip">{profile?.name ?? skill.profileId}</span>
          </span>
        </div>
        {skill.group && (
          <div className="meta-row">
            <span className="meta-key">Folder</span>
            <span className="meta-val">
              <span className="chip">{skill.group}</span>
            </span>
          </div>
        )}
        <div className="meta-row">
          <span className="meta-key">Scope</span>
          <span className="meta-val">
            {formatScopeLabel(skill.scope, state.harnesses)?.full ??
              "All enabled harnesses"}
          </span>
        </div>
        <div className="meta-row">
          <span className="meta-key">Live in</span>
          <div className="chip-list">
            {liveHarnesses.length === 0 ? (
              <span style={{ color: "var(--label-tertiary)" }}>
                Inactive (switch to {profile?.name ?? "its profile"} to activate)
              </span>
            ) : (
              liveHarnesses.map((h) => (
                <span key={h.id} className="chip">
                  <span className="chip-dot" />
                  {h.name}
                </span>
              ))
            )}
          </div>
        </div>
      </div>

      <div className="meta-group">
        <div className="meta-group-title">
          Files ({files.length} · {formatBytes(totalBytes)})
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
          {files.map((f) => (
            <button
              key={f.relativePath}
              type="button"
              className="file-tree-item"
              onClick={() => onSelectFile(f.relativePath)}
            >
              <FileText size={13} strokeWidth={1.5} style={{ color: "var(--label-tertiary)" }} />
              <span className="file-tree-name mono">{f.relativePath}</span>
              <span style={{ font: "var(--text-subheadline)", color: "var(--label-tertiary)" }}>
                {formatBytes(f.sizeBytes)}
              </span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
};

// ─── Updates & Diff Sub-component ────────────────────────────────────────────

const UpdatesTab: React.FC<{
  skill: Skill;
  updateResult: UpdateCheckResult | null;
  checkingUpdate: boolean;
  applyingUpdate: boolean;
  diffMode: "upstream" | "local";
  localDiffs: FileDiff[];
  activeDiffFile: string | null;
  onChangeDiffMode: (mode: "upstream" | "local") => void;
  onSelectDiffFile: (path: string | null) => void;
  onCheckUpdate: () => void;
  onApplyUpdate: () => void;
  onSaveCopyAndUpdate: () => void;
}> = ({
  skill,
  updateResult,
  checkingUpdate,
  applyingUpdate,
  diffMode,
  localDiffs,
  activeDiffFile,
  onChangeDiffMode,
  onSelectDiffFile,
  onCheckUpdate,
  onApplyUpdate,
  onSaveCopyAndUpdate,
}) => {
  if (skill.origin.type === "custom") {
    return (
      <div className="empty-state">
        <CheckCircle2 size={28} strokeWidth={1.3} className="empty-state-icon" />
        <h3 className="empty-state-title">Custom skill</h3>
        <p className="empty-state-body">
          This skill was created locally and has no upstream origin to check.
        </p>
      </div>
    );
  }

  const diffs = diffMode === "local" ? localDiffs : updateResult?.diffs ?? [];
  const filteredDiffs = activeDiffFile
    ? diffs.filter((d) => d.path === activeDiffFile)
    : diffs;

  return (
    <div style={{ display: "flex", flexDirection: "column", flex: 1, minHeight: 0 }}>
      {/* Conflict Banner when locally modified */}
      {skill.locallyModified && updateResult?.hasUpdate && (
        <div className="conflict-banner">
          <AlertTriangle
            size={16}
            strokeWidth={1.8}
            style={{ color: "var(--amber-text)", flexShrink: 0, marginTop: 1 }}
          />
          <div className="conflict-banner-body">
            <span className="conflict-banner-title">
              Local customizations will be overwritten
            </span>
            <span className="conflict-banner-text">
              You edited this skill locally. Save a copy before updating if you want to keep your changes.
            </span>
            <div style={{ display: "flex", gap: 6, marginTop: 4 }}>
              <button
                type="button"
                className="btn btn-bordered btn-sm"
                onClick={onSaveCopyAndUpdate}
              >
                Save Copy & Update
              </button>
              <button
                type="button"
                className="btn btn-bordered btn-sm"
                onClick={() =>
                  onChangeDiffMode(diffMode === "local" ? "upstream" : "local")
                }
              >
                {diffMode === "local" ? "Show Upstream Diff" : "View My Changes"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Version bar */}
      <div className="update-version-bar">
        <div className="version-refs">
          {updateResult ? (
            <>
              <span>{updateResult.currentRef ?? "installed"}</span>
              {updateResult.latestRef && (
                <>
                  <ArrowRight size={12} style={{ color: "var(--label-tertiary)" }} />
                  <span style={{ color: updateResult.hasUpdate ? "var(--accent)" : undefined }}>
                    {updateResult.latestRef}
                  </span>
                </>
              )}
            </>
          ) : (
            <span style={{ color: "var(--label-secondary)" }}>
              Last checked: {formatRelativeTime(skill.lastCheckedAt)}
            </span>
          )}
        </div>
        <button
          type="button"
          className="btn btn-bordered btn-sm"
          disabled={checkingUpdate}
          onClick={onCheckUpdate}
        >
          <RefreshCw size={12} strokeWidth={1.7} className={checkingUpdate ? "spin" : ""} />
          {checkingUpdate ? "Checking…" : "Check Now"}
        </button>
      </div>

      {/* Error */}
      {updateResult?.error && (
        <div
          className="conflict-banner"
          style={{
            background: "var(--red-tint)",
            boxShadow: "inset 3px 0 0 var(--red)",
          }}
        >
          <AlertTriangle size={15} style={{ color: "var(--red-text)", flexShrink: 0 }} />
          <span className="conflict-banner-text">{updateResult.error}</span>
        </div>
      )}

      {/* File pills */}
      {diffs.length > 0 && (
        <div className="file-pills">
          <button
            type="button"
            className={`file-pill ${activeDiffFile === null ? "active" : ""}`}
            onClick={() => onSelectDiffFile(null)}
          >
            All ({diffs.length})
          </button>
          {diffs.map((d) => (
            <button
              key={d.path}
              type="button"
              className={`file-pill ${activeDiffFile === d.path ? "active" : ""}`}
              onClick={() =>
                onSelectDiffFile(activeDiffFile === d.path ? null : d.path)
              }
            >
              <span>{d.path}</span>
              {d.additions > 0 && (
                <span className="diff-add-count">+{d.additions}</span>
              )}
              {d.deletions > 0 && (
                <span className="diff-del-count">−{d.deletions}</span>
              )}
            </button>
          ))}
        </div>
      )}

      {/* Diff body */}
      {filteredDiffs.length === 0 ? (
        <div className="empty-state">
          <CheckCircle2 size={28} strokeWidth={1.3} className="empty-state-icon" />
          <h3 className="empty-state-title">
            {updateResult
              ? updateResult.hasUpdate
                ? "Commit changed (no text diff)"
                : "Up to date"
              : "Check for upstream updates"}
          </h3>
          <p className="empty-state-body">
            {updateResult
              ? "Compare against the saved origin to inspect any changes before applying."
              : "Click Check Now to fetch the latest version from origin and view the diff."}
          </p>
        </div>
      ) : (
        <div className="diff">
          {filteredDiffs.map((fileDiff) => (
            <div key={fileDiff.path}>
              <div className="diff-file-header">
                <span>{fileDiff.path}</span>
                <span style={{ display: "inline-flex", gap: 6 }}>
                  {fileDiff.additions > 0 && (
                    <span className="diff-add-count">+{fileDiff.additions}</span>
                  )}
                  {fileDiff.deletions > 0 && (
                    <span className="diff-del-count">−{fileDiff.deletions}</span>
                  )}
                </span>
              </div>
              {fileDiff.hunks.map((hunk, hIdx) => (
                <div key={hIdx}>
                  <div className="diff-hunk">{hunk.header}</div>
                  {hunk.lines.map((line, lIdx) => (
                    <div
                      key={lIdx}
                      className={`diff-line ${
                        line.kind === "add"
                          ? "add"
                          : line.kind === "delete"
                          ? "del"
                          : ""
                      }`}
                    >
                      <span className="ln">{line.oldLine ?? ""}</span>
                      <span className="ln">{line.newLine ?? ""}</span>
                      <span className="sign">
                        {line.kind === "add"
                          ? "+"
                          : line.kind === "delete"
                          ? "−"
                          : " "}
                      </span>
                      <span className="code">{line.content || " "}</span>
                    </div>
                  ))}
                </div>
              ))}
            </div>
          ))}
        </div>
      )}

      {/* Footer Apply button */}
      {updateResult?.hasUpdate && (
        <div className="inspector-footer">
          <span style={{ font: "var(--text-subheadline)", color: "var(--label-secondary)" }}>
            {updateResult.filesChanged} {updateResult.filesChanged === 1 ? "file" : "files"} ·{" "}
            <span className="diff-add-count">+{updateResult.additions}</span>{" "}
            <span className="diff-del-count">−{updateResult.deletions}</span>
          </span>
          <button
            type="button"
            className={skill.locallyModified ? "btn btn-destructive btn-sm" : "btn btn-primary btn-sm"}
            disabled={applyingUpdate}
            onClick={onApplyUpdate}
          >
            {applyingUpdate
              ? "Updating…"
              : skill.locallyModified
              ? "Overwrite & Update"
              : "Apply Update"}
          </button>
        </div>
      )}
    </div>
  );
};
