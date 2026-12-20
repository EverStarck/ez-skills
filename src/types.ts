export interface Harness {
  id: string;
  name: string;
  skillsDir: string;
  detectDir: string;
  installed: boolean;
  enabled: boolean;
  custom: boolean;
}

export interface Profile {
  id: string;
  name: string;
  description: string;
  color: string;
  createdAt: string;
  updatedAt: string;
}

export type SkillScope =
  | { type: "global" }
  | { type: "harness"; harnessId: string }
  | { type: "harnesses"; harnessIds: string[] };

export type SkillOrigin =
  | {
      type: "git";
      repoUrl: string;
      displayRepo: string;
      branch: string | null;
      subpath: string | null;
      commitSha: string | null;
    }
  | {
      type: "url";
      url: string;
      contentHash: string;
    }
  | {
      type: "local";
      sourcePath: string;
    }
  | {
      type: "custom";
    };

export interface Skill {
  id: string;
  slug: string;
  name: string;
  description: string;
  profileId: string;
  group?: string | null;
  scope: SkillScope;
  enabled: boolean;
  origin: SkillOrigin;
  installedAt: string;
  updatedAt: string;
  lastCheckedAt: string | null;
  locallyModified: boolean;
  updateAvailable: boolean;
  latestRef: string | null;
}

export interface AppState {
  version: number;
  activeGlobalProfileId: string;
  harnessProfileOverrides: Record<string, string>;
  profiles: Profile[];
  harnesses: Harness[];
  skills: Skill[];
  managedLinks: Record<string, string[]>;
}

export interface InitialBackupInfo {
  createdAt: string;
  profilesCount: number;
  managedSkillsCount: number;
  discoveredSkillsCount: number;
  backupDir: string;
}

export interface SetupSnapshotInfo {
  id: string;
  name: string;
  createdAt: string;
  profilesCount: number;
  managedSkillsCount: number;
  discoveredSkillsCount: number;
}

export interface StateSnapshot {
  state: AppState;
  vaultDir: string;
  platform: string;
  initialBackup: InitialBackupInfo | null;
  savedSnapshots: SetupSnapshotInfo[];
}

export interface SyncReport {
  durationMs: number;
  harnessesSynced: number;
  activeSkillsCount: number;
  linksAdded: number;
  linksUpdated: number;
  linksRemoved: number;
  warnings: string[];
}

export interface DiscoveredSkill {
  harnessId: string;
  harnessName: string;
  slug: string;
  name: string;
  description: string;
  path: string;
  isSymlink: boolean;
}

export interface SkillFileEntry {
  relativePath: string;
  sizeBytes: number;
  isText: boolean;
}

export type DiffLineKind = "context" | "add" | "delete";

export interface DiffLine {
  kind: DiffLineKind;
  oldLine: number | null;
  newLine: number | null;
  content: string;
}

export interface DiffHunk {
  header: string;
  lines: DiffLine[];
}

export type FileDiffStatus = "added" | "removed" | "modified";

export interface FileDiff {
  path: string;
  status: FileDiffStatus;
  additions: number;
  deletions: number;
  hunks: DiffHunk[];
}

export interface SkillVersion {
  id: string;
  message: string;
  createdAt: string;
  parentId: string | null;
  filesChanged: number;
  additions: number;
  deletions: number;
}

export interface UpdateCheckResult {
  skillId: string;
  hasUpdate: boolean;
  currentRef: string | null;
  latestRef: string | null;
  locallyModified: boolean;
  filesChanged: number;
  additions: number;
  deletions: number;
  diffs: FileDiff[];
  checkedAt: string;
  error: string | null;
}

export interface RemoteSkillCandidate {
  subpath: string;
  slug: string;
  name: string;
  description: string;
}

export interface GitInspectResult {
  repoUrl: string;
  displayRepo: string;
  branch: string;
  commitSha: string;
  candidates: RemoteSkillCandidate[];
}

export type InstallSource =
  | { type: "git"; source: string; branch?: string | null; subpath?: string | null }
  | { type: "url"; url: string; slug?: string | null }
  | { type: "local"; path: string }
  | { type: "custom"; name: string; description: string; slug?: string | null; content?: string | null };

export interface InstallSkillRequest {
  source: InstallSource;
  profileId: string;
  group?: string | null;
  scope: SkillScope;
}

export interface InstallGitBatchRequest {
  source: string;
  branch?: string | null;
  subpaths: string[];
  profileId: string;
  group?: string | null;
  scope: SkillScope;
}
