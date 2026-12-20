import { invoke } from "@tauri-apps/api/core";
import type {
  DiscoveredSkill,
  FileDiff,
  GitInspectResult,
  Harness,
  InitialBackupInfo,
  InstallGitBatchRequest,
  InstallSkillRequest,
  Profile,
  SetupSnapshotInfo,
  Skill,
  SkillFileEntry,
  SkillScope,
  SkillVersion,
  StateSnapshot,
  SyncReport,
  UpdateCheckResult,
} from "./types";

export const api = {
  getSnapshot: () => invoke<StateSnapshot>("get_snapshot"),

  createProfile: (name: string, description: string, color: string) =>
    invoke<Profile>("create_profile", { name, description, color }),

  updateProfile: (
    profileId: string,
    name: string,
    description: string,
    color: string
  ) => invoke<Profile>("update_profile", { profileId, name, description, color }),

  deleteProfile: (profileId: string) =>
    invoke<SyncReport>("delete_profile", { profileId }),

  switchGlobalProfile: (profileId: string) =>
    invoke<SyncReport>("switch_global_profile", { profileId }),

  switchHarnessProfile: (harnessId: string, profileId: string | null) =>
    invoke<SyncReport>("switch_harness_profile", { harnessId, profileId }),

  toggleHarness: (harnessId: string, enabled: boolean) =>
    invoke<SyncReport>("toggle_harness", { harnessId, enabled }),

  addCustomHarness: (name: string, skillsDir: string) =>
    invoke<[Harness, SyncReport]>("add_custom_harness", { name, skillsDir }),

  removeCustomHarness: (harnessId: string) =>
    invoke<SyncReport>("remove_custom_harness", { harnessId }),

  discoverUnmanaged: () => invoke<DiscoveredSkill[]>("discover_unmanaged"),

  importDiscovered: (
    path: string,
    slug: string,
    profileId: string,
    scope: SkillScope,
    replaceOriginal: boolean
  ) =>
    invoke<[Skill, SyncReport]>("import_discovered", {
      path,
      slug,
      profileId,
      scope,
      replaceOriginal,
    }),

  inspectGitSource: (source: string, branch?: string | null) =>
    invoke<GitInspectResult>("inspect_git_source", {
      source,
      branch: branch ?? null,
    }),

  installGitSkillsBatch: (request: InstallGitBatchRequest) =>
    invoke<[Skill[], SyncReport]>("install_git_skills_batch", { request }),

  installSkill: (request: InstallSkillRequest) =>
    invoke<[Skill, SyncReport]>("install_skill", { request }),

  moveSkill: (
    skillId: string,
    targetProfileId: string,
    targetScope?: SkillScope | null
  ) =>
    invoke<[Skill, SyncReport]>("move_skill", {
      skillId,
      targetProfileId,
      targetScope: targetScope ?? null,
    }),

  moveSkillsBatch: (
    skillIds: string[],
    targetProfileId: string,
    targetScope?: SkillScope | null
  ) =>
    invoke<[Skill[], SyncReport]>("move_skills_batch", {
      skillIds,
      targetProfileId,
      targetScope: targetScope ?? null,
    }),

  copySkill: (
    skillId: string,
    targetProfileId: string,
    targetScope?: SkillScope | null
  ) =>
    invoke<[Skill, SyncReport]>("copy_skill", {
      skillId,
      targetProfileId,
      targetScope: targetScope ?? null,
    }),

  copySkillsBatch: (
    skillIds: string[],
    targetProfileId: string,
    targetScope?: SkillScope | null
  ) =>
    invoke<[Skill[], SyncReport]>("copy_skills_batch", {
      skillIds,
      targetProfileId,
      targetScope: targetScope ?? null,
    }),

  toggleSkill: (skillId: string, enabled: boolean) =>
    invoke<[Skill, SyncReport]>("toggle_skill", { skillId, enabled }),

  setSkillGroup: (skillId: string, group: string | null) =>
    invoke<Skill>("set_skill_group", { skillId, group }),

  setSkillsGroupBatch: (skillIds: string[], group: string | null) =>
    invoke<Skill[]>("set_skills_group_batch", { skillIds, group }),

  renameSkillGroup: (
    profileId: string,
    oldGroup: string,
    newGroup: string | null
  ) => invoke<number>("rename_skill_group", { profileId, oldGroup, newGroup }),

  toggleSkillGroup: (profileId: string, group: string, enabled: boolean) =>
    invoke<SyncReport>("toggle_skill_group", { profileId, group, enabled }),

  removeSkillFromHarness: (skillId: string, harnessId: string) =>
    invoke<[Skill, SyncReport]>("remove_skill_from_harness", {
      skillId,
      harnessId,
    }),

  deleteSkill: (skillId: string) =>
    invoke<SyncReport>("delete_skill", { skillId }),

  listSkillFiles: (skillId: string) =>
    invoke<SkillFileEntry[]>("list_skill_files", { skillId }),

  readSkillFile: (skillId: string, relativePath: string) =>
    invoke<string>("read_skill_file", { skillId, relativePath }),

  writeSkillFile: (
    skillId: string,
    relativePath: string,
    content: string,
    commitMessage?: string | null
  ) =>
    invoke<Skill>("write_skill_file", {
      skillId,
      relativePath,
      content,
      commitMessage: commitMessage ?? null,
    }),

  listSkillVersions: (skillId: string) =>
    invoke<SkillVersion[]>("list_skill_versions", { skillId }),

  getSkillVersionDiff: (
    skillId: string,
    versionId: string,
    compareToCurrent: boolean
  ) =>
    invoke<FileDiff[]>("get_skill_version_diff", {
      skillId,
      versionId,
      compareToCurrent,
    }),

  restoreSkillVersion: (skillId: string, versionId: string) =>
    invoke<[Skill, SkillVersion]>("restore_skill_version", {
      skillId,
      versionId,
    }),

  deleteSkillFile: (skillId: string, relativePath: string) =>
    invoke<Skill>("delete_skill_file", { skillId, relativePath }),

  revertLocalChanges: (skillId: string) =>
    invoke<Skill>("revert_local_changes", { skillId }),

  localDiff: (skillId: string) =>
    invoke<FileDiff[]>("local_diff", { skillId }),

  checkSkillUpdate: (skillId: string) =>
    invoke<UpdateCheckResult>("check_skill_update", { skillId }),

  checkAllUpdates: () => invoke<UpdateCheckResult[]>("check_all_updates"),

  applySkillUpdate: (skillId: string) =>
    invoke<[Skill, SyncReport]>("apply_skill_update", { skillId }),

  syncNow: () => invoke<SyncReport>("sync_now"),

  startFromScratch: () =>
    invoke<[InitialBackupInfo, SyncReport]>("start_from_scratch"),

  restoreInitialState: () => invoke<SyncReport>("restore_initial_state"),

  saveSetupSnapshot: (name: string) =>
    invoke<SetupSnapshotInfo>("save_setup_snapshot", { name }),

  restoreSetupSnapshot: (snapshotId: string) =>
    invoke<SyncReport>("restore_setup_snapshot", { snapshotId }),

  deleteSetupSnapshot: (snapshotId: string) =>
    invoke<void>("delete_setup_snapshot", { snapshotId }),
};
