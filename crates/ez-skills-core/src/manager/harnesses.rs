use crate::harnesses::expand_tilde;
use crate::history;
use crate::installer;
use crate::manager::{ensure_profile_exists, sync_and_save, SkillManager};
use crate::models::{CoreError, CoreResult, DiscoveredSkill, Harness, Skill, SkillScope, SyncReport};
use crate::skill_parser::sanitize_slug;
use crate::store::{canonicalize_best_effort, save_state};
use crate::sync;
use std::path::{Path, PathBuf};
use uuid::Uuid;

fn is_dangerous_harness_dir(expanded: &Path, home: &Path) -> bool {
    let norm = canonicalize_best_effort(expanded);
    let norm_home = canonicalize_best_effort(home);
    if norm == norm_home || norm.parent().is_none() {
        return true;
    }
    let protected_names = [
        "Desktop",
        "Documents",
        "Downloads",
        "Pictures",
        "Movies",
        "Music",
        "Library",
        "Applications",
    ];
    for name in protected_names {
        if norm == norm_home.join(name) {
            return true;
        }
    }
    false
}

impl SkillManager {
    pub fn toggle_harness(&mut self, harness_id: &str, enabled: bool) -> CoreResult<SyncReport> {
        self.with_locked_state(|state, paths| {
            let harness = state
                .harnesses
                .iter_mut()
                .find(|h| h.id == harness_id)
                .ok_or_else(|| {
                    CoreError::NotFound(format!("Harness '{}' not found", harness_id))
                })?;
            harness.enabled = enabled;
            sync_and_save(state, paths)
        })
    }

    pub fn add_custom_harness(
        &mut self,
        name: String,
        skills_dir: String,
    ) -> CoreResult<(Harness, SyncReport)> {
        let trimmed_name = name.trim().to_string();
        let trimmed_dir = skills_dir.trim().to_string();
        if trimmed_name.is_empty() || trimmed_dir.is_empty() {
            return Err(CoreError::InvalidInput(
                "Harness name and skills directory are required".into(),
            ));
        }
        self.with_locked_state(|state, paths| {
            let expanded = expand_tilde(&trimmed_dir, &paths.home_dir);
            if is_dangerous_harness_dir(&expanded, &paths.home_dir) {
                return Err(CoreError::InvalidInput(
                    "Choose a dedicated skills subdirectory instead of your home, root, or system folder".into(),
                ));
            }
            let base_id = sanitize_slug(&trimmed_name);
            let id = if state.harnesses.iter().any(|h| h.id == base_id) {
                format!("{}-{}", base_id, &Uuid::new_v4().simple().to_string()[..6])
            } else {
                base_id
            };
            let skills_dir_str = expanded.to_string_lossy().to_string();
            let harness = Harness {
                id,
                name: trimmed_name,
                skills_dir: skills_dir_str.clone(),
                detect_dir: skills_dir_str,
                installed: expanded.exists(),
                enabled: true,
                custom: true,
            };
            state.harnesses.push(harness.clone());
            let report = sync_and_save(state, paths)?;
            Ok((harness, report))
        })
    }

    pub fn remove_custom_harness(&mut self, harness_id: &str) -> CoreResult<SyncReport> {
        self.with_locked_state(|state, paths| {
            let is_custom = state
                .harnesses
                .iter()
                .find(|h| h.id == harness_id)
                .map(|h| h.custom)
                .ok_or_else(|| {
                    CoreError::NotFound(format!("Harness '{}' not found", harness_id))
                })?;
            if !is_custom {
                return Err(CoreError::InvalidInput(
                    "Built-in harnesses cannot be deleted (disable them instead)".into(),
                ));
            }
            if let Some(h) = state.harnesses.iter_mut().find(|h| h.id == harness_id) {
                h.enabled = false;
            }
            let report = sync::sync_all(state, paths)?;
            state.harnesses.retain(|h| h.id != harness_id);
            state.harness_profile_overrides.remove(harness_id);
            save_state(paths, state)?;
            Ok(report)
        })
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
        self.with_locked_state(|state, paths| {
            ensure_profile_exists(state, &profile_id)?;
            let source_path = PathBuf::from(&path);

            // Verify source_path is a direct child of a configured harness skills_dir before importing/replacing
            let canon_parent = source_path
                .parent()
                .map(canonicalize_best_effort);
            let is_direct_harness_child = canon_parent.as_ref().map_or(false, |cp| {
                state.harnesses.iter().any(|h| {
                    let hdir = canonicalize_best_effort(&expand_tilde(&h.skills_dir, &paths.home_dir));
                    cp == &hdir
                })
            });
            if replace_original && !is_direct_harness_child {
                return Err(CoreError::InvalidInput(
                    "Can only replace discovered skills inside a configured harness directory".into(),
                ));
            }

            let mut skill = installer::import_existing_skill(
                &source_path,
                &slug,
                profile_id.clone(),
                scope,
                paths,
            )?;
            skill.slug = state.unique_slug_for_profile(&profile_id, &skill.slug, None);
            let _ = history::ensure_initialized(paths, &skill.id);
            state.skills.push(skill.clone());
            save_state(paths, state)?;

            // Remove original ONLY after state is safely persisted, then sync symlinks
            if replace_original {
                let _ = installer::remove_path_entry(&source_path);
            }
            let report = sync_and_save(state, paths)?;
            Ok((skill, report))
        })
    }
}
