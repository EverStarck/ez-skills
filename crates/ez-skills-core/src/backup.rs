use crate::harnesses::expand_tilde;
use crate::models::{
    AppState, CoreError, CoreResult, InitialBackupInfo, SetupSnapshotInfo, SyncReport,
};
use crate::skill_parser::sanitize_slug;
use crate::store::{is_path_inside, save_state, StoragePaths};
use crate::sync;
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use uuid::Uuid;
use walkdir::WalkDir;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct BackedUpUnmanagedEntry {
    harness_id: String,
    harness_name: String,
    slug: String,
    original_path: String,
    was_symlink: bool,
    symlink_target: Option<String>,
    backup_rel_path: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct InitialBackupManifest {
    #[serde(default)]
    id: String,
    #[serde(default)]
    name: String,
    created_at: DateTime<Utc>,
    profiles_count: usize,
    managed_skills_count: usize,
    discovered_skills_count: usize,
    unmanaged_entries: Vec<BackedUpUnmanagedEntry>,
}

fn initial_backup_dir(paths: &StoragePaths) -> PathBuf {
    paths.root_dir.join("backups").join("initial")
}

fn snapshots_root_dir(paths: &StoragePaths) -> PathBuf {
    paths.root_dir.join("backups").join("snapshots")
}

fn named_snapshot_dir(paths: &StoragePaths, snapshot_id: &str) -> PathBuf {
    snapshots_root_dir(paths).join(snapshot_id)
}

fn manifest_path(paths: &StoragePaths) -> PathBuf {
    initial_backup_dir(paths).join("manifest.json")
}

pub fn get_initial_backup_info(paths: &StoragePaths) -> Option<InitialBackupInfo> {
    let mp = manifest_path(paths);
    if !mp.is_file() {
        return None;
    }
    let raw = fs::read_to_string(&mp).ok()?;
    let manifest: InitialBackupManifest = serde_json::from_str(&raw).ok()?;
    Some(InitialBackupInfo {
        created_at: manifest.created_at,
        profiles_count: manifest.profiles_count,
        managed_skills_count: manifest.managed_skills_count,
        discovered_skills_count: manifest.discovered_skills_count,
        backup_dir: initial_backup_dir(paths).to_string_lossy().to_string(),
    })
}

/// Save the initial state (if not already saved) and reset to 0 skills (including discovered skills).
pub fn start_from_scratch(
    state: &mut AppState,
    paths: &StoragePaths,
) -> CoreResult<(InitialBackupInfo, SyncReport)> {
    let backup_dir = initial_backup_dir(paths);
    let mp = manifest_path(paths);
    let vault_dir = paths.vault_dir();

    // Collect all currently unmanaged/discovered entries across harnesses
    let unmanaged_found = collect_unmanaged_entries(state, paths, &vault_dir);

    // Only create the initial backup snapshot if one doesn't already exist so we never lose the true initial state
    let info = if !mp.is_file() {
        if backup_dir.exists() {
            fs::remove_dir_all(&backup_dir)?;
        }
        fs::create_dir_all(&backup_dir)?;

        // 1. Save state.json, vault/, and baselines/
        let state_json = serde_json::to_string_pretty(state)?;
        fs::write(backup_dir.join("state.json"), state_json)?;

        if paths.vault_dir().exists() {
            copy_dir_exact(&paths.vault_dir(), &backup_dir.join("vault"))?;
        }
        if paths.baselines_dir().exists() {
            copy_dir_exact(&paths.baselines_dir(), &backup_dir.join("baselines"))?;
        }
        if paths.history_dir().exists() {
            copy_dir_exact(&paths.history_dir(), &backup_dir.join("history"))?;
        }

        // 2. Back up all unmanaged/discovered skills
        let mut backed_up = Vec::with_capacity(unmanaged_found.len());
        let unmanaged_backup_root = backup_dir.join("unmanaged");
        for item in &unmanaged_found {
            let orig = PathBuf::from(&item.original_path);
            let backup_rel = if item.was_symlink {
                None
            } else {
                let rel = format!("{}/{}", item.harness_id, item.slug);
                let dst = unmanaged_backup_root.join(&rel);
                copy_dir_exact(&orig, &dst)?;
                Some(rel)
            };
            backed_up.push(BackedUpUnmanagedEntry {
                harness_id: item.harness_id.clone(),
                harness_name: item.harness_name.clone(),
                slug: item.slug.clone(),
                original_path: item.original_path.clone(),
                was_symlink: item.was_symlink,
                symlink_target: item.symlink_target.clone(),
                backup_rel_path: backup_rel,
            });
        }

        let manifest = InitialBackupManifest {
            id: "initial".to_string(),
            name: "Initial State".to_string(),
            created_at: Utc::now(),
            profiles_count: state.profiles.len(),
            managed_skills_count: state.skills.len(),
            discovered_skills_count: backed_up.len(),
            unmanaged_entries: backed_up,
        };
        let manifest_json = serde_json::to_string_pretty(&manifest)?;
        fs::write(&mp, manifest_json)?;

        InitialBackupInfo {
            created_at: manifest.created_at,
            profiles_count: manifest.profiles_count,
            managed_skills_count: manifest.managed_skills_count,
            discovered_skills_count: manifest.discovered_skills_count,
            backup_dir: backup_dir.to_string_lossy().to_string(),
        }
    } else {
        get_initial_backup_info(paths)
            .ok_or_else(|| CoreError::NotFound("Initial backup manifest unreadable".into()))?
    };

    // Now clear all managed skills first and sync to cleanly unlink all managed symlinks
    let now = Utc::now();
    state.skills.clear();
    state.harness_profile_overrides.clear();
    state.profiles = vec![crate::models::Profile {
        id: "default".to_string(),
        name: "Default".to_string(),
        description: "Clean slate profile".to_string(),
        color: "blue".to_string(),
        created_at: now,
        updated_at: now,
    }];
    state.active_global_profile_id = "default".to_string();

    let report = sync::sync_all(state, paths)?;

    // Clear vault and baselines
    if paths.vault_dir().exists() {
        fs::remove_dir_all(paths.vault_dir())?;
    }
    if paths.baselines_dir().exists() {
        fs::remove_dir_all(paths.baselines_dir())?;
    }
    if paths.history_dir().exists() {
        fs::remove_dir_all(paths.history_dir())?;
    }
    paths.ensure_dirs()?;

    // Remove unmanaged/discovered entries from harness directories (already safely backed up)
    for item in &unmanaged_found {
        let orig = PathBuf::from(&item.original_path);
        if let Ok(meta) = fs::symlink_metadata(&orig) {
            if meta.file_type().is_symlink() || meta.is_file() {
                let _ = fs::remove_file(&orig);
            } else if meta.is_dir() {
                let _ = fs::remove_dir_all(&orig);
            }
        }
    }

    state.managed_links = HashMap::new();
    save_state(paths, state)?;

    Ok((info, report))
}

/// Restore the saved initial state (profiles, managed skills, vault, baselines, and all discovered/unmanaged skills).
pub fn restore_initial_state(
    state: &mut AppState,
    paths: &StoragePaths,
) -> CoreResult<SyncReport> {
    let backup_dir = initial_backup_dir(paths);
    let mp = manifest_path(paths);
    if !mp.is_file() {
        return Err(CoreError::NotFound(
            "No initial state backup found to restore".into(),
        ));
    }

    let manifest: InitialBackupManifest = serde_json::from_str(&fs::read_to_string(&mp)?)?;
    let saved_state: AppState =
        serde_json::from_str(&fs::read_to_string(backup_dir.join("state.json"))?)?;

    // 1. Unlink any currently active managed symlinks from the scratch session
    state.skills.clear();
    let _ = sync::sync_all(state, paths)?;

    // 2. Restore vault/ and baselines/
    if paths.vault_dir().exists() {
        fs::remove_dir_all(paths.vault_dir())?;
    }
    if paths.baselines_dir().exists() {
        fs::remove_dir_all(paths.baselines_dir())?;
    }
    if paths.history_dir().exists() {
        fs::remove_dir_all(paths.history_dir())?;
    }
    paths.ensure_dirs()?;

    let backup_vault = backup_dir.join("vault");
    if backup_vault.exists() {
        copy_dir_exact(&backup_vault, &paths.vault_dir())?;
    }
    let backup_baselines = backup_dir.join("baselines");
    if backup_baselines.exists() {
        copy_dir_exact(&backup_baselines, &paths.baselines_dir())?;
    }
    let backup_history = backup_dir.join("history");
    if backup_history.exists() {
        copy_dir_exact(&backup_history, &paths.history_dir())?;
    }

    // 3. Restore all unmanaged/discovered skills to their exact original paths
    let unmanaged_backup_root = backup_dir.join("unmanaged");
    for entry in &manifest.unmanaged_entries {
        let orig = PathBuf::from(&entry.original_path);
        if let Some(parent) = orig.parent() {
            fs::create_dir_all(parent)?;
        }
        // Remove anything currently at orig if present so restore succeeds cleanly
        if let Ok(meta) = fs::symlink_metadata(&orig) {
            if meta.file_type().is_symlink() || meta.is_file() {
                let _ = fs::remove_file(&orig);
            } else if meta.is_dir() {
                let _ = fs::remove_dir_all(&orig);
            }
        }

        if entry.was_symlink {
            if let Some(ref target) = entry.symlink_target {
                #[cfg(unix)]
                let _ = std::os::unix::fs::symlink(target, &orig);
                #[cfg(not(unix))]
                let _ = std::os::windows::fs::symlink_dir(target, &orig);
            }
        } else if let Some(ref rel) = entry.backup_rel_path {
            let src = unmanaged_backup_root.join(rel);
            if src.exists() {
                copy_dir_exact(&src, &orig)?;
            }
        }
    }

    // 4. Restore state and re-sync all managed symlinks
    *state = saved_state;
    let report = sync::sync_all(state, paths)?;
    save_state(paths, state)?;

    Ok(report)
}

// ─── Named Setup Snapshots ───────────────────────────────────────────────────

pub fn list_setup_snapshots(paths: &StoragePaths) -> Vec<SetupSnapshotInfo> {
    let root = snapshots_root_dir(paths);
    let Ok(entries) = fs::read_dir(&root) else {
        return Vec::new();
    };
    let mut list = Vec::new();
    for entry in entries.flatten() {
        let dir = entry.path();
        if !dir.is_dir() {
            continue;
        }
        let mp = dir.join("manifest.json");
        let Ok(raw) = fs::read_to_string(&mp) else {
            continue;
        };
        let Ok(m) = serde_json::from_str::<InitialBackupManifest>(&raw) else {
            continue;
        };
        let id = if m.id.is_empty() {
            entry.file_name().to_string_lossy().to_string()
        } else {
            m.id
        };
        let name = if m.name.is_empty() {
            id.clone()
        } else {
            m.name
        };
        list.push(SetupSnapshotInfo {
            id,
            name,
            created_at: m.created_at,
            profiles_count: m.profiles_count,
            managed_skills_count: m.managed_skills_count,
            discovered_skills_count: m.discovered_skills_count,
        });
    }
    list.sort_by(|a, b| b.created_at.cmp(&a.created_at));
    list
}

pub fn save_setup_snapshot(
    state: &AppState,
    paths: &StoragePaths,
    name: String,
) -> CoreResult<SetupSnapshotInfo> {
    let trimmed = name.trim();
    if trimmed.is_empty() {
        return Err(CoreError::InvalidInput(
            "Snapshot name cannot be empty".into(),
        ));
    }
    let id = format!(
        "{}-{}",
        sanitize_slug(trimmed),
        &Uuid::new_v4().simple().to_string()[..6]
    );
    let dir = named_snapshot_dir(paths, &id);
    fs::create_dir_all(&dir)?;

    let vault_dir = paths.vault_dir();
    let unmanaged_found = collect_unmanaged_entries(state, paths, &vault_dir);

    let state_json = serde_json::to_string_pretty(state)?;
    fs::write(dir.join("state.json"), state_json)?;

    if paths.vault_dir().exists() {
        copy_dir_exact(&paths.vault_dir(), &dir.join("vault"))?;
    }
    if paths.baselines_dir().exists() {
        copy_dir_exact(&paths.baselines_dir(), &dir.join("baselines"))?;
    }
    if paths.history_dir().exists() {
        copy_dir_exact(&paths.history_dir(), &dir.join("history"))?;
    }

    let mut backed_up = Vec::with_capacity(unmanaged_found.len());
    let unmanaged_backup_root = dir.join("unmanaged");
    for item in &unmanaged_found {
        let orig = PathBuf::from(&item.original_path);
        let backup_rel = if item.was_symlink {
            None
        } else {
            let rel = format!("{}/{}", item.harness_id, item.slug);
            let dst = unmanaged_backup_root.join(&rel);
            copy_dir_exact(&orig, &dst)?;
            Some(rel)
        };
        backed_up.push(BackedUpUnmanagedEntry {
            harness_id: item.harness_id.clone(),
            harness_name: item.harness_name.clone(),
            slug: item.slug.clone(),
            original_path: item.original_path.clone(),
            was_symlink: item.was_symlink,
            symlink_target: item.symlink_target.clone(),
            backup_rel_path: backup_rel,
        });
    }

    let now = Utc::now();
    let manifest = InitialBackupManifest {
        id: id.clone(),
        name: trimmed.to_string(),
        created_at: now,
        profiles_count: state.profiles.len(),
        managed_skills_count: state.skills.len(),
        discovered_skills_count: backed_up.len(),
        unmanaged_entries: backed_up,
    };
    fs::write(dir.join("manifest.json"), serde_json::to_string_pretty(&manifest)?)?;

    Ok(SetupSnapshotInfo {
        id,
        name: trimmed.to_string(),
        created_at: now,
        profiles_count: manifest.profiles_count,
        managed_skills_count: manifest.managed_skills_count,
        discovered_skills_count: manifest.discovered_skills_count,
    })
}

pub fn restore_setup_snapshot(
    state: &mut AppState,
    paths: &StoragePaths,
    snapshot_id: &str,
) -> CoreResult<SyncReport> {
    let dir = named_snapshot_dir(paths, snapshot_id);
    let mp = dir.join("manifest.json");
    if !mp.is_file() {
        return Err(CoreError::NotFound(format!(
            "Saved setup '{}' not found",
            snapshot_id
        )));
    }

    let manifest: InitialBackupManifest = serde_json::from_str(&fs::read_to_string(&mp)?)?;
    let saved_state: AppState =
        serde_json::from_str(&fs::read_to_string(dir.join("state.json"))?)?;

    // Unlink current managed symlinks
    state.skills.clear();
    let _ = sync::sync_all(state, paths)?;

    // Restore vault, baselines, history
    if paths.vault_dir().exists() {
        fs::remove_dir_all(paths.vault_dir())?;
    }
    if paths.baselines_dir().exists() {
        fs::remove_dir_all(paths.baselines_dir())?;
    }
    if paths.history_dir().exists() {
        fs::remove_dir_all(paths.history_dir())?;
    }
    paths.ensure_dirs()?;

    if dir.join("vault").exists() {
        copy_dir_exact(&dir.join("vault"), &paths.vault_dir())?;
    }
    if dir.join("baselines").exists() {
        copy_dir_exact(&dir.join("baselines"), &paths.baselines_dir())?;
    }
    if dir.join("history").exists() {
        copy_dir_exact(&dir.join("history"), &paths.history_dir())?;
    }

    // Restore unmanaged entries captured in the snapshot
    let unmanaged_backup_root = dir.join("unmanaged");
    for entry in &manifest.unmanaged_entries {
        let orig = PathBuf::from(&entry.original_path);
        if let Some(parent) = orig.parent() {
            fs::create_dir_all(parent)?;
        }
        if let Ok(meta) = fs::symlink_metadata(&orig) {
            if meta.file_type().is_symlink() || meta.is_file() {
                let _ = fs::remove_file(&orig);
            } else if meta.is_dir() {
                let _ = fs::remove_dir_all(&orig);
            }
        }
        if entry.was_symlink {
            if let Some(ref target) = entry.symlink_target {
                #[cfg(unix)]
                let _ = std::os::unix::fs::symlink(target, &orig);
                #[cfg(not(unix))]
                let _ = std::os::windows::fs::symlink_dir(target, &orig);
            }
        } else if let Some(ref rel) = entry.backup_rel_path {
            let src = unmanaged_backup_root.join(rel);
            if src.exists() {
                copy_dir_exact(&src, &orig)?;
            }
        }
    }

    *state = saved_state;
    let report = sync::sync_all(state, paths)?;
    save_state(paths, state)?;
    Ok(report)
}

pub fn delete_setup_snapshot(paths: &StoragePaths, snapshot_id: &str) -> CoreResult<()> {
    let dir = named_snapshot_dir(paths, snapshot_id);
    if !dir.exists() {
        return Err(CoreError::NotFound(format!(
            "Saved setup '{}' not found",
            snapshot_id
        )));
    }
    fs::remove_dir_all(&dir)?;
    Ok(())
}

struct FoundUnmanaged {
    harness_id: String,
    harness_name: String,
    slug: String,
    original_path: String,
    was_symlink: bool,
    symlink_target: Option<String>,
}

fn collect_unmanaged_entries(
    state: &AppState,
    paths: &StoragePaths,
    vault_dir: &Path,
) -> Vec<FoundUnmanaged> {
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
            let slug = entry.file_name().to_string_lossy().to_string();
            if slug.starts_with('.') {
                continue;
            }
            let Ok(meta) = fs::symlink_metadata(&path) else {
                continue;
            };
            let is_symlink = meta.file_type().is_symlink();
            let mut symlink_target = None;
            if is_symlink {
                if let Ok(target) = fs::read_link(&path) {
                    if target.starts_with(vault_dir) || is_path_inside(&target, vault_dir) {
                        continue; // managed by ez-skills
                    }
                    symlink_target = Some(target.to_string_lossy().to_string());
                }
            } else if !path.is_dir() {
                continue;
            }

            found.push(FoundUnmanaged {
                harness_id: harness.id.clone(),
                harness_name: harness.name.clone(),
                slug,
                original_path: path.to_string_lossy().to_string(),
                was_symlink: is_symlink,
                symlink_target,
            });
        }
    }
    found
}

/// Faithful recursive directory copy preserving all files (including dotfiles).
fn copy_dir_exact(src: &Path, dst: &Path) -> CoreResult<()> {
    if dst.exists() {
        fs::remove_dir_all(dst)?;
    }
    fs::create_dir_all(dst)?;
    for entry in WalkDir::new(src).follow_links(false).into_iter().flatten() {
        let path = entry.path();
        let rel = match path.strip_prefix(src) {
            Ok(r) => r,
            Err(_) => continue,
        };
        if rel.as_os_str().is_empty() {
            continue;
        }
        let target = dst.join(rel);
        let ft = entry.file_type();
        if ft.is_symlink() {
            if let Ok(link_target) = fs::read_link(path) {
                if let Some(parent) = target.parent() {
                    fs::create_dir_all(parent)?;
                }
                #[cfg(unix)]
                let _ = std::os::unix::fs::symlink(link_target, &target);
            }
        } else if ft.is_dir() {
            fs::create_dir_all(&target)?;
        } else if ft.is_file() {
            if let Some(parent) = target.parent() {
                fs::create_dir_all(parent)?;
            }
            fs::copy(path, &target)?;
        }
    }
    Ok(())
}
