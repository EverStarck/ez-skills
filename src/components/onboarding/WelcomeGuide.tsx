import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import {
  ArrowRight,
  Bookmark,
  FolderLock,
  Inbox,
  Plug,
  Plus,
  ShieldCheck,
  X,
  type LucideIcon,
} from "lucide-react";
import type {
  AppState,
  InitialBackupInfo,
  SetupSnapshotInfo,
} from "../../types";
import { modKey } from "../../utils";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogOverlay,
  DialogPortal,
  DialogTitle,
} from "../ui/dialog";
import {
  collapseHomePath,
  DEMO_HARNESSES,
  ONBOARDING_STEPS,
  profileColorValue,
  WELCOME_STORAGE_KEY,
} from "./steps";
import {
  KeycapCombo,
  OnboardingMotionContext,
  spring,
} from "./useStageLoop";
import { WelcomeStage } from "./stages/WelcomeStage";
import { VaultStage } from "./stages/VaultStage";
import { ProfilesStage } from "./stages/ProfilesStage";
import { InstallStage } from "./stages/InstallStage";
import { SnapshotsStage } from "./stages/SnapshotsStage";
import { AgentsStage } from "./stages/AgentsStage";

export interface WelcomeGuideProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  state: AppState;
  vaultDir: string;
  initialBackup: InitialBackupInfo | null;
  savedSnapshots: SetupSnapshotInfo[];
  discoveredCount: number;
  platform: string;
  onInstallSkill: () => void;
  onViewDiscovered: () => void;
  onOpenMcpSettings: () => void;
}

interface FinalCta {
  label: string;
  icon: LucideIcon | null;
  iconAfter?: boolean;
  run: () => void;
}

