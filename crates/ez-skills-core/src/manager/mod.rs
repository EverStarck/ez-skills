mod files;
mod harnesses;
mod profiles;
mod skills;
mod updates;

pub use updates::check_all_skills_unlocked;

use crate::backup;
use crate::harnesses::refresh_harness_detection;
use crate::models::{
    AppState, CoreError, CoreResult, InitialBackupInfo, SetupSnapshotInfo, Skill, StateSnapshot,
    SyncReport, UpdateCheckResult,
};
use crate::skill_parser::{is_dir_modified_from_baseline, parse_skill_metadata};
use crate::store::{load_or_init_state, lock_exclusive, save_state, StoragePaths};
use crate::sync;
use chrono::Utc;
use tempfile::TempDir;

pub struct CachedGitCheckout {
    pub repo_url: String,
    pub display_repo: String,
    pub branch: String,
    pub commit_sha: String,
    pub dir: TempDir,
}

pub struct SkillManager {
    pub(crate) paths: StoragePaths,
    pub(crate) state: AppState,
    pub(crate) cached_checkout: Option<CachedGitCheckout>,
}

impl SkillManager {
    pub fn new() -> CoreResult<Self> {
        let paths = StoragePaths::default_paths()?;
        Self::with_paths(paths)
    }

    pub fn with_paths(paths: StoragePaths) -> CoreResult<Self> {
        let _lock = lock_exclusive(&paths)?;
        let state = load_or_init_state(&paths)?;
        Ok(Self {
            paths,
            state,
            cached_checkout: None,
        })
    }

    pub fn paths(&self) -> &StoragePaths {
        &self.paths
    }

    pub fn state(&self) -> &AppState {
        &self.state
    }

    /// Acquire the cross-process lock, reload the latest `state.json` from disk, and run `f`.
    /// Prevents desktop app & `ez-skills-mcp` from overwriting each other with stale state.
    pub(crate) fn with_locked_state<T>(
        &mut self,
        f: impl FnOnce(&mut AppState, &StoragePaths) -> CoreResult<T>,
    ) -> CoreResult<T> {
        let _lock = lock_exclusive(&self.paths)?;
        self.state = load_or_init_state(&self.paths)?;
        f(&mut self.state, &self.paths)
    }

    pub fn snapshot(&mut self) -> CoreResult<StateSnapshot> {
        let _lock = lock_exclusive(&self.paths)?;
        self.state = load_or_init_state(&self.paths)?;
        let prev = self.state.harnesses.clone();
        refresh_harness_detection(&mut self.state.harnesses, &self.paths.home_dir);
        if self.state.harnesses != prev {
            save_state(&self.paths, &self.state)?;
        }
        Ok(StateSnapshot {
            state: self.state.clone(),
            vault_dir: self.paths.vault_dir().to_string_lossy().to_string(),
            mcp_binary_path: self.paths.mcp_binary_path().to_string_lossy().to_string(),
            platform: std::env::consts::OS.to_string(),
            initial_backup: backup::get_initial_backup_info(&self.paths),
            saved_snapshots: backup::list_setup_snapshots(&self.paths),
        })
    }

    pub fn sync_now(&mut self) -> CoreResult<SyncReport> {
        self.with_locked_state(|state, paths| sync_and_save(state, paths))
    }

    pub fn start_from_scratch(&mut self) -> CoreResult<(InitialBackupInfo, SyncReport)> {
        self.with_locked_state(|state, paths| backup::start_from_scratch(state, paths))
    }

    pub fn restore_initial_state(&mut self) -> CoreResult<SyncReport> {
        self.with_locked_state(|state, paths| backup::restore_initial_state(state, paths))
    }

    pub fn save_setup_snapshot(&mut self, name: String) -> CoreResult<SetupSnapshotInfo> {
        self.with_locked_state(|state, paths| backup::save_setup_snapshot(state, paths, name))
    }

    pub fn restore_setup_snapshot(&mut self, snapshot_id: &str) -> CoreResult<SyncReport> {
        self.with_locked_state(|state, paths| {
            backup::restore_setup_snapshot(state, paths, snapshot_id)
        })
    }

    pub fn delete_setup_snapshot(&self, snapshot_id: &str) -> CoreResult<()> {
        let _lock = lock_exclusive(&self.paths)?;
        backup::delete_setup_snapshot(&self.paths, snapshot_id)
    }

    pub(crate) fn ensure_skill_exists(&self, skill_id: &str) -> CoreResult<()> {
        ensure_skill_exists(&self.state, skill_id)
    }
}

pub(crate) fn ensure_profile_exists(state: &AppState, profile_id: &str) -> CoreResult<()> {
    if state.profiles.iter().any(|p| p.id == profile_id) {
        Ok(())
    } else {
        Err(CoreError::NotFound(format!(
            "Profile '{}' not found",
            profile_id
        )))
    }
}

pub(crate) fn ensure_harness_exists(state: &AppState, harness_id: &str) -> CoreResult<()> {
    if state.harnesses.iter().any(|h| h.id == harness_id) {
        Ok(())
    } else {
        Err(CoreError::NotFound(format!(
            "Harness '{}' not found",
            harness_id
        )))
    }
}

pub(crate) fn ensure_skill_exists(state: &AppState, skill_id: &str) -> CoreResult<()> {
    if state.skills.iter().any(|s| s.id == skill_id) {
        Ok(())
    } else {
        Err(CoreError::NotFound(format!(
            "Skill '{}' not found",
            skill_id
        )))
    }
}

pub(crate) fn find_skill_mut<'a>(
    state: &'a mut AppState,
    skill_id: &str,
) -> CoreResult<&'a mut Skill> {
    state
        .skills
        .iter_mut()
        .find(|s| s.id == skill_id)
        .ok_or_else(|| CoreError::NotFound(format!("Skill '{}' not found", skill_id)))
}

pub(crate) fn sync_and_save(state: &mut AppState, paths: &StoragePaths) -> CoreResult<SyncReport> {
    let report = sync::sync_all(state, paths)?;
    save_state(paths, state)?;
    Ok(report)
}

pub(crate) fn refresh_skill_from_vault(
    state: &mut AppState,
    paths: &StoragePaths,
    skill_id: &str,
    reparse_meta: bool,
) -> CoreResult<Skill> {
    let vault_dir = paths.skill_vault_dir(skill_id);
    let baseline_dir = paths.skill_baseline_dir(skill_id);
    let modified = is_dir_modified_from_baseline(&vault_dir, &baseline_dir);

    let skill = find_skill_mut(state, skill_id)?;
    if reparse_meta {
        let parsed = parse_skill_metadata(&vault_dir, &skill.slug);
        skill.name = parsed.name;
        skill.description = parsed.description;
    }
    skill.locally_modified = modified;
    skill.updated_at = Utc::now();
    let updated = skill.clone();
    save_state(paths, state)?;
    Ok(updated)
}

pub(crate) fn apply_update_result(state: &mut AppState, result: &UpdateCheckResult) {
    if let Some(s) = state.skills.iter_mut().find(|s| s.id == result.skill_id) {
        s.last_checked_at = Some(result.checked_at);
        s.locally_modified = result.locally_modified;
        if result.error.is_none() {
            s.update_available = result.has_update;
            s.latest_ref = result.latest_ref.clone();
        }
    }
}
