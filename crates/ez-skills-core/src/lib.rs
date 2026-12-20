pub mod backup;
pub mod harnesses;
pub mod history;
pub mod installer;
pub mod models;
pub mod skill_parser;
pub mod store;
pub mod sync;
pub mod updater;

use crate::harnesses::{expand_tilde, refresh_harness_detection};
use crate::models::{
    AppState, CoreError, CoreResult, DiscoveredSkill, FileDiff, GitInspectResult, Harness,
    InitialBackupInfo, InstallGitBatchRequest, InstallSkillRequest, Profile, SetupSnapshotInfo,
    Skill, SkillFileEntry, SkillOrigin, SkillScope, SkillVersion, StateSnapshot, SyncReport,
    UpdateCheckResult,
};
use crate::skill_parser::{
    copy_dir_recursive, is_dir_modified_from_baseline, list_skill_files, parse_skill_metadata,
    resolve_safe_relative, sanitize_slug, snapshot_dir_files,
};
use crate::store::{load_or_init_state, save_state, StoragePaths};
use crate::updater::compute_directory_diffs;
use chrono::Utc;
use std::collections::HashMap;
use std::fs;
use std::path::PathBuf;
use tempfile::TempDir;
use uuid::Uuid;

struct CachedGitCheckout {
    repo_url: String,
    display_repo: String,
    branch: String,
    commit_sha: String,
    dir: TempDir,
}

pub struct SkillManager {
    paths: StoragePaths,
    state: AppState,
    cached_checkout: Option<CachedGitCheckout>,
}

impl SkillManager {
    pub fn new() -> CoreResult<Self> {
        let paths = StoragePaths::default_paths()?;
        Self::with_paths(paths)
    }

    pub fn with_paths(paths: StoragePaths) -> CoreResult<Self> {
        let state = load_or_init_state(&paths)?;
        Ok(Self {
            paths,
            state,
            cached_checkout: None,
        })
    }

    pub fn snapshot(&mut self) -> CoreResult<StateSnapshot> {
        if let Ok(fresh) = load_or_init_state(&self.paths) {
            self.state = fresh;
        }
        refresh_harness_detection(&mut self.state.harnesses, &self.paths.home_dir);
        save_state(&self.paths, &self.state)?;
        Ok(StateSnapshot {
            state: self.state.clone(),
            vault_dir: self.paths.vault_dir().to_string_lossy().to_string(),
            platform: std::env::consts::OS.to_string(),
            initial_backup: backup::get_initial_backup_info(&self.paths),
            saved_snapshots: backup::list_setup_snapshots(&self.paths),
        })
    }

    pub fn state(&self) -> &AppState {
        &self.state
    }

    // ─── Profiles ────────────────────────────────────────────────────────────

    pub fn create_profile(
        &mut self,
        name: String,
        description: String,
        color: String,
    ) -> CoreResult<Profile> {
        let trimmed = name.trim();
        if trimmed.is_empty() {
            return Err(CoreError::InvalidInput("Profile name cannot be empty".into()));
        }
        let base_id = sanitize_slug(trimmed);
        let id = if self.state.profiles.iter().any(|p| p.id == base_id) {
            format!("{}-{}", base_id, &Uuid::new_v4().simple().to_string()[..6])
        } else {
            base_id
        };
        let now = Utc::now();
        let profile = Profile {
            id,
            name: trimmed.to_string(),
            description: description.trim().to_string(),
            color: if color.trim().is_empty() {
                "blue".to_string()
            } else {
                color.trim().to_string()
            },
            created_at: now,
            updated_at: now,
        };
        self.state.profiles.push(profile.clone());
        save_state(&self.paths, &self.state)?;
        Ok(profile)
    }

    pub fn update_profile(
        &mut self,
        profile_id: &str,
        name: String,
        description: String,
        color: String,
    ) -> CoreResult<Profile> {
        let trimmed = name.trim();
        if trimmed.is_empty() {
            return Err(CoreError::InvalidInput("Profile name cannot be empty".into()));
        }
        let profile = self
            .state
            .profiles
            .iter_mut()
            .find(|p| p.id == profile_id)
            .ok_or_else(|| CoreError::NotFound(format!("Profile '{}' not found", profile_id)))?;
        profile.name = trimmed.to_string();
        profile.description = description.trim().to_string();
        if !color.trim().is_empty() {
            profile.color = color.trim().to_string();
        }
        profile.updated_at = Utc::now();
        let updated = profile.clone();
        save_state(&self.paths, &self.state)?;
        Ok(updated)
    }

    pub fn delete_profile(&mut self, profile_id: &str) -> CoreResult<SyncReport> {
        if self.state.profiles.len() <= 1 {
            return Err(CoreError::InvalidInput(
                "Cannot delete the last remaining profile".into(),
            ));
        }
        if !self.state.profiles.iter().any(|p| p.id == profile_id) {
            return Err(CoreError::NotFound(format!(
                "Profile '{}' not found",
                profile_id
            )));
        }

        // Remove skills belonging to this profile and delete their vault folders
        let removed_ids: Vec<String> = self
            .state
            .skills
            .iter()
            .filter(|s| s.profile_id == profile_id)
            .map(|s| s.id.clone())
            .collect();
        self.state.skills.retain(|s| s.profile_id != profile_id);
        for sid in removed_ids {
            let _ = fs::remove_dir_all(self.paths.skill_vault_dir(&sid));
            let _ = fs::remove_dir_all(self.paths.skill_baseline_dir(&sid));
            let _ = fs::remove_dir_all(self.paths.skill_history_dir(&sid));
        }

        self.state.profiles.retain(|p| p.id != profile_id);
        self.state
            .harness_profile_overrides
            .retain(|_, pid| pid != profile_id);

        if self.state.active_global_profile_id == profile_id {
            self.state.active_global_profile_id = self.state.profiles[0].id.clone();
        }

        let report = sync::sync_all(&mut self.state, &self.paths)?;
        save_state(&self.paths, &self.state)?;
        Ok(report)
    }

