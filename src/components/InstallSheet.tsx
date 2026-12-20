import React, { useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import {
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  FilePlus2,
  Folder,
  FolderOpen,
  Github,
  Link,
  RefreshCw,
  XCircle,
} from "lucide-react";
import { api } from "../api";
import type {
  AppState,
  GitInspectResult,
  SkillScope,
} from "../types";
import { ScopePicker } from "./ScopePicker";

type SourceTab = "github" | "url" | "local" | "custom";

interface InstallSheetProps {
  state: AppState;
  defaultProfileId: string;
  defaultHarnessId?: string | null;
  onClose: () => void;
  onInstalled: (count: number, profileId: string) => Promise<void>;
}

export const InstallSheet: React.FC<InstallSheetProps> = ({
  state,
  defaultProfileId,
  defaultHarnessId,
  onClose,
  onInstalled,
}) => {
  const [sourceTab, setSourceTab] = useState<SourceTab>("github");
  const [gitSource, setGitSource] = useState("");
  const [gitBranch, setGitBranch] = useState("");
  const [gitSubpath, setGitSubpath] = useState("");
  const [showAdvanced, setShowAdvanced] = useState(false);

  const [inspecting, setInspecting] = useState(false);
  const [inspectResult, setInspectResult] = useState<GitInspectResult | null>(null);
  const [inspectError, setInspectError] = useState<string | null>(null);
  const [selectedSubpaths, setSelectedSubpaths] = useState<Set<string>>(new Set());
  const [candidateFilter, setCandidateFilter] = useState("");

  const [directUrl, setDirectUrl] = useState("");
  const [urlSlug, setUrlSlug] = useState("");

  const [localPath, setLocalPath] = useState("");

  const [customName, setCustomName] = useState("");
  const [customDesc, setCustomDesc] = useState("");

  const [profileId, setProfileId] = useState(defaultProfileId);
  const [scope, setScope] = useState<SkillScope>(
    defaultHarnessId
      ? { type: "harnesses", harnessIds: [defaultHarnessId] }
      : { type: "global" }
  );

  const [installing, setInstalling] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleInspectGit = async () => {
    const trimmed = gitSource.trim();
    if (!trimmed) return;
    setInspecting(true);
    setInspectError(null);
    setInspectResult(null);
    try {
      const res = await api.inspectGitSource(trimmed, gitBranch.trim() || null);
      setInspectResult(res);
      setSelectedSubpaths(new Set(res.candidates.map((c) => c.subpath)));
    } catch (e) {
      setInspectError(String(e));
    } finally {
      setInspecting(false);
    }
  };

  const handleBrowseFolder = async () => {
    try {
      const selected = await open({ directory: true, multiple: false });
      if (typeof selected === "string") {
        setLocalPath(selected);
      }
    } catch {
      // User cancelled or dialog unavailable
    }
  };

  const handleInstall = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInstalling(true);

    try {
      let installedCount = 0;

      if (sourceTab === "github") {
        if (!gitSource.trim()) {
          throw new Error("Enter a GitHub repo (owner/repo) or Git URL");
        }
        if (inspectResult && inspectResult.candidates.length > 0) {
          const chosen = inspectResult.candidates.filter((c) =>
            selectedSubpaths.has(c.subpath)
          );
          if (chosen.length === 0) {
            throw new Error("Select at least one skill to install");
          }
          const [installed] = await api.installGitSkillsBatch({
            source: inspectResult.repoUrl,
            branch: inspectResult.branch || gitBranch.trim() || null,
            subpaths: chosen.map((c) => c.subpath),
            profileId,
            scope,
          });
          installedCount = installed.length;
        } else {
          await api.installSkill({
            source: {
              type: "git",
              source: gitSource.trim(),
              branch: gitBranch.trim() || null,
              subpath: gitSubpath.trim() || null,
            },
            profileId,
            scope,
          });
          installedCount = 1;
        }
      } else if (sourceTab === "url") {
        if (!directUrl.trim()) throw new Error("Enter a raw SKILL.md URL");
        await api.installSkill({
          source: {
            type: "url",
            url: directUrl.trim(),
            slug: urlSlug.trim() || null,
          },
          profileId,
          scope,
        });
        installedCount = 1;
      } else if (sourceTab === "local") {
        if (!localPath.trim()) throw new Error("Choose a local skill folder");
        await api.installSkill({
          source: { type: "local", path: localPath.trim() },
          profileId,
          scope,
        });
        installedCount = 1;
      } else if (sourceTab === "custom") {
        if (!customName.trim()) throw new Error("Enter a name for your skill");
        await api.installSkill({
          source: {
            type: "custom",
            name: customName.trim(),
            description: customDesc.trim(),
          },
          profileId,
          scope,
        });
        installedCount = 1;
      }

      await onInstalled(installedCount, profileId);
      onClose();
    } catch (err) {
      setError(String(err));
    } finally {
      setInstalling(false);
    }
  };

  const installBtnLabel = () => {
    if (installing) return "Installing…";
    if (sourceTab === "github" && inspectResult && selectedSubpaths.size > 1) {
      return `Install ${selectedSubpaths.size}`;
    }
    if (sourceTab === "custom") return "Create Skill";
    return "Install";
  };

  return (
    <div className="backdrop">
      <form
        className="sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby="install-sheet-title"
        onSubmit={handleInstall}
      >
        <div className="sheet-header">
          <h2 id="install-sheet-title" className="sheet-title">
            Install Skill
          </h2>
        </div>

        <div className="sheet-body">
          {/* Source Segmented Control */}
          <div className="segmented full" role="tablist">
            {(
              [
                ["github", "GitHub / Git", Github],
                ["url", "Direct URL", Link],
                ["local", "Local Folder", Folder],
                ["custom", "New Custom", FilePlus2],
              ] as const
            ).map(([id, label, Icon]) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={sourceTab === id}
                className={`segmented-item ${sourceTab === id ? "active" : ""}`}
                onClick={() => {
                  setSourceTab(id);
                  setError(null);
                }}
              >
                <Icon size={13} strokeWidth={1.75} aria-hidden="true" />
                <span>{label}</span>
              </button>
            ))}
          </div>

          {sourceTab === "github" && (
            <>
              <div className="form-field">
                <label className="form-label">Repository or Git URL</label>
                <div className="input-row">
                  <input
                    type="text"
                    className="text-input mono"
                    autoFocus
                    placeholder="owner/repo or https://github.com/owner/repo"
                    value={gitSource}
                    onChange={(e) => {
                      setGitSource(e.target.value);
                      setInspectResult(null);
                      setInspectError(null);
                    }}
                  />
                  <button
                    type="button"
                    className="btn btn-bordered"
                    disabled={inspecting || !gitSource.trim()}
                    onClick={handleInspectGit}
                  >
                    {inspecting ? (
                      <RefreshCw size={13} className="spin" />
                    ) : (
                      "Inspect"
                    )}
                  </button>
                </div>
                {inspectResult && (
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: 6,
                      font: "var(--text-callout)",
                      color: "var(--green-text)",
                    }}
                  >
                    <CheckCircle2 size={13} />
                    <span>
                      Found {inspectResult.candidates.length}{" "}
                      {inspectResult.candidates.length === 1 ? "skill" : "skills"} in{" "}
                      {inspectResult.displayRepo} ({inspectResult.branch})
                    </span>
                  </div>
                )}
                {inspectError && (
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: 6,
                      font: "var(--text-callout)",
                      color: "var(--red-text)",
                    }}
                  >
                    <XCircle size={13} />
                    <span>{inspectError}</span>
                  </div>
                )}
              </div>

              {inspectResult && inspectResult.candidates.length > 0 && (
                <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                  {inspectResult.candidates.length > 1 && (
                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        gap: 8,
                      }}
                    >
                      <input
                        type="text"
                        className="text-input"
                        style={{ height: 24, font: "var(--text-callout)", maxWidth: 220 }}
                        placeholder="Filter skills…"
                        value={candidateFilter}
                        onChange={(e) => setCandidateFilter(e.target.value)}
                      />
                      <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                        <span
                          className="tabular"
                          style={{
                            font: "var(--text-subheadline)",
                            color: "var(--label-secondary)",
                          }}
                        >
                          {selectedSubpaths.size} of {inspectResult.candidates.length} selected
                        </span>
                        <button
                          type="button"
                          className="btn btn-plain btn-sm"
                          onClick={() =>
                            setSelectedSubpaths(
                              new Set(inspectResult.candidates.map((c) => c.subpath))
                            )
                          }
                        >
                          All
                        </button>
                        <button
                          type="button"
                          className="btn btn-plain btn-sm"
                          onClick={() => setSelectedSubpaths(new Set())}
                        >
                          None
                        </button>
                      </div>
                    </div>
                  )}
                  <div className="candidate-list">
                    {inspectResult.candidates
                      .filter((c) => {
                        const q = candidateFilter.trim().toLowerCase();
                        if (!q) return true;
                        return (
                          c.name.toLowerCase().includes(q) ||
                          c.description.toLowerCase().includes(q) ||
                          c.subpath.toLowerCase().includes(q)
                        );
                      })
                      .map((c) => {
                        const checked = selectedSubpaths.has(c.subpath);
                        return (
                          <label key={c.subpath || c.slug} className="candidate-row">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={(e) => {
                                const next = new Set(selectedSubpaths);
                                if (e.target.checked) next.add(c.subpath);
                                else next.delete(c.subpath);
                                setSelectedSubpaths(next);
                              }}
                            />
                            <div style={{ minWidth: 0 }}>
                              <div style={{ font: "var(--text-headline)" }}>{c.name}</div>
                              <div
                                style={{
                                  font: "var(--text-subheadline)",
                                  color: "var(--label-secondary)",
                                }}
                              >
                                {c.description || (c.subpath ? `/${c.subpath}` : "Root skill")}
                              </div>
                            </div>
                          </label>
                        );
                      })}
                  </div>
                </div>
              )}

              <div>
                <button
                  type="button"
                  className="btn btn-plain btn-sm"
                  style={{ paddingLeft: 2, color: "var(--label-secondary)" }}
                  onClick={() => setShowAdvanced((v) => !v)}
                >
                  {showAdvanced ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                  <span>Advanced (branch, subpath)</span>
                </button>
                {showAdvanced && (
                  <div style={{ display: "flex", flexDirection: "column", gap: 8, marginTop: 8 }}>
                    <div className="form-row">
                      <label className="form-label">Branch</label>
                      <input
                        type="text"
                        className="text-input mono"
                        placeholder="main (auto-detected if blank)"
                        value={gitBranch}
                        onChange={(e) => setGitBranch(e.target.value)}
                      />
                    </div>
                    <div className="form-row">
                      <label className="form-label">Subpath</label>
                      <input
                        type="text"
                        className="text-input mono"
                        placeholder="skills/my-skill"
                        value={gitSubpath}
                        onChange={(e) => setGitSubpath(e.target.value)}
                      />
                    </div>
                  </div>
                )}
              </div>
            </>
          )}

          {sourceTab === "url" && (
            <>
              <div className="form-field">
                <label className="form-label">Raw SKILL.md URL</label>
                <input
                  type="url"
                  className="text-input mono"
                  autoFocus
                  placeholder="https://raw.githubusercontent.com/.../SKILL.md"
                  value={directUrl}
                  onChange={(e) => setDirectUrl(e.target.value)}
                />
              </div>
              <div className="form-row">
                <label className="form-label">Folder slug</label>
                <input
                  type="text"
                  className="text-input mono"
                  placeholder="Optional (inferred from URL)"
                  value={urlSlug}
                  onChange={(e) => setUrlSlug(e.target.value)}
                />
              </div>
            </>
          )}

          {sourceTab === "local" && (
            <div className="form-field">
              <label className="form-label">Skill Folder or SKILL.md Path</label>
              <div className="input-row">
                <input
                  type="text"
                  className="text-input mono"
                  autoFocus
                  placeholder="/path/to/my-skill"
                  value={localPath}
                  onChange={(e) => setLocalPath(e.target.value)}
                />
                <button
                  type="button"
                  className="btn btn-bordered"
                  onClick={handleBrowseFolder}
                >
                  <FolderOpen size={14} strokeWidth={1.6} />
                  Choose…
                </button>
              </div>
            </div>
          )}

          {sourceTab === "custom" && (
            <>
              <div className="form-row">
                <label className="form-label">Name</label>
                <input
                  type="text"
                  className="text-input"
                  autoFocus
                  placeholder="Emil Design Polish"
                  value={customName}
                  onChange={(e) => setCustomName(e.target.value)}
                />
              </div>
              <div className="form-row">
                <label className="form-label">Description</label>
                <input
                  type="text"
                  className="text-input"
                  placeholder="When should the AI harness use this skill?"
                  value={customDesc}
                  onChange={(e) => setCustomDesc(e.target.value)}
                />
              </div>
            </>
          )}

          {/* Target Profile & Scope */}
          <div
            style={{
              paddingTop: 10,
              boxShadow: "inset 0 var(--hairline-w) 0 var(--separator)",
              display: "flex",
              flexDirection: "column",
              gap: 10,
            }}
          >
            <div className="form-row">
              <label className="form-label">Profile</label>
              <select
                className="select-input"
                value={profileId}
                onChange={(e) => setProfileId(e.target.value)}
              >
                {state.profiles.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="form-row" style={{ alignItems: "start" }}>
              <label className="form-label" style={{ paddingTop: 4 }}>
                Scope
              </label>
              <ScopePicker
                harnesses={state.harnesses}
                value={scope}
                onChange={setScope}
              />
            </div>
          </div>

          {error && (
            <div
              style={{
                padding: "8px 10px",
                borderRadius: "var(--radius-sm)",
                background: "var(--red-tint)",
                color: "var(--red-text)",
                font: "var(--text-callout)",
              }}
            >
              {error}
            </div>
          )}
        </div>

        <div className="sheet-footer">
          <button
            type="button"
            className="btn btn-bordered"
            disabled={installing}
            onClick={onClose}
          >
            Cancel
          </button>
          <button
            type="submit"
            className="btn btn-primary"
            disabled={installing}
          >
            {installBtnLabel()}
          </button>
        </div>
      </form>
    </div>
  );
};
