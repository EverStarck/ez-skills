import React, { useMemo, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import type { Profile, Skill } from "../../../types";
import { HarnessIcon } from "../../HarnessIcon";
import { DEMO_HARNESSES, profileColorValue } from "../steps";
import {
  KeycapCombo,
  sleep,
  spring,
  useOnboardingReducedMotion,
  useStageLoop,
} from "../useStageLoop";

interface ProfilesStageProps {
  active: boolean;
  profiles: Profile[];
  skills: Skill[];
  shownHarnesses: { id: string; name: string }[];
  mod: string;
}

const CANNED_PROFILES = [
  { id: "demo-default", name: "Default", color: "blue" },
  { id: "demo-work", name: "Work", color: "green" },
  { id: "demo-writing", name: "Writing", color: "purple" },
];

const CANNED_SKILLS: string[][] = [
  ["code-review", "commit-msg", "refactor-safe"],
  ["api-design", "sql-perf", "pr-checklist"],
  ["clarity-edit", "release-notes", "docs-lint"],
];

export const ProfilesStage: React.FC<ProfilesStageProps> = ({
  active,
  profiles,
  skills,
  shownHarnesses,
  mod,
}) => {
  const reducedMotion = useOnboardingReducedMotion();

  const items = useMemo(() => {
    const base = profiles.slice(0, 3).map((p) => ({
      id: p.id,
      name: p.name,
      color: p.color,
    }));
    while (base.length < 3) {
      base.push(CANNED_PROFILES[base.length]);
    }
    return base;
  }, [profiles]);

  const rowsByIdx = useMemo(() => {
    return items.map((item, idx) => {
      const real = skills
        .filter((s) => s.profileId === item.id)
        .slice(0, 3)
        .map((s) => s.name);
      return real.length >= 3 ? real : CANNED_SKILLS[idx];
    });
  }, [items, skills]);

  const overrideHarness = shownHarnesses[0] ?? DEMO_HARNESSES[0];

  const [activeIdx, setActiveIdx] = useState(reducedMotion ? 1 : 0);
  const [keyPressed, setKeyPressed] = useState(false);
  const [showSwitched, setShowSwitched] = useState(false);
  const [showOverride, setShowOverride] = useState(reducedMotion);

  useStageLoop(
    active,
    async (_loopIdx, signal) => {
      const sequence = [1, 2, 0];
      for (let beat = 0; beat < sequence.length; beat++) {
        const nextIdx = sequence[beat];
        setKeyPressed(true);
        await sleep(95, signal);
        setKeyPressed(false);
        await sleep(60, signal);
        setActiveIdx(nextIdx);
        setShowSwitched(true);
        if (beat === 1) {
          setShowOverride(true);
        }
        await sleep(740, signal);
        setShowSwitched(false);
        await sleep(480, signal);
      }
    },
    3,
    600
  );

  const activeRows = rowsByIdx[activeIdx];
  const overrideProfileName = items[1]?.name ?? "Work";

  return (
    <div className="wg-stage-canvas wg-s3">
      <div className="wg-s3-key-col">
        <motion.div
          animate={
            !reducedMotion && keyPressed
              ? { y: 1.5, scale: 0.96 }
              : { y: 0, scale: 1 }
          }
          transition={spring.snappy}
        >
          <KeycapCombo mod={mod} keyLabel={String(activeIdx + 1)} size="lg" />
        </motion.div>
      </div>

      <div className="wg-s3-center">
        <div className="wg-s3-segmented" role="presentation">
          {items.map((item, idx) => {
            const isActive = idx === activeIdx;
            return (
              <div
                key={item.id}
                className={`wg-s3-seg-item ${isActive ? "active" : ""}`}
              >
                {isActive && (
                  <motion.span
                    layoutId="wg-profile-thumb"
                    className="wg-s3-thumb"
                    transition={reducedMotion ? { duration: 0 } : spring.snappy}
                  />
                )}
                <span
                  className="segment-dot"
                  style={{ background: profileColorValue(item.color) }}
                />
                <span style={{ overflow: "hidden", textOverflow: "ellipsis" }}>
                  {item.name}
                </span>
              </div>
            );
          })}
        </div>

        <div className="wg-card wg-s3-card">
          <AnimatePresence mode="popLayout" initial={false}>
            <motion.div
              key={activeIdx}
              initial={reducedMotion ? { opacity: 1 } : { opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={reducedMotion ? { opacity: 0 } : { opacity: 0, y: -6 }}
              transition={reducedMotion ? { duration: 0 } : spring.soft}
              style={{ display: "flex", flexDirection: "column", gap: 3 }}
            >
              {activeRows.map((name, idx) => (
                <motion.div
                  key={name}
                  className="wg-s3-skill"
                  initial={reducedMotion ? false : { opacity: 0, y: 4 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={
                    reducedMotion
                      ? { duration: 0 }
                      : { ...spring.soft, delay: idx * 0.03 }
                  }
                >
                  <span>{name}</span>
                  <span className="wg-s3-skill-meta">Active</span>
                </motion.div>
              ))}
            </motion.div>
          </AnimatePresence>

          <AnimatePresence>
            {showSwitched && !reducedMotion && (
              <motion.span
                className="status-pill live wg-s3-switched"
                initial={{ opacity: 0, scale: 0.94 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.14 }}
              >
                Switched · 1.2 ms
              </motion.span>
            )}
          </AnimatePresence>
        </div>
      </div>

      <div className="wg-s3-override-col">
        <motion.div
          className="wg-tile sm"
          animate={
            showOverride
              ? { boxShadow: "0 0 0 1.5px var(--amber), var(--shadow-popover)" }
              : {}
          }
          transition={{ duration: 0.2 }}
        >
          <HarnessIcon
            id={overrideHarness.id}
            name={overrideHarness.name}
            size={17}
          />
        </motion.div>
        <AnimatePresence>
          {showOverride && (
            <motion.span
              className="override-badge"
              initial={reducedMotion ? false : { opacity: 0, x: -6 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0 }}
              transition={reducedMotion ? { duration: 0 } : spring.soft}
            >
              {overrideProfileName}
            </motion.span>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
};
