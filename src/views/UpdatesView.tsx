import React from "react";
import { CheckCircle2, RefreshCw } from "lucide-react";
import type { AppState } from "../types";

export const UpdatesView: React.FC<{
  state: AppState;
  checking: boolean;
  onCheckAll: () => void;
  onSelectSkillForUpdate: (skillId: string) => void;
}> = ({ state, checking, onCheckAll, onSelectSkillForUpdate }) => {
  const skillsWithUpdates = state.skills.filter((s) => s.updateAvailable);

  return (
    <div>
      <div className="list-header">
        <div className="list-header-left">
          <h2 className="list-title">Updates</h2>
          <div className="list-subtitle">
            Skills with upstream changes from their saved origin
          </div>
        </div>
        <div className="list-header-right">
          <button
            type="button"
            className="btn btn-bordered btn-sm"
            disabled={checking}
            onClick={onCheckAll}
          >
            <RefreshCw
              size={12}
              strokeWidth={1.7}
              className={checking ? "spin" : ""}
            />
            {checking ? "Checking…" : "Check All"}
          </button>
        </div>
      </div>

      {skillsWithUpdates.length === 0 ? (
        <div className="empty-state">
          <CheckCircle2
            size={32}
            strokeWidth={1.25}
            className="empty-state-icon"
          />
          <h3 className="empty-state-title">Everything is up to date</h3>
          <p className="empty-state-body">
            Check your installed skills against their Git, URL, or local origins.
          </p>
          <button
            type="button"
            className="btn btn-bordered"
            disabled={checking}
            onClick={onCheckAll}
          >
            Check Again
          </button>
        </div>
      ) : (
        <div className="skill-list">
          {skillsWithUpdates.map((skill) => {
            const profile = state.profiles.find((p) => p.id === skill.profileId);
            return (
              <div
                key={skill.id}
                className="skill-row"
                onClick={() => onSelectSkillForUpdate(skill.id)}
              >
                <div className="skill-row-body">
                  <div className="skill-row-line1">
                    <span className="skill-row-name">{skill.name}</span>
                    {skill.locallyModified && (
                      <span className="modified-dot" title="Modified locally" />
                    )}
                    <span className="origin-badge">
                      {profile?.name ?? skill.profileId}
                    </span>
                  </div>
                  <div className="skill-row-desc">
                    {skill.latestRef
                      ? `Latest ref: ${skill.latestRef}`
                      : skill.description}
                  </div>
                </div>
                <button
                  type="button"
                  className="status-pill update"
                  onClick={(e) => {
                    e.stopPropagation();
                    onSelectSkillForUpdate(skill.id);
                  }}
                >
                  Review Diff
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
