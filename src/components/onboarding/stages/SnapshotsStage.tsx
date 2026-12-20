import React, { useMemo, useState } from "react";
import {
  AnimatePresence,
  animate,
  motion,
  useMotionValue,
  useTransform,
} from "motion/react";
import { Check, Layers, RotateCcw, ShieldCheck } from "lucide-react";
import type { SetupSnapshotInfo } from "../../../types";
import {
  sleep,
  spring,
  useOnboardingReducedMotion,
  useStageLoop,
} from "../useStageLoop";

interface SnapshotsStageProps {
  active: boolean;
  savedSnapshots: SetupSnapshotInfo[];
  skillCount: number;
}

type Phase =
  | "live" // workspace as it is today
  | "saving" // "Save Setup" pressed, card lifts into the stack
  | "saved" // new snapshot bookmarked on the timeline
  | "backingUp" // "Start Fresh" pressed, initial backup captured first
  | "cleared" // workspace at 0 skills, backup protected
  | "restoring" // "Restore" pressed on the backup row
  | "restored"; // workspace back to its original state

const PHASE_ORDER: Phase[] = [
  "live",
  "saving",
  "saved",
  "backingUp",
  "cleared",
  "restoring",
  "restored",
];

const at = (phase: Phase, min: Phase) =>
  PHASE_ORDER.indexOf(phase) >= PHASE_ORDER.indexOf(min);

const GRID_CELLS = 24;
const FALLBACK_SNAPSHOT = {
  id: "demo-work",
  name: "Work Setup",
  meta: "12 skills",
};

const formatSkills = (n: number) => `${n} ${n === 1 ? "skill" : "skills"}`;

