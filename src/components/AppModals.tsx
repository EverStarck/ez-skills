import React from "react";
import { api } from "../api";
import type { ShowToastFn } from "../hooks/useToast";
import type {
  AppState,
  Harness,
  InitialBackupInfo,
  Profile,
  SetupSnapshotInfo,
  Skill,
  SkillScope,
} from "../types";
import { formatDurationMs } from "../utils";
import { InstallSheet } from "./InstallSheet";
import {
  AddHarnessSheet,
  DeleteAlert,
  DeleteHarnessSkillAlert,
  MoveCopyModal,
} from "./Modals";
import { QuickSwitcher } from "./QuickSwitcher";
import type { ActiveView } from "./Sidebar";

export type ActiveModal =
  | null
  | { type: "quickSwitcher" }
  | { type: "install" }
  | { type: "addHarness" }
  | { type: "moveCopy"; skill: Skill; mode: "move" | "copy" }
  | { type: "deleteSkill"; skill: Skill }
  | { type: "deleteProfile"; profile: Profile }
  | { type: "confirmScratch" }
  | { type: "confirmRestoreInitial" }
  | { type: "restoreSnapshot"; snapshot: SetupSnapshotInfo };

interface AppModalsProps {
  modal: ActiveModal;
  state: AppState;
  platform: string;
  activeView: ActiveView;
  currentHarness: Harness | null;
  defaultInstallProfileId: string;
  selectedSkillId: string | null;
  initialBackup: InitialBackupInfo | null;
  discoveredCount: number;
  onClose: () => void;
  onSelectView: (v: ActiveView) => void;
  onClearSelectedSkill: () => void;
  onClearUpdateResults: () => void;
  onActivateGlobalProfile: (profileId: string) => void;
  onSwitchHarnessProfile: (harnessId: string, profileId: string | null) => void;
  refreshState: () => Promise<AppState>;
  refreshDiscovered: () => Promise<void>;
  showToast: ShowToastFn;
}

