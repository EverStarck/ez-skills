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

impl Harness {
    pub fn is_visible(&self) -> bool {
        self.installed || self.enabled || self.custom
    }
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

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum SkillScope {
    Global,
    Harnesses {
        #[serde(rename = "harnessIds")]
        harness_ids: Vec<String>,
    },
}

impl<'de> Deserialize<'de> for SkillScope {
    fn deserialize<D>(deserializer: D) -> Result<Self, D::Error>
    where
        D: serde::Deserializer<'de>,
    {
        #[derive(Deserialize)]
        #[serde(tag = "type", rename_all = "camelCase")]
        enum RawSkillScope {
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
        match RawSkillScope::deserialize(deserializer)? {
            RawSkillScope::Global => Ok(SkillScope::Global),
            RawSkillScope::Harness { harness_id } => Ok(SkillScope::Harnesses {
                harness_ids: vec![harness_id],
            }),
            RawSkillScope::Harnesses { harness_ids } => Ok(SkillScope::Harnesses { harness_ids }),
        }
    }
}

impl SkillScope {
    pub fn single(harness_id: impl Into<String>) -> Self {
        SkillScope::Harnesses {
            harness_ids: vec![harness_id.into()],
        }
    }

    pub fn matches_harness(&self, target_harness_id: &str) -> bool {
        match self {
            SkillScope::Global => true,
            SkillScope::Harnesses { harness_ids } => {
                harness_ids.iter().any(|id| id == target_harness_id)
            }
        }
    }

    pub fn is_global(&self) -> bool {
        matches!(self, SkillScope::Global)
    }

    pub fn harness_ids(&self) -> Option<&[String]> {
        match self {
            SkillScope::Global => None,
            SkillScope::Harnesses { harness_ids } => Some(harness_ids),
        }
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

impl AppState {
    pub fn resolve_profile_id(&self, query: &str) -> Option<String> {
        let q = query.trim();
        self.profiles
            .iter()
            .find(|p| p.id == q || p.name.eq_ignore_ascii_case(q))
            .map(|p| p.id.clone())
    }

    pub fn resolve_harness_id(&self, query: &str) -> Option<String> {
        let q = query.trim();
        self.harnesses
            .iter()
            .find(|h| h.id.eq_ignore_ascii_case(q) || h.name.eq_ignore_ascii_case(q))
            .map(|h| h.id.clone())
    }

    pub fn resolve_skill_id(
        &self,
        query: &str,
        profile_filter: Option<&str>,
    ) -> CoreResult<String> {
        let q = query.trim();
        let profile_id = match profile_filter {
            Some(pf) if !pf.trim().is_empty() => Some(
                self.resolve_profile_id(pf)
                    .ok_or_else(|| CoreError::NotFound(format!("Profile '{}' not found", pf)))?,
            ),
            _ => None,
        };

        // Exact ID match is always unambiguous
        if let Some(s) = self.skills.iter().find(|s| s.id == q) {
            if let Some(ref pid) = profile_id {
                if &s.profile_id != pid {
                    return Err(CoreError::NotFound(format!(
                        "Skill '{}' not found in profile '{}'",
                        q, pid
                    )));
                }
            }
            return Ok(s.id.clone());
        }

        let matches: Vec<&Skill> = self
            .skills
            .iter()
            .filter(|s| {
                profile_id
                    .as_ref()
                    .map(|pid| &s.profile_id == pid)
                    .unwrap_or(true)
            })
            .filter(|s| s.slug.eq_ignore_ascii_case(q) || s.name.eq_ignore_ascii_case(q))
            .collect();

        match matches.len() {
            0 => Err(CoreError::NotFound(format!("Skill '{}' not found", q))),
            1 => Ok(matches[0].id.clone()),
            _ => {
                let profiles: Vec<String> = matches
                    .iter()
                    .map(|s| {
                        self.profiles
                            .iter()
                            .find(|p| p.id == s.profile_id)
                            .map(|p| p.name.clone())
                            .unwrap_or_else(|| s.profile_id.clone())
                    })
                    .collect();
                Err(CoreError::InvalidInput(format!(
                    "Skill '{}' matches multiple profiles ({}). Specify a profile or exact skill ID.",
                    q,
                    profiles.join(", ")
                )))
            }
        }
    }

    /// Generate a slug unique within `profile_id` (suffixing `-2`, `-3`, ... on collision).
    pub fn unique_slug_for_profile(
        &self,
        profile_id: &str,
        base_slug: &str,
        exclude_skill_id: Option<&str>,
    ) -> String {
        let taken: HashSet<&str> = self
            .skills
            .iter()
            .filter(|s| s.profile_id == profile_id && exclude_skill_id != Some(s.id.as_str()))
            .map(|s| s.slug.as_str())
            .collect();
        if !taken.contains(base_slug) {
            return base_slug.to_string();
        }
        let mut idx = 2usize;
        loop {
            let candidate = format!("{}-{}", base_slug, idx);
            if !taken.contains(candidate.as_str()) {
                return candidate;
            }
            idx += 1;
        }
    }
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

impl UpdateCheckResult {
    pub fn from_error(
        skill_id: String,
        current_ref: Option<String>,
        latest_ref: Option<String>,
        locally_modified: bool,
        checked_at: DateTime<Utc>,
        error: String,
    ) -> Self {
        Self {
            skill_id,
            has_update: false,
            current_ref,
            latest_ref,
            locally_modified,
            files_changed: 0,
            additions: 0,
            deletions: 0,
            diffs: Vec::new(),
            checked_at,
            error: Some(error),
        }
    }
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
    #[serde(default)]
    pub group: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InstallGitBatchRequest {
    pub source: String,
    pub branch: Option<String>,
    pub subpaths: Vec<String>,
    pub profile_id: String,
    pub scope: SkillScope,
    #[serde(default)]
    pub group: Option<String>,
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
    pub mcp_binary_path: String,
    pub platform: String,
    pub initial_backup: Option<InitialBackupInfo>,
    pub saved_snapshots: Vec<SetupSnapshotInfo>,
}
