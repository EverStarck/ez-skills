use crate::harnesses::expand_tilde;
use crate::history;
use crate::installer;
use crate::manager::{
    ensure_harness_exists, ensure_profile_exists, find_skill_mut, sync_and_save, CachedGitCheckout,
    SkillManager,
};
use crate::models::{
    CoreError, CoreResult, GitInspectResult, InstallGitBatchRequest, InstallSkillRequest,
    InstallSource, Skill, SkillScope, SyncReport,
};
use crate::skill_parser::copy_dir_recursive;
use crate::store::save_state;
use chrono::Utc;
use std::collections::HashSet;
use std::fs;
use tempfile::TempDir;
use uuid::Uuid;

impl SkillManager {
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

    pub fn set_cached_checkout(&mut self, checkout: CachedGitCheckout) {
        self.cached_checkout = Some(checkout);
    }

    pub fn install_git_skills_batch(
        &mut self,
        req: InstallGitBatchRequest,
    ) -> CoreResult<(Vec<Skill>, SyncReport)> {
        if req.subpaths.is_empty() {
            return Err(CoreError::InvalidInput(
                "Select at least one skill to install".into(),
            ));
        }

        let spec = installer::parse_git_source(&req.source, req.branch.as_deref(), None)?;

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
                req.group.as_deref(),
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
                req.group.as_deref(),
                &self.paths,
            )?
        };

        self.commit_installed_skills(&req.profile_id, skills)
    }

    /// Commit already-copied skills into locked state, deduplicating slugs per profile, initializing history, and syncing.
    pub fn commit_installed_skills(
        &mut self,
        profile_id: &str,
        mut skills: Vec<Skill>,
    ) -> CoreResult<(Vec<Skill>, SyncReport)> {
        self.with_locked_state(|state, paths| {
            ensure_profile_exists(state, profile_id)?;
            for s in &mut skills {
                s.slug = state.unique_slug_for_profile(profile_id, &s.slug, None);
                let _ = history::ensure_initialized(paths, &s.id);
                state.skills.push(s.clone());
            }
            let report = sync_and_save(state, paths)?;
            Ok((skills, report))
        })
    }

    pub fn install_skill(&mut self, req: InstallSkillRequest) -> CoreResult<(Skill, SyncReport)> {
        let profile_id = req.profile_id.clone();
        let skill = installer::install_skill(req, &self.paths)?;
        let (mut committed, report) = self.commit_installed_skills(&profile_id, vec![skill])?;
        Ok((committed.remove(0), report))
    }

    /// Canonical source resolver + installer used by MCP & CLI:
    /// detects local/URL/Git sources, respects explicit `subpath`, and auto-batch-installs multi-skill Git directories.
    pub fn resolve_and_install_source(
        &mut self,
        source_raw: &str,
        profile_id: String,
        scope: SkillScope,
        branch: Option<String>,
        subpath: Option<String>,
        allow_local: bool,
    ) -> CoreResult<(Vec<Skill>, Vec<String>, SyncReport)> {
        let trimmed = source_raw.trim();
        let is_github_url =
            trimmed.starts_with("https://github.com/") || trimmed.starts_with("http://github.com/");
        let is_raw_url =
            (trimmed.starts_with("http://") || trimmed.starts_with("https://")) && !is_github_url;
        let expanded_local = expand_tilde(trimmed, &self.paths.home_dir);
        let is_local = trimmed.starts_with('/')
            || trimmed.starts_with("~/")
            || trimmed.starts_with("./")
            || trimmed.starts_with("../")
            || expanded_local.exists();

        if is_local && !allow_local {
            return Err(CoreError::InvalidInput(
                "Installing arbitrary local host paths is disabled via MCP for security".into(),
            ));
        }

        // If Git source without explicit subpath, inspect for multi-skill directories
        if !is_local && !is_raw_url && subpath.as_deref().map_or(true, |s| s.trim().is_empty()) {
            if let Ok(inspected) = self.inspect_git_source(trimmed, branch.as_deref()) {
                if inspected.candidates.len() > 1 {
                    let existing_slugs: HashSet<String> = self
                        .state
                        .skills
                        .iter()
                        .filter(|s| s.profile_id == profile_id)
                        .map(|s| s.slug.clone())
                        .collect();
                    let mut to_install = Vec::new();
                    let mut skipped = Vec::new();
                    for c in &inspected.candidates {
                        if existing_slugs.contains(&c.slug) {
                            skipped.push(c.slug.clone());
                        } else {
                            to_install.push(c.subpath.clone());
                        }
                    }
                    if to_install.is_empty() {
                        let report = self.sync_now()?;
                        return Ok((Vec::new(), skipped, report));
                    }
                    let (installed, report) =
                        self.install_git_skills_batch(InstallGitBatchRequest {
                            source: trimmed.to_string(),
                            branch,
                            subpaths: to_install,
                            profile_id,
                            scope,
                            group: None,
                        })?;
                    return Ok((installed, skipped, report));
                }
            }
        }

        let source = if is_local {
            InstallSource::Local {
                path: expanded_local.to_string_lossy().to_string(),
            }
        } else if is_raw_url {
            InstallSource::Url {
                url: trimmed.to_string(),
                slug: None,
            }
        } else {
            InstallSource::Git {
                source: trimmed.to_string(),
                branch,
                subpath,
            }
        };

        let (skill, report) = self.install_skill(InstallSkillRequest {
            source,
            profile_id,
            scope,
            group: None,
        })?;
        Ok((vec![skill], Vec::new(), report))
    }

    pub fn move_skill(
        &mut self,
        skill_id: &str,
        target_profile_id: String,
        target_scope: Option<SkillScope>,
    ) -> CoreResult<(Skill, SyncReport)> {
        let (mut moved, report) =
            self.move_skills_batch(&[skill_id.to_string()], target_profile_id, target_scope)?;
        Ok((moved.remove(0), report))
    }

    pub fn move_skills_batch(
        &mut self,
        skill_ids: &[String],
        target_profile_id: String,
        target_scope: Option<SkillScope>,
    ) -> CoreResult<(Vec<Skill>, SyncReport)> {
        self.with_locked_state(|state, paths| {
            ensure_profile_exists(state, &target_profile_id)?;
            let now = Utc::now();
            let mut updated = Vec::with_capacity(skill_ids.len());
            for skill_id in skill_ids {
                let current_slug = state
                    .skills
                    .iter()
                    .find(|s| s.id == *skill_id)
                    .map(|s| s.slug.clone())
                    .ok_or_else(|| {
                        CoreError::NotFound(format!("Skill '{}' not found", skill_id))
                    })?;
                let next_slug = state.unique_slug_for_profile(
                    &target_profile_id,
                    &current_slug,
                    Some(skill_id),
                );
                let skill = find_skill_mut(state, skill_id)?;
                skill.profile_id = target_profile_id.clone();
                skill.slug = next_slug;
                if let Some(ref scope) = target_scope {
                    skill.scope = scope.clone();
                }
                skill.updated_at = now;
                updated.push(skill.clone());
            }
            let report = sync_and_save(state, paths)?;
            Ok((updated, report))
        })
    }

    pub fn copy_skill(
        &mut self,
        skill_id: &str,
        target_profile_id: String,
        target_scope: Option<SkillScope>,
    ) -> CoreResult<(Skill, SyncReport)> {
        let (mut copied, report) =
            self.copy_skills_batch(&[skill_id.to_string()], target_profile_id, target_scope)?;
        Ok((copied.remove(0), report))
    }

    pub fn copy_skills_batch(
        &mut self,
        skill_ids: &[String],
        target_profile_id: String,
        target_scope: Option<SkillScope>,
    ) -> CoreResult<(Vec<Skill>, SyncReport)> {
        self.with_locked_state(|state, paths| {
            ensure_profile_exists(state, &target_profile_id)?;
            let now = Utc::now();
            let mut copied = Vec::with_capacity(skill_ids.len());

            let res: CoreResult<()> = (|| {
                for skill_id in skill_ids {
                    let original = state
                        .skills
                        .iter()
                        .find(|s| s.id == *skill_id)
                        .cloned()
                        .ok_or_else(|| {
                            CoreError::NotFound(format!("Skill '{}' not found", skill_id))
                        })?;

                    let new_id = Uuid::new_v4().to_string();
                    let new_vault = paths.skill_vault_dir(&new_id);
                    let new_base = paths.skill_baseline_dir(&new_id);
                    let old_base = paths.skill_baseline_dir(&original.id);

                    let copy_res = copy_dir_recursive(
                        &paths.skill_vault_dir(&original.id),
                        &new_vault,
                    )
                    .and_then(|_| {
                        if old_base.exists() {
                            copy_dir_recursive(&old_base, &new_base)
                        } else {
                            Ok(())
                        }
                    });
                    if let Err(e) = copy_res {
                        let _ = fs::remove_dir_all(&new_vault);
                        let _ = fs::remove_dir_all(&new_base);
                        return Err(e);
                    }

                    let mut cloned = original;
                    cloned.id = new_id.clone();
                    cloned.profile_id = target_profile_id.clone();
                    cloned.slug =
                        state.unique_slug_for_profile(&target_profile_id, &cloned.slug, None);
                    if let Some(ref scope) = target_scope {
                        cloned.scope = scope.clone();
                    }
                    cloned.installed_at = now;
                    cloned.updated_at = now;

                    let _ = history::ensure_initialized(paths, &new_id);
                    state.skills.push(cloned.clone());
                    copied.push(cloned);
                }
                Ok(())
            })();

            if let Err(e) = res {
                for s in &copied {
                    let _ = fs::remove_dir_all(paths.skill_vault_dir(&s.id));
                    let _ = fs::remove_dir_all(paths.skill_baseline_dir(&s.id));
                    let _ = fs::remove_dir_all(paths.skill_history_dir(&s.id));
                }
                return Err(e);
            }

            let report = sync_and_save(state, paths)?;
            Ok((copied, report))
        })
    }

    pub fn toggle_skill(&mut self, skill_id: &str, enabled: bool) -> CoreResult<(Skill, SyncReport)> {
        self.with_locked_state(|state, paths| {
            let skill = find_skill_mut(state, skill_id)?;
            skill.enabled = enabled;
            skill.updated_at = Utc::now();
            let updated = skill.clone();
            let report = sync_and_save(state, paths)?;
            Ok((updated, report))
        })
    }

    pub fn set_skill_group(
        &mut self,
        skill_id: &str,
        group: Option<String>,
    ) -> CoreResult<Skill> {
        let mut updated = self.set_skills_group_batch(&[skill_id.to_string()], group)?;
        Ok(updated.remove(0))
    }

    pub fn set_skills_group_batch(
        &mut self,
        skill_ids: &[String],
        group: Option<String>,
    ) -> CoreResult<Vec<Skill>> {
        let cleaned = group
            .map(|g| g.trim().to_string())
            .filter(|g| !g.is_empty());
        self.with_locked_state(|state, paths| {
            let now = Utc::now();
            let mut updated = Vec::with_capacity(skill_ids.len());
            for skill_id in skill_ids {
                let skill = find_skill_mut(state, skill_id)?;
                skill.group = cleaned.clone();
                skill.updated_at = now;
                updated.push(skill.clone());
            }
            save_state(paths, state)?;
            Ok(updated)
        })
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
        self.with_locked_state(|state, paths| {
            let now = Utc::now();
            let mut count = 0usize;
            for skill in &mut state.skills {
                if skill.profile_id == profile_id && skill.group.as_deref() == Some(old_group) {
                    skill.group = cleaned.clone();
                    skill.updated_at = now;
                    count += 1;
                }
            }
            save_state(paths, state)?;
            Ok(count)
        })
    }

    pub fn toggle_skill_group(
        &mut self,
        profile_id: &str,
        group: &str,
        enabled: bool,
    ) -> CoreResult<SyncReport> {
        self.with_locked_state(|state, paths| {
            let now = Utc::now();
            for skill in &mut state.skills {
                if skill.profile_id == profile_id && skill.group.as_deref() == Some(group) {
                    skill.enabled = enabled;
                    skill.updated_at = now;
                }
            }
            sync_and_save(state, paths)
        })
    }

    pub fn remove_skill_from_harness(
        &mut self,
        skill_id: &str,
        harness_id: &str,
    ) -> CoreResult<(Skill, SyncReport)> {
        self.with_locked_state(|state, paths| {
            ensure_harness_exists(state, harness_id)?;
            let other_harnesses: Vec<String> = state
                .harnesses
                .iter()
                .filter(|h| h.is_visible() && h.id != harness_id)
                .map(|h| h.id.clone())
                .collect();

            let skill = find_skill_mut(state, skill_id)?;
            let next_ids: Vec<String> = match &skill.scope {
                SkillScope::Global => other_harnesses,
                SkillScope::Harnesses { harness_ids } => harness_ids
                    .iter()
                    .filter(|id| id.as_str() != harness_id)
                    .cloned()
                    .collect(),
            };

            skill.scope = SkillScope::Harnesses {
                harness_ids: next_ids,
            };
            skill.updated_at = Utc::now();
            let updated = skill.clone();
            let report = sync_and_save(state, paths)?;
            Ok((updated, report))
        })
    }

    pub fn delete_skill(&mut self, skill_id: &str) -> CoreResult<SyncReport> {
        self.with_locked_state(|state, paths| {
            if !state.skills.iter().any(|s| s.id == skill_id) {
                return Err(CoreError::NotFound(format!(
                    "Skill '{}' not found",
                    skill_id
                )));
            }
            state.skills.retain(|s| s.id != skill_id);
            let report = sync_and_save(state, paths)?;
            let _ = fs::remove_dir_all(paths.skill_vault_dir(skill_id));
            let _ = fs::remove_dir_all(paths.skill_baseline_dir(skill_id));
            let _ = fs::remove_dir_all(paths.skill_history_dir(skill_id));
            Ok(report)
        })
    }
}