export const SnapshotsStage: React.FC<SnapshotsStageProps> = ({
  active,
  savedSnapshots,
  skillCount,
}) => {
  const reducedMotion = useOnboardingReducedMotion();
  const demoCount = skillCount > 0 ? skillCount : 12;

  // Newest first, at most two real rows so the timeline never clips.
  const existingRows = useMemo(() => {
    if (savedSnapshots.length === 0) return [FALLBACK_SNAPSHOT];
    return [...savedSnapshots]
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, 2)
      .map((s) => ({
        id: s.id,
        name: s.name,
        meta: formatSkills(s.managedSkillsCount),
      }));
  }, [savedSnapshots]);

  const [phase, setPhase] = useState<Phase>(reducedMotion ? "restored" : "live");
  const [pressed, setPressed] = useState(false);

  const countVal = useMotionValue(demoCount);
  const countText = useTransform(countVal, (v) => String(Math.round(v)));

  useStageLoop(
    active,
    async (_loopIdx, signal) => {
      setPhase("live");
      countVal.set(demoCount);
      await sleep(420, signal);

      // 1. Save the current setup: the card lifts into the stack.
      setPressed(true);
      await sleep(110, signal);
      setPressed(false);
      setPhase("saving");
      await sleep(360, signal);
      setPhase("saved");
      await sleep(900, signal);

      // 2. Start fresh: an initial backup is captured before anything is cleared.
      setPressed(true);
      await sleep(110, signal);
      setPressed(false);
      setPhase("backingUp");
      await sleep(520, signal);
      setPhase("cleared");
      const down = animate(countVal, 0, { duration: 0.42, ease: [0.2, 0, 0, 1] });
      await sleep(1250, signal);
      down.stop();

      // 3. Restore the backup in one click.
      setPhase("restoring");
      await sleep(260, signal);
      setPhase("restored");
      const up = animate(countVal, demoCount, {
        duration: 0.5,
        ease: [0.2, 0, 0, 1],
      });
      await sleep(1500, signal);
      up.stop();
      countVal.set(demoCount);
    },
    3,
    500
  );

  const isEmpty = phase === "cleared" || phase === "restoring";
  const filledCells = isEmpty ? 0 : Math.min(demoCount, GRID_CELLS);
  const showNewSnap = at(phase, "saved");
  const showBackup = at(phase, "cleared");
  const backupSelected = at(phase, "restoring");
  const t = (tr: object) => (reducedMotion ? { duration: 0 } : tr);

  // Header action chip mirrors the button the user would press.
  const chip: { label: string; tone: string; icon?: React.ReactNode } =
    phase === "live" || phase === "saving"
      ? { label: "Save Setup", tone: "accent" }
      : phase === "saved" || phase === "backingUp"
      ? { label: "Start Fresh", tone: "amber" }
      : phase === "restored"
      ? { label: "Restored", tone: "green", icon: <Check size={10} strokeWidth={2.4} /> }
      : { label: "Empty", tone: "muted" };

  const caption =
    phase === "live"
      ? "Everything in sync"
      : phase === "saving" || phase === "saved"
      ? "Setup saved to timeline"
      : phase === "backingUp"
      ? "Backing up first…"
      : isEmpty
      ? "Started from scratch · backup kept"
      : "Restored from Initial Backup";

  return (
    <div className="wg-stage-canvas wg-s-snap">
      {/* Left: the live workspace with saved states stacked behind it */}
      <div className="wg-s-snap-stack">
        <motion.div
          className="wg-card wg-s-snap-layer back"
          animate={{ opacity: showNewSnap ? 0.55 : 0.35 }}
          transition={t({ duration: 0.3 })}
        />
        <div className="wg-card wg-s-snap-layer mid" />

        <AnimatePresence>
          {(phase === "saving" || phase === "backingUp") && !reducedMotion && (
            <motion.div
              key={`lift-${phase}`}
              className={`wg-card wg-s-snap-ghost ${
                phase === "backingUp" ? "backup" : ""
              }`}
              initial={{ y: 0, scale: 1, opacity: 0.9 }}
              animate={{ y: -14, scale: 0.94, opacity: 0 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.42, ease: [0.2, 0, 0, 1] }}
            />
          )}
          {phase === "restoring" && !reducedMotion && (
            <motion.div
              key="drop-restore"
              className="wg-card wg-s-snap-ghost backup"
              initial={{ y: -14, scale: 0.94, opacity: 0 }}
              animate={{ y: 0, scale: 1, opacity: 0.9 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.26, ease: [0.2, 0, 0, 1] }}
            />
          )}
        </AnimatePresence>

        <motion.div
          className="wg-card wg-s-snap-front"
          animate={
            !reducedMotion && phase === "saving"
              ? { y: [0, 2, 0], scale: [1, 0.985, 1] }
              : { y: 0, scale: 1 }
          }
          transition={t(spring.snappy)}
        >
          <div className="wg-s-snap-head">
            <span className="wg-s-snap-title">
              <Layers
                size={13}
                strokeWidth={1.75}
                style={{ color: "var(--label-secondary)" }}
              />
              Workspace
            </span>
            <motion.span
              className={`wg-s-snap-chip ${chip.tone}`}
              animate={
                !reducedMotion && pressed ? { scale: 0.92 } : { scale: 1 }
              }
              transition={spring.snappy}
            >
              <AnimatePresence mode="popLayout" initial={false}>
                <motion.span
                  key={chip.label}
                  className="wg-s-snap-chip-label"
                  initial={reducedMotion ? false : { opacity: 0, y: 4 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={reducedMotion ? { opacity: 0 } : { opacity: 0, y: -4 }}
                  transition={t(spring.snappy)}
                >
                  {chip.icon}
                  {chip.label}
                </motion.span>
              </AnimatePresence>
            </motion.span>
          </div>

          <div className="wg-s-snap-body">
            <div className="wg-s-snap-count">
              {reducedMotion ? (
                <span className="wg-s-snap-num">{demoCount}</span>
              ) : (
                <motion.span className="wg-s-snap-num">{countText}</motion.span>
              )}
              <span className="wg-s-snap-num-label">active skills</span>
            </div>

            <div className="wg-s-snap-grid" aria-hidden="true">
              {Array.from({ length: GRID_CELLS }, (_, i) => {
                const filled = i < filledCells;
                return (
                  <motion.span
                    key={i}
                    className={`wg-s-snap-cell ${filled ? "filled" : ""}`}
                    style={{
                      transitionDelay: reducedMotion
                        ? "0ms"
                        : `${Math.round(
                            (isEmpty ? GRID_CELLS - i : i) * (isEmpty ? 8 : 12)
                          )}ms`,
                    }}
                    animate={{ scale: filled ? 1 : 0.8 }}
                    transition={t({
                      duration: 0.22,
                      delay: isEmpty ? (GRID_CELLS - i) * 0.008 : i * 0.012,
                      ease: [0.2, 0, 0, 1],
                    })}
                  />
                );
              })}
            </div>
          </div>

          <div className="wg-s-snap-caption">
            <AnimatePresence mode="popLayout" initial={false}>
              <motion.span
                key={caption}
                className={`wg-s-snap-caption-text ${
                  isEmpty ? "amber" : phase === "restored" ? "green" : ""
                }`}
                initial={reducedMotion ? false : { opacity: 0, y: 3 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
                transition={t(spring.soft)}
              >
                {phase === "restored" && <RotateCcw size={10} strokeWidth={2.2} />}
                {caption}
              </motion.span>
            </AnimatePresence>
          </div>
        </motion.div>
      </div>

      {/* Right: snapshot timeline, newest on top */}
      <div className="wg-s-snap-timeline">
        <span className="wg-s-snap-eyebrow">Saved Setups</span>
        <div className="wg-s-snap-rail">
          <AnimatePresence initial={false}>
            {showBackup && (
              <motion.div
                key="initial-backup"
                layout={!reducedMotion}
                className={`wg-s-snap-row backup ${backupSelected ? "selected" : ""}`}
                initial={reducedMotion ? false : { opacity: 0, x: -8 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0 }}
                transition={t(spring.soft)}
              >
                <span className="wg-s-snap-node shield">
                  <ShieldCheck size={11} strokeWidth={2} />
                </span>
                <span className="wg-s-snap-row-name">Initial Backup</span>
                <motion.span
                  className={`wg-s-snap-row-action ${
                    phase === "restoring"
                      ? "restore"
                      : phase === "restored"
                      ? "current"
                      : "protected"
                  }`}
                  animate={
                    !reducedMotion && phase === "restoring"
                      ? { scale: [1, 0.9, 1] }
                      : { scale: 1 }
                  }
                  transition={{ duration: 0.22 }}
                >
                  {phase === "restoring" ? "Restore" : phase === "restored" ? "Current" : "Protected"}
                </motion.span>
              </motion.div>
            )}

            {showNewSnap && (
              <motion.div
                key="new-snap"
                layout={!reducedMotion}
                className="wg-s-snap-row"
                initial={reducedMotion ? false : { opacity: 0, x: -8 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0 }}
                transition={t(spring.soft)}
              >
                <span className="wg-s-snap-node accent" />
                <span className="wg-s-snap-row-name">Before Experiment</span>
                <span className="wg-s-snap-row-meta">Just now</span>
              </motion.div>
            )}

            {existingRows.map((row) => (
              <motion.div
                key={row.id}
                layout={!reducedMotion}
                className="wg-s-snap-row"
                transition={t(spring.soft)}
              >
                <span className="wg-s-snap-node" />
                <span className="wg-s-snap-row-name">{row.name}</span>
                <span className="wg-s-snap-row-meta">{row.meta}</span>
              </motion.div>
            ))}
          </AnimatePresence>
        </div>
      </div>
    </div>
  );
};
