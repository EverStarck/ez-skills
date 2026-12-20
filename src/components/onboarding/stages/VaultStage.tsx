import React, { useState } from "react";
import { animate, motion, useMotionValue, useTransform } from "motion/react";
import { Archive, Link2, Zap } from "lucide-react";
import { HarnessIcon } from "../../HarnessIcon";
import { DEMO_HARNESSES } from "../steps";
import {
  sleep,
  spring,
  useOnboardingReducedMotion,
  useStageLoop,
} from "../useStageLoop";

interface VaultStageProps {
  active: boolean;
  shownHarnesses: { id: string; name: string }[];
  skillNames: string[];
}

const FALLBACK_SKILLS = ["code-review", "commit-msg", "test-writer"];

export const VaultStage: React.FC<VaultStageProps> = ({
  active,
  shownHarnesses,
  skillNames,
}) => {
  const reducedMotion = useOnboardingReducedMotion();
  const targets = (shownHarnesses.length > 0 ? shownHarnesses : DEMO_HARNESSES).slice(
    0,
    4
  );
  const skills =
    skillNames.length >= 3
      ? skillNames.slice(0, 3)
      : [...skillNames, ...FALLBACK_SKILLS].slice(0, 3);

  const [activeSkillIdx, setActiveSkillIdx] = useState(0);
  const [drawState, setDrawState] = useState<"idle" | "drawing" | "settled">(
    reducedMotion ? "settled" : "idle"
  );
  const [linkedCount, setLinkedCount] = useState(reducedMotion ? targets.length : 0);
  const [showToast, setShowToast] = useState(reducedMotion);

  const msVal = useMotionValue(reducedMotion ? 1.4 : 0);
  const msText = useTransform(msVal, (v) => `${v.toFixed(1)} ms`);

  useStageLoop(
    active,
    async (loopIdx, signal) => {
      const skillIdx = loopIdx % skills.length;
      setActiveSkillIdx(skillIdx);
      setDrawState("idle");
      setLinkedCount(0);
      setShowToast(false);
      msVal.set(0);

      await sleep(180, signal);
      setDrawState("drawing");

      for (let i = 0; i < targets.length; i++) {
        await sleep(i === 0 ? 360 : 55, signal);
        if (signal.aborted) return;
        setLinkedCount(i + 1);
      }

      await sleep(120, signal);
      setShowToast(true);
      const targetMs = Number((1.1 + ((loopIdx * 3) % 7) * 0.1).toFixed(1));
      const controls = animate(msVal, targetMs, {
        duration: 0.24,
        ease: [0, 0, 0, 1],
      });
      await sleep(1700, signal);
      controls.stop();

      if (loopIdx < 2) {
        setDrawState("settled");
        setShowToast(false);
        await sleep(220, signal);
      }
    },
    3,
    400
  );

  // Compute SVG cubic curves from vault right edge (x=0, y=78) to each target tile center (x=120, y=targetY)
  const itemHeight = 34;
  const itemGap = 6;
  const totalH = targets.length * itemHeight + (targets.length - 1) * itemGap;
  const topOffset = (156 - totalH) / 2;
  const startY = 78;

  return (
    <div className="wg-stage-canvas wg-s2">
      <div className="wg-s2-row">
        <motion.div
          className="wg-card wg-s2-vault"
          initial={reducedMotion ? false : { y: 8, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          transition={reducedMotion ? { duration: 0 } : spring.soft}
        >
          <div className="wg-s2-vault-head">
            <Archive size={14} strokeWidth={1.75} style={{ color: "var(--label-secondary)" }} />
            <span>Vault</span>
          </div>
          {skills.map((name, idx) => {
            const isHighlighted = idx === activeSkillIdx;
            return (
              <div
                key={name}
                className="wg-s2-skill-row"
                style={{
                  background: isHighlighted ? "var(--accent-tint)" : "transparent",
                }}
              >
                <span className="wg-s2-skill-dot" />
                <span style={{ overflow: "hidden", textOverflow: "ellipsis" }}>{name}</span>
              </div>
            );
          })}
        </motion.div>

        <svg
          className="wg-s2-connectors"
          viewBox="0 0 120 156"
          fill="none"
          aria-hidden="true"
        >
          {targets.map((t, i) => {
            const endY = topOffset + i * (itemHeight + itemGap) + itemHeight / 2;
            const d = `M 0 ${startY} C 52 ${startY}, 68 ${endY}, 120 ${endY}`;
            const isLive = drawState === "drawing";
            const isSettled = drawState === "settled";

            return (
              <g key={t.id}>
                <path
                  d={d}
                  stroke="var(--separator-strong)"
                  strokeWidth={1.25}
                  strokeLinecap="round"
                  opacity={0.45}
                />
                <motion.path
                  d={d}
                  stroke="var(--accent)"
                  strokeWidth={1.35}
                  strokeLinecap="round"
                  initial={
                    reducedMotion
                      ? { pathLength: 1, opacity: 0.6 }
                      : { pathLength: 0, opacity: 0 }
                  }
                  animate={
                    reducedMotion
                      ? { pathLength: 1, opacity: 0.6 }
                      : isLive
                      ? { pathLength: 1, opacity: 0.9 }
                      : isSettled
                      ? { pathLength: 1, opacity: 0.35 }
                      : { pathLength: 0, opacity: 0 }
                  }
                  transition={
                    reducedMotion
                      ? { duration: 0 }
                      : {
                          pathLength: {
                            duration: isLive ? 0.42 : 0.15,
                            delay: isLive ? i * 0.05 : 0,
                            ease: [0.2, 0, 0, 1],
                          },
                          opacity: { duration: 0.2 },
                        }
                  }
                />
              </g>
            );
          })}
        </svg>

        <div className="wg-s2-targets">
          {targets.map((t, i) => {
            const linked = reducedMotion || i < linkedCount;
            return (
              <motion.div
                key={t.id}
                className="wg-s2-target-item"
                initial={reducedMotion ? false : { y: 8, opacity: 0 }}
                animate={{ y: 0, opacity: 1 }}
                transition={
                  reducedMotion
                    ? { duration: 0 }
                    : { ...spring.soft, delay: 0.06 + i * 0.04 }
                }
              >
                <motion.div
                  className="wg-tile sm"
                  animate={
                    !reducedMotion && linked ? { scale: [1, 1.07, 1] } : { scale: 1 }
                  }
                  transition={spring.pop}
                >
                  <HarnessIcon id={t.id} name={t.name} size={17} />
                  {linked && (
                    <motion.span
                      className="wg-s2-link-badge"
                      initial={reducedMotion ? false : { scale: 0, opacity: 0 }}
                      animate={{ scale: 1, opacity: 1 }}
                      transition={reducedMotion ? { duration: 0 } : spring.pop}
                    >
                      <Link2 size={9} strokeWidth={2.2} />
                    </motion.span>
                  )}
                </motion.div>
                <span className="wg-s2-target-label">{t.name}</span>
              </motion.div>
            );
          })}
        </div>
      </div>

      {showToast && (
        <motion.div
          className="wg-s2-toast"
          initial={reducedMotion ? false : { y: 6, scale: 0.96, opacity: 0 }}
          animate={{ y: 0, scale: 1, opacity: 1 }}
          transition={reducedMotion ? { duration: 0 } : spring.pop}
        >
          <Zap size={12} strokeWidth={2} style={{ color: "var(--accent)" }} />
          <span>
            Linked to {targets.length} {targets.length === 1 ? "agent" : "agents"}
          </span>
          <span className="toast-divider" />
          <motion.span className="wg-s2-toast-ms">{msText}</motion.span>
        </motion.div>
      )}
    </div>
  );
};