    pub fn switch_global_profile(&mut self, profile_id: &str) -> CoreResult<SyncReport> {
        if !self.state.profiles.iter().any(|p| p.id == profile_id) {
            return Err(CoreError::NotFound(format!(
                "Profile '{}' not found",
                profile_id
            )));
        }
        self.state.active_global_profile_id = profile_id.to_string();
        let report = sync::sync_all(&mut self.state, &self.paths)?;
        save_state(&self.paths, &self.state)?;
        Ok(report)
    }

    pub fn switch_harness_profile(
        &mut self,
        harness_id: &str,
        profile_id: Option<String>,
    ) -> CoreResult<SyncReport> {
        if !self.state.harnesses.iter().any(|h| h.id == harness_id) {
            return Err(CoreError::NotFound(format!(
                "Harness '{}' not found",
                harness_id
            )));
        }
        match profile_id {
            Some(pid) => {
                if !self.state.profiles.iter().any(|p| p.id == pid) {
                    return Err(CoreError::NotFound(format!("Profile '{}' not found", pid)));
                }
                self.state
                    .harness_profile_overrides
                    .insert(harness_id.to_string(), pid);
            }
            None => {
                self.state.harness_profile_overrides.remove(harness_id);
            }
        }
        let report = sync::sync_all(&mut self.state, &self.paths)?;
        save_state(&self.paths, &self.state)?;
        Ok(report)
    }

    // ─── Harnesses ───────────────────────────────────────────────────────────

    pub fn toggle_harness(&mut self, harness_id: &str, enabled: bool) -> CoreResult<SyncReport> {
        let harness = self
            .state
            .harnesses
            .iter_mut()
            .find(|h| h.id == harness_id)
            .ok_or_else(|| CoreError::NotFound(format!("Harness '{}' not found", harness_id)))?;
        harness.enabled = enabled;
        let report = sync::sync_all(&mut self.state, &self.paths)?;
        save_state(&self.paths, &self.state)?;
        Ok(report)
    }

    pub fn add_custom_harness(
        &mut self,
        name: String,
        skills_dir: String,
    ) -> CoreResult<(Harness, SyncReport)> {
        let trimmed_name = name.trim();
        let trimmed_dir = skills_dir.trim();
        if trimmed_name.is_empty() || trimmed_dir.is_empty() {
            return Err(CoreError::InvalidInput(
                "Harness name and skills directory are required".into(),
            ));
        }
        let base_id = sanitize_slug(trimmed_name);
        let id = if self.state.harnesses.iter().any(|h| h.id == base_id) {
            format!("{}-{}", base_id, &Uuid::new_v4().simple().to_string()[..6])
        } else {
            base_id
        };
        let expanded = expand_tilde(trimmed_dir, &self.paths.home_dir);
        let skills_dir_str = expanded.to_string_lossy().to_string();
        let harness = Harness {
            id,
            name: trimmed_name.to_string(),
            skills_dir: skills_dir_str.clone(),
            detect_dir: skills_dir_str,
            installed: expanded.exists(),
            enabled: true,
            custom: true,
        };
        self.state.harnesses.push(harness.clone());
        let report = sync::sync_all(&mut self.state, &self.paths)?;
        save_state(&self.paths, &self.state)?;
        Ok((harness, report))
    }

    pub fn remove_custom_harness(&mut self, harness_id: &str) -> CoreResult<SyncReport> {
        let is_custom = self
            .state
            .harnesses
            .iter()
            .find(|h| h.id == harness_id)
            .map(|h| h.custom)
            .ok_or_else(|| CoreError::NotFound(format!("Harness '{}' not found", harness_id)))?;
        if !is_custom {
            return Err(CoreError::InvalidInput(
                "Built-in harnesses cannot be deleted (disable them instead)".into(),
            ));
        }
        // Disable first to clean up managed symlinks
        if let Some(h) = self.state.harnesses.iter_mut().find(|h| h.id == harness_id) {
            h.enabled = false;
        }
        let report = sync::sync_all(&mut self.state, &self.paths)?;
        self.state.harnesses.retain(|h| h.id != harness_id);
        self.state.harness_profile_overrides.remove(harness_id);
        save_state(&self.paths, &self.state)?;
        Ok(report)
    }

    pub fn discover_unmanaged(&self) -> Vec<DiscoveredSkill> {
        sync::discover_unmanaged_skills(&self.state, &self.paths)
    }

    pub fn import_discovered(
        &mut self,
        path: String,
        slug: String,
        profile_id: String,
        scope: SkillScope,
        replace_original: bool,
    ) -> CoreResult<(Skill, SyncReport)> {
        if !self.state.profiles.iter().any(|p| p.id == profile_id) {
            return Err(CoreError::NotFound(format!(
                "Profile '{}' not found",
                profile_id
            )));
        }
        let skill = installer::import_existing_skill(
            &PathBuf::from(&path),
            &slug,
            profile_id,
            scope,
            replace_original,
            &self.paths,
        )?;
        let _ = history::ensure_initialized(&self.paths, &skill.id);
        self.state.skills.push(skill.clone());
        let report = sync::sync_all(&mut self.state, &self.paths)?;
        save_state(&self.paths, &self.state)?;
        Ok((skill, report))
    }

    // ─── Skills ──────────────────────────────────────────────────────────────

    pub fn inspect_git_source(
        &mut self,
        source: &str,
        branch: Option<&str>,
    ) -> CoreResult<GitInspectResult> {
        let (res, dir) = installer::inspect_git_source_with_checkout(source, branch)?;
        self.cached_checkout = Some(CachedGitCheckout {
            repo_url: res.repo_url.clone(),
            display_repo: res.display_repo.clone(),
            branch: res.branch.clone(),
            commit_sha: res.commit_sha.clone(),
            dir,
        });
        Ok(res)
    }

