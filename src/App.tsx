import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, CheckCircle2, XOctagon } from "lucide-react";
import { api } from "./api";
import type {
  AppState,
  DiscoveredSkill,
  InitialBackupInfo,
  Profile,
  SetupSnapshotInfo,
  Skill,
  SkillScope,
  UpdateCheckResult,
} from "./types";
import { Sidebar, type ActiveView } from "./components/Sidebar";
import { Toolbar } from "./components/Toolbar";
import { SkillList } from "./components/SkillList";
import { Inspector, type InspectorTab } from "./components/Inspector";
import { QuickSwitcher } from "./components/QuickSwitcher";
import { InstallSheet } from "./components/InstallSheet";
import {
  AddHarnessSheet,
  DeleteAlert,
  DeleteHarnessSkillAlert,
  DiscoveredView,
  MoveCopyModal,
  SettingsView,
  UpdatesView,
} from "./components/Modals";
import { formatDurationMs, scopeMatchesHarness } from "./utils";

interface ToastState {
  id: number;
  kind: "success" | "warn" | "error";
  message: string;
  timing?: string;
  actionLabel?: string;
  onAction?: () => void;
}

export const App: React.FC = () => {
  const [state, setState] = useState<AppState | null>(null);
  const [vaultDir, setVaultDir] = useState("");
  const [initialBackup, setInitialBackup] = useState<InitialBackupInfo | null>(null);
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

  // Modals & Popovers
  const [quickSwitcherOpen, setQuickSwitcherOpen] = useState(false);
  const [installOpen, setInstallOpen] = useState(false);
  const [addHarnessOpen, setAddHarnessOpen] = useState(false);
  const [moveCopyTarget, setMoveCopyTarget] = useState<{
    skill: Skill;
    mode: "move" | "copy";
  } | null>(null);
  const [deleteSkillTarget, setDeleteSkillTarget] = useState<Skill | null>(null);
  const [deleteProfileTarget, setDeleteProfileTarget] = useState<Profile | null>(null);
  const [confirmScratchOpen, setConfirmScratchOpen] = useState(false);
  const [confirmRestoreOpen, setConfirmRestoreOpen] = useState(false);
  const [restoreSnapshotTarget, setRestoreSnapshotTarget] =
    useState<SetupSnapshotInfo | null>(null);

  // Updates tracking
  const [checkingIds, setCheckingIds] = useState<Set<string>>(new Set());
  const [checkingAll, setCheckingAll] = useState(false);
  const [applyingUpdate, setApplyingUpdate] = useState(false);
  const [updateResults, setUpdateResults] = useState<
    Record<string, UpdateCheckResult>
  >({});

  // Preferences (persisted in localStorage)
  const [theme, setTheme] = useState<"system" | "light" | "dark">(() => {
    const saved = localStorage.getItem("ez-skills-theme");
    return saved === "light" || saved === "dark" ? saved : "system";
  });
  const [singleClickActivate, setSingleClickActivate] = useState<boolean>(() => {
    return localStorage.getItem("ez-skills-single-click") === "true";
  });

  // Toast
  const [toast, setToast] = useState<ToastState | null>(null);
  const toastTimer = useRef<number | null>(null);

  const showToast = useCallback(
    (
      message: string,
      opts?: {
        kind?: "success" | "warn" | "error";
        timing?: string;
        actionLabel?: string;
        onAction?: () => void;
        durationMs?: number;
      }
    ) => {
      if (toastTimer.current) {
        window.clearTimeout(toastTimer.current);
      }
      const next: ToastState = {
        id: Date.now(),
        kind: opts?.kind ?? "success",
        message,
        timing: opts?.timing,
        actionLabel: opts?.actionLabel,
        onAction: opts?.onAction,
      };
      setToast(next);
      if (next.kind !== "error") {
        toastTimer.current = window.setTimeout(() => {
          setToast((curr) => (curr?.id === next.id ? null : curr));
        }, opts?.durationMs ?? (opts?.actionLabel ? 5000 : 2800));
      }
    },
    []
  );

  const refreshState = useCallback(async () => {
    const snap = await api.getSnapshot();
    setState(snap.state);
    setVaultDir(snap.vaultDir);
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

  // Initial load
  useEffect(() => {
    refreshState()
      .then((s) => {
        setActiveView({ type: "profile", profileId: s.activeGlobalProfileId });
      })
      .catch((err) => showToast(`Failed to load state: ${err}`, { kind: "error" }));
    refreshDiscovered();
  }, [refreshState, refreshDiscovered, showToast]);

  // Apply theme attribute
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

  // Window active/inactive focus state (also reload state in case MCP modified it)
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

  // ─── Actions ───────────────────────────────────────────────────────────────

  const handleActivateGlobalProfile = useCallback(
    async (profileId: string) => {
      if (!state) return;
      const prevProfileId = state.activeGlobalProfileId;
      const targetProfile = state.profiles.find((p) => p.id === profileId);
      if (!targetProfile) return;

      // Optimistic update for instant feel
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
                ? () => {
                    handleActivateGlobalProfile(prevProfileId);
                  }
                : undefined,
          }
        );
      } catch (err) {
        // Rollback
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

      // Optimistic update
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
            onAction: () => {
              handleSwitchHarnessProfile(harnessId, prevOverride);
            },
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
        showToast(`${updatesFound} ${updatesFound === 1 ? "update" : "updates"} available`, {
          actionLabel: "Show",
          onAction: () => setActiveView({ type: "updates" }),
        });
      } else {
        showToast(`All ${results.length} skills are up to date`);
      }
    } catch (err) {
      showToast(`Update check failed: ${err}`, { kind: "error" });
    } finally {
      setCheckingAll(false);
    }
  }, [refreshState, showToast]);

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
        await api.copySkill(skill.id, skill.profileId, skill.scope);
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

  // ─── Global Keyboard Shortcuts (§6) ────────────────────────────────────────

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const mod = platform === "macos" ? e.metaKey : e.ctrlKey;
      const tag = (e.target as HTMLElement | null)?.tagName;
      const inInput = tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";

      if (mod && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setQuickSwitcherOpen((v) => !v);
        return;
      }
      if (mod && e.key.toLowerCase() === "n" && !e.shiftKey) {
        e.preventDefault();
        setInstallOpen(true);
        return;
      }
      if (mod && e.key.toLowerCase() === "f") {
        e.preventDefault();
        searchInputRef.current?.focus();
        return;
      }
      if (mod && e.key.toLowerCase() === "r") {
        e.preventDefault();
        handleCheckAllUpdates();
        return;
      }
      if (mod && e.altKey && e.key.toLowerCase() === "i") {
        e.preventDefault();
        setInspectorOpen((v) => !v);
        return;
      }
      if (e.ctrlKey && e.metaKey && e.key.toLowerCase() === "s") {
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
      // ⌘1 - ⌘9 quick global profile switch
      if (mod && !e.shiftKey && !e.altKey && e.key >= "1" && e.key <= "9" && state) {
        const idx = parseInt(e.key, 10) - 1;
        const target = state.profiles[idx];
        if (target) {
          e.preventDefault();
          handleActivateGlobalProfile(target.id);
        }
        return;
      }
      if (e.key === "Escape" && !inInput) {
        setQuickSwitcherOpen(false);
        setInstallOpen(false);
        setAddHarnessOpen(false);
        setMoveCopyTarget(null);
        setDeleteSkillTarget(null);
        setDeleteProfileTarget(null);
        setInspectorExpanded(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    platform,
    state,
    selectedSkillId,
    handleActivateGlobalProfile,
    handleCheckAllUpdates,
  ]);

  // ─── Derived View Data ─────────────────────────────────────────────────────

  const visibleSkills = useMemo(() => {
    if (!state) return [];
    let list: Skill[] = [];
    if (activeView.type === "profile") {
      list = state.skills.filter((s) => s.profileId === activeView.profileId);
    } else if (activeView.type === "harness") {
      const effPid =
        state.harnessProfileOverrides[activeView.harnessId] ??
        state.activeGlobalProfileId;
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
      <div className="app-shell" style={{ alignItems: "center", justifyContent: "center" }}>
        <span style={{ color: "var(--label-secondary)" }}>Loading ez skills…</span>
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
      ? state.harnessProfileOverrides[activeView.harnessId] ??
        state.activeGlobalProfileId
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
          onSelectView={(v) => setActiveView(v)}
          onActivateGlobalProfile={handleActivateGlobalProfile}
          onCreateProfile={async (name) => {
            try {
              const p = await api.createProfile(name, "", "blue");
              await refreshState();
              setActiveView({ type: "profile", profileId: p.id });
              showToast(`Created profile "${p.name}"`);
            } catch (err) {
              showToast(`Could not create profile: ${err}`, { kind: "error" });
            }
          }}
          onDeleteProfile={(p) => setDeleteProfileTarget(p)}
          onOpenAddHarness={() => setAddHarnessOpen(true)}
          onDropSkillOnProfile={async (skillId, targetProfileId, copy) => {
            const targetP = state.profiles.find((p) => p.id === targetProfileId);
            try {
              if (copy) {
                const [s] = await api.copySkill(skillId, targetProfileId);
                await refreshState();
                showToast(`Copied ${s.name} to ${targetP?.name ?? targetProfileId}`);
              } else {
                const [s] = await api.moveSkill(skillId, targetProfileId);
                await refreshState();
                showToast(`Moved ${s.name} to ${targetP?.name ?? targetProfileId}`);
              }
            } catch (err) {
              showToast(`Action failed: ${err}`, { kind: "error" });
            }
          }}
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
          onOpenQuickSwitcher={() => setQuickSwitcherOpen(true)}
          onSearchChange={setSearchQuery}
          onCheckUpdates={handleCheckAllUpdates}
          onOpenInstall={() => setInstallOpen(true)}
        />

        <div className="workspace-body">
          <main
            className="content-pane"
            onScroll={(e) => setScrolled(e.currentTarget.scrollTop > 4)}
          >
            {(activeView.type === "profile" || activeView.type === "harness") && (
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
                  if (!updateResults[id]) {
                    handleCheckSkillUpdate(id);
                  }
                }}
                onCheckUpdate={handleCheckSkillUpdate}
                onMoveCopySkill={(skill) =>
                  setMoveCopyTarget({ skill, mode: "move" })
                }
                onDeleteSkill={(skill) => setDeleteSkillTarget(skill)}
                onSetSkillGroup={async (skillId, group) => {
                  const updated = await api.setSkillGroup(skillId, group);
                  await refreshState();
                  showToast(
                    group
                      ? `Added ${updated.name} to "${group}"`
                      : `Removed ${updated.name} from folder`
                  );
                }}
                onSetSkillGroupBulk={async (skillIds, group) => {
                  for (const id of skillIds) {
                    await api.setSkillGroup(id, group);
                  }
                  await refreshState();
                  showToast(
                    group
                      ? `Grouped ${skillIds.length} skills into "${group}"`
                      : `Removed ${skillIds.length} skills from folders`
                  );
                }}
                onDropSkillOnProfile={async (skillIds, targetProfileId, copy) => {
                  const targetP = state.profiles.find(
                    (p) => p.id === targetProfileId
                  );
                  for (const id of skillIds) {
                    if (copy) await api.copySkill(id, targetProfileId);
                    else await api.moveSkill(id, targetProfileId);
                  }
                  await refreshState();
                  showToast(
                    `${copy ? "Copied" : "Moved"} ${
                      skillIds.length === 1 ? "1 skill" : `${skillIds.length} skills`
                    } to ${targetP?.name ?? targetProfileId}`
                  );
                }}
                onRenameSkillGroup={async (profileId, oldGroup, newGroup) => {
                  await api.renameSkillGroup(profileId, oldGroup, newGroup);
                  await refreshState();
                  showToast(
                    newGroup
                      ? `Renamed folder "${oldGroup}" to "${newGroup}"`
                      : `Ungrouped "${oldGroup}"`
                  );
                }}
                onToggleSkillGroup={async (profileId, group, enabled) => {
                  const report = await api.toggleSkillGroup(
                    profileId,
                    group,
                    enabled
                  );
                  await refreshState();
                  showToast(
                    enabled
                      ? `Enabled folder "${group}"`
                      : `Paused folder "${group}"`,
                    { timing: formatDurationMs(report.durationMs) }
                  );
                }}
                onActivateProfile={handleActivateGlobalProfile}
                onSwitchHarnessProfile={handleSwitchHarnessProfile}
                onToggleHarness={async (harnessId, enabled) => {
                  try {
                    const report = await api.toggleHarness(harnessId, enabled);
                    await refreshState();
                    showToast(
                      enabled ? "Harness enabled" : "Harness paused",
                      { timing: formatDurationMs(report.durationMs) }
                    );
                  } catch (err) {
                    showToast(`Failed: ${err}`, { kind: "error" });
                  }
                }}
                onOpenInstall={() => setInstallOpen(true)}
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
                  if (!updateResults[id]) {
                    handleCheckSkillUpdate(id);
                  }
                }}
              />
            )}

            {activeView.type === "discovered" && (
              <DiscoveredView
                profiles={state.profiles}
                discovered={discovered}
                onRefresh={refreshDiscovered}
                onImport={async (item, profileId) => {
                  try {
                    const [skill, report] = await api.importDiscovered(
                      item.path,
                      item.slug,
                      profileId,
                      { type: "global" },
                      true
                    );
                    await refreshState();
                    await refreshDiscovered();
                    showToast(`Imported ${skill.name}`, {
                      timing: formatDurationMs(report.durationMs),
                    });
                  } catch (err) {
                    showToast(`Import failed: ${err}`, { kind: "error" });
                  }
                }}
              />
            )}

            {activeView.type === "settings" && (
              <SettingsView
                state={state}
                vaultDir={vaultDir}
                initialBackup={initialBackup}
                savedSnapshots={savedSnapshots}
                discoveredCount={discovered.length}
                theme={theme}
                singleClickActivate={singleClickActivate}
                onChangeTheme={setTheme}
                onChangeSingleClick={setSingleClickActivate}
                onToggleHarness={async (harnessId, enabled) => {
                  const report = await api.toggleHarness(harnessId, enabled);
                  await refreshState();
                  showToast(enabled ? "Harness enabled" : "Harness paused", {
                    timing: formatDurationMs(report.durationMs),
                  });
                }}
                onRemoveCustomHarness={async (harnessId) => {
                  await api.removeCustomHarness(harnessId);
                  await refreshState();
                  showToast("Removed custom harness");
                }}
                onSyncNow={async () => {
                  const report = await api.syncNow();
                  await refreshState();
                  showToast(
                    `Synced ${report.harnessesSynced} harnesses · ${report.activeSkillsCount} active`,
                    { timing: formatDurationMs(report.durationMs) }
                  );
                }}
                onSaveSnapshot={async (name) => {
                  try {
                    const snap = await api.saveSetupSnapshot(name);
                    await refreshState();
                    showToast(`Saved setup "${snap.name}"`);
                  } catch (err) {
                    showToast(`Could not save setup: ${err}`, { kind: "error" });
                  }
                }}
                onRequestRestoreSnapshot={(snap) => setRestoreSnapshotTarget(snap)}
                onDeleteSnapshot={async (snap) => {
                  try {
                    await api.deleteSetupSnapshot(snap.id);
                    await refreshState();
                    showToast(`Deleted saved setup "${snap.name}"`);
                  } catch (err) {
                    showToast(`Failed: ${err}`, { kind: "error" });
                  }
                }}
                onRequestStartFromScratch={() => setConfirmScratchOpen(true)}
                onRequestRestoreInitial={() => setConfirmRestoreOpen(true)}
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
              onMoveCopy={(skill, mode) => setMoveCopyTarget({ skill, mode })}
              onDelete={(skill) => setDeleteSkillTarget(skill)}
              onToggleSkillEnabled={async (skill, enabled) => {
                const [, report] = await api.toggleSkill(skill.id, enabled);
                await refreshState();
                showToast(
                  enabled ? `Enabled ${skill.name}` : `Disabled ${skill.name}`,
                  { timing: formatDurationMs(report.durationMs) }
                );
              }}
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

        {/* Toast */}
        {toast && (
          <div className="toast-container" aria-live="polite">
            <div className="toast">
              {toast.kind === "success" && (
                <CheckCircle2
                  size={15}
                  strokeWidth={1.9}
                  style={{ color: "var(--green-text)", flexShrink: 0 }}
                />
              )}
              {toast.kind === "warn" && (
                <AlertTriangle
                  size={15}
                  strokeWidth={1.9}
                  style={{ color: "var(--amber-text)", flexShrink: 0 }}
                />
              )}
              {toast.kind === "error" && (
                <XOctagon
                  size={15}
                  strokeWidth={1.9}
                  style={{ color: "var(--red-text)", flexShrink: 0 }}
                />
              )}
              <span>{toast.message}</span>
              {toast.timing && (
                <span className="toast-timing">· {toast.timing}</span>
              )}
              {toast.actionLabel && toast.onAction && (
                <>
                  <span className="toast-divider" />
                  <button
                    type="button"
                    className="toast-action"
                    onClick={() => {
                      toast.onAction?.();
                      setToast(null);
                    }}
                  >
                    {toast.actionLabel}
                  </button>
                </>
              )}
              {toast.kind === "error" && (
                <button
                  type="button"
                  className="toast-action"
                  onClick={() => setToast(null)}
                >
                  Dismiss
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Popovers & Sheets */}
      {quickSwitcherOpen && (
        <QuickSwitcher
          state={state}
          platform={platform}
          defaultScope={
            activeView.type === "harness" ? activeView.harnessId : "global"
          }
          onClose={() => setQuickSwitcherOpen(false)}
          onSwitchGlobal={handleActivateGlobalProfile}
          onSwitchHarness={handleSwitchHarnessProfile}
        />
      )}

      {installOpen && (
        <InstallSheet
          state={state}
          defaultProfileId={defaultInstallProfileId}
          defaultHarnessId={
            activeView.type === "harness" ? activeView.harnessId : null
          }
          onClose={() => setInstallOpen(false)}
          onInstalled={async (count, profileId) => {
            await refreshState();
            const pName =
              state.profiles.find((p) => p.id === profileId)?.name ?? profileId;
            setActiveView({ type: "profile", profileId });
            showToast(
              `Installed ${count} ${count === 1 ? "skill" : "skills"} into ${pName}`
            );
          }}
        />
      )}

      {addHarnessOpen && (
        <AddHarnessSheet
          onClose={() => setAddHarnessOpen(false)}
          onAdd={async (name, skillsDir) => {
            const [h, report] = await api.addCustomHarness(name, skillsDir);
            await refreshState();
            setActiveView({ type: "harness", harnessId: h.id });
            showToast(`Added harness ${h.name}`, {
              timing: formatDurationMs(report.durationMs),
            });
          }}
        />
      )}

      {moveCopyTarget && (
        <MoveCopyModal
          state={state}
          skill={moveCopyTarget.skill}
          initialMode={moveCopyTarget.mode}
          onClose={() => setMoveCopyTarget(null)}
          onCommit={async (mode, targetProfileId, targetScope: SkillScope) => {
            const targetName =
              state.profiles.find((p) => p.id === targetProfileId)?.name ??
              targetProfileId;
            if (mode === "move") {
              const [, report] = await api.moveSkill(
                moveCopyTarget.skill.id,
                targetProfileId,
                targetScope
              );
              await refreshState();
              showToast(
                `Moved ${moveCopyTarget.skill.name} to ${targetName}`,
                { timing: formatDurationMs(report.durationMs) }
              );
            } else {
              const [, report] = await api.copySkill(
                moveCopyTarget.skill.id,
                targetProfileId,
                targetScope
              );
              await refreshState();
              showToast(
                `Copied ${moveCopyTarget.skill.name} to ${targetName}`,
                { timing: formatDurationMs(report.durationMs) }
              );
            }
          }}
        />
      )}

      {deleteSkillTarget && (() => {
        const targetProfile = state.profiles.find(
          (p) => p.id === deleteSkillTarget.profileId
        );
        const profileName = targetProfile?.name ?? deleteSkillTarget.profileId;

        if (activeView.type === "harness" && currentHarness) {
          return (
            <DeleteHarnessSkillAlert
              skillName={deleteSkillTarget.name}
              harnessName={currentHarness.name}
              profileName={profileName}
              onCancel={() => setDeleteSkillTarget(null)}
              onRemoveFromHarness={async () => {
                const [, report] = await api.removeSkillFromHarness(
                  deleteSkillTarget.id,
                  currentHarness.id
                );
                if (selectedSkillId === deleteSkillTarget.id) {
                  setSelectedSkillId(null);
                }
                await refreshState();
                showToast(
                  `Removed ${deleteSkillTarget.name} from ${currentHarness.name}`,
                  { timing: formatDurationMs(report.durationMs) }
                );
              }}
              onDeleteFromProfile={async () => {
                const report = await api.deleteSkill(deleteSkillTarget.id);
                if (selectedSkillId === deleteSkillTarget.id) {
                  setSelectedSkillId(null);
                }
                await refreshState();
                showToast(`Deleted ${deleteSkillTarget.name} from ${profileName}`, {
                  timing: formatDurationMs(report.durationMs),
                });
              }}
            />
          );
        }

        const originItem =
          deleteSkillTarget.origin.type === "local"
            ? {
                icon: "safe" as const,
                label: "Original folder untouched",
                text: deleteSkillTarget.origin.sourcePath,
              }
            : deleteSkillTarget.origin.type === "git"
            ? {
                icon: "safe" as const,
                label: "Origin untouched",
                text: `Reinstall anytime from ${deleteSkillTarget.origin.displayRepo}.`,
              }
            : deleteSkillTarget.origin.type === "url"
            ? {
                icon: "safe" as const,
                label: "Source URL untouched",
                text: "You can reinstall this skill from its URL anytime.",
              }
            : {
                icon: "vault" as const,
                label: "Custom skill",
                text: "Created locally in ez skills and cannot be reinstalled.",
              };

        return (
          <DeleteAlert
            title={`Delete "${deleteSkillTarget.name}"?`}
            body={`Removes this skill from "${profileName}" and deletes ez skills' local copy.`}
            details={[
              {
                icon: "unlink",
                label: "Profile & harnesses",
                text: `Removed from "${profileName}" and unlinked from active harnesses.`,
              },
              {
                icon: "vault",
                label: "ez skills vault",
                text: "Permanently deletes ~/.ez-skills/vault files and local edits.",
              },
              originItem,
            ]}
            confirmLabel="Delete Skill"
            onCancel={() => setDeleteSkillTarget(null)}
            onConfirm={async () => {
              const report = await api.deleteSkill(deleteSkillTarget.id);
              if (selectedSkillId === deleteSkillTarget.id) {
                setSelectedSkillId(null);
              }
              await refreshState();
              showToast(`Deleted ${deleteSkillTarget.name}`, {
                timing: formatDurationMs(report.durationMs),
              });
            }}
          />
        );
      })()}

      {deleteProfileTarget && (
        <DeleteAlert
          title={`Delete profile "${deleteProfileTarget.name}"?`}
          body={`All skills inside "${deleteProfileTarget.name}" will be removed and unlinked.`}
          details={[
            {
              icon: "vault",
              label: "Profile & vault copies",
              text: "Deletes stored vault files for skills in this profile.",
            },
            {
              icon: "safe",
              label: "Other profiles untouched",
              text: "Other profiles and external folders on disk are not affected.",
            },
          ]}
          confirmLabel="Delete Profile"
          onCancel={() => setDeleteProfileTarget(null)}
          onConfirm={async () => {
            const report = await api.deleteProfile(deleteProfileTarget.id);
            const next = await refreshState();
            setActiveView({
              type: "profile",
              profileId: next.activeGlobalProfileId,
            });
            showToast(`Deleted profile ${deleteProfileTarget.name}`, {
              timing: formatDurationMs(report.durationMs),
            });
          }}
        />
      )}

      {confirmScratchOpen && (
        <DeleteAlert
          title="Start from scratch?"
          body={
            initialBackup
              ? "All current skills and discovered skills in your harnesses will be cleared to 0. Your original initial snapshot remains safely stored and can be restored anytime."
              : `Your current ${state.skills.length} managed skills and ${discovered.length} discovered harness skills will be safely backed up to ~/.ez-skills/backups/initial before clearing everything to 0 skills. You can restore your initial state at any time.`
          }
          confirmLabel="Start from Scratch"
          onCancel={() => setConfirmScratchOpen(false)}
          onConfirm={async () => {
            const [, report] = await api.startFromScratch();
            setSelectedSkillId(null);
            setUpdateResults({});
            await refreshState();
            await refreshDiscovered();
            showToast("Started from scratch · 0 skills active", {
              timing: formatDurationMs(report.durationMs),
            });
          }}
        />
      )}

      {confirmRestoreOpen && initialBackup && (
        <DeleteAlert
          title="Restore initial state?"
          body={`Restores your initial snapshot (${initialBackup.profilesCount} profiles, ${initialBackup.managedSkillsCount} managed, ${initialBackup.discoveredSkillsCount} discovered skills).`}
          confirmLabel="Restore Initial State"
          onCancel={() => setConfirmRestoreOpen(false)}
          onConfirm={async () => {
            const report = await api.restoreInitialState();
            setSelectedSkillId(null);
            setUpdateResults({});
            await refreshState();
            await refreshDiscovered();
            showToast("Restored initial state", {
              timing: formatDurationMs(report.durationMs),
            });
          }}
        />
      )}

      {restoreSnapshotTarget && (
        <DeleteAlert
          title={`Restore "${restoreSnapshotTarget.name}"?`}
          body={`Replaces your current setup with "${restoreSnapshotTarget.name}" (${restoreSnapshotTarget.profilesCount} profiles, ${restoreSnapshotTarget.managedSkillsCount} managed skills) and re-syncs all harnesses.`}
          details={[
            {
              icon: "safe",
              label: "Snapshot preserved",
              text: "This saved setup stays in Settings so you can return to it again later.",
            },
          ]}
          confirmLabel="Restore Setup"
          onCancel={() => setRestoreSnapshotTarget(null)}
          onConfirm={async () => {
            const report = await api.restoreSetupSnapshot(restoreSnapshotTarget.id);
            setSelectedSkillId(null);
            setUpdateResults({});
            await refreshState();
            await refreshDiscovered();
            showToast(`Restored "${restoreSnapshotTarget.name}"`, {
              timing: formatDurationMs(report.durationMs),
            });
          }}
        />
      )}
    </div>
  );
};

export default App;
