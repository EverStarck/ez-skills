import React from "react";
import {
  CheckCircle2,
  GitCommitHorizontal,
  History,
  RotateCcw,
} from "lucide-react";
import type { FileDiff, SkillVersion } from "../../types";
import { formatRelativeTime } from "../../utils";
import { DiffViewer } from "../DiffViewer";

interface HistoryTabProps {
  versions: SkillVersion[];
  selectedVersionId: string | null;
  diffs: FileDiff[];
  compareToCurrent: boolean;
  restoring: boolean;
  onSelectVersion: (id: string) => void;
  onToggleCompare: (compareToCurrent: boolean) => void;
  onRestore: (id: string) => void;
}

export const HistoryTab: React.FC<HistoryTabProps> = ({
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
          Edits saved in Customize and upstream updates are automatically
          recorded as versions here.
        </p>
      </div>
    );
  }

  const headId = versions[0]?.id;
  const selected =
    versions.find((v) => v.id === selectedVersionId) ?? versions[0];
  const isHead = selected?.id === headId;

  return (
    <div style={{ display: "flex", flexDirection: "column", flex: 1, minHeight: 0 }}>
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
        <DiffViewer diffs={diffs} />
      )}
    </div>
  );
};
