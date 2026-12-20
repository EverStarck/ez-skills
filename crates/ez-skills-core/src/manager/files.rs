use crate::history;
use crate::manager::{ensure_skill_exists, refresh_skill_from_vault, SkillManager};
use crate::models::{CoreError, CoreResult, FileDiff, Skill, SkillFileEntry, SkillVersion};
use crate::skill_parser::{
    copy_dir_recursive, list_skill_files, resolve_safe_relative, snapshot_dir_files,
};
use crate::updater::compute_directory_diffs;
use std::fs;

impl SkillManager {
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
        let msg = commit_message
            .map(|m| m.trim())
            .filter(|m| !m.is_empty())
            .map(|m| m.to_string())
            .unwrap_or_else(|| format!("Edited {}", relative_path));

        self.with_locked_state(|state, paths| {
            ensure_skill_exists(state, skill_id)?;
            let _ = history::ensure_initialized(paths, skill_id);
            let vault_dir = paths.skill_vault_dir(skill_id);
            let target = resolve_safe_relative(&vault_dir, relative_path)?;
            if let Some(parent) = target.parent() {
                fs::create_dir_all(parent)?;
            }
            fs::write(&target, content)?;
            let _ = history::record_vault_version(paths, skill_id, &msg);
            refresh_skill_from_vault(state, paths, skill_id, true)
        })
    }

    pub fn delete_skill_file(&mut self, skill_id: &str, relative_path: &str) -> CoreResult<Skill> {
        self.with_locked_state(|state, paths| {
            ensure_skill_exists(state, skill_id)?;
            let _ = history::ensure_initialized(paths, skill_id);
            let vault_dir = paths.skill_vault_dir(skill_id);
            let target = resolve_safe_relative(&vault_dir, relative_path)?;
            if target.exists() {
                fs::remove_file(&target)?;
            }
            let _ = history::record_vault_version(
                paths,
                skill_id,
                &format!("Deleted {}", relative_path),
            );
            refresh_skill_from_vault(state, paths, skill_id, false)
        })
    }

    pub fn revert_local_changes(&mut self, skill_id: &str) -> CoreResult<Skill> {
        self.with_locked_state(|state, paths| {
            ensure_skill_exists(state, skill_id)?;
            let _ = history::ensure_initialized(paths, skill_id);
            let vault_dir = paths.skill_vault_dir(skill_id);
            let baseline_dir = paths.skill_baseline_dir(skill_id);
            if !baseline_dir.exists() {
                return Err(CoreError::NotFound(
                    "No upstream baseline available to revert to".into(),
                ));
            }
            copy_dir_recursive(&baseline_dir, &vault_dir)?;
            let _ = history::record_vault_version(
                paths,
                skill_id,
                "Reverted to upstream baseline",
            );
            refresh_skill_from_vault(state, paths, skill_id, true)
        })
    }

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
        self.with_locked_state(|state, paths| {
            ensure_skill_exists(state, skill_id)?;
            let new_ver = history::restore_version(paths, skill_id, version_id)?;
            let updated = refresh_skill_from_vault(state, paths, skill_id, true)?;
            Ok((updated, new_ver))
        })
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
}
