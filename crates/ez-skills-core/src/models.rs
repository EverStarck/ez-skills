use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use thiserror::Error;

#[derive(Debug, Error)]
pub enum CoreError {
    #[error("I/O error: {0}")]
    Io(#[from] std::io::Error),
    #[error("Serialization error: {0}")]
    Serde(#[from] serde_json::Error),
    #[error("HTTP error: {0}")]
    Http(#[from] reqwest::Error),
    #[error("Git command failed: {0}")]
    Git(String),
    #[error("Not found: {0}")]
    NotFound(String),
    #[error("Invalid input: {0}")]
    InvalidInput(String),
    #[error("Already exists: {0}")]
    AlreadyExists(String),
}

pub type CoreResult<T> = Result<T, CoreError>;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Harness {
    pub id: String,
    pub name: String,
    pub skills_dir: String,
    pub detect_dir: String,
    pub installed: bool,
    pub enabled: bool,
    pub custom: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Profile {
    pub id: String,
    pub name: String,
    pub description: String,
    pub color: String,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum SkillScope {
    Global,
    Harness {
        #[serde(rename = "harnessId")]
        harness_id: String,
    },
    Harnesses {
        #[serde(rename = "harnessIds")]
        harness_ids: Vec<String>,
    },
}

impl SkillScope {
    pub fn matches_harness(&self, target_harness_id: &str) -> bool {
        match self {
            SkillScope::Global => true,
            SkillScope::Harness { harness_id } => harness_id == target_harness_id,
            SkillScope::Harnesses { harness_ids } => {
                harness_ids.iter().any(|id| id == target_harness_id)
            }
        }
    }

    pub fn is_global(&self) -> bool {
        matches!(self, SkillScope::Global)
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum SkillOrigin {
    Git {
        #[serde(rename = "repoUrl")]
        repo_url: String,
        #[serde(rename = "displayRepo")]
        display_repo: String,
        branch: Option<String>,
        subpath: Option<String>,
        #[serde(rename = "commitSha")]
        commit_sha: Option<String>,
    },
    Url {
        url: String,
        #[serde(rename = "contentHash")]
        content_hash: String,
    },
    Local {
        #[serde(rename = "sourcePath")]
        source_path: String,
    },
    Custom,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Skill {
    pub id: String,
    pub slug: String,
    pub name: String,
    pub description: String,
    pub profile_id: String,
    #[serde(default)]
    pub group: Option<String>,
    pub scope: SkillScope,
    pub enabled: bool,
    pub origin: SkillOrigin,
    pub installed_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
    pub last_checked_at: Option<DateTime<Utc>>,
    pub locally_modified: bool,
    pub update_available: bool,
    pub latest_ref: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppState {
    pub version: u32,
    pub active_global_profile_id: String,
    /// Optional per-harness profile override: harness_id -> profile_id
    pub harness_profile_overrides: HashMap<String, String>,
    pub profiles: Vec<Profile>,
    pub harnesses: Vec<Harness>,
    pub skills: Vec<Skill>,
    /// Tracks symlink slugs managed by ez-skills per harness_id so we never delete user files
    pub managed_links: HashMap<String, HashSet<String>>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SyncReport {
    pub duration_ms: u64,
    pub harnesses_synced: usize,
    pub active_skills_count: usize,
    pub links_added: usize,
    pub links_updated: usize,
    pub links_removed: usize,
    pub warnings: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DiscoveredSkill {
    pub harness_id: String,
    pub harness_name: String,
    pub slug: String,
    pub name: String,
    pub description: String,
    pub path: String,
    pub is_symlink: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SkillFileEntry {
    pub relative_path: String,
    pub size_bytes: u64,
    pub is_text: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum DiffLineKind {
    Context,
    Add,
    Delete,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DiffLine {
    pub kind: DiffLineKind,
    pub old_line: Option<usize>,
    pub new_line: Option<usize>,
    pub content: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DiffHunk {
    pub header: String,
    pub lines: Vec<DiffLine>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum FileDiffStatus {
    Added,
    Removed,
    Modified,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FileDiff {
    pub path: String,
    pub status: FileDiffStatus,
    pub additions: usize,
    pub deletions: usize,
    pub hunks: Vec<DiffHunk>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SkillVersion {
    pub id: String,
    pub message: String,
    pub created_at: DateTime<Utc>,
    pub parent_id: Option<String>,
    pub files_changed: usize,
    pub additions: usize,
    pub deletions: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateCheckResult {
    pub skill_id: String,
    pub has_update: bool,
    pub current_ref: Option<String>,
    pub latest_ref: Option<String>,
    pub locally_modified: bool,
    pub files_changed: usize,
    pub additions: usize,
    pub deletions: usize,
    pub diffs: Vec<FileDiff>,
    pub checked_at: DateTime<Utc>,
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RemoteSkillCandidate {
    pub subpath: String,
    pub slug: String,
    pub name: String,
    pub description: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GitInspectResult {
    pub repo_url: String,
    pub display_repo: String,
    pub branch: String,
    pub commit_sha: String,
    pub candidates: Vec<RemoteSkillCandidate>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum InstallSource {
    Git {
        source: String,
        branch: Option<String>,
        subpath: Option<String>,
    },
    Url {
        url: String,
        slug: Option<String>,
    },
    Local {
        path: String,
    },
    Custom {
        name: String,
        description: String,
        slug: Option<String>,
        content: Option<String>,
    },
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InstallSkillRequest {
    pub source: InstallSource,
    pub profile_id: String,
    pub scope: SkillScope,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InstallGitBatchRequest {
    pub source: String,
    pub branch: Option<String>,
    pub subpaths: Vec<String>,
    pub profile_id: String,
    pub scope: SkillScope,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InitialBackupInfo {
    pub created_at: DateTime<Utc>,
    pub profiles_count: usize,
    pub managed_skills_count: usize,
    pub discovered_skills_count: usize,
    pub backup_dir: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SetupSnapshotInfo {
    pub id: String,
    pub name: String,
    pub created_at: DateTime<Utc>,
    pub profiles_count: usize,
    pub managed_skills_count: usize,
    pub discovered_skills_count: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StateSnapshot {
    pub state: AppState,
    pub vault_dir: String,
    pub platform: String,
    pub initial_backup: Option<InitialBackupInfo>,
    pub saved_snapshots: Vec<SetupSnapshotInfo>,
}