    pub fn install_git_skills_batch(
        &mut self,
        req: InstallGitBatchRequest,
    ) -> CoreResult<(Vec<Skill>, SyncReport)> {
        if !self.state.profiles.iter().any(|p| p.id == req.profile_id) {
            return Err(CoreError::NotFound(format!(
                "Profile '{}' not found",
                req.profile_id
            )));
        }
        if req.subpaths.is_empty() {
            return Err(CoreError::InvalidInput(
                "Select at least one skill to install".into(),
            ));
        }

        let spec = installer::parse_git_source(&req.source, req.branch.as_deref(), None)?;

        // Reuse the cached checkout from Inspect if it matches this repo & branch!
        let can_reuse = self.cached_checkout.as_ref().map_or(false, |c| {
            c.repo_url == spec.repo_url
                && (spec.branch.is_none() || spec.branch.as_deref() == Some(c.branch.as_str()))
        });

        let skills = if can_reuse {
            let cached = self.cached_checkout.as_ref().unwrap();
            installer::install_skills_from_checkout(
                cached.dir.path(),
                &cached.repo_url,
                &cached.display_repo,
                &cached.branch,
                &cached.commit_sha,
                &req.subpaths,
                &req.profile_id,
                &req.scope,
                &self.paths,
            )?
        } else {
            let tmp = TempDir::new()?;
            let (commit_sha, resolved_branch) =
                installer::git_shallow_clone(&spec.repo_url, spec.branch.as_deref(), tmp.path())?;
            let final_branch = spec.branch.unwrap_or(resolved_branch);
            installer::install_skills_from_checkout(
                tmp.path(),
                &spec.repo_url,
                &spec.display_repo,
                &final_branch,
                &commit_sha,
                &req.subpaths,
                &req.profile_id,
                &req.scope,
                &self.paths,
            )?
        };

        for s in &skills {
            let _ = history::ensure_initialized(&self.paths, &s.id);
        }
        self.state.skills.extend(skills.clone());
        let report = sync::sync_all(&mut self.state, &self.paths)?;
        save_state(&self.paths, &self.state)?;
        Ok((skills, report))
    }

    pub fn install_skill(&mut self, req: InstallSkillRequest) -> CoreResult<(Skill, SyncReport)> {
        if !self.state.profiles.iter().any(|p| p.id == req.profile_id) {
            return Err(CoreError::NotFound(format!(
                "Profile '{}' not found",
                req.profile_id
            )));
        }
        let skill = installer::install_skill(req, &self.paths)?;
        let _ = history::ensure_initialized(&self.paths, &skill.id);
        self.state.skills.push(skill.clone());
        let report = sync::sync_all(&mut self.state, &self.paths)?;
        save_state(&self.paths, &self.state)?;
        Ok((skill, report))
    }

    pub fn move_skill(
        &mut self,
        skill_id: &str,
        target_profile_id: String,
        target_scope: Option<SkillScope>,
    ) -> CoreResult<(Skill, SyncReport)> {
        if !self
            .state
            .profiles
            .iter()
            .any(|p| p.id == target_profile_id)
        {
            return Err(CoreError::NotFound(format!(
                "Profile '{}' not found",
                target_profile_id
            )));
        }
        let skill = self
            .state
            .skills
            .iter_mut()
            .find(|s| s.id == skill_id)
            .ok_or_else(|| CoreError::NotFound(format!("Skill '{}' not found", skill_id)))?;
        skill.profile_id = target_profile_id;
        if let Some(scope) = target_scope {
            skill.scope = scope;
        }
        skill.updated_at = Utc::now();
        let updated = skill.clone();
        let report = sync::sync_all(&mut self.state, &self.paths)?;
        save_state(&self.paths, &self.state)?;
        Ok((updated, report))
    }

    pub fn copy_skill(
        &mut self,
        skill_id: &str,
        target_profile_id: String,
        target_scope: Option<SkillScope>,
    ) -> CoreResult<(Skill, SyncReport)> {
        if !self
            .state
            .profiles
            .iter()
            .any(|p| p.id == target_profile_id)
        {
            return Err(CoreError::NotFound(format!(
                "Profile '{}' not found",
                target_profile_id
            )));
        }
        let original = self
            .state
            .skills
            .iter()
            .find(|s| s.id == skill_id)
            .cloned()
            .ok_or_else(|| CoreError::NotFound(format!("Skill '{}' not found", skill_id)))?;

        let new_id = Uuid::new_v4().to_string();
        copy_dir_recursive(
            &self.paths.skill_vault_dir(&original.id),
            &self.paths.skill_vault_dir(&new_id),
        )?;
        let old_base = self.paths.skill_baseline_dir(&original.id);
        if old_base.exists() {
            copy_dir_recursive(&old_base, &self.paths.skill_baseline_dir(&new_id))?;
        }

        let now = Utc::now();
        let mut cloned = original;
        cloned.id = new_id;
        cloned.profile_id = target_profile_id;
        if let Some(scope) = target_scope {
            cloned.scope = scope;
        }
        cloned.installed_at = now;
        cloned.updated_at = now;

        self.state.skills.push(cloned.clone());
        let report = sync::sync_all(&mut self.state, &self.paths)?;
        save_state(&self.paths, &self.state)?;
        Ok((cloned, report))
    }

    pub fn toggle_skill(&mut self, skill_id: &str, enabled: bool) -> CoreResult<(Skill, SyncReport)> {
        let skill = self
            .state
            .skills
            .iter_mut()
            .find(|s| s.id == skill_id)
            .ok_or_else(|| CoreError::NotFound(format!("Skill '{}' not found", skill_id)))?;
        skill.enabled = enabled;
        skill.updated_at = Utc::now();
        let updated = skill.clone();
        let report = sync::sync_all(&mut self.state, &self.paths)?;
        save_state(&self.paths, &self.state)?;
        Ok((updated, report))
    }

