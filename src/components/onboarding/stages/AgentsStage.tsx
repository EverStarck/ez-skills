import React, { useState } from "react";
import { motion } from "motion/react";
import { Wrench } from "lucide-react";
import { HarnessIcon } from "../../HarnessIcon";
import {
  KeycapCombo,
  sleep,
  spring,
  useOnboardingReducedMotion,
  useStageLoop,
} from "../useStageLoop";

interface AgentsStageProps {
  active: boolean;
  primaryHarness: { id: string; name: string };
  agentCount: number;
  mod: string;
}

const SHORTCUTS = [
  { key: "K", label: "Switch" },
  { key: "N", label: "Install" },
  { key: "F", label: "Search" },
  { key: "R", label: "Updates" },
] as const;

export const AgentsStage: React.FC<AgentsStageProps> = ({
  active,
  primaryHarness,
  agentCount,
  mod,
}) => {
  const reducedMotion = useOnboardingReducedMotion();

  const [stepPhase, setStepPhase] = useState<0 | 1 | 2 | 3>(reducedMotion ? 3 : 0);
  const [thinking, setThinking] = useState(false);
  const [pressedKeyIdx, setPressedKeyIdx] = useState<number | null>(null);
  const [ringKey0, setRingKey0] = useState(false);

  useStageLoop(
    active,
    async (_loopIdx, signal) => {
      setStepPhase(1);
      setThinking(false);
      setPressedKeyIdx(null);
      setRingKey0(false);

      await sleep(460, signal);
      setStepPhase(2);
      setThinking(true);

      await sleep(460, signal);
      setThinking(false);
      setStepPhase(3);

      // Pulse primary shortcut (Switch) with accent ring
      setPressedKeyIdx(0);
      setRingKey0(true);
      await sleep(160, signal);
      setPressedKeyIdx(null);
      await sleep(420, signal);
      setRingKey0(false);

      // Subtle cascade across N, F, R
      await sleep(360, signal);
      for (let i = 1; i < SHORTCUTS.length; i++) {
        if (signal.aborted) return;
        setPressedKeyIdx(i);
        await sleep(130, signal);
        setPressedKeyIdx(null);
        await sleep(110, signal);
      }

      await sleep(900, signal);
    },
    3,
    500
  );

  const countDisplay = Math.max(agentCount, 3);

  return (
    <div className="wg-stage-canvas wg-s5">
      <div className="wg-card wg-s5-chat">
        <div className="wg-s5-chat-head">
          <HarnessIcon id={primaryHarness.id} name={primaryHarness.name} size={14} />
          <span>{primaryHarness.name}</span>
        </div>

        <motion.div
          className="wg-s5-user-bubble"
          initial={reducedMotion ? false : { y: 8, opacity: 0 }}
          animate={stepPhase >= 1 ? { y: 0, opacity: 1 } : { y: 8, opacity: 0 }}
          transition={reducedMotion ? { duration: 0 } : spring.soft}
        >
          “Switch to my Work skills”
        </motion.div>

        <motion.div
          className="wg-s5-tool-chip"
          initial={reducedMotion ? false : { y: 5, opacity: 0 }}
          animate={stepPhase >= 2 ? { y: 0, opacity: 1 } : { y: 5, opacity: 0 }}
          transition={reducedMotion ? { duration: 0 } : spring.soft}
        >
          <Wrench size={10} strokeWidth={1.8} />
          <span>ez-skills · switch_profile</span>
          {thinking && !reducedMotion && (
            <span className="wg-s5-thinking" aria-hidden="true">
              {[0, 1, 2].map((d) => (
                <motion.span
                  key={d}
                  className="wg-s5-thinking-dot"
                  animate={{ opacity: [0.3, 1, 0.3] }}
                  transition={{
                    duration: 0.5,
                    delay: d * 0.12,
                    repeat: Infinity,
                  }}
                />
              ))}
            </span>
          )}
        </motion.div>

        <motion.div
          className="wg-s5-reply"
          initial={reducedMotion ? false : { opacity: 0 }}
          animate={stepPhase >= 3 ? { opacity: 1 } : { opacity: 0 }}
          transition={reducedMotion ? { duration: 0 } : { duration: 0.22 }}
        >
          Done: Work is active across {countDisplay} agents.
        </motion.div>
      </div>

      <div className="wg-s5-keys">
        {SHORTCUTS.map((sc, idx) => {
          const isPressed = !reducedMotion && pressedKeyIdx === idx;
          const showRing = !reducedMotion && idx === 0 && ringKey0;
          return (
            <motion.div
              key={sc.key}
              className="wg-s5-key-cell"
              animate={{
                scale: isPressed ? 0.96 : 1,
                y: isPressed ? 1.5 : 0,
                boxShadow: showRing
                  ? "0 0 0 2px var(--focus-ring), var(--shadow-popover)"
                  : "var(--shadow-popover)",
              }}
              transition={reducedMotion ? { duration: 0 } : spring.snappy}
            >
              <KeycapCombo mod={mod} keyLabel={sc.key} />
              <span className="wg-s5-key-label">{sc.label}</span>
            </motion.div>
          );
        })}
      </div>
    </div>
  );
};
