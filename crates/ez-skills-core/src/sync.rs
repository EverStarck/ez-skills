use crate::harnesses::expand_tilde;
use crate::models::{AppState, CoreResult, DiscoveredSkill, Skill, SyncReport};
use crate::skill_parser::parse_skill_metadata;
use crate::store::{is_path_inside, StoragePaths};
use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};
use std::time::Instant;
use uuid::Uuid;

/// Synchronize all enabled harnesses' skills directories with the active profile(s).
/// Uses atomic symlink swaps so running AI harnesses immediately see the switched skills.
pub fn sync_all(state: &mut AppState, paths: &StoragePaths) -> CoreResult<SyncReport> {
    let start = Instant::now();
    let vault_dir = paths.vault_dir();
    let mut harnesses_synced = 0usize;
    let mut active_skills_count = 0usize;
    let mut links_added = 0usize;
    let mut links_updated = 0usize;
    let mut links_removed = 0usize;
    let mut warnings = Vec::new();

    // First clean up managed links for disabled harnesses so disabling a harness removes its managed links
    for harness in &state.harnesses {
        let skills_dir = expand_tilde(&harness.skills_dir, &paths.home_dir);
        if !harness.enabled {
            if let Some(prev_slugs) = state.managed_links.get(&harness.id).cloned() {
                for slug in prev_slugs {
                    let link_path = skills_dir.join(&slug);
                    if remove_if_managed_symlink(&link_path, &vault_dir) {
                        links_removed += 1;
                    }
                }
                state.managed_links.remove(&harness.id);
            }
            continue;
        }

        let effective_profile_id = state
            .harness_profile_overrides
            .get(&harness.id)
            .cloned()
            .unwrap_or_else(|| state.active_global_profile_id.clone());

        // Collect desired skills for this harness.
        // If both a global skill and a harness-specific skill share a slug, harness-specific wins.
        let mut desired: HashMap<String, &Skill> = HashMap::new();
        for skill in &state.skills {
            if !skill.enabled || skill.profile_id != effective_profile_id {
                continue;
            }
            if !skill.scope.matches_harness(&harness.id) {
                continue;
            }
            if skill.scope.is_global() {
                desired.entry(skill.slug.clone()).or_insert(skill);
            } else {
                desired.insert(skill.slug.clone(), skill);
            }
        }

        if !desired.is_empty() && !skills_dir.exists() {
            if let Err(e) = fs::create_dir_all(&skills_dir) {
                warnings.push(format!(
                    "Could not create skills dir for {} ({}): {}",
                    harness.name,
                    skills_dir.display(),
                    e
                ));
                continue;
            }
        }

        let prev_managed = state
            .managed_links
            .get(&harness.id)
            .cloned()
            .unwrap_or_default();

        // Remove previously managed links that are no longer desired
        for old_slug in &prev_managed {
            if !desired.contains_key(old_slug) {
                let link_path = skills_dir.join(old_slug);
                if remove_if_managed_symlink(&link_path, &vault_dir) {
                    links_removed += 1;
                }
            }
        }

        // Create or atomically update desired symlinks
        let mut new_managed: HashSet<String> = HashSet::new();
        for (slug, skill) in &desired {
            let target_vault = paths.skill_vault_dir(&skill.id);
            if !target_vault.exists() {
                warnings.push(format!(
                    "Vault folder missing for skill '{}' ({})",
                    skill.name, skill.id
                ));
                continue;
            }
            let link_path = skills_dir.join(slug);

            match fs::symlink_metadata(&link_path) {
                Ok(meta) => {
                    if meta.file_type().is_symlink() {
                        if let Ok(current_target) = fs::read_link(&link_path) {
                            if current_target == target_vault {
                                // Already pointing to the exact right skill
                                new_managed.insert(slug.clone());
                                continue;
                            }
                            if is_managed_target(&current_target, &vault_dir)
                                || prev_managed.contains(slug)
                            {
                                if let Err(e) = atomic_replace_symlink(&target_vault, &link_path) {
                                    warnings.push(format!(
                                        "Failed to update link {} in {}: {}",
                                        slug, harness.name, e
                                    ));
                                } else {
                                    links_updated += 1;
                                    new_managed.insert(slug.clone());
                                }
                                continue;
                            }
                        }
                        warnings.push(format!(
                            "Skipped '{}' in {}: unmanaged symlink already exists",
                            slug, harness.name
                        ));
                    } else {
                        warnings.push(format!(
                            "Skipped '{}' in {}: unmanaged folder already exists (import it first)",
                            slug, harness.name
                        ));
                    }
                }
                Err(_) => {
                    if let Err(e) = create_symlink(&target_vault, &link_path) {
                        warnings.push(format!(
                            "Failed to link '{}' in {}: {}",
                            slug, harness.name, e
                        ));
                    } else {
                        links_added += 1;
                        new_managed.insert(slug.clone());
                    }
                }
            }
        }

        active_skills_count += new_managed.len();
        state.managed_links.insert(harness.id.clone(), new_managed);
        harnesses_synced += 1;
    }

    Ok(SyncReport {
        duration_ms: start.elapsed().as_millis() as u64,
        harnesses_synced,
        active_skills_count,
        links_added,
        links_updated,
        links_removed,
        warnings,
    })
}

