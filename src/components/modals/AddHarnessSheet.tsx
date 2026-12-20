import React, { useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import { FolderOpen } from "lucide-react";
import { ModalShell } from "./ModalShell";

export const AddHarnessSheet: React.FC<{
  onClose: () => void;
  onAdd: (name: string, skillsDir: string) => Promise<void>;
}> = ({ onClose, onAdd }) => {
  const [name, setName] = useState("");
  const [skillsDir, setSkillsDir] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const handleBrowse = async () => {
    try {
      const selected = await open({ directory: true, multiple: false });
      if (typeof selected === "string") setSkillsDir(selected);
    } catch {
      // cancelled
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !skillsDir.trim()) {
      setError("Name and skills directory are required");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await onAdd(name.trim(), skillsDir.trim());
      onClose();
    } catch (err) {
      setError(String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <ModalShell onClose={onClose}>
      <form
        className="sheet sm"
        role="dialog"
        aria-modal="true"
        onSubmit={handleSubmit}
      >
        <div className="sheet-header">
          <h2 className="sheet-title">Add Custom Harness</h2>
        </div>

        <div className="sheet-body">
          <div className="form-row">
            <label className="form-label">Harness name</label>
            <input
              type="text"
              className="text-input"
              autoFocus
              placeholder="e.g. Amp, Copilot, My Agent"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </div>
          <div className="form-row">
            <label className="form-label">Skills folder</label>
            <div className="input-row">
              <input
                type="text"
                className="text-input mono"
                placeholder="~/.my-agent/skills"
                value={skillsDir}
                onChange={(e) => setSkillsDir(e.target.value)}
              />
              <button
                type="button"
                className="btn btn-bordered"
                onClick={handleBrowse}
              >
                <FolderOpen size={14} strokeWidth={1.6} />
              </button>
            </div>
          </div>
          {error && (
            <div style={{ color: "var(--red-text)", font: "var(--text-callout)" }}>
              {error}
            </div>
          )}
        </div>

        <div className="sheet-footer">
          <button
            type="button"
            className="btn btn-bordered"
            disabled={busy}
            onClick={onClose}
          >
            Cancel
          </button>
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {busy ? "Adding…" : "Add Harness"}
          </button>
        </div>
      </form>
    </ModalShell>
  );
};
