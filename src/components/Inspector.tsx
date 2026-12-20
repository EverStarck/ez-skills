import React, { useEffect, useState } from "react";
import { Maximize2, Minimize2 } from "lucide-react";
import { api } from "../api";
import type {
  AppState,
  FileDiff,
  Skill,
  SkillFileEntry,
  SkillVersion,
  UpdateCheckResult,
} from "../types";
import { originBadgeInfo } from "../utils";
import { CustomizeTab } from "./inspector/CustomizeTab";
import { HistoryTab } from "./inspector/HistoryTab";
import { OverviewTab } from "./inspector/OverviewTab";
import { UpdatesTab } from "./inspector/UpdatesTab";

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
  const [copiedSha, setCopiedSha] = useState(false);
  const [activeDiffFile, setActiveDiffFile] = useState<string | null>(null);
  const [diffMode, setDiffMode] = useState<"upstream" | "local">("upstream");
  const [localDiffs, setLocalDiffs] = useState<FileDiff[]>([]);

  const [versions, setVersions] = useState<SkillVersion[]>([]);
  const [selectedVersionId, setSelectedVersionId] = useState<string | null>(null);
  const [versionDiffs, setVersionDiffs] = useState<FileDiff[]>([]);
  const [compareToCurrent, setCompareToCurrent] = useState(false);
  const [restoringVersion, setRestoringVersion] = useState(false);

  const isDirty = fileContent !== savedContent;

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

  useEffect(() => {
    if (!skill || tab !== "updates" || diffMode !== "local") return;
    api
      .localDiff(skill.id)
      .then(setLocalDiffs)
      .catch(() => setLocalDiffs([]));
  }, [skill?.id, tab, diffMode, skill?.locallyModified]);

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
        const content = await api
          .readSkillFile(skill.id, activeFile)
          .catch(() => "");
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

  const handleCreateFile = async (name: string) => {
    if (!skill) return;
    await api.writeSkillFile(skill.id, name, "");
    const list = await api.listSkillFiles(skill.id);
    setFiles(list);
    setActiveFile(name);
    await onSkillMutated(`Created ${name}`);
  };

  const handleRevertAll = async () => {
    if (!skill) return;
    await api.revertLocalChanges(skill.id);
    const list = await api.listSkillFiles(skill.id);
    setFiles(list);
    if (activeFile) {
      const content = await api
        .readSkillFile(skill.id, activeFile)
        .catch(() => "");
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
      <div className="inspector-header">
        <div className="inspector-title-row">
          <h2 className="inspector-title selectable">{skill.name}</h2>
          <button
            type="button"
            className="icon-btn icon-btn-sm"
            title={
              expanded ? "Restore Inspector (⇧⌘E)" : "Expand to Sheet (⇧⌘E)"
            }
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
          <span
            className="origin-badge"
            title={originBadgeInfo(skill.origin).tooltip}
          >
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
          {(["overview", "customize", "history", "updates"] as const).map(
            (t) => (
              <button
                key={t}
                type="button"
                role="tab"
                aria-selected={tab === t}
                className={`segmented-item ${tab === t ? "active" : ""}`}
                onClick={() => onChangeTab(t)}
              >
                {t[0].toUpperCase() + t.slice(1)}
                {t === "updates" && skill.updateAvailable && (
                  <span className="segment-dot" />
                )}
              </button>
            )
          )}
        </div>
      </div>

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
          <CustomizeTab
            skill={skill}
            files={files}
            activeFile={activeFile}
            fileContent={fileContent}
            isDirty={isDirty}
            saving={saving}
            commitMessage={commitMessage}
            onSelectFile={setActiveFile}
            onChangeContent={setFileContent}
            onChangeCommitMessage={setCommitMessage}
            onCreateFile={handleCreateFile}
            onSaveFile={handleSaveFile}
            onRevertAll={handleRevertAll}
          />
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
