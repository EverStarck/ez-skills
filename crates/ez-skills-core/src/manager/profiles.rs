use crate::manager::{ensure_harness_exists, ensure_profile_exists, sync_and_save, SkillManager};
use crate::models::{CoreError, CoreResult, Profile, SyncReport};
use crate::skill_parser::sanitize_slug;
use crate::store::save_state;
use chrono::Utc;
use std::fs;
use uuid::Uuid;

impl SkillManager {
    pub fn create_profile(
        &mut self,
        name: String,
        description: String,
        color: String,
    ) -> CoreResult<Profile> {
        let trimmed = name.trim().to_string();
        if trimmed.is_empty() {
            return Err(CoreError::InvalidInput("Profile name cannot be empty".into()));
        }
        self.with_locked_state(|state, paths| {
            let base_id = sanitize_slug(&trimmed);
            let id = if state.profiles.iter().any(|p| p.id == base_id) {
                format!("{}-{}", base_id, &Uuid::new_v4().simple().to_string()[..6])
            } else {
                base_id
            };
            let now = Utc::now();
            let profile = Profile {
                id,
                name: trimmed,
                description: description.trim().to_string(),
                color: if color.trim().is_empty() {
                    "blue".to_string()
                } else {
                    color.trim().to_string()
                },
                created_at: now,
                updated_at: now,
            };
            state.profiles.push(profile.clone());
            save_state(paths, state)?;
            Ok(profile)
        })
    }

    pub fn update_profile(
        &mut self,
        profile_id: &str,
        name: String,
        description: String,
        color: String,
    ) -> CoreResult<Profile> {
        let trimmed = name.trim().to_string();
        if trimmed.is_empty() {
            return Err(CoreError::InvalidInput("Profile name cannot be empty".into()));
        }
        self.with_locked_state(|state, paths| {
            let profile = state
                .profiles
                .iter_mut()
                .find(|p| p.id == profile_id)
                .ok_or_else(|| CoreError::NotFound(format!("Profile '{}' not found", profile_id)))?;
            profile.name = trimmed;
            profile.description = description.trim().to_string();
            if !color.trim().is_empty() {
                profile.color = color.trim().to_string();
            }
            profile.updated_at = Utc::now();
            let updated = profile.clone();
            save_state(paths, state)?;
            Ok(updated)
        })
    }

    pub fn delete_profile(&mut self, profile_id: &str) -> CoreResult<SyncReport> {
        self.with_locked_state(|state, paths| {
            if state.profiles.len() <= 1 {
                return Err(CoreError::InvalidInput(
                    "Cannot delete the last remaining profile".into(),
                ));
            }
            ensure_profile_exists(state, profile_id)?;

            let removed_ids: Vec<String> = state
                .skills
                .iter()
                .filter(|s| s.profile_id == profile_id)
                .map(|s| s.id.clone())
                .collect();

            state.skills.retain(|s| s.profile_id != profile_id);
            state.profiles.retain(|p| p.id != profile_id);
            state
                .harness_profile_overrides
                .retain(|_, pid| pid != profile_id);

            if state.active_global_profile_id == profile_id {
                state.active_global_profile_id = state.profiles[0].id.clone();
            }

            // Unlink symlinks and persist state BEFORE deleting vault directories
            let report = sync_and_save(state, paths)?;

            for sid in removed_ids {
                let _ = fs::remove_dir_all(paths.skill_vault_dir(&sid));
                let _ = fs::remove_dir_all(paths.skill_baseline_dir(&sid));
                let _ = fs::remove_dir_all(paths.skill_history_dir(&sid));
            }
            Ok(report)
        })
    }

    pub fn switch_global_profile(&mut self, profile_id: &str) -> CoreResult<SyncReport> {
        self.with_locked_state(|state, paths| {
            ensure_profile_exists(state, profile_id)?;
            state.active_global_profile_id = profile_id.to_string();
            sync_and_save(state, paths)
        })
    }

    pub fn switch_harness_profile(
        &mut self,
        harness_id: &str,
        profile_id: Option<String>,
    ) -> CoreResult<SyncReport> {
        self.with_locked_state(|state, paths| {
            ensure_harness_exists(state, harness_id)?;
            match profile_id {
                Some(pid) => {
                    ensure_profile_exists(state, &pid)?;
                    state
                        .harness_profile_overrides
                        .insert(harness_id.to_string(), pid);
                }
                None => {
                    state.harness_profile_overrides.remove(harness_id);
                }
            }
            sync_and_save(state, paths)
        })
    }
}
