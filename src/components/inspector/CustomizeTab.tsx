import React, { useRef, useState } from "react";
import { FileText, Plus, RotateCcw, Save } from "lucide-react";
import type { Skill, SkillFileEntry } from "../../types";

interface CustomizeTabProps {
  skill: Skill;
  files: SkillFileEntry[];
  activeFile: string;
  fileContent: string;
  isDirty: boolean;
  saving: boolean;
  commitMessage: string;
  onSelectFile: (rel: string) => void;
  onChangeContent: (val: string) => void;
  onChangeCommitMessage: (val: string) => void;
  onCreateFile: (name: string) => Promise<void>;
  onSaveFile: () => Promise<void>;
  onRevertAll: () => Promise<void>;
}

export const CustomizeTab: React.FC<CustomizeTabProps> = ({
  skill,
  files,
  activeFile,
  fileContent,
  isDirty,
  saving,
  commitMessage,
  onSelectFile,
  onChangeContent,
  onChangeCommitMessage,
  onCreateFile,
  onSaveFile,
  onRevertAll,
}) => {
  const [creatingFile, setCreatingFile] = useState(false);
  const [newFileName, setNewFileName] = useState("");
  const commitGuardRef = useRef(false);

  const commitNewFile = async () => {
    if (commitGuardRef.current) return;
    commitGuardRef.current = true;
    const trimmed = newFileName.trim();
    setCreatingFile(false);
    setNewFileName("");
    if (!trimmed) return;
    await onCreateFile(trimmed);
  };

  return (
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
              onClick={() => {
                commitGuardRef.current = false;
                setCreatingFile(true);
              }}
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
              onClick={() => onSelectFile(f.relativePath)}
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
              onBlur={() => void commitNewFile()}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  void commitNewFile();
                }
                if (e.key === "Escape") {
                  commitGuardRef.current = true;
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
            onChange={(e) => onChangeContent(e.target.value)}
            onKeyDown={(e) => {
              if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s") {
                e.preventDefault();
                void onSaveFile();
              }
            }}
          />
        </div>
      </div>

      <div className="customize-bar" style={{ flexWrap: "wrap", gap: 8 }}>
        <input
          type="text"
          className="text-input"
          style={{
            flex: 1,
            minWidth: 140,
            height: 24,
            font: "var(--text-callout)",
          }}
          placeholder="Version note (optional, e.g. tighten prompt)"
          value={commitMessage}
          onChange={(e) => onChangeCommitMessage(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && isDirty) {
              e.preventDefault();
              void onSaveFile();
            }
          }}
        />
        <div style={{ display: "flex", gap: 6 }}>
          {skill.locallyModified && skill.origin.type !== "custom" && (
            <button
              type="button"
              className="btn btn-bordered btn-sm"
              onClick={() => void onRevertAll()}
            >
              <RotateCcw size={12} strokeWidth={1.7} />
              Revert
            </button>
          )}
          <button
            type="button"
            className="btn btn-primary btn-sm"
            disabled={!isDirty || saving}
            onClick={() => void onSaveFile()}
          >
            <Save size={12} strokeWidth={1.8} />
            {saving ? "Saving…" : "Save"}
          </button>
        </div>
      </div>
    </div>
  );
};
