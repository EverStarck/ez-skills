import React, { useState } from "react";
import { motion } from "motion/react";
import { Check, Folder, Github, Link, Loader2 } from "lucide-react";
import {
  sleep,
  spring,
  useOnboardingReducedMotion,
  useStageLoop,
} from "../useStageLoop";

interface InstallStageProps {
  active: boolean;
}

const SOURCES = [
  {
    id: "github",
    label: "GitHub",
    icon: Github,
    query: "anthropics/skills",
    originText: "anthropics/skills",
  },
  {
    id: "url",
    label: "URL",
    icon: Link,
    query: "https://…/SKILL.md",
    originText: "HTTPS URL",
  },
  {
    id: "folder",
    label: "Folder",
    icon: Folder,
    query: "~/dev/my-skill",
    originText: "~/dev/my-skill",
  },
] as const;

export const InstallStage: React.FC<InstallStageProps> = ({ active }) => {
  const reducedMotion = useOnboardingReducedMotion();

  const [sourceIdx, setSourceIdx] = useState(0);
  const [typed, setTyped] = useState(reducedMotion ? SOURCES[0].query : "");
  const [btnState, setBtnState] = useState<"idle" | "pressing" | "loading" | "done">(
    reducedMotion ? "done" : "idle"
  );
  const [showResult, setShowResult] = useState(reducedMotion);
  const [showUpdatePill, setShowUpdatePill] = useState(reducedMotion);
  const [diffLinesRevealed, setDiffLinesRevealed] = useState(reducedMotion ? 3 : 0);

  useStageLoop(
    active,
    async (loopIdx, signal) => {
      const idx = loopIdx % SOURCES.length;
      const src = SOURCES[idx];
      setSourceIdx(idx);
      setTyped("");
      setBtnState("idle");
      setShowResult(false);
      setShowUpdatePill(false);
      setDiffLinesRevealed(0);

      await sleep(140, signal);
      for (let c = 1; c <= src.query.length; c++) {
        if (signal.aborted) return;
        setTyped(src.query.slice(0, c));
        await sleep(28, signal);
      }

      await sleep(90, signal);
      setBtnState("pressing");
      await sleep(90, signal);
      setBtnState("loading");
      await sleep(360, signal);
      setBtnState("done");

      setShowResult(true);
      await sleep(520, signal);
      setShowUpdatePill(true);

      for (let line = 1; line <= 3; line++) {
        await sleep(110, signal);
        if (signal.aborted) return;
        setDiffLinesRevealed(line);
      }

      await sleep(1400, signal);
    },
    3,
    500
  );

  const currentSource = SOURCES[sourceIdx];
  const OriginIcon = currentSource.icon;

  return (
    <div className="wg-stage-canvas wg-s4">
      <div className="wg-card wg-s4-col">
        <div className="wg-s3-segmented" style={{ height: 22 }} role="presentation">
          {SOURCES.map((s, idx) => {
            const Icon = s.icon;
            const isActive = idx === sourceIdx;
            return (
              <div
                key={s.id}
                className={`wg-s3-seg-item ${isActive ? "active" : ""}`}
                style={{ font: "var(--text-footnote)", padding: "0 4px", gap: 3 }}
              >
                {isActive && (
                  <motion.span
                    layoutId="wg-source-thumb"
                    className="wg-s3-thumb"
                    transition={reducedMotion ? { duration: 0 } : spring.snappy}
                  />
                )}
                <Icon size={10} strokeWidth={1.8} />
                <span>{s.label}</span>
              </div>
            );
          })}
        </div>

        <div className="wg-s4-input">
          <span>{typed}</span>
          {!reducedMotion && btnState === "idle" && (
            <motion.span
              className="wg-s4-caret"
              animate={{ opacity: [1, 0] }}
              transition={{ duration: 0.5, repeat: Infinity, repeatType: "mirror" }}
            />
          )}
        </div>

        <div style={{ display: "flex", justifyContent: "flex-end" }}>
          <motion.span
            className="btn btn-primary btn-sm"
            style={{ minWidth: 62, pointerEvents: "none" }}
            animate={btnState === "pressing" ? { scale: 0.96 } : { scale: 1 }}
            transition={spring.snappy}
          >
            {btnState === "loading" ? (
              <Loader2 size={11} strokeWidth={2} className="spin" />
            ) : btnState === "done" ? (
              <>
                <Check size={11} strokeWidth={2.2} />
                Added
              </>
            ) : (
              "Install"
            )}
          </motion.span>
        </div>
      </div>

      <motion.div
        className="wg-card wg-s4-col"
        initial={reducedMotion ? false : { x: -10, opacity: 0 }}
        animate={showResult ? { x: 0, opacity: 1 } : { x: -10, opacity: 0.15 }}
        transition={reducedMotion ? { duration: 0 } : spring.soft}
      >
        <div className="wg-s4-result-head">
          <div style={{ display: "flex", flexDirection: "column", gap: 3, minWidth: 0 }}>
            <span style={{ font: "var(--text-headline)" }}>code-review</span>
            <span className="origin-badge" style={{ alignSelf: "flex-start" }}>
              <OriginIcon size={10} strokeWidth={1.8} />
              <span>{currentSource.originText}</span>
            </span>
          </div>
          {showUpdatePill && (
            <motion.span
              className="status-pill update"
              initial={reducedMotion ? false : { scale: 0.85, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              transition={reducedMotion ? { duration: 0 } : spring.pop}
            >
              Update
            </motion.span>
          )}
        </div>

        <div className="wg-s4-diff">
          {[
            { cls: "hunk", text: "@@ -3,2 +3,3 @@" },
            { cls: "del", text: "- Always use tabs" },
            { cls: "add", text: "+ Prefer 2-space indent" },
          ].map((line, i) => {
            const visible = reducedMotion || i < diffLinesRevealed;
            return (
              <motion.div
                key={line.cls}
                className={`wg-s4-diff-line ${line.cls}`}
                initial={
                  reducedMotion
                    ? { clipPath: "inset(0 0% 0 0)" }
                    : { clipPath: "inset(0 100% 0 0)" }
                }
                animate={{
                  clipPath: visible ? "inset(0 0% 0 0)" : "inset(0 100% 0 0)",
                }}
                transition={
                  reducedMotion
                    ? { duration: 0 }
                    : { duration: 0.22, ease: [0.2, 0, 0, 1] }
                }
              >
                {line.text}
              </motion.div>
            );
          })}
        </div>
      </motion.div>
    </div>
  );
};