export const AppModals: React.FC<AppModalsProps> = ({
  modal,
  state,
  platform,
  activeView,
  currentHarness,
  defaultInstallProfileId,
  selectedSkillId,
  initialBackup,
  discoveredCount,
  onClose,
  onSelectView,
  onClearSelectedSkill,
  onClearUpdateResults,
  onActivateGlobalProfile,
  onSwitchHarnessProfile,
  refreshState,
  refreshDiscovered,
  showToast,
}) => {
  if (!modal) return null;

  switch (modal.type) {
    case "quickSwitcher":
      return (
        <QuickSwitcher
          state={state}
          platform={platform}
          defaultScope={
            activeView.type === "harness" ? activeView.harnessId : "global"
          }
          onClose={onClose}
          onSwitchGlobal={onActivateGlobalProfile}
          onSwitchHarness={onSwitchHarnessProfile}
        />
      );

    case "install":
      return (
        <InstallSheet
          state={state}
          defaultProfileId={defaultInstallProfileId}
          defaultHarnessId={
            activeView.type === "harness" ? activeView.harnessId : null
          }
          onClose={onClose}
          onInstalled={async (count, profileId) => {
            await refreshState();
            const pName =
              state.profiles.find((p) => p.id === profileId)?.name ?? profileId;
            onSelectView({ type: "profile", profileId });
            showToast(
              `Installed ${count} ${count === 1 ? "skill" : "skills"} into ${pName}`
            );
          }}
        />
      );

    case "addHarness":
      return (
        <AddHarnessSheet
          onClose={onClose}
          onAdd={async (name, skillsDir) => {
            const [h, report] = await api.addCustomHarness(name, skillsDir);
            await refreshState();
            onSelectView({ type: "harness", harnessId: h.id });
            showToast(`Added harness ${h.name}`, {
              timing: formatDurationMs(report.durationMs),
            });
          }}
        />
      );

    case "moveCopy":
      return (
        <MoveCopyModal
          state={state}
          skill={modal.skill}
          initialMode={modal.mode}
          onClose={onClose}
          onCommit={async (mode, targetProfileId, targetScope: SkillScope) => {
            const targetName =
              state.profiles.find((p) => p.id === targetProfileId)?.name ??
              targetProfileId;
            try {
              const [, report] =
                mode === "move"
                  ? await api.moveSkill(modal.skill.id, targetProfileId, targetScope)
                  : await api.copySkill(modal.skill.id, targetProfileId, targetScope);
              await refreshState();
              showToast(
                `${mode === "move" ? "Moved" : "Copied"} ${modal.skill.name} to ${targetName}`,
                { timing: formatDurationMs(report.durationMs) }
              );
            } catch (err) {
              showToast(`Action failed: ${err}`, { kind: "error" });
            }
          }}
        />
      );

    case "deleteSkill": {
      const skill = modal.skill;
      const targetProfile = state.profiles.find((p) => p.id === skill.profileId);
      const profileName = targetProfile?.name ?? skill.profileId;

      if (activeView.type === "harness" && currentHarness) {
        return (
          <DeleteHarnessSkillAlert
            skillName={skill.name}
            harnessName={currentHarness.name}
            profileName={profileName}
            onCancel={onClose}
            onRemoveFromHarness={async () => {
              try {
                const [, report] = await api.removeSkillFromHarness(
                  skill.id,
                  currentHarness.id
                );
                if (selectedSkillId === skill.id) onClearSelectedSkill();
                await refreshState();
                showToast(
                  `Removed ${skill.name} from ${currentHarness.name}`,
                  { timing: formatDurationMs(report.durationMs) }
                );
              } catch (err) {
                showToast(`Failed: ${err}`, { kind: "error" });
              }
            }}
            onDeleteFromProfile={async () => {
              try {
                const report = await api.deleteSkill(skill.id);
                if (selectedSkillId === skill.id) onClearSelectedSkill();
                await refreshState();
                showToast(`Deleted ${skill.name} from ${profileName}`, {
                  timing: formatDurationMs(report.durationMs),
                });
              } catch (err) {
                showToast(`Failed: ${err}`, { kind: "error" });
              }
            }}
          />
        );
      }

      const originItem =
        skill.origin.type === "local"
          ? {
              icon: "safe" as const,
              label: "Original folder untouched",
              text: skill.origin.sourcePath,
            }
          : skill.origin.type === "git"
          ? {
              icon: "safe" as const,
              label: "Origin untouched",
              text: `Reinstall anytime from ${skill.origin.displayRepo}.`,
            }
          : skill.origin.type === "url"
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
          title={`Delete "${skill.name}"?`}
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
          onCancel={onClose}
          onConfirm={async () => {
            try {
              const report = await api.deleteSkill(skill.id);
              if (selectedSkillId === skill.id) onClearSelectedSkill();
              await refreshState();
              showToast(`Deleted ${skill.name}`, {
                timing: formatDurationMs(report.durationMs),
              });
            } catch (err) {
              showToast(`Delete failed: ${err}`, { kind: "error" });
            }
          }}
        />
      );
    }

    case "deleteProfile": {
      const profile = modal.profile;
      return (
        <DeleteAlert
          title={`Delete profile "${profile.name}"?`}
          body={`All skills inside "${profile.name}" will be removed and unlinked.`}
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
          onCancel={onClose}
          onConfirm={async () => {
            try {
              const report = await api.deleteProfile(profile.id);
              const next = await refreshState();
              onSelectView({
                type: "profile",
                profileId: next.activeGlobalProfileId,
              });
              showToast(`Deleted profile ${profile.name}`, {
                timing: formatDurationMs(report.durationMs),
              });
            } catch (err) {
              showToast(`Delete failed: ${err}`, { kind: "error" });
            }
          }}
        />
      );
    }

    case "confirmScratch":
      return (
        <DeleteAlert
          title="Start from scratch?"
          body={
            initialBackup
              ? "All current skills and discovered skills in your harnesses will be cleared to 0. A safety snapshot of your current work is saved automatically."
              : `Your current ${state.skills.length} managed skills and ${discoveredCount} discovered harness skills will be safely backed up to ~/.ez-skills/backups/initial before clearing everything to 0 skills.`
          }
          confirmLabel="Start from Scratch"
          onCancel={onClose}
          onConfirm={async () => {
            try {
              const [, report] = await api.startFromScratch();
              onClearSelectedSkill();
              onClearUpdateResults();
              const next = await refreshState();
              await refreshDiscovered();
              onSelectView({
                type: "profile",
                profileId: next.activeGlobalProfileId,
              });
              showToast("Started from scratch · 0 skills active", {
                timing: formatDurationMs(report.durationMs),
              });
            } catch (err) {
              showToast(`Reset failed: ${err}`, { kind: "error" });
            }
          }}
        />
      );

    case "confirmRestoreInitial":
      if (!initialBackup) return null;
      return (
        <DeleteAlert
          title="Restore initial state?"
          body={`Restores your initial snapshot (${initialBackup.profilesCount} profiles, ${initialBackup.managedSkillsCount} managed, ${initialBackup.discoveredSkillsCount} discovered skills).`}
          confirmLabel="Restore Initial State"
          onCancel={onClose}
          onConfirm={async () => {
            try {
              const report = await api.restoreInitialState();
              onClearSelectedSkill();
              onClearUpdateResults();
              const next = await refreshState();
              await refreshDiscovered();
              onSelectView({
                type: "profile",
                profileId: next.activeGlobalProfileId,
              });
              showToast("Restored initial state", {
                timing: formatDurationMs(report.durationMs),
              });
            } catch (err) {
              showToast(`Restore failed: ${err}`, { kind: "error" });
            }
          }}
        />
      );

    case "restoreSnapshot": {
      const snap = modal.snapshot;
      return (
        <DeleteAlert
          title={`Restore "${snap.name}"?`}
          body={`Replaces your current setup with "${snap.name}" (${snap.profilesCount} profiles, ${snap.managedSkillsCount} managed skills) and re-syncs all harnesses.`}
          details={[
            {
              icon: "safe",
              label: "Snapshot preserved",
              text: "This saved setup stays in Settings so you can return to it again later.",
            },
          ]}
          confirmLabel="Restore Setup"
          onCancel={onClose}
          onConfirm={async () => {
            try {
              const report = await api.restoreSetupSnapshot(snap.id);
              onClearSelectedSkill();
              onClearUpdateResults();
              const next = await refreshState();
              await refreshDiscovered();
              onSelectView({
                type: "profile",
                profileId: next.activeGlobalProfileId,
              });
              showToast(`Restored "${snap.name}"`, {
                timing: formatDurationMs(report.durationMs),
              });
            } catch (err) {
              showToast(`Restore failed: ${err}`, { kind: "error" });
            }
          }}
        />
      );
    }
  }
};