    pub fn set_skill_group(
        &mut self,
        skill_id: &str,
        group: Option<String>,
    ) -> CoreResult<Skill> {
        let cleaned = group
            .map(|g| g.trim().to_string())
            .filter(|g| !g.is_empty());
        let skill = self
            .state
            .skills
            .iter_mut()
            .find(|s| s.id == skill_id)
            .ok_or_else(|| CoreError::NotFound(format!("Skill '{}' not found", skill_id)))?;
        skill.group = cleaned;
        skill.updated_at = Utc::now();
        let updated = skill.clone();
        save_state(&self.paths, &self.state)?;
        Ok(updated)
    }

    pub fn rename_skill_group(
        &mut self,
        profile_id: &str,
        old_group: &str,
        new_group: Option<String>,
    ) -> CoreResult<usize> {
        let cleaned = new_group
            .map(|g| g.trim().to_string())
            .filter(|g| !g.is_empty());
        let now = Utc::now();
        let mut count = 0usize;
        for skill in &mut self.state.skills {
            if skill.profile_id == profile_id && skill.group.as_deref() == Some(old_group) {
                skill.group = cleaned.clone();
                skill.updated_at = now;
                count += 1;
            }
        }
        save_state(&self.paths, &self.state)?;
        Ok(count)
    }

    pub fn toggle_skill_group(
        &mut self,
        profile_id: &str,
        group: &str,
        enabled: bool,
    ) -> CoreResult<SyncReport> {
        let now = Utc::now();
        for skill in &mut self.state.skills {
            if skill.profile_id == profile_id && skill.group.as_deref() == Some(group) {
                skill.enabled = enabled;
                skill.updated_at = now;
            }
        }
        let report = sync::sync_all(&mut self.state, &self.paths)?;
        save_state(&self.paths, &self.state)?;
        Ok(report)
    }

    pub fn remove_skill_from_harness(
        &mut self,
        skill_id: &str,
        harness_id: &str,
    ) -> CoreResult<(Skill, SyncReport)> {
        if !self.state.harnesses.iter().any(|h| h.id == harness_id) {
            return Err(CoreError::NotFound(format!(
                "Harness '{}' not found",
                harness_id
            )));
        }
        let other_harnesses: Vec<String> = self
            .state
            .harnesses
            .iter()
            .filter(|h| (h.installed || h.enabled || h.custom) && h.id != harness_id)
            .map(|h| h.id.clone())
            .collect();

        let skill = self
            .state
            .skills
            .iter_mut()
            .find(|s| s.id == skill_id)
            .ok_or_else(|| CoreError::NotFound(format!("Skill '{}' not found", skill_id)))?;

        let next_ids: Vec<String> = match &skill.scope {
            SkillScope::Global => other_harnesses,
            SkillScope::Harness { harness_id: hid } => {
                if hid == harness_id {
                    Vec::new()
                } else {
                    vec![hid.clone()]
                }
            }
            SkillScope::Harnesses { harness_ids } => harness_ids
                .iter()
                .filter(|id| id.as_str() != harness_id)
                .cloned()
                .collect(),
        };

        skill.scope = if next_ids.len() == 1 {
            SkillScope::Harness {
                harness_id: next_ids[0].clone(),
            }
        } else {
            SkillScope::Harnesses {
                harness_ids: next_ids,
            }
        };
        skill.updated_at = Utc::now();
        let updated = skill.clone();

        let report = sync::sync_all(&mut self.state, &self.paths)?;
        save_state(&self.paths, &self.state)?;
        Ok((updated, report))
    }

    pub fn delete_skill(&mut self, skill_id: &str) -> CoreResult<SyncReport> {
        let existed = self.state.skills.iter().any(|s| s.id == skill_id);
        if !existed {
            return Err(CoreError::NotFound(format!("Skill '{}' not found", skill_id)));
        }
        self.state.skills.retain(|s| s.id != skill_id);
        let report = sync::sync_all(&mut self.state, &self.paths)?;
        let _ = fs::remove_dir_all(self.paths.skill_vault_dir(skill_id));
        let _ = fs::remove_dir_all(self.paths.skill_baseline_dir(skill_id));
        let _ = fs::remove_dir_all(self.paths.skill_history_dir(skill_id));
        save_state(&self.paths, &self.state)?;
        Ok(report)
    }

    // ─── Customization / File Editing ────────────────────────────────────────

    pub fn list_skill_files(&self, skill_id: &str) -> CoreResult<Vec<SkillFileEntry>> {
        self.ensure_skill_exists(skill_id)?;
        list_skill_files(&self.paths.skill_vault_dir(skill_id))
    }

    pub fn read_skill_file(&self, skill_id: &str, relative_path: &str) -> CoreResult<String> {
        self.ensure_skill_exists(skill_id)?;
        let target = resolve_safe_relative(&self.paths.skill_vault_dir(skill_id), relative_path)?;
        Ok(fs::read_to_string(target)?)
    }

    pub fn write_skill_file(
        &mut self,
        skill_id: &str,
        relative_path: &str,
        content: &str,
    ) -> CoreResult<Skill> {
        self.write_skill_file_with_message(skill_id, relative_path, content, None)
    }

    pub fn write_skill_file_with_message(
        &mut self,
        skill_id: &str,
        relative_path: &str,
        content: &str,
        commit_message: Option<&str>,
    ) -> CoreResult<Skill> {
        self.ensure_skill_exists(skill_id)?;
        let _ = history::ensure_initialized(&self.paths, skill_id);
        let vault_dir = self.paths.skill_vault_dir(skill_id);
        let target = resolve_safe_relative(&vault_dir, relative_path)?;
        if let Some(parent) = target.parent() {
            fs::create_dir_all(parent)?;
        }
        fs::write(&target, content)?;

        let msg = commit_message
            .map(|m| m.trim())
            .filter(|m| !m.is_empty())
            .map(|m| m.to_string())
            .unwrap_or_else(|| format!("Edited {}", relative_path));
        let _ = history::record_vault_version(&self.paths, skill_id, &msg);

        let baseline_dir = self.paths.skill_baseline_dir(skill_id);
        let modified = is_dir_modified_from_baseline(&vault_dir, &baseline_dir);

        let skill = self
            .state
            .skills
            .iter_mut()
            .find(|s| s.id == skill_id)
            .ok_or_else(|| CoreError::NotFound(format!("Skill '{}' not found", skill_id)))?;
        let parsed = parse_skill_metadata(&vault_dir, &skill.slug);
        skill.name = parsed.name;
        skill.description = parsed.description;
        skill.locally_modified = modified;
        skill.updated_at = Utc::now();
        let updated = skill.clone();
        save_state(&self.paths, &self.state)?;
        Ok(updated)
    }

