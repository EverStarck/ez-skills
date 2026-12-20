use crate::history;
use crate::installer;
use crate::manager::{apply_update_result, find_skill_mut, sync_and_save, SkillManager};
use crate::models::{CoreError, CoreResult, Skill, SkillOrigin, SyncReport, UpdateCheckResult};
use crate::store::{save_state, StoragePaths};
use crate::updater;
use chrono::Utc;
use std::collections::HashMap;
use tempfile::TempDir;

/// Standalone unlocked helper for checking all skills (used by both `SkillManager` and Tauri without holding Mutex).
pub fn check_all_skills_unlocked(
    skills_snapshot: Vec<Skill>,
    paths: &StoragePaths,
) -> CoreResult<Vec<UpdateCheckResult>> {
    let mut results = Vec::with_capacity(skills_snapshot.len());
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
                    results.push(updater::check_git_skill_against_checkout(
                        &skill,
                        tmp.path(),
                        &latest_sha,
                        paths,
                    ));
                }
            }
            Err(e) => {
                let err_msg = e.to_string();
                let now = Utc::now();
                for skill in group_skills {
                    results.push(UpdateCheckResult::from_error(
                        skill.id.clone(),
                        updater::current_ref_label(&skill.origin),
                        None,
                        skill.locally_modified,
                        now,
                        err_msg.clone(),
                    ));
                }
            }
        }
    }

    for skill in non_git_skills {
        results.push(updater::check_skill_update(&skill, paths));
    }

    Ok(results)
}

impl SkillManager {
    pub fn get_skill_clone(&self, skill_id: &str) -> CoreResult<Skill> {
        self.state
            .skills
            .iter()
            .find(|s| s.id == skill_id)
            .cloned()
            .ok_or_else(|| CoreError::NotFound(format!("Skill '{}' not found", skill_id)))
    }

    pub fn commit_update_results(&mut self, results: &[UpdateCheckResult]) -> CoreResult<()> {
        self.with_locked_state(|state, paths| {
            for res in results {
                apply_update_result(state, res);
            }
            save_state(paths, state)
        })
    }

    pub fn check_skill_update(&mut self, skill_id: &str) -> CoreResult<UpdateCheckResult> {
        let skill = self.get_skill_clone(skill_id)?;
        let result = updater::check_skill_update(&skill, &self.paths);
        self.commit_update_results(std::slice::from_ref(&result))?;
        Ok(result)
    }

    pub fn check_all_updates(&mut self) -> CoreResult<Vec<UpdateCheckResult>> {
        let snapshot = self.state.skills.clone();
        let results = check_all_skills_unlocked(snapshot, &self.paths)?;
        self.commit_update_results(&results)?;
        Ok(results)
    }

    pub fn commit_applied_update(&mut self, updated_skill: Skill) -> CoreResult<(Skill, SyncReport)> {
        self.with_locked_state(|state, paths| {
            let s = find_skill_mut(state, &updated_skill.id)?;
            s.name = updated_skill.name;
            s.description = updated_skill.description;
            s.origin = updated_skill.origin;
            s.updated_at = updated_skill.updated_at;
            s.last_checked_at = updated_skill.last_checked_at;
            s.locally_modified = false;
            s.update_available = false;
            s.latest_ref = None;
            let _ = history::record_vault_version(paths, &s.id, "Applied upstream update");
            let cloned = s.clone();
            let report = sync_and_save(state, paths)?;
            Ok((cloned, report))
        })
    }

    pub fn apply_skill_update(&mut self, skill_id: &str) -> CoreResult<(Skill, SyncReport)> {
        let mut skill = self.get_skill_clone(skill_id)?;
        updater::apply_skill_update(&mut skill, &self.paths)?;
        self.commit_applied_update(skill)
    }
}
