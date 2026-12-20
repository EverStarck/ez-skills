import React, { useState } from "react";
import { RefreshCw, ScanSearch } from "lucide-react";
import type { DiscoveredSkill, Profile } from "../types";

export const DiscoveredView: React.FC<{
  profiles: Profile[];
  discovered: DiscoveredSkill[];
  onRefresh: () => void;
  onImport: (item: DiscoveredSkill, profileId: string) => Promise<void>;
}> = ({ profiles, discovered, onRefresh, onImport }) => {
  const [targetProfileId, setTargetProfileId] = useState(
    profiles[0]?.id ?? "default"
  );
  const [importingKey, setImportingKey] = useState<string | null>(null);

  return (
    <div>
      <div className="list-header">
        <div className="list-header-left">
          <h2 className="list-title">Discovered</h2>
          <div className="list-subtitle">
            Unmanaged skills found in your AI harness directories
          </div>
        </div>
        <div className="list-header-right">
          <select
            className="select-input"
            style={{ width: 150, height: 24, font: "var(--text-callout)" }}
            value={targetProfileId}
            onChange={(e) => setTargetProfileId(e.target.value)}
          >
            {profiles.map((p) => (
              <option key={p.id} value={p.id}>
                Import to: {p.name}
              </option>
            ))}
          </select>
          <button
            type="button"
            className="btn btn-bordered btn-sm"
            onClick={onRefresh}
          >
            <RefreshCw size={12} strokeWidth={1.7} />
            Rescan
          </button>
        </div>
      </div>

      {discovered.length === 0 ? (
        <div className="empty-state">
          <ScanSearch
            size={32}
            strokeWidth={1.25}
            className="empty-state-icon"
          />
          <h3 className="empty-state-title">No unmanaged skills</h3>
          <p className="empty-state-body">
            Skills installed outside ez skills in Claude Code, Codex, Cursor, or
            OpenCode will appear here for one-click import.
          </p>
        </div>
      ) : (
        <div className="skill-list">
          {discovered.map((item) => {
            const key = `${item.harnessId}:${item.path}`;
            const busy = importingKey === key;
            return (
              <div key={key} className="skill-row">
                <div className="skill-row-body">
                  <div className="skill-row-line1">
                    <span className="skill-row-name">{item.name}</span>
                    <span className="origin-badge">{item.harnessName}</span>
                  </div>
                  <div
                    className="skill-row-desc"
                    style={{ font: "var(--text-mono-small)" }}
                  >
                    {item.path}
                  </div>
                </div>
                <button
                  type="button"
                  className="btn btn-bordered btn-sm"
                  disabled={busy}
                  onClick={async () => {
                    setImportingKey(key);
                    try {
                      await onImport(item, targetProfileId);
                    } finally {
                      setImportingKey(null);
                    }
                  }}
                >
                  {busy ? "Importing…" : "Import"}
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
