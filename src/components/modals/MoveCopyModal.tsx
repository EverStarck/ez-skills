import React, { useState } from "react";
import type { AppState, Skill, SkillScope } from "../../types";
import { ScopePicker } from "../ScopePicker";
import { ModalShell } from "./ModalShell";

export const MoveCopyModal: React.FC<{
  state: AppState;
  skill: Skill;
  initialMode: "move" | "copy";
  onClose: () => void;
  onCommit: (
    mode: "move" | "copy",
    targetProfileId: string,
    targetScope: SkillScope
  ) => Promise<void>;
}> = ({ state, skill, initialMode, onClose, onCommit }) => {
  const [mode, setMode] = useState<"move" | "copy">(initialMode);
  const [targetProfileId, setTargetProfileId] = useState(
    state.profiles.find((p) => p.id !== skill.profileId)?.id ?? skill.profileId
  );
  const [scope, setScope] = useState<SkillScope>(skill.scope);
  const [busy, setBusy] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await onCommit(mode, targetProfileId, scope);
      onClose();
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
          <h2 className="sheet-title">
            {mode === "move" ? "Move" : "Copy"} "{skill.name}"
          </h2>
        </div>

        <div className="sheet-body">
          <div className="segmented full" role="tablist">
            <button
              type="button"
              className={`segmented-item ${mode === "move" ? "active" : ""}`}
              onClick={() => setMode("move")}
            >
              Move
            </button>
            <button
              type="button"
              className={`segmented-item ${mode === "copy" ? "active" : ""}`}
              onClick={() => setMode("copy")}
            >
              Copy
            </button>
          </div>

          <div className="form-row">
            <label className="form-label">Profile</label>
            <select
              className="select-input"
              value={targetProfileId}
              onChange={(e) => setTargetProfileId(e.target.value)}
            >
              {state.profiles.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                  {p.id === skill.profileId ? " (current)" : ""}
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
            {mode === "move" ? "Move" : "Copy"}
          </button>
        </div>
      </form>
    </ModalShell>
  );
};
