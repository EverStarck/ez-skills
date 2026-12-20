import React from "react";
import { AlertTriangle, ArrowRight, CheckCircle2, RefreshCw } from "lucide-react";
import type { FileDiff, Skill, UpdateCheckResult } from "../../types";
import { formatRelativeTime } from "../../utils";
import { DiffViewer } from "../DiffViewer";

interface UpdatesTabProps {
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
}

export const UpdatesTab: React.FC<UpdatesTabProps> = ({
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
              You edited this skill locally. Save a copy before updating if you
              want to keep your changes.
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

      <div className="update-version-bar">
        <div className="version-refs">
          {updateResult ? (
            <>
              <span>{updateResult.currentRef ?? "installed"}</span>
              {updateResult.latestRef && (
                <>
                  <ArrowRight
                    size={12}
                    style={{ color: "var(--label-tertiary)" }}
                  />
                  <span
                    style={{
                      color: updateResult.hasUpdate ? "var(--accent)" : undefined,
                    }}
                  >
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
          <RefreshCw
            size={12}
            strokeWidth={1.7}
            className={checkingUpdate ? "spin" : ""}
          />
          {checkingUpdate ? "Checking…" : "Check Now"}
        </button>
      </div>

      {updateResult?.error && (
        <div
          className="conflict-banner"
          style={{
            background: "var(--red-tint)",
            boxShadow: "inset 3px 0 0 var(--red)",
          }}
        >
          <AlertTriangle
            size={15}
            style={{ color: "var(--red-text)", flexShrink: 0 }}
          />
          <span className="conflict-banner-text">{updateResult.error}</span>
        </div>
      )}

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
        <DiffViewer diffs={filteredDiffs} />
      )}

      {updateResult?.hasUpdate && (
        <div className="inspector-footer">
          <span
            style={{
              font: "var(--text-subheadline)",
              color: "var(--label-secondary)",
            }}
          >
            {updateResult.filesChanged}{" "}
            {updateResult.filesChanged === 1 ? "file" : "files"} ·{" "}
            <span className="diff-add-count">+{updateResult.additions}</span>{" "}
            <span className="diff-del-count">−{updateResult.deletions}</span>
          </span>
          <button
            type="button"
            className={
              skill.locallyModified
                ? "btn btn-destructive btn-sm"
                : "btn btn-primary btn-sm"
            }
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
