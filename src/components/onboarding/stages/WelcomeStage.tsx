import React, { useState } from "react";
import { motion } from "motion/react";
import appIconUrl from "../../../../src-tauri/icons/128x128@2x.png";
import { HarnessIcon } from "../../HarnessIcon";
import { DEMO_HARNESSES } from "../steps";
import {
  sleep,
  spring,
  useOnboardingReducedMotion,
  useStageLoop,
} from "../useStageLoop";

interface WelcomeStageProps {
  active: boolean;
  shownHarnesses: { id: string; name: string }[];
  overflowCount: number;
  isExample: boolean;
}

export const WelcomeStage: React.FC<WelcomeStageProps> = ({
  active,
  shownHarnesses,
  overflowCount,
  isExample,
}) => {
  const reducedMotion = useOnboardingReducedMotion();
  const tiles = shownHarnesses.length > 0 ? shownHarnesses : DEMO_HARNESSES;
  const [pulseKey, setPulseKey] = useState(0);
  const [detectedMask, setDetectedMask] = useState<boolean[]>(() =>
    tiles.map(() => reducedMotion)
  );

  useStageLoop(
    active,
    async (loopIdx, signal) => {
      if (loopIdx === 0) {
        await sleep(340, signal);
      } else {
        setDetectedMask(tiles.map(() => false));
        await sleep(180, signal);
      }
      setPulseKey((k) => k + 1);
      await sleep(220, signal);
      // Light up green dots from center outward
      const center = (tiles.length - 1) / 2;
      const order = tiles
        .map((_, idx) => idx)
        .sort((a, b) => Math.abs(a - center) - Math.abs(b - center));

      for (const idx of order) {
        if (signal.aborted) return;
        setDetectedMask((prev) => {
          const next = [...prev];
          next[idx] = true;
          return next;
        });
        await sleep(45, signal);
      }
      await sleep(2200, signal);
    },
    3,
    600
  );

  const totalCount = tiles.length + (overflowCount > 0 ? 1 : 0);
  const mid = (totalCount - 1) / 2;

  return (
    <div className="wg-stage-canvas wg-s1">
      <div className="wg-s1-icon-wrap">
        {!reducedMotion && pulseKey > 0 && (
          <motion.span
            key={pulseKey}
            className="wg-s1-pulse"
            initial={{ scale: 1, opacity: 0.35 }}
            animate={{ scale: 1.9, opacity: 0 }}
            transition={{ duration: 0.9, ease: [0, 0, 0, 1] }}
          />
        )}
        <motion.img
          src={appIconUrl}
          alt="ez skills icon"
          className="wg-s1-app-icon"
          initial={reducedMotion ? false : { scale: 0.86, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          transition={reducedMotion ? { duration: 0 } : spring.soft}
        />
      </div>

      <div className="wg-s1-arc">
        {tiles.map((h, i) => {
          const dist = Math.abs(i - mid);
          const arcLift = Math.round(dist * dist * -2.2);
          const showDot = reducedMotion || detectedMask[i];

          return (
            <motion.div
              key={h.id}
              className="wg-tile-wrap"
              style={{ marginTop: arcLift }}
              initial={reducedMotion ? false : { y: 12, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              transition={
                reducedMotion
                  ? { duration: 0 }
                  : { ...spring.soft, delay: 0.08 + dist * 0.06 }
              }
            >
              <div className="wg-tile">
                <HarnessIcon id={h.id} name={h.name} size={20} />
                {showDot && (
                  <motion.span
                    className="wg-s1-dot"
                    initial={reducedMotion ? false : { scale: 0 }}
                    animate={{ scale: 1 }}
                    transition={reducedMotion ? { duration: 0 } : spring.pop}
                  />
                )}
              </div>
              <span className="wg-tile-caption">{h.name}</span>
            </motion.div>
          );
        })}

        {overflowCount > 0 && (
          <motion.div
            className="wg-tile-wrap"
            style={{
              marginTop: Math.round(
                Math.pow(Math.abs(tiles.length - mid), 2) * -2.2
              ),
            }}
            initial={reducedMotion ? false : { y: 12, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            transition={
              reducedMotion
                ? { duration: 0 }
                : { ...spring.soft, delay: 0.08 + Math.abs(tiles.length - mid) * 0.06 }
            }
          >
            <div
              className="wg-tile"
              style={{
                font: "var(--text-callout)",
                fontWeight: 600,
                color: "var(--label-secondary)",
              }}
            >
              +{overflowCount}
            </div>
            <span className="wg-tile-caption">more</span>
          </motion.div>
        )}
      </div>

      {isExample && <span className="wg-s1-example-label">Example agents</span>}
    </div>
  );
};
