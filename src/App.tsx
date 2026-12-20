import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api } from "./api";
import { AppModals, type ActiveModal } from "./components/AppModals";
import { WelcomeGuide } from "./components/onboarding/WelcomeGuide";
import { WELCOME_STORAGE_KEY } from "./components/onboarding/steps";
import { Inspector, type InspectorTab } from "./components/Inspector";
import { Sidebar, type ActiveView } from "./components/Sidebar";
import { SkillList } from "./components/SkillList";
import { Toast } from "./components/Toast";
import { Toolbar } from "./components/Toolbar";
import { useAppUpdater } from "./hooks/useAppUpdater";
import { useToast } from "./hooks/useToast";
import type {
  AppState,
  DiscoveredSkill,
  InitialBackupInfo,
  SetupSnapshotInfo,
  Skill,
  UpdateCheckResult,
} from "./types";
import {
  formatDurationMs,
  getEffectiveProfileId,
  scopeMatchesHarness,
} from "./utils";
import { DiscoveredView } from "./views/DiscoveredView";
import { SettingsView } from "./views/SettingsView";
import { UpdatesView } from "./views/UpdatesView";

export const App: React.FC = () => {
  const [state, setState] = useState<AppState | null>(null);
  const [vaultDir, setVaultDir] = useState("");
  const [mcpBinaryPath, setMcpBinaryPath] = useState("");
  const [initialBackup, setInitialBackup] = useState<InitialBackupInfo | null>(
    null
  );
  const [savedSnapshots, setSavedSnapshots] = useState<SetupSnapshotInfo[]>([]);
  const [platform, setPlatform] = useState("macos");
  const [discovered, setDiscovered] = useState<DiscoveredSkill[]>([]);

  const [activeView, setActiveView] = useState<ActiveView>({
    type: "profile",
    profileId: "default",
  });
  const [selectedSkillId, setSelectedSkillId] = useState<string | null>(null);
  const [inspectorOpen, setInspectorOpen] = useState(true);
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>("overview");
  const [inspectorExpanded, setInspectorExpanded] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);

  const [searchQuery, setSearchQuery] = useState("");
  const [scrolled, setScrolled] = useState(false);
  const searchInputRef = useRef<HTMLInputElement>(null);

  const [activeModal, setActiveModal] = useState<ActiveModal>(null);
  const [welcomeOpen, setWelcomeOpen] = useState(false);
  const [welcomeQueued, setWelcomeQueued] = useState(false);
  const welcomeCheckedRef = useRef(false);

  const [checkingIds, setCheckingIds] = useState<Set<string>>(new Set());
  const [checkingAll, setCheckingAll] = useState(false);
  const [applyingUpdate, setApplyingUpdate] = useState(false);
  const [updateResults, setUpdateResults] = useState<
    Record<string, UpdateCheckResult>
  >({});

  const [theme, setTheme] = useState<"system" | "light" | "dark">(() => {
    const saved = localStorage.getItem("ez-skills-theme");
    return saved === "light" || saved === "dark" ? saved : "system";
  });
  const [singleClickActivate, setSingleClickActivate] = useState<boolean>(
    () => localStorage.getItem("ez-skills-single-click") === "true"
  );

  const { toast, showToast, dismissToast } = useToast();

  const appUpdater = useAppUpdater({
    onUpdateFound: (version, installNow) => {
      showToast(`ez skills v${version} is available`, {
        actionLabel: "Update",
        onAction: installNow,
        durationMs: 8000,
      });
    },
    onError: (msg) => {
      showToast(msg, { kind: "error" });
    },
  });

  const refreshState = useCallback(async () => {
    const snap = await api.getSnapshot();
    setState(snap.state);
    setVaultDir(snap.vaultDir);
    setMcpBinaryPath(snap.mcpBinaryPath);
    setInitialBackup(snap.initialBackup);
    setSavedSnapshots(snap.savedSnapshots);
    setPlatform(snap.platform);
    document.documentElement.dataset.platform =
      snap.platform === "macos" ? "macos" : "linux";
    return snap.state;
  }, []);

  const refreshDiscovered = useCallback(async () => {
    try {
      const list = await api.discoverUnmanaged();
      setDiscovered(list);
    } catch {
      setDiscovered([]);
    }
  }, []);

  /** Unified IPC action runner that refreshes state and surfaces errors as toasts. */
  const runAction = useCallback(
    async <T,>(
      fn: () => Promise<T>,
      onSuccess?: (res: T) => void | Promise<void>,
      errorPrefix = "Action failed"
    ) => {
      try {
        const res = await fn();
        await refreshState();
        if (onSuccess) await onSuccess(res);
      } catch (err) {
        showToast(`${errorPrefix}: ${err}`, { kind: "error" });
      }
    },
    [refreshState, showToast]
  );

  useEffect(() => {
    refreshState()
      .then((s) => {
        setActiveView({ type: "profile", profileId: s.activeGlobalProfileId });
        if (!welcomeCheckedRef.current) {
          welcomeCheckedRef.current = true;
          try {
            if (localStorage.getItem(WELCOME_STORAGE_KEY) !== "done") {
              setWelcomeQueued(true);
            }
          } catch {
            // storage unavailable
          }
        }
      })
      .catch((err) =>
        showToast(`Failed to load state: ${err}`, { kind: "error" })
      );
    refreshDiscovered();
  }, [refreshState, refreshDiscovered, showToast]);

  // Auto-open Welcome Guide once on first launch after the window paints,
  // deferring if another modal or update install is active.
  useEffect(() => {
    if (!welcomeQueued || activeModal !== null) return;
    const timer = window.setTimeout(() => {
      setWelcomeQueued(false);
      setWelcomeOpen(true);
    }, 350);
    return () => window.clearTimeout(timer);
  }, [welcomeQueued, activeModal]);

  const handleOpenMcpSettings = useCallback(() => {
    setActiveView({ type: "settings" });
    window.requestAnimationFrame(() => {
      window.setTimeout(() => {
        const el = document.getElementById("settings-mcp");
        if (!el) return;
        const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
        el.scrollIntoView({
          block: "center",
          behavior: reduce ? "auto" : "smooth",
        });
        el.classList.remove("mcp-flash");
        void el.offsetWidth;
        el.classList.add("mcp-flash");
        window.setTimeout(() => el.classList.remove("mcp-flash"), 1250);
      }, 60);
    });
  }, []);

  useEffect(() => {
    localStorage.setItem("ez-skills-theme", theme);
    if (theme === "system") {
      delete document.documentElement.dataset.theme;
    } else {
      document.documentElement.dataset.theme = theme;
    }
  }, [theme]);

  useEffect(() => {
    localStorage.setItem(
      "ez-skills-single-click",
      singleClickActivate ? "true" : "false"
    );
  }, [singleClickActivate]);

  useEffect(() => {
    const onFocus = () => {
      document.documentElement.dataset.windowActive = "true";
      refreshState().catch(() => {});
    };
    const onBlur = () => {
      document.documentElement.dataset.windowActive = "false";
    };
    document.documentElement.dataset.windowActive = "true";
    window.addEventListener("focus", onFocus);
    window.addEventListener("blur", onBlur);
    return () => {
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("blur", onBlur);
    };
  }, [refreshState]);

  const handleActivateGlobalProfile = useCallback(
    async (profileId: string) => {
      if (!state) return;
      const prevProfileId = state.activeGlobalProfileId;
      const targetProfile = state.profiles.find((p) => p.id === profileId);
      if (!targetProfile) return;

      setState((curr) =>
        curr ? { ...curr, activeGlobalProfileId: profileId } : curr
      );

      try {
        const report = await api.switchGlobalProfile(profileId);
        await refreshState();
        showToast(
          `Switched to ${targetProfile.name} · ${report.harnessesSynced} harnesses · ${report.activeSkillsCount} active`,
          {
            timing: formatDurationMs(report.durationMs),
            actionLabel: prevProfileId !== profileId ? "Undo" : undefined,
            onAction:
              prevProfileId !== profileId
                ? () => void handleActivateGlobalProfile(prevProfileId)
                : undefined,
          }
        );
      } catch (err) {
        setState((curr) =>
          curr ? { ...curr, activeGlobalProfileId: prevProfileId } : curr
        );
        showToast(`Switch failed: ${err}`, { kind: "error" });
      }
    },
    [state, refreshState, showToast]
  );

  const handleSwitchHarnessProfile = useCallback(
    async (harnessId: string, profileId: string | null) => {
      if (!state) return;
      const harness = state.harnesses.find((h) => h.id === harnessId);
      const prevOverride = state.harnessProfileOverrides[harnessId] ?? null;

      setState((curr) => {
        if (!curr) return curr;
        const nextOverrides = { ...curr.harnessProfileOverrides };
        if (profileId) nextOverrides[harnessId] = profileId;
        else delete nextOverrides[harnessId];
        return { ...curr, harnessProfileOverrides: nextOverrides };
      });

      try {
        const report = await api.switchHarnessProfile(harnessId, profileId);
        await refreshState();
        const profileName = profileId
          ? state.profiles.find((p) => p.id === profileId)?.name ?? profileId
          : "Global";
        showToast(
          `Switched ${harness?.name ?? harnessId} to ${profileName}`,
          {
            timing: formatDurationMs(report.durationMs),
            actionLabel: "Undo",
            onAction: () =>
              void handleSwitchHarnessProfile(harnessId, prevOverride),
          }
        );
      } catch (err) {
        await refreshState();
        showToast(`Switch failed: ${err}`, { kind: "error" });
      }
    },
    [state, refreshState, showToast]
  );

  const handleCheckSkillUpdate = useCallback(
    async (skillId: string) => {
      setCheckingIds((prev) => new Set(prev).add(skillId));
      try {
        const res = await api.checkSkillUpdate(skillId);
        setUpdateResults((prev) => ({ ...prev, [skillId]: res }));
        await refreshState();
        if (res.error) {
          showToast(`Update check failed: ${res.error}`, { kind: "warn" });
        } else if (res.hasUpdate) {
          showToast(
            `Update available (${res.filesChanged} ${
              res.filesChanged === 1 ? "file" : "files"
            } changed)`
          );
        } else {
          showToast("Skill is up to date");
        }
      } catch (err) {
        showToast(`Update check failed: ${err}`, { kind: "error" });
      } finally {
        setCheckingIds((prev) => {
          const next = new Set(prev);
          next.delete(skillId);
          return next;
        });
      }
    },
    [refreshState, showToast]
  );

  const handleCheckAllUpdates = useCallback(async () => {
    if (checkingAll) return;
    setCheckingAll(true);
    try {
      const results = await api.checkAllUpdates();
      const map: Record<string, UpdateCheckResult> = {};
      let updatesFound = 0;
      for (const r of results) {
        map[r.skillId] = r;
        if (r.hasUpdate && !r.error) updatesFound += 1;
      }
      setUpdateResults((prev) => ({ ...prev, ...map }));
      await refreshState();
      if (updatesFound > 0) {
        showToast(
          `${updatesFound} ${updatesFound === 1 ? "update" : "updates"} available`,
          {
            actionLabel: "Show",
            onAction: () => setActiveView({ type: "updates" }),
          }
        );
      } else {
        showToast(`All ${results.length} skills are up to date`);
      }
    } catch (err) {
      showToast(`Update check failed: ${err}`, { kind: "error" });
    } finally {
      setCheckingAll(false);
    }
  }, [checkingAll, refreshState, showToast]);

  const handleApplyUpdate = useCallback(
    async (skillId: string) => {
      setApplyingUpdate(true);
      try {
        const [updated, report] = await api.applySkillUpdate(skillId);
        setUpdateResults((prev) => {
          const next = { ...prev };
          delete next[skillId];
          return next;
        });
        await refreshState();
        showToast(`Updated ${updated.name}`, {
          timing: formatDurationMs(report.durationMs),
        });
      } catch (err) {
        showToast(`Update failed: ${err}`, { kind: "error" });
      } finally {
        setApplyingUpdate(false);
      }
    },
    [refreshState, showToast]
  );

  const handleSaveCopyAndUpdate = useCallback(
    async (skill: Skill) => {
      setApplyingUpdate(true);
      try {
        const [copy] = await api.copySkill(skill.id, skill.profileId, skill.scope);
        // Pause the backup copy so only the updated skill is symlinked into active harnesses
        await api.toggleSkill(copy.id, false);
        const [updated, report] = await api.applySkillUpdate(skill.id);
        setUpdateResults((prev) => {
          const next = { ...prev };
          delete next[skill.id];
          return next;
        });
        await refreshState();
        showToast(`Saved backup copy and updated ${updated.name}`, {
          timing: formatDurationMs(report.durationMs),
        });
      } catch (err) {
        showToast(`Failed: ${err}`, { kind: "error" });
      } finally {
        setApplyingUpdate(false);
      }
    },
    [refreshState, showToast]
  );

  // Global keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (welcomeOpen) return;
      const mod = platform === "macos" ? e.metaKey : e.ctrlKey;
      const tag = (e.target as HTMLElement | null)?.tagName;
      const inInput = tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";

      if (mod && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setActiveModal((curr) =>
          curr?.type === "quickSwitcher" ? null : { type: "quickSwitcher" }
        );
        return;
      }
      if (mod && e.key.toLowerCase() === "n" && !e.shiftKey) {
        e.preventDefault();
        setActiveModal({ type: "install" });
        return;
      }
      if (mod && e.key.toLowerCase() === "f") {
        e.preventDefault();
        searchInputRef.current?.focus();
        return;
      }
      if (mod && e.key.toLowerCase() === "r" && !inInput) {
        e.preventDefault();
        void handleCheckAllUpdates();
        return;
      }
      if (mod && e.altKey && e.key.toLowerCase() === "i") {
        e.preventDefault();
        setInspectorOpen((v) => !v);
        return;
      }
      if (mod && e.shiftKey && e.key.toLowerCase() === "s") {
        e.preventDefault();
        setSidebarCollapsed((v) => !v);
        return;
      }
      if (mod && e.shiftKey && e.key.toLowerCase() === "e") {
        e.preventDefault();
        if (selectedSkillId) setInspectorExpanded((v) => !v);
        return;
      }
      if (mod && e.key === ",") {
        e.preventDefault();
        setActiveView({ type: "settings" });
        return;
      }
      if (
        mod &&
        !e.shiftKey &&
        !e.altKey &&
        e.key >= "1" &&
        e.key <= "9" &&
        state
      ) {
        const target = state.profiles[parseInt(e.key, 10) - 1];
        if (target) {
          e.preventDefault();
          void handleActivateGlobalProfile(target.id);
        }
        return;
      }
      if (e.key === "Escape" && !inInput) {
        setActiveModal(null);
        setInspectorExpanded(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    welcomeOpen,
    platform,
    state,
    selectedSkillId,
    handleActivateGlobalProfile,
    handleCheckAllUpdates,
  ]);

  const visibleSkills = useMemo(() => {
    if (!state) return [];
    let list: Skill[] = [];
    if (activeView.type === "profile") {
      list = state.skills.filter((s) => s.profileId === activeView.profileId);
    } else if (activeView.type === "harness") {
      const effPid = getEffectiveProfileId(state, activeView.harnessId);
      list = state.skills.filter(
        (s) =>
          s.profileId === effPid &&
          scopeMatchesHarness(s.scope, activeView.harnessId)
      );
    }
    const q = searchQuery.trim().toLowerCase();
    if (q) {
      list = list.filter(
        (s) =>
          s.name.toLowerCase().includes(q) ||
          s.description.toLowerCase().includes(q) ||
          s.slug.toLowerCase().includes(q)
      );
    }
    return list.sort((a, b) => a.name.localeCompare(b.name));
  }, [state, activeView, searchQuery]);

  const selectedSkill = useMemo(() => {
    if (!state || !selectedSkillId) return null;
    return state.skills.find((s) => s.id === selectedSkillId) ?? null;
  }, [state, selectedSkillId]);

  if (!state) {
    return (
      <div
        className="app-shell"
        style={{ alignItems: "center", justifyContent: "center" }}
      >
        <span style={{ color: "var(--label-secondary)" }}>
          Loading ez skills…
        </span>
      </div>
    );
  }

  const currentProfile =
    activeView.type === "profile"
      ? state.profiles.find((p) => p.id === activeView.profileId) ?? null
      : null;
  const currentHarness =
    activeView.type === "harness"
      ? state.harnesses.find((h) => h.id === activeView.harnessId) ?? null
      : null;

  const defaultInstallProfileId =
    activeView.type === "profile"
      ? activeView.profileId
      : activeView.type === "harness"
      ? getEffectiveProfileId(state, activeView.harnessId)
      : state.activeGlobalProfileId;

  return (
    <div className="app-shell">
      {!sidebarCollapsed && (
        <Sidebar
          state={state}
          platform={platform}
          activeView={activeView}
          discoveredCount={discovered.length}
          singleClickActivate={singleClickActivate}
          onSelectView={setActiveView}
          onActivateGlobalProfile={handleActivateGlobalProfile}
          onCreateProfile={(name) =>
            runAction(
              () => api.createProfile(name, "", "blue"),
              (p) => {
                setActiveView({ type: "profile", profileId: p.id });
                showToast(`Created profile "${p.name}"`);
              },
              "Could not create profile"
            )
          }
          onDeleteProfile={(profile) =>
            setActiveModal({ type: "deleteProfile", profile })
          }
          onOpenAddHarness={() => setActiveModal({ type: "addHarness" })}
          appUpdater={appUpdater}
        />
      )}

      <div className="main-column">
        <Toolbar
          state={state}
          platform={platform}
          activeView={activeView}
          sidebarCollapsed={sidebarCollapsed}
          inspectorOpen={inspectorOpen}
          scrolled={scrolled}
          searchQuery={searchQuery}
          searchInputRef={searchInputRef}
          checkingUpdates={checkingAll}
          onToggleSidebar={() => setSidebarCollapsed((v) => !v)}
          onToggleInspector={() => setInspectorOpen((v) => !v)}
          onOpenQuickSwitcher={() => setActiveModal({ type: "quickSwitcher" })}
          onSearchChange={setSearchQuery}
          onCheckUpdates={handleCheckAllUpdates}
          onOpenInstall={() => setActiveModal({ type: "install" })}
        />

        <div className="workspace-body">
          <main
            className="content-pane"
            onScroll={(e) => setScrolled(e.currentTarget.scrollTop > 4)}
          >
            {(activeView.type === "profile" ||
              activeView.type === "harness") && (
              <SkillList
                state={state}
                title={currentProfile?.name ?? currentHarness?.name ?? "Skills"}
                profile={currentProfile}
                harness={currentHarness}
                skills={visibleSkills}
                selectedSkillId={selectedSkillId}
                checkingIds={checkingIds}
                searchQuery={searchQuery}
                onSelectSkill={(id) => {
                  setSelectedSkillId(id);
                  setInspectorOpen(true);
                }}
                onCustomizeSkill={(id) => {
                  setSelectedSkillId(id);
                  setInspectorTab("customize");
                  setInspectorOpen(true);
                }}
                onOpenUpdatesTab={(id) => {
                  setSelectedSkillId(id);
                  setInspectorTab("updates");
                  setInspectorOpen(true);
                  if (!updateResults[id]) void handleCheckSkillUpdate(id);
                }}
                onCheckUpdate={handleCheckSkillUpdate}
                onMoveCopySkill={(skill) =>
                  setActiveModal({ type: "moveCopy", skill, mode: "move" })
                }
                onDeleteSkill={(skill) =>
                  setActiveModal({ type: "deleteSkill", skill })
                }
                onSetSkillGroup={(skillId, group) =>
                  runAction(
                    () => api.setSkillGroup(skillId, group),
                    (updated) =>
                      showToast(
                        group
                          ? `Added ${updated.name} to "${group}"`
                          : `Removed ${updated.name} from folder`
                      )
                  )
                }
                onSetSkillGroupBulk={(skillIds, group) =>
                  runAction(
                    () => api.setSkillsGroupBatch(skillIds, group),
                    () =>
                      showToast(
                        group
                          ? `Grouped ${skillIds.length} skills into "${group}"`
                          : `Removed ${skillIds.length} skills from folders`
                      )
                  )
                }
                onDropSkillOnProfile={(skillIds, targetProfileId, copy) => {
                  const targetP = state.profiles.find(
                    (p) => p.id === targetProfileId
                  );
                  return runAction(
                    () =>
                      copy
                        ? api.copySkillsBatch(skillIds, targetProfileId)
                        : api.moveSkillsBatch(skillIds, targetProfileId),
                    ([, report]) =>
                      showToast(
                        `${copy ? "Copied" : "Moved"} ${
                          skillIds.length === 1
                            ? "1 skill"
                            : `${skillIds.length} skills`
                        } to ${targetP?.name ?? targetProfileId}`,
                        { timing: formatDurationMs(report.durationMs) }
                      )
                  );
                }}
                onRenameSkillGroup={(profileId, oldGroup, newGroup) =>
                  runAction(
                    () => api.renameSkillGroup(profileId, oldGroup, newGroup),
                    () =>
                      showToast(
                        newGroup
                          ? `Renamed folder "${oldGroup}" to "${newGroup}"`
                          : `Ungrouped "${oldGroup}"`
                      )
                  )
                }
                onToggleSkillGroup={(profileId, group, enabled) =>
                  runAction(
                    () => api.toggleSkillGroup(profileId, group, enabled),
                    (report) =>
                      showToast(
                        enabled
                          ? `Enabled folder "${group}"`
                          : `Paused folder "${group}"`,
                        { timing: formatDurationMs(report.durationMs) }
                      )
                  )
                }
                onActivateProfile={handleActivateGlobalProfile}
                onSwitchHarnessProfile={handleSwitchHarnessProfile}
                onToggleHarness={(harnessId, enabled) =>
                  runAction(
                    () => api.toggleHarness(harnessId, enabled),
                    (report) =>
                      showToast(
                        enabled ? "Harness enabled" : "Harness paused",
                        { timing: formatDurationMs(report.durationMs) }
                      )
                  )
                }
                onOpenInstall={() => setActiveModal({ type: "install" })}
                onClearSearch={() => setSearchQuery("")}
              />
            )}

            {activeView.type === "updates" && (
              <UpdatesView
                state={state}
                checking={checkingAll}
                onCheckAll={handleCheckAllUpdates}
                onSelectSkillForUpdate={(id) => {
                  setSelectedSkillId(id);
                  setInspectorTab("updates");
                  setInspectorOpen(true);
                  if (!updateResults[id]) void handleCheckSkillUpdate(id);
                }}
              />
            )}

            {activeView.type === "discovered" && (
              <DiscoveredView
                profiles={state.profiles}
                discovered={discovered}
                onRefresh={refreshDiscovered}
                onImport={(item, profileId) =>
                  runAction(
                    () =>
                      api.importDiscovered(
                        item.path,
                        item.slug,
                        profileId,
                        { type: "global" },
                        true
                      ),
                    async ([skill, report]) => {
                      await refreshDiscovered();
                      showToast(`Imported ${skill.name}`, {
                        timing: formatDurationMs(report.durationMs),
                      });
                    },
                    "Import failed"
                  )
                }
              />
            )}

            {activeView.type === "settings" && (
              <SettingsView
                state={state}
                vaultDir={vaultDir}
                mcpBinaryPath={mcpBinaryPath}
                initialBackup={initialBackup}
                savedSnapshots={savedSnapshots}
                discoveredCount={discovered.length}
                theme={theme}
                singleClickActivate={singleClickActivate}
                appUpdater={appUpdater}
                onChangeTheme={setTheme}
                onChangeSingleClick={setSingleClickActivate}
                onToggleHarness={(harnessId, enabled) =>
                  runAction(
                    () => api.toggleHarness(harnessId, enabled),
                    (report) =>
                      showToast(
                        enabled ? "Harness enabled" : "Harness paused",
                        { timing: formatDurationMs(report.durationMs) }
                      )
                  )
                }
                onRemoveCustomHarness={(harnessId) =>
                  runAction(
                    () => api.removeCustomHarness(harnessId),
                    () => showToast("Removed custom harness")
                  )
                }
                onSyncNow={() =>
                  runAction(
                    () => api.syncNow(),
                    (report) =>
                      showToast(
                        `Synced ${report.harnessesSynced} harnesses · ${report.activeSkillsCount} active`,
                        { timing: formatDurationMs(report.durationMs) }
                      )
                  )
                }
                onSaveSnapshot={(name) =>
                  runAction(
                    () => api.saveSetupSnapshot(name),
                    (snap) => showToast(`Saved setup "${snap.name}"`),
                    "Could not save setup"
                  )
                }
                onRequestRestoreSnapshot={(snapshot) =>
                  setActiveModal({ type: "restoreSnapshot", snapshot })
                }
                onDeleteSnapshot={(snap) =>
                  runAction(
                    () => api.deleteSetupSnapshot(snap.id),
                    () => showToast(`Deleted saved setup "${snap.name}"`)
                  )
                }
                onRequestStartFromScratch={() =>
                  setActiveModal({ type: "confirmScratch" })
                }
                onRequestRestoreInitial={() =>
                  setActiveModal({ type: "confirmRestoreInitial" })
                }
                onShowWelcome={() => setWelcomeOpen(true)}
              />
            )}
          </main>

          {inspectorOpen && activeView.type !== "settings" && (
            <Inspector
              state={state}
              skill={selectedSkill}
              tab={inspectorTab}
              expanded={inspectorExpanded}
              updateResult={
                selectedSkill ? updateResults[selectedSkill.id] ?? null : null
              }
              checkingUpdate={
                selectedSkill ? checkingIds.has(selectedSkill.id) : false
              }
              applyingUpdate={applyingUpdate}
              onChangeTab={setInspectorTab}
              onToggleExpand={() => setInspectorExpanded((v) => !v)}
              onMoveCopy={(skill, mode) =>
                setActiveModal({ type: "moveCopy", skill, mode })
              }
              onDelete={(skill) =>
                setActiveModal({ type: "deleteSkill", skill })
              }
              onToggleSkillEnabled={(skill, enabled) =>
                runAction(
                  () => api.toggleSkill(skill.id, enabled),
                  ([, report]) =>
                    showToast(
                      enabled
                        ? `Enabled ${skill.name}`
                        : `Disabled ${skill.name}`,
                      { timing: formatDurationMs(report.durationMs) }
                    )
                )
              }
              onCheckUpdate={handleCheckSkillUpdate}
              onApplyUpdate={handleApplyUpdate}
              onSaveCopyAndUpdate={handleSaveCopyAndUpdate}
              onSkillMutated={async (msg) => {
                await refreshState();
                if (msg) showToast(msg);
              }}
            />
          )}
        </div>

        <Toast toast={toast} onDismiss={dismissToast} />
      </div>

      <AppModals
        modal={activeModal}
        state={state}
        platform={platform}
        activeView={activeView}
        currentHarness={currentHarness}
        defaultInstallProfileId={defaultInstallProfileId}
        selectedSkillId={selectedSkillId}
        initialBackup={initialBackup}
        discoveredCount={discovered.length}
        onClose={() => setActiveModal(null)}
        onSelectView={setActiveView}
        onClearSelectedSkill={() => setSelectedSkillId(null)}
        onClearUpdateResults={() => setUpdateResults({})}
        onActivateGlobalProfile={handleActivateGlobalProfile}
        onSwitchHarnessProfile={handleSwitchHarnessProfile}
        refreshState={refreshState}
        refreshDiscovered={refreshDiscovered}
        showToast={showToast}
      />

      <WelcomeGuide
        open={welcomeOpen}
        onOpenChange={setWelcomeOpen}
        state={state}
        vaultDir={vaultDir}
        initialBackup={initialBackup}
        savedSnapshots={savedSnapshots}
        discoveredCount={discovered.length}
        platform={platform}
        onInstallSkill={() => setActiveModal({ type: "install" })}
        onViewDiscovered={() => setActiveView({ type: "discovered" })}
        onOpenMcpSettings={handleOpenMcpSettings}
      />
    </div>
  );
};

export default App;
