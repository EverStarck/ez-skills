import React from "react";
import { Check, Copy, FileText } from "lucide-react";
import type { AppState, Skill, SkillFileEntry } from "../../types";
import {
  formatBytes,
  formatRelativeTime,
  formatScopeLabel,
  getEffectiveProfileId,
  scopeMatchesHarness,
} from "../../utils";

interface OverviewTabProps {
  state: AppState;
  skill: Skill;
  files: SkillFileEntry[];
  copiedSha: boolean;
  onCopySha: (sha: string) => void;
  onToggleEnabled: (enabled: boolean) => void;
  onSelectFile: (rel: string) => void;
}

export const OverviewTab: React.FC<OverviewTabProps> = ({
  state,
  skill,
  files,
  copiedSha,
  onCopySha,
  onToggleEnabled,
  onSelectFile,
}) => {
  const profile = state.profiles.find((p) => p.id === skill.profileId);

  const liveHarnesses = state.harnesses.filter((h) => {
    if (!h.enabled || !skill.enabled) return false;
    const effPid = getEffectiveProfileId(state, h.id);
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
                    onClick={() =>
                      onCopySha(
                        skill.origin.type === "git"
                          ? skill.origin.commitSha ?? ""
                          : ""
                      )
                    }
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
              <FileText
                size={13}
                strokeWidth={1.5}
                style={{ color: "var(--label-tertiary)" }}
              />
              <span className="file-tree-name mono">{f.relativePath}</span>
              <span
                style={{
                  font: "var(--text-subheadline)",
                  color: "var(--label-tertiary)",
                }}
              >
                {formatBytes(f.sizeBytes)}
              </span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
};