    pub fn delete_skill_file(&mut self, skill_id: &str, relative_path: &str) -> CoreResult<Skill> {
        self.ensure_skill_exists(skill_id)?;
        let _ = history::ensure_initialized(&self.paths, skill_id);
        let vault_dir = self.paths.skill_vault_dir(skill_id);
        let target = resolve_safe_relative(&vault_dir, relative_path)?;
        if target.exists() {
            fs::remove_file(&target)?;
        }
        let _ = history::record_vault_version(
            &self.paths,
            skill_id,
            &format!("Deleted {}", relative_path),
        );
        let baseline_dir = self.paths.skill_baseline_dir(skill_id);
        let modified = is_dir_modified_from_baseline(&vault_dir, &baseline_dir);

        let skill = self
            .state
            .skills
            .iter_mut()
            .find(|s| s.id == skill_id)
            .ok_or_else(|| CoreError::NotFound(format!("Skill '{}' not found", skill_id)))?;
        skill.locally_modified = modified;
        skill.updated_at = Utc::now();
        let updated = skill.clone();
        save_state(&self.paths, &self.state)?;
        Ok(updated)
    }

    pub fn revert_local_changes(&mut self, skill_id: &str) -> CoreResult<Skill> {
        self.ensure_skill_exists(skill_id)?;
        let _ = history::ensure_initialized(&self.paths, skill_id);
        let vault_dir = self.paths.skill_vault_dir(skill_id);
        let baseline_dir = self.paths.skill_baseline_dir(skill_id);
        if !baseline_dir.exists() {
            return Err(CoreError::NotFound(
                "No upstream baseline available to revert to".into(),
            ));
        }
        copy_dir_recursive(&baseline_dir, &vault_dir)?;
        let _ = history::record_vault_version(
            &self.paths,
            skill_id,
            "Reverted to upstream baseline",
        );

        let skill = self
            .state
            .skills
            .iter_mut()
            .find(|s| s.id == skill_id)
            .ok_or_else(|| CoreError::NotFound(format!("Skill '{}' not found", skill_id)))?;
        let parsed = parse_skill_metadata(&vault_dir, &skill.slug);
        skill.name = parsed.name;
        skill.description = parsed.description;
        skill.locally_modified = false;
        skill.updated_at = Utc::now();
        let updated = skill.clone();
        save_state(&self.paths, &self.state)?;
        Ok(updated)
    }

    // ─── Version History ─────────────────────────────────────────────────────

    pub fn list_skill_versions(&self, skill_id: &str) -> CoreResult<Vec<SkillVersion>> {
        self.ensure_skill_exists(skill_id)?;
        history::list_versions(&self.paths, skill_id)
    }

    pub fn get_skill_version_diff(
        &self,
        skill_id: &str,
        version_id: &str,
        compare_to_current: bool,
    ) -> CoreResult<Vec<FileDiff>> {
        self.ensure_skill_exists(skill_id)?;
        history::version_diff(&self.paths, skill_id, version_id, compare_to_current)
    }

    pub fn restore_skill_version(
        &mut self,
        skill_id: &str,
        version_id: &str,
    ) -> CoreResult<(Skill, SkillVersion)> {
        self.ensure_skill_exists(skill_id)?;
        let new_ver = history::restore_version(&self.paths, skill_id, version_id)?;
        let vault_dir = self.paths.skill_vault_dir(skill_id);
        let baseline_dir = self.paths.skill_baseline_dir(skill_id);
        let modified = is_dir_modified_from_baseline(&vault_dir, &baseline_dir);

        let skill = self
            .state
            .skills
            .iter_mut()
            .find(|s| s.id == skill_id)
            .ok_or_else(|| CoreError::NotFound(format!("Skill '{}' not found", skill_id)))?;
        let parsed = parse_skill_metadata(&vault_dir, &skill.slug);
        skill.name = parsed.name;
        skill.description = parsed.description;
        skill.locally_modified = modified;
        skill.updated_at = Utc::now();
        let updated = skill.clone();
        save_state(&self.paths, &self.state)?;
        Ok((updated, new_ver))
    }

    pub fn local_diff(&self, skill_id: &str) -> CoreResult<Vec<FileDiff>> {
        self.ensure_skill_exists(skill_id)?;
        let vault_dir = self.paths.skill_vault_dir(skill_id);
        let baseline_dir = self.paths.skill_baseline_dir(skill_id);
        if !baseline_dir.exists() {
            return Ok(Vec::new());
        }
        let base_map = snapshot_dir_files(&baseline_dir)?;
        let vault_map = snapshot_dir_files(&vault_dir)?;
        Ok(compute_directory_diffs(&base_map, &vault_map))
    }

    // ─── Updates & Diffs ─────────────────────────────────────────────────────

    pub fn check_skill_update(&mut self, skill_id: &str) -> CoreResult<UpdateCheckResult> {
        let skill = self
            .state
            .skills
            .iter()
            .find(|s| s.id == skill_id)
            .cloned()
            .ok_or_else(|| CoreError::NotFound(format!("Skill '{}' not found", skill_id)))?;
        let result = updater::check_skill_update(&skill, &self.paths);
        if let Some(s) = self.state.skills.iter_mut().find(|s| s.id == skill_id) {
            s.last_checked_at = Some(result.checked_at);
            s.locally_modified = result.locally_modified;
            if result.error.is_none() {
                s.update_available = result.has_update;
                s.latest_ref = result.latest_ref.clone();
            }
        }
        save_state(&self.paths, &self.state)?;
        Ok(result)
    }

