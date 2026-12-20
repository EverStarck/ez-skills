import React from "react";
import { Check } from "lucide-react";
import type { Harness, SkillScope } from "../types";
import { scopeHarnessIds } from "../utils";
import { HarnessIcon } from "./HarnessIcon";

interface ScopePickerProps {
  harnesses: Harness[];
  value: SkillScope;
  onChange: (scope: SkillScope) => void;
}

export const ScopePicker: React.FC<ScopePickerProps> = ({
  harnesses,
  value,
  onChange,
}) => {
  const visibleHarnesses = harnesses.filter(
    (h) => h.installed || h.enabled || h.custom
  );
  const isGlobal = value.type === "global";
  const selectedIds = new Set(scopeHarnessIds(value));

  const switchToSpecific = () => {
    if (!isGlobal) return;
    const defaults = visibleHarnesses
      .filter((h) => h.enabled)
      .map((h) => h.id);
    onChange({
      type: "harnesses",
      harnessIds:
        defaults.length > 0
          ? defaults
          : visibleHarnesses.slice(0, 1).map((h) => h.id),
    });
  };

  const toggleHarness = (id: string) => {
    const next = new Set(selectedIds);
    if (next.has(id)) {
      next.delete(id);
    } else {
      next.add(id);
    }
    const arr = Array.from(next);
    if (arr.length === 1) {
      onChange({ type: "harness", harnessId: arr[0] });
    } else {
      onChange({ type: "harnesses", harnessIds: arr });
    }
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      <div className="segmented sm full" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={isGlobal}
          className={`segmented-item ${isGlobal ? "active" : ""}`}
          onClick={() => onChange({ type: "global" })}
        >
          Global (All Harnesses)
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={!isGlobal}
          className={`segmented-item ${!isGlobal ? "active" : ""}`}
          onClick={switchToSpecific}
        >
          Selected Harnesses
        </button>
      </div>

      {!isGlobal && (
        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            gap: 6,
            padding: "8px",
            borderRadius: "var(--radius-md)",
            background: "var(--bg-control-sunken)",
          }}
        >
          {visibleHarnesses.map((h) => {
            const active = selectedIds.has(h.id);
            return (
              <button
                key={h.id}
                type="button"
                onClick={() => toggleHarness(h.id)}
                style={{
                  height: 24,
                  padding: "0 9px",
                  borderRadius: "var(--radius-pill)",
                  border: "none",
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 5,
                  font: "var(--text-callout)",
                  fontWeight: 500,
                  background: active
                    ? "var(--accent-tint-strong)"
                    : "var(--bg-control)",
                  color: active ? "var(--accent)" : "var(--label-secondary)",
                  boxShadow: active
                    ? "inset 0 0 0 1px var(--accent)"
                    : "inset 0 0 0 var(--hairline-w) var(--border-control)",
                  transition:
                    "background var(--dur-instant) var(--ease-standard), color var(--dur-instant) var(--ease-standard)",
                }}
              >
                {active ? (
                  <Check size={12} strokeWidth={2.4} />
                ) : (
                  <HarnessIcon id={h.id} name={h.name} size={13} />
                )}
                <span>{h.name}</span>
              </button>
            );
          })}
          {selectedIds.size === 0 && (
            <span
              style={{
                width: "100%",
                font: "var(--text-subheadline)",
                color: "var(--amber-text)",
                marginTop: 2,
              }}
            >
              Select at least one harness to link this skill.
            </span>
          )}
        </div>
      )}
    </div>
  );
};