export const WelcomeGuide: React.FC<WelcomeGuideProps> = ({
  open,
  onOpenChange,
  state,
  vaultDir,
  initialBackup,
  savedSnapshots,
  discoveredCount,
  platform,
  onInstallSkill,
  onViewDiscovered,
  onOpenMcpSettings,
}) => {
  const prefersReducedMotion = Boolean(useReducedMotion());
  const [step, setStep] = useState(0);
  const [dir, setDir] = useState(1);
  const [hasNavigated, setHasNavigated] = useState(false);

  const primaryBtnRef = useRef<HTMLButtonElement>(null);
  const dotRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const pendingActionRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    if (open) {
      setStep(0);
      setDir(1);
      setHasNavigated(false);
    }
  }, [open]);

  const derived = useMemo(() => {
    const isMac = platform === "macos";
    const mod = modKey(platform);
    const machine = isMac ? "this Mac" : "this computer";
    const detected = state.harnesses.filter((h) => h.installed);
    const enabled = state.harnesses.filter((h) => h.enabled);
    const sourcePool = enabled.length > 0 ? enabled : detected;
    const shown = sourcePool.slice(0, 5);
    const overflow = Math.max(0, sourcePool.length - 5);
    const profiles = state.profiles.slice(0, 3);
    const activeProfile =
      state.profiles.find((p) => p.id === state.activeGlobalProfileId) ?? null;
    const overrideCount = Object.keys(state.harnessProfileOverrides).length;
    const skillCount = state.skills.length;
    const skillNames = state.skills.slice(0, 3).map((s) => s.name);
    const primaryHarness =
      enabled[0] ?? detected[0] ?? DEMO_HARNESSES[0];

    return {
      isMac,
      mod,
      machine,
      detected,
      enabled,
      shown,
      overflow,
      profiles,
      activeProfile,
      overrideCount,
      skillCount,
      skillNames,
      primaryHarness,
      shortVaultDir: collapseHomePath(vaultDir),
    };
  }, [state, vaultDir, platform]);

  const markComplete = useCallback(() => {
    try {
      localStorage.setItem(WELCOME_STORAGE_KEY, "done");
    } catch {
      // storage unavailable
    }
  }, []);

  const finishAndClose = useCallback(
    (afterExit?: () => void) => {
      markComplete();
      pendingActionRef.current = afterExit ?? null;
      onOpenChange(false);
    },
    [markComplete, onOpenChange]
  );

  const handleDialogOpenChange = useCallback(
    (nextOpen: boolean) => {
      if (!nextOpen) {
        markComplete();
      }
      onOpenChange(nextOpen);
    },
    [markComplete, onOpenChange]
  );

  const goToStep = useCallback((next: number) => {
    setStep((curr) => {
      const clamped = Math.max(0, Math.min(ONBOARDING_STEPS.length - 1, next));
      if (clamped === curr) return curr;
      setDir(clamped > curr ? 1 : -1);
      setHasNavigated(true);
      return clamped;
    });
  }, []);

  const finalCta = useMemo<FinalCta>(() => {
    if (discoveredCount > 0) {
      return {
        label: `Import ${discoveredCount} Discovered Skill${
          discoveredCount === 1 ? "" : "s"
        }`,
        icon: Inbox,
        run: onViewDiscovered,
      };
    }
    if (derived.skillCount === 0) {
      return {
        label: "Install Your First Skill",
        icon: Plus,
        run: onInstallSkill,
      };
    }
    return {
      label: "Done",
      icon: ArrowRight,
      iconAfter: true,
      run: () => {},
    };
  }, [discoveredCount, derived.skillCount, onInstallSkill, onViewDiscovered]);

  const isFirst = step === 0;
  const isLast = step === ONBOARDING_STEPS.length - 1;
  const currentMeta = ONBOARDING_STEPS[step];

  const handlePrimaryAction = useCallback(() => {
    if (isLast) {
      finishAndClose(finalCta.run);
    } else {
      goToStep(step + 1);
    }
  }, [isLast, finishAndClose, finalCta.run, goToStep, step]);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.repeat) return;

    const activeEl = document.activeElement;
    const dotIdx = dotRefs.current.findIndex((el) => el === activeEl);

    if (dotIdx !== -1) {
      if (e.key === "ArrowRight") {
        e.preventDefault();
        const nextIdx = (dotIdx + 1) % ONBOARDING_STEPS.length;
        dotRefs.current[nextIdx]?.focus();
        return;
      }
      if (e.key === "ArrowLeft") {
        e.preventDefault();
        const prevIdx =
          (dotIdx - 1 + ONBOARDING_STEPS.length) % ONBOARDING_STEPS.length;
        dotRefs.current[prevIdx]?.focus();
        return;
      }
    }

    if (e.key === "ArrowRight") {
      if (!isLast) {
        e.preventDefault();
        goToStep(step + 1);
      }
      return;
    }

    if (e.key === "ArrowLeft") {
      if (!isFirst) {
        e.preventDefault();
        goToStep(step - 1);
      }
      return;
    }

    if (e.key === "Enter") {
      if (activeEl && activeEl.tagName === "BUTTON") {
        return;
      }
      e.preventDefault();
      handlePrimaryAction();
      return;
    }

    if (
      !e.metaKey &&
      !e.ctrlKey &&
      !e.altKey &&
      !e.shiftKey &&
      e.key >= "1" &&
      e.key <= String(ONBOARDING_STEPS.length)
    ) {
      e.preventDefault();
      goToStep(parseInt(e.key, 10) - 1);
    }
  };

  const stageVariants = useMemo(
    () =>
      prefersReducedMotion
        ? {
            enter: () => ({ opacity: 0 }),
            center: { opacity: 1, transition: { duration: 0.12 } },
            exit: () => ({ opacity: 0, transition: { duration: 0.12 } }),
          }
        : {
            enter: (d: number) => ({
              opacity: 0,
              x: d * 36,
              scale: 0.985,
              filter: "blur(4px)",
            }),
            center: {
              opacity: 1,
              x: 0,
              scale: 1,
              filter: "blur(0px)",
              transition: {
                x: spring.soft,
                scale: spring.soft,
                opacity: { duration: 0.22 },
                filter: { duration: 0.22 },
              },
            },
            exit: (d: number) => ({
              opacity: 0,
              x: d * -24,
              scale: 0.985,
              filter: "blur(4px)",
              transition: { duration: 0.16, ease: [0.3, 0, 1, 1] as const },
            }),
          },
    [prefersReducedMotion]
  );

  const textVariants = useMemo(
    () =>
      prefersReducedMotion
        ? {
            enter: () => ({ opacity: 0 }),
            center: { opacity: 1, transition: { duration: 0.12 } },
            exit: () => ({ opacity: 0, transition: { duration: 0.12 } }),
          }
        : {
            enter: (d: number) => ({ opacity: 0, x: d * 16 }),
            center: {
              opacity: 1,
              x: 0,
              transition: { ...spring.soft, delay: 0.04 },
            },
            exit: (d: number) => ({
              opacity: 0,
              x: d * -10,
              transition: { duration: 0.12 },
            }),
          },
    [prefersReducedMotion]
  );

  const renderStage = () => {
    switch (step) {
      case 0:
        return (
          <WelcomeStage
            active={open && step === 0}
            shownHarnesses={derived.shown}
            overflowCount={derived.overflow}
            isExample={derived.shown.length === 0}
          />
        );
      case 1:
        return (
          <VaultStage
            active={open && step === 1}
            shownHarnesses={derived.shown}
            skillNames={derived.skillNames}
          />
        );
      case 2:
        return (
          <ProfilesStage
            active={open && step === 2}
            profiles={derived.profiles}
            skills={state.skills}
            shownHarnesses={derived.shown}
            mod={derived.mod}
          />
        );
      case 3:
        return <InstallStage active={open && step === 3} />;
      case 4:
        return (
          <SnapshotsStage
            active={open && step === 4}
            savedSnapshots={savedSnapshots}
            skillCount={derived.skillCount}
          />
        );
      case 5:
      default:
        return (
          <AgentsStage
            active={open && step === 5}
            primaryHarness={derived.primaryHarness}
            agentCount={derived.enabled.length || derived.detected.length}
            mod={derived.mod}
          />
        );
    }
  };

  const renderStepBody = () => {
    switch (step) {
      case 0:
        return (
          <>
            <DialogDescription className="wg-body">
              ez skills keeps your AI coding skills in one vault and links them
              to every agent you use, so you never copy a folder again.
            </DialogDescription>
            <motion.div
              className="wg-callouts"
              initial={prefersReducedMotion ? false : { opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              transition={
                prefersReducedMotion
                  ? { duration: 0 }
                  : { duration: 0.2, delay: 0.08 }
              }
            >
              {derived.detected.length > 0 ? (
                <span className="status-pill live">
                  <span className="wg-pill-dot" />
                  Found {derived.detected.length}{" "}
                  {derived.detected.length === 1 ? "agent" : "agents"} on{" "}
                  {derived.machine}
                </span>
              ) : (
                <span className="wg-neutral-pill">
                  No agents detected yet. Add one in Settings
                </span>
              )}
              {discoveredCount > 0 && (
                <span className="status-pill update">
                  {discoveredCount} existing{" "}
                  {discoveredCount === 1 ? "skill" : "skills"} ready to import
                </span>
              )}
            </motion.div>
          </>
        );

      case 1:
        return (
          <>
            <DialogDescription className="wg-body">
              Skills live once in your vault. ez skills symlinks them into each
              agent’s skills folder, atomically and in under 2 ms, with no
              restart needed.
            </DialogDescription>
            <motion.div
              className="wg-callouts"
              initial={prefersReducedMotion ? false : { opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              transition={
                prefersReducedMotion
                  ? { duration: 0 }
                  : { duration: 0.2, delay: 0.08 }
              }
            >
              <span
                className="origin-badge"
                style={{ font: "var(--text-mono-small)", height: 22, padding: "0 8px" }}
              >
                <FolderLock size={12} strokeWidth={1.75} />
                <span>{derived.shortVaultDir}</span>
              </span>
            </motion.div>
          </>
        );

      case 2:
        return (
          <>
            <DialogDescription className="wg-body">
              Group skills into profiles like <em>Work</em> or <em>Writing</em>.
              Press <KeycapCombo mod={derived.mod} keyLabel="1" />–
              <KeycapCombo mod={derived.mod} keyLabel="9" /> or{" "}
              <KeycapCombo mod={derived.mod} keyLabel="K" /> to switch, and give
              one agent its own profile when it needs one.
            </DialogDescription>
            <motion.div
              className="wg-callouts"
              initial={prefersReducedMotion ? false : { opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              transition={
                prefersReducedMotion
                  ? { duration: 0 }
                  : { duration: 0.2, delay: 0.08 }
              }
            >
              {derived.activeProfile && (
                <span className="wg-neutral-pill">
                  Active:
                  <span
                    className="wg-pill-dot"
                    style={{
                      background: profileColorValue(derived.activeProfile.color),
                    }}
                  />
                  {derived.activeProfile.name}
                </span>
              )}
              {derived.overrideCount > 0 && (
                <span className="override-badge">
                  {derived.overrideCount}{" "}
                  {derived.overrideCount === 1 ? "override" : "overrides"}
                </span>
              )}
            </motion.div>
          </>
        );

      case 3:
        return (
          <>
            <DialogDescription className="wg-body">
              Add skills from GitHub, a URL, or a local folder with{" "}
              <KeycapCombo mod={derived.mod} keyLabel="N" />. ez skills
              remembers where each one came from, shows a diff of your edits,
              and updates safely.
            </DialogDescription>
            {derived.skillCount > 0 && (
              <motion.div
                className="wg-callouts"
                initial={prefersReducedMotion ? false : { opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                transition={
                  prefersReducedMotion
                    ? { duration: 0 }
                    : { duration: 0.2, delay: 0.08 }
                }
              >
                <span
                  style={{
                    font: "var(--text-callout)",
                    color: "var(--label-tertiary)",
                  }}
                >
                  {derived.skillCount}{" "}
                  {derived.skillCount === 1 ? "skill" : "skills"} in your vault
                </span>
              </motion.div>
            )}
          </>
        );

      case 4:
        return (
          <>
            <DialogDescription className="wg-body">
              Bookmark your entire setup as named snapshots in Settings, or
              Start from Scratch. ez skills automatically saves a lossless
              initial backup you can restore anytime.
            </DialogDescription>
            <motion.div
              className="wg-callouts"
              initial={prefersReducedMotion ? false : { opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              transition={
                prefersReducedMotion
                  ? { duration: 0 }
                  : { duration: 0.2, delay: 0.08 }
              }
            >
              {savedSnapshots.length > 0 && (
                <span className="wg-neutral-pill">
                  <Bookmark size={11} strokeWidth={1.8} />
                  {savedSnapshots.length} saved{" "}
                  {savedSnapshots.length === 1 ? "setup" : "setups"}
                </span>
              )}
              {initialBackup ? (
                <span className="status-pill live">
                  <ShieldCheck size={11} strokeWidth={2} />
                  Initial backup ready
                </span>
              ) : (
                <span className="wg-neutral-pill">
                  <ShieldCheck size={11} strokeWidth={1.8} />
                  Auto-backup before any reset
                </span>
              )}
            </motion.div>
          </>
        );

      case 5:
      default:
        return (
          <>
            <DialogDescription className="wg-body">
              The built-in MCP server lets Claude Code, Codex and others
              install, list and switch skills from chat. Add it from Settings →
              MCP Server.
            </DialogDescription>
            <motion.div
              className="wg-callouts"
              style={{ flexDirection: "column", gap: 6, marginTop: 8 }}
              initial={prefersReducedMotion ? false : { opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              transition={
                prefersReducedMotion
                  ? { duration: 0 }
                  : { duration: 0.2, delay: 0.08 }
              }
            >
              <button
                type="button"
                className="btn btn-plain btn-sm"
                style={{ cursor: "default" }}
                onClick={() => finishAndClose(onOpenMcpSettings)}
              >
                <Plug size={12} strokeWidth={1.8} />
                Set up MCP Server
              </button>
              <div className="wg-shortcut-strip">
                <span className="wg-shortcut-item">
                  <KeycapCombo mod={derived.mod} keyLabel="K" /> Switch
                </span>
                <span className="wg-shortcut-item">
                  <KeycapCombo mod={derived.mod} keyLabel="N" /> Install
                </span>
                <span className="wg-shortcut-item">
                  <KeycapCombo mod={derived.mod} keyLabel="," /> Settings
                </span>
              </div>
            </motion.div>
          </>
        );
    }
  };

  const PrimaryCtaIcon = isLast ? finalCta.icon : null;

  return (
    <OnboardingMotionContext.Provider
      value={{ reducedMotion: prefersReducedMotion }}
    >
      <Dialog open={open} onOpenChange={handleDialogOpenChange}>
        <AnimatePresence
          onExitComplete={() => {
            const action = pendingActionRef.current;
            pendingActionRef.current = null;
            if (action) action();
          }}
        >
          {open && (
            <DialogPortal keepMounted>
              <DialogOverlay
                className="wg-overlay"
                render={
                  <motion.div
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    transition={{
                      duration: prefersReducedMotion ? 0.12 : 0.2,
                      ease: [0, 0, 0, 1],
                    }}
                  />
                }
              />

              <div className="wg-positioner">
                <DialogContent
                  className="wg-sheet"
                  aria-labelledby="wg-step-title"
                  initialFocus={primaryBtnRef}
                  onKeyDown={handleKeyDown}
                  render={
                    <motion.div
                      initial={
                        prefersReducedMotion
                          ? { opacity: 0 }
                          : { opacity: 0, y: 8, scale: 0.98 }
                      }
                      animate={
                        prefersReducedMotion
                          ? { opacity: 1, transition: { duration: 0.12 } }
                          : {
                              opacity: 1,
                              y: 0,
                              scale: 1,
                              transition: spring.soft,
                            }
                      }
                      exit={
                        prefersReducedMotion
                          ? { opacity: 0, transition: { duration: 0.12 } }
                          : {
                              opacity: 0,
                              scale: 0.98,
                              transition: {
                                duration: 0.14,
                                ease: [0.3, 0, 1, 1],
                              },
                            }
                      }
                    />
                  }
                >
                  <DialogTitle className="sr-only">
                    Welcome to ez skills
                  </DialogTitle>

                    <button
                      type="button"
                      className="icon-btn icon-btn-sm wg-close"
                      aria-label="Close welcome guide"
                      onClick={() => finishAndClose()}
                    >
                      <X size={14} strokeWidth={1.8} />
                    </button>

                    {/* Top 220px Hero Stage Well */}
                    <div className="wg-stage">
                      <AnimatePresence
                        initial={false}
                        custom={dir}
                        mode="popLayout"
                      >
                        <motion.div
                          key={step}
                          className="wg-stage-viewport"
                          custom={dir}
                          variants={stageVariants}
                          initial="enter"
                          animate="center"
                          exit="exit"
                        >
                          {renderStage()}
                        </motion.div>
                      </AnimatePresence>
                    </div>

                    {/* Middle Text Region */}
                    <div className="wg-text-region" aria-live="polite">
                      <AnimatePresence
                        initial={false}
                        custom={dir}
                        mode="popLayout"
                      >
                        <motion.div
                          key={step}
                          className="wg-text"
                          custom={dir}
                          variants={textVariants}
                          initial="enter"
                          animate="center"
                          exit="exit"
                        >
                          <span className="sr-only">
                            Step {step + 1} of {ONBOARDING_STEPS.length}:
                          </span>
                          <span className="wg-eyebrow">
                            {currentMeta.eyebrow}
                          </span>
                          <h2 id="wg-step-title" className="wg-title">
                            {currentMeta.headline}
                          </h2>
                          {renderStepBody()}
                        </motion.div>
                      </AnimatePresence>
                    </div>

                    {/* Bottom 56px Footer */}
                    <div className="wg-footer">
                      <div className="wg-footer-left">
                        <div
                          className="wg-dots"
                          role="group"
                          aria-label="Welcome guide progress"
                        >
                          {ONBOARDING_STEPS.map((s, idx) => {
                            const isActive = idx === step;
                            const isDone = idx < step;
                            return (
                              <button
                                key={s.id}
                                ref={(el) => {
                                  dotRefs.current[idx] = el;
                                }}
                                type="button"
                                className={`wg-dot ${isActive ? "active" : ""} ${
                                  isDone ? "done" : ""
                                }`}
                                aria-label={`Step ${idx + 1} of ${
                                  ONBOARDING_STEPS.length
                                }: ${s.shortLabel}`}
                                aria-current={isActive ? "step" : undefined}
                                onClick={() => goToStep(idx)}
                              >
                                {isActive ? (
                                  <motion.span
                                    layoutId="wg-dot-active"
                                    className="wg-dot-active"
                                    transition={
                                      prefersReducedMotion
                                        ? { duration: 0 }
                                        : spring.snappy
                                    }
                                  />
                                ) : (
                                  <span className="wg-dot-pip" />
                                )}
                              </button>
                            );
                          })}
                        </div>

                        <AnimatePresence>
                          {isFirst && !hasNavigated && (
                            <motion.span
                              className="wg-nav-hint"
                              aria-hidden="true"
                              initial={{ opacity: 0 }}
                              animate={{ opacity: 1 }}
                              exit={{ opacity: 0 }}
                              transition={{ duration: 0.16 }}
                            >
                              <kbd className="wg-keycap">←</kbd>
                              <kbd className="wg-keycap">→</kbd>
                            </motion.span>
                          )}
                        </AnimatePresence>
                      </div>

                      <div className="wg-footer-actions">
                        {!isFirst && (
                          <button
                            type="button"
                            className={`btn btn-bordered ${
                              isLast ? "wg-footer-back-final" : ""
                            }`}
                            onClick={() => goToStep(step - 1)}
                          >
                            Back
                          </button>
                        )}

                        <motion.button
                          ref={primaryBtnRef}
                          type="button"
                          className="btn btn-primary wg-btn"
                          whileTap={
                            prefersReducedMotion ? undefined : { scale: 0.97 }
                          }
                          animate={
                            isLast && !prefersReducedMotion
                              ? {
                                  boxShadow: [
                                    "0 0 0 0 var(--focus-ring)",
                                    "0 0 0 6px transparent",
                                  ],
                                }
                              : undefined
                          }
                          transition={
                            isLast && !prefersReducedMotion
                              ? {
                                  boxShadow: {
                                    duration: 0.9,
                                    ease: [0, 0, 0, 1],
                                  },
                                  scale: spring.snappy,
                                }
                              : spring.snappy
                          }
                          onClick={handlePrimaryAction}
                        >
                          <AnimatePresence mode="popLayout" initial={false}>
                            <motion.span
                              key={
                                isFirst
                                  ? "start"
                                  : isLast
                                  ? finalCta.label
                                  : "continue"
                              }
                              style={{
                                display: "inline-flex",
                                alignItems: "center",
                                gap: 6,
                              }}
                              initial={{ opacity: 0 }}
                              animate={{ opacity: 1 }}
                              exit={{ opacity: 0 }}
                              transition={{ duration: 0.12 }}
                            >
                              {isLast &&
                                PrimaryCtaIcon &&
                                !finalCta.iconAfter && (
                                  <PrimaryCtaIcon size={14} strokeWidth={1.8} />
                                )}
                              {isFirst
                                ? "Get Started"
                                : isLast
                                ? finalCta.label
                                : "Continue"}
                              {isLast &&
                                PrimaryCtaIcon &&
                                finalCta.iconAfter && (
                                  <PrimaryCtaIcon size={14} strokeWidth={1.8} />
                                )}
                            </motion.span>
                          </AnimatePresence>
                        </motion.button>
                      </div>
                    </div>
                </DialogContent>
              </div>
            </DialogPortal>
          )}
        </AnimatePresence>
      </Dialog>
    </OnboardingMotionContext.Provider>
  );
};