    pub fn check_all_updates(&mut self) -> CoreResult<Vec<UpdateCheckResult>> {
        let skills_snapshot = self.state.skills.clone();
        let mut results = Vec::with_capacity(skills_snapshot.len());

        // Group Git skills by (repo_url, branch) so each repo is cloned only ONCE
        let mut git_groups: HashMap<(String, Option<String>), Vec<Skill>> = HashMap::new();
        let mut non_git_skills: Vec<Skill> = Vec::new();

        for skill in skills_snapshot {
            match &skill.origin {
                SkillOrigin::Git {
                    repo_url, branch, ..
                } => {
                    git_groups
                        .entry((repo_url.clone(), branch.clone()))
                        .or_default()
                        .push(skill);
                }
                _ => non_git_skills.push(skill),
            }
        }

        for ((repo_url, branch), group_skills) in git_groups {
            let tmp = TempDir::new()?;
            match installer::git_shallow_clone(&repo_url, branch.as_deref(), tmp.path()) {
                Ok((latest_sha, _)) => {
                    for skill in group_skills {
                        let res = updater::check_git_skill_against_checkout(
                            &skill,
                            tmp.path(),
                            &latest_sha,
                            &self.paths,
                        );
                        results.push(res);
                    }
                }
                Err(e) => {
                    let err_msg = e.to_string();
                    let now = Utc::now();
                    for skill in group_skills {
                        results.push(UpdateCheckResult {
                            skill_id: skill.id.clone(),
                            has_update: false,
                            current_ref: None,
                            latest_ref: None,
                            locally_modified: skill.locally_modified,
                            files_changed: 0,
                            additions: 0,
                            deletions: 0,
                            diffs: Vec::new(),
                            checked_at: now,
                            error: Some(err_msg.clone()),
                        });
                    }
                }
            }
        }

        for skill in non_git_skills {
            results.push(updater::check_skill_update(&skill, &self.paths));
        }

        // Persist cached update flags once
        for result in &results {
            if let Some(s) = self
                .state
                .skills
                .iter_mut()
                .find(|s| s.id == result.skill_id)
            {
                s.last_checked_at = Some(result.checked_at);
                s.locally_modified = result.locally_modified;
                if result.error.is_none() {
                    s.update_available = result.has_update;
                    s.latest_ref = result.latest_ref.clone();
                }
            }
        }
        save_state(&self.paths, &self.state)?;
        Ok(results)
    }

    pub fn apply_skill_update(&mut self, skill_id: &str) -> CoreResult<(Skill, SyncReport)> {
        let skill = self
            .state
            .skills
            .iter_mut()
            .find(|s| s.id == skill_id)
            .ok_or_else(|| CoreError::NotFound(format!("Skill '{}' not found", skill_id)))?;
        updater::apply_skill_update(skill, &self.paths)?;
        let _ = history::record_vault_version(&self.paths, skill_id, "Applied upstream update");
        let updated = skill.clone();
        let report = sync::sync_all(&mut self.state, &self.paths)?;
        save_state(&self.paths, &self.state)?;
        Ok((updated, report))
    }

    pub fn sync_now(&mut self) -> CoreResult<SyncReport> {
        let report = sync::sync_all(&mut self.state, &self.paths)?;
        save_state(&self.paths, &self.state)?;
        Ok(report)
    }

    pub fn start_from_scratch(&mut self) -> CoreResult<(InitialBackupInfo, SyncReport)> {
        backup::start_from_scratch(&mut self.state, &self.paths)
    }

    pub fn restore_initial_state(&mut self) -> CoreResult<SyncReport> {
        backup::restore_initial_state(&mut self.state, &self.paths)
    }

    pub fn save_setup_snapshot(&self, name: String) -> CoreResult<SetupSnapshotInfo> {
        backup::save_setup_snapshot(&self.state, &self.paths, name)
    }

    pub fn restore_setup_snapshot(&mut self, snapshot_id: &str) -> CoreResult<SyncReport> {
        backup::restore_setup_snapshot(&mut self.state, &self.paths, snapshot_id)
    }

    pub fn delete_setup_snapshot(&self, snapshot_id: &str) -> CoreResult<()> {
        backup::delete_setup_snapshot(&self.paths, snapshot_id)
    }