/// Discover unmanaged skills already present in detected harness directories.
pub fn discover_unmanaged_skills(state: &AppState, paths: &StoragePaths) -> Vec<DiscoveredSkill> {
    let vault_dir = paths.vault_dir();
    let mut found = Vec::new();

    for harness in &state.harnesses {
        let skills_dir = expand_tilde(&harness.skills_dir, &paths.home_dir);
        if !skills_dir.is_dir() {
            continue;
        }
        let Ok(entries) = fs::read_dir(&skills_dir) else {
            continue;
        };
        for entry in entries.flatten() {
            let path = entry.path();
            let file_name = entry.file_name().to_string_lossy().to_string();
            if file_name.starts_with('.') {
                continue;
            }
            let Ok(meta) = fs::symlink_metadata(&path) else {
                continue;
            };
            let is_symlink = meta.file_type().is_symlink();
            if is_symlink {
                if let Ok(target) = fs::read_link(&path) {
                    if is_managed_target(&target, &vault_dir) {
                        continue;
                    }
                }
            }
            // Check if it resolves to a directory containing a skill
            if !path.is_dir() {
                continue;
            }
            let parsed = parse_skill_metadata(&path, &file_name);
            found.push(DiscoveredSkill {
                harness_id: harness.id.clone(),
                harness_name: harness.name.clone(),
                slug: file_name,
                name: parsed.name,
                description: parsed.description,
                path: path.to_string_lossy().to_string(),
                is_symlink,
            });
        }
    }

    found.sort_by(|a, b| {
        a.harness_name
            .cmp(&b.harness_name)
            .then_with(|| a.name.cmp(&b.name))
    });
    found
}

fn is_managed_target(target: &Path, vault_dir: &Path) -> bool {
    target.starts_with(vault_dir) || is_path_inside(target, vault_dir)
}

fn remove_if_managed_symlink(link_path: &Path, vault_dir: &Path) -> bool {
    let Ok(meta) = fs::symlink_metadata(link_path) else {
        return false;
    };
    if !meta.file_type().is_symlink() {
        return false;
    }
    if let Ok(target) = fs::read_link(link_path) {
        if is_managed_target(&target, vault_dir) {
            return fs::remove_file(link_path).is_ok();
        }
    }
    false
}

#[cfg(unix)]
fn create_symlink(target: &Path, link_path: &Path) -> std::io::Result<()> {
    std::os::unix::fs::symlink(target, link_path)
}

#[cfg(not(unix))]
fn create_symlink(target: &Path, link_path: &Path) -> std::io::Result<()> {
    std::os::windows::fs::symlink_dir(target, link_path)
}

fn atomic_replace_symlink(target: &Path, link_path: &Path) -> std::io::Result<()> {
    let parent = link_path.parent().unwrap_or_else(|| Path::new("."));
    let tmp_name = format!(".ez-skills-tmp-{}", Uuid::new_v4().simple());
    let tmp_path: PathBuf = parent.join(tmp_name);
    create_symlink(target, &tmp_path)?;
    match fs::rename(&tmp_path, link_path) {
        Ok(()) => Ok(()),
        Err(e) => {
            let _ = fs::remove_file(&tmp_path);
            Err(e)
        }
    }
}