    fn ensure_skill_exists(&self, skill_id: &str) -> CoreResult<()> {
        if self.state.skills.iter().any(|s| s.id == skill_id) {
            Ok(())
        } else {
            Err(CoreError::NotFound(format!("Skill '{}' not found", skill_id)))
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::models::InstallSource;
    use tempfile::TempDir;

    fn make_test_manager() -> (TempDir, SkillManager) {
        let tmp = TempDir::new().unwrap();
        let home = tmp.path().join("home");
        let root = home.join(".ez-skills");
        fs::create_dir_all(home.join(".claude")).unwrap();
        fs::create_dir_all(home.join(".codex")).unwrap();
        let paths = StoragePaths::new(root, home);
        let mgr = SkillManager::with_paths(paths).unwrap();
        (tmp, mgr)
    }

    #[test]
    fn test_instant_profile_switching_and_per_harness_override() {
        let (tmp, mut mgr) = make_test_manager();
        let home = tmp.path().join("home");

        let pstack_profile = mgr
            .create_profile("Poteto PStack".into(), "Git stacked PRs".into(), "purple".into())
            .unwrap();
        let emil_profile = mgr
            .create_profile("Emil Design".into(), "UI polish & craft".into(), "pink".into())
            .unwrap();

        mgr.install_skill(InstallSkillRequest {
            source: InstallSource::Custom {
                name: "PStack".into(),
                description: "Stacked diffs".into(),
                slug: Some("pstack".into()),
                content: None,
            },
            profile_id: pstack_profile.id.clone(),
            scope: SkillScope::Global,
        })
        .unwrap();

        mgr.install_skill(InstallSkillRequest {
            source: InstallSource::Custom {
                name: "Emil Design".into(),
                description: "Design craft".into(),
                slug: Some("emil-design".into()),
                content: None,
            },
            profile_id: emil_profile.id.clone(),
            scope: SkillScope::Global,
        })
        .unwrap();

        // Switch globally to Poteto PStack
        mgr.switch_global_profile(&pstack_profile.id).unwrap();
        assert!(home.join(".claude/skills/pstack/SKILL.md").exists());
        assert!(home.join(".codex/skills/pstack/SKILL.md").exists());
        assert!(!home.join(".claude/skills/emil-design").exists());

        // Override ONLY Claude Code to Emil Design while Codex stays on Poteto PStack
        mgr.switch_harness_profile("claude-code", Some(emil_profile.id.clone()))
            .unwrap();
        assert!(home.join(".claude/skills/emil-design/SKILL.md").exists());
        assert!(!home.join(".claude/skills/pstack").exists());
        assert!(home.join(".codex/skills/pstack/SKILL.md").exists());

        // Clear override -> Claude Code returns to global (Poteto PStack)
        mgr.switch_harness_profile("claude-code", None).unwrap();
        assert!(home.join(".claude/skills/pstack/SKILL.md").exists());
        assert!(!home.join(".claude/skills/emil-design").exists());
    }

    #[test]
    fn test_local_origin_update_diff_and_customization() {
        let (tmp, mut mgr) = make_test_manager();
        let src_dir = tmp.path().join("upstream-skill");
        fs::create_dir_all(&src_dir).unwrap();
        fs::write(
            src_dir.join("SKILL.md"),
            "---\nname: Craft\ndescription: v1\n---\n\nLine 1\nLine 2\n",
        )
        .unwrap();

        let (skill, _) = mgr
            .install_skill(InstallSkillRequest {
                source: InstallSource::Local {
                    path: src_dir.to_string_lossy().to_string(),
                },
                profile_id: "default".into(),
                scope: SkillScope::Global,
            })
            .unwrap();

        assert_eq!(skill.name, "Craft");
        assert!(!skill.locally_modified);

        // Customize locally
        let edited = mgr
            .write_skill_file(
                &skill.id,
                "SKILL.md",
                "---\nname: Craft Custom\ndescription: v1\n---\n\nLine 1\nCustom Line\n",
            )
            .unwrap();
        assert!(edited.locally_modified);
        assert_eq!(edited.name, "Craft Custom");

        // Update upstream source
        fs::write(
            src_dir.join("SKILL.md"),
            "---\nname: Craft\ndescription: v2\n---\n\nLine 1\nLine 2\nLine 3\n",
        )
        .unwrap();

        let check = mgr.check_skill_update(&skill.id).unwrap();
        assert!(check.has_update);
        assert!(check.locally_modified);
        assert_eq!(check.files_changed, 1);
        assert!(!check.diffs[0].hunks.is_empty());

        // Apply update
        let (updated, _) = mgr.apply_skill_update(&skill.id).unwrap();
        assert!(!updated.locally_modified);
        assert!(!updated.update_available);
        assert_eq!(updated.description, "v2");
    }

    #[test]
    fn test_start_from_scratch_and_restore_initial_state() {
        let (tmp, mut mgr) = make_test_manager();
        let home = tmp.path().join("home");

        // Create an unmanaged (discovered) skill in Claude Code
        let unmanaged_dir = home.join(".claude/skills/my-existing-skill");
        fs::create_dir_all(&unmanaged_dir).unwrap();
        fs::write(
            unmanaged_dir.join("SKILL.md"),
            "---\nname: Existing Skill\ndescription: Pre-existing\n---\n\nHello\n",
        )
        .unwrap();

        // Install a managed skill in ez-skills
        mgr.install_skill(InstallSkillRequest {
            source: InstallSource::Custom {
                name: "Managed Skill".into(),
                description: "Managed".into(),
                slug: Some("managed-skill".into()),
                content: None,
            },
            profile_id: "default".into(),
            scope: SkillScope::Global,
        })
        .unwrap();

        assert_eq!(mgr.state().skills.len(), 1);
        assert_eq!(mgr.discover_unmanaged().len(), 1);
        assert!(home.join(".claude/skills/managed-skill/SKILL.md").exists());

        // Start from scratch
        let (info, _) = mgr.start_from_scratch().unwrap();
        assert_eq!(info.managed_skills_count, 1);
        assert_eq!(info.discovered_skills_count, 1);
        assert_eq!(mgr.state().skills.len(), 0);
        assert_eq!(mgr.discover_unmanaged().len(), 0);
        assert!(!home.join(".claude/skills/managed-skill").exists());
        assert!(!unmanaged_dir.exists());

        // Restore initial state
        mgr.restore_initial_state().unwrap();
        assert_eq!(mgr.state().skills.len(), 1);
        assert_eq!(mgr.discover_unmanaged().len(), 1);
        assert!(home.join(".claude/skills/managed-skill/SKILL.md").exists());
        assert!(unmanaged_dir.join("SKILL.md").exists());
    }

    #[test]
    fn test_remove_skill_from_single_harness() {
        let (tmp, mut mgr) = make_test_manager();
        let home = tmp.path().join("home");

        let (skill, _) = mgr
            .install_skill(InstallSkillRequest {
                source: InstallSource::Custom {
                    name: "Architect".into(),
                    description: "Design".into(),
                    slug: Some("architect".into()),
                    content: None,
                },
                profile_id: "default".into(),
                scope: SkillScope::Global,
            })
            .unwrap();

        assert!(home.join(".claude/skills/architect/SKILL.md").exists());
        assert!(home.join(".codex/skills/architect/SKILL.md").exists());

        // Remove only from Codex -> Claude Code keeps it!
        mgr.remove_skill_from_harness(&skill.id, "codex").unwrap();
        assert!(home.join(".claude/skills/architect/SKILL.md").exists());
        assert!(!home.join(".codex/skills/architect").exists());
        assert_eq!(mgr.state().skills.len(), 1);
    }

    #[test]
    fn test_skill_version_history_diff_and_restore() {
        let (_tmp, mut mgr) = make_test_manager();
        let (skill, _) = mgr
            .install_skill(InstallSkillRequest {
                source: InstallSource::Custom {
                    name: "Architect".into(),
                    description: "v1".into(),
                    slug: Some("architect".into()),
                    content: Some("---\nname: Architect\ndescription: v1\n---\n\nOriginal\n".into()),
                },
                profile_id: "default".into(),
                scope: SkillScope::Global,
            })
            .unwrap();

        mgr.write_skill_file_with_message(
            &skill.id,
            "SKILL.md",
            "---\nname: Architect\ndescription: v2\n---\n\nEdited v2\n",
            Some("Add custom instructions"),
        )
        .unwrap();

        mgr.write_skill_file_with_message(
            &skill.id,
            "SKILL.md",
            "---\nname: Architect\ndescription: v3\n---\n\nEdited v3\n",
            Some("Tweak v3"),
        )
        .unwrap();

        let versions = mgr.list_skill_versions(&skill.id).unwrap();
        assert_eq!(versions.len(), 3);
        assert_eq!(versions[0].message, "Tweak v3");
        assert_eq!(versions[1].message, "Add custom instructions");

        // Diff of v2 vs its parent
        let diffs = mgr
            .get_skill_version_diff(&skill.id, &versions[1].id, false)
            .unwrap();
        assert_eq!(diffs.len(), 1);
        assert!(diffs[0].additions > 0);

        // Restore v2
        let (restored, ver) = mgr
            .restore_skill_version(&skill.id, &versions[1].id)
            .unwrap();
        assert_eq!(restored.description, "v2");
        assert!(ver.message.contains(&versions[1].id));
        let content = mgr.read_skill_file(&skill.id, "SKILL.md").unwrap();
        assert!(content.contains("Edited v2"));
        assert_eq!(mgr.list_skill_versions(&skill.id).unwrap().len(), 4);
    }

    #[test]
    fn test_save_and_restore_named_setup_snapshot() {
        let (tmp, mut mgr) = make_test_manager();
        let home = tmp.path().join("home");

        mgr.install_skill(InstallSkillRequest {
            source: InstallSource::Custom {
                name: "Work Skill".into(),
                description: "Work".into(),
                slug: Some("work-skill".into()),
                content: None,
            },
            profile_id: "default".into(),
            scope: SkillScope::Global,
        })
        .unwrap();

        let snap = mgr.save_setup_snapshot("Work Setup".into()).unwrap();
        assert_eq!(snap.name, "Work Setup");
        assert_eq!(snap.managed_skills_count, 1);

        // Mutate setup: start from scratch -> 0 skills
        mgr.start_from_scratch().unwrap();
        assert_eq!(mgr.state().skills.len(), 0);
        assert!(!home.join(".claude/skills/work-skill").exists());

        // Restore named snapshot -> Work Skill is back!
        mgr.restore_setup_snapshot(&snap.id).unwrap();
        assert_eq!(mgr.state().skills.len(), 1);
        assert!(home.join(".claude/skills/work-skill/SKILL.md").exists());

        // Delete snapshot
        mgr.delete_setup_snapshot(&snap.id).unwrap();
        assert!(mgr.snapshot().unwrap().saved_snapshots.is_empty());
    }

    #[test]
    fn test_skill_grouping_folders() {
        let (_tmp, mut mgr) = make_test_manager();
        let (s1, _) = mgr
            .install_skill(InstallSkillRequest {
                source: InstallSource::Custom {
                    name: "Thermos".into(),
                    description: "".into(),
                    slug: Some("thermos".into()),
                    content: None,
                },
                profile_id: "default".into(),
                scope: SkillScope::Global,
            })
            .unwrap();
        let (s2, _) = mgr
            .install_skill(InstallSkillRequest {
                source: InstallSource::Custom {
                    name: "Thermo Review".into(),
                    description: "".into(),
                    slug: Some("thermo-review".into()),
                    content: None,
                },
                profile_id: "default".into(),
                scope: SkillScope::Global,
            })
            .unwrap();

        let u1 = mgr.set_skill_group(&s1.id, Some("Thermos".into())).unwrap();
        let u2 = mgr.set_skill_group(&s2.id, Some("Thermos".into())).unwrap();
        assert_eq!(u1.group.as_deref(), Some("Thermos"));
        assert_eq!(u2.group.as_deref(), Some("Thermos"));

        let moved = mgr
            .rename_skill_group("default", "Thermos", Some("Code Review".into()))
            .unwrap();
        assert_eq!(moved, 2);
        assert!(mgr
            .state()
            .skills
            .iter()
            .all(|s| s.group.as_deref() == Some("Code Review")));

        mgr.toggle_skill_group("default", "Code Review", false)
            .unwrap();
        assert!(mgr.state().skills.iter().all(|s| !s.enabled));
    }

    #[test]
    fn test_parse_git_shorthand() {
        let spec = installer::parse_git_source("poteto/pstack", None, None).unwrap();
        assert_eq!(spec.repo_url, "https://github.com/poteto/pstack.git");
        assert_eq!(spec.display_repo, "poteto/pstack");
        assert_eq!(spec.subpath, None);

        let spec2 =
            installer::parse_git_source("https://github.com/emilkowalski/skills/tree/main/ui-craft", None, None)
                .unwrap();
        assert_eq!(spec2.repo_url, "https://github.com/emilkowalski/skills.git");
        assert_eq!(spec2.branch.as_deref(), Some("main"));
        assert_eq!(spec2.subpath.as_deref(), Some("ui-craft"));
    }
}
