use crate::harnesses::expand_tilde;
use crate::models::{
    AppState, CoreError, CoreResult, InitialBackupInfo, Profile, SetupSnapshotInfo, SyncReport,
};
use crate::skill_parser::{copy_dir_exact, resolve_safe_relative, sanitize_slug};
use crate::store::{is_path_inside, save_state, StoragePaths};
use crate::sync;
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use uuid::Uuid;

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
struct SnapshotManifest {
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

fn validate_snapshot_id(snapshot_id: &str) -> CoreResult<()> {
    if snapshot_id.is_empty()
        || snapshot_id.len() > 100
        || !snapshot_id
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
    {
        return Err(CoreError::InvalidInput(format!(
            "Invalid snapshot ID '{}'",
            snapshot_id
        )));
    }
    Ok(())
}

fn named_snapshot_dir(paths: &StoragePaths, snapshot_id: &str) -> CoreResult<PathBuf> {
    validate_snapshot_id(snapshot_id)?;
    let root = snapshots_root_dir(paths);
    let dir = root.join(snapshot_id);
    if root.exists() && dir.exists() {
        let canon_root = fs::canonicalize(&root)?;
        let canon_dir = fs::canonicalize(&dir)?;
        if canon_dir.parent() != Some(canon_root.as_path()) {
            return Err(CoreError::InvalidInput(
                "Snapshot path escapes snapshots directory".into(),
            ));
        }
    }
    Ok(dir)
}

fn manifest_path(dir: &Path) -> PathBuf {
    dir.join("manifest.json")
}

/// Shared primitive: capture full app state, vault/baselines/history, and unmanaged harness skills into `dir`.
fn capture_snapshot_to_dir(
    state: &AppState,
    paths: &StoragePaths,
    dir: &Path,
    id: &str,
    name: &str,
) -> CoreResult<(SnapshotManifest, Vec<sync::UnmanagedEntry>)> {
    if dir.exists() {
        fs::remove_dir_all(dir)?;
    }
    fs::create_dir_all(dir)?;

    let unmanaged_found = sync::scan_unmanaged_entries(state, paths);

    let state_json = serde_json::to_string_pretty(state)?;
    fs::write(dir.join("state.json"), state_json)?;

    for (src, sub) in [
        (paths.vault_dir(), "vault"),
        (paths.baselines_dir(), "baselines"),
        (paths.history_dir(), "history"),
    ] {
        if src.exists() {
            copy_dir_exact(&src, &dir.join(sub))?;
        }
    }

    let mut backed_up = Vec::with_capacity(unmanaged_found.len());
    let unmanaged_backup_root = dir.join("unmanaged");
    for item in &unmanaged_found {
        let backup_rel = if item.is_symlink {
            None
        } else {
            let rel = format!("{}/{}", item.harness_id, item.slug);
            let dst = unmanaged_backup_root.join(&rel);
            copy_dir_exact(&item.original_path, &dst)?;
            Some(rel)
        };
        backed_up.push(BackedUpUnmanagedEntry {
            harness_id: item.harness_id.clone(),
            harness_name: item.harness_name.clone(),
            slug: item.slug.clone(),
            original_path: item.original_path.to_string_lossy().to_string(),
            was_symlink: item.is_symlink,
            symlink_target: item.symlink_target.clone(),
            backup_rel_path: backup_rel,
        });
    }

    let manifest = SnapshotManifest {
        id: id.to_string(),
        name: name.to_string(),
        created_at: Utc::now(),
        profiles_count: state.profiles.len(),
        managed_skills_count: state.skills.len(),
        discovered_skills_count: backed_up.len(),
        unmanaged_entries: backed_up,
    };
    fs::write(manifest_path(dir), serde_json::to_string_pretty(&manifest)?)?;

    Ok((manifest, unmanaged_found))
}

/// Shared primitive: stage vault/baselines/history into sibling temp dirs before swapping,
/// validate unmanaged paths against configured harness dirs, and re-sync symlinks.
fn restore_snapshot_from_dir(
    state: &mut AppState,
    paths: &StoragePaths,
    dir: &Path,
) -> CoreResult<SyncReport> {
    let mp = manifest_path(dir);
    if !mp.is_file() {
        return Err(CoreError::NotFound(
            "Snapshot manifest not found".into(),
        ));
    }

    let manifest: SnapshotManifest = serde_json::from_str(&fs::read_to_string(&mp)?)?;
    let saved_state: AppState =
        serde_json::from_str(&fs::read_to_string(dir.join("state.json"))?)?;

    // Build allowlist of harness skills_dirs from the restored state so manifest cannot write arbitrary paths
    let allowed_harness_dirs: Vec<PathBuf> = saved_state
        .harnesses
        .iter()
        .map(|h| expand_tilde(&h.skills_dir, &paths.home_dir))
        .collect();

    // 1. Stage vault/baselines/history into temporary sibling directories first so a copy error never wipes live data
    let tag = Uuid::new_v4().simple().to_string();
    let staged_vault = paths.root_dir.join(format!(".vault-restore-{}", tag));
    let staged_baselines = paths.root_dir.join(format!(".baselines-restore-{}", tag));
    let staged_history = paths.root_dir.join(format!(".history-restore-{}", tag));

    let stage_res: CoreResult<()> = (|| {
        for (src, dst) in [
            (dir.join("vault"), &staged_vault),
            (dir.join("baselines"), &staged_baselines),
            (dir.join("history"), &staged_history),
        ] {
            if src.exists() {
                copy_dir_exact(&src, dst)?;
            } else {
                fs::create_dir_all(dst)?;
            }
        }
        Ok(())
    })();

    if let Err(e) = stage_res {
        let _ = fs::remove_dir_all(&staged_vault);
        let _ = fs::remove_dir_all(&staged_baselines);
        let _ = fs::remove_dir_all(&staged_history);
        return Err(e);
    }

    // 2. Unlink currently active managed symlinks before swapping vault
    state.skills.clear();
    let _ = sync::sync_all(state, paths)?;

    // 3. Swap staged directories into place
    for (staged, live) in [
        (&staged_vault, paths.vault_dir()),
        (&staged_baselines, paths.baselines_dir()),
        (&staged_history, paths.history_dir()),
    ] {
        if live.exists() {
            fs::remove_dir_all(&live)?;
        }
        fs::rename(staged, &live)?;
    }

    // 4. Restore validated unmanaged entries
    let unmanaged_backup_root = dir.join("unmanaged");
    for entry in &manifest.unmanaged_entries {
        let orig = PathBuf::from(&entry.original_path);
        let allowed = allowed_harness_dirs
            .iter()
            .any(|hdir| is_path_inside(&orig, hdir) && orig != *hdir);
        if !allowed {
            continue;
        }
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
                let _ = sync::create_symlink(Path::new(target), &orig);
            }
        } else if let Some(ref rel) = entry.backup_rel_path {
            if let Ok(src) = resolve_safe_relative(&unmanaged_backup_root, rel) {
                if src.exists() {
                    copy_dir_exact(&src, &orig)?;
                }
            }
        }
    }

    *state = saved_state;
    let report = sync::sync_all(state, paths)?;
    save_state(paths, state)?;
    Ok(report)
}

pub fn get_initial_backup_info(paths: &StoragePaths) -> Option<InitialBackupInfo> {
    let dir = initial_backup_dir(paths);
    let raw = fs::read_to_string(manifest_path(&dir)).ok()?;
    let manifest: SnapshotManifest = serde_json::from_str(&raw).ok()?;
    Some(InitialBackupInfo {
        created_at: manifest.created_at,
        profiles_count: manifest.profiles_count,
        managed_skills_count: manifest.managed_skills_count,
        discovered_skills_count: manifest.discovered_skills_count,
        backup_dir: dir.to_string_lossy().to_string(),
    })
}

/// Save the initial state (if not already saved) and reset to 0 skills (including discovered skills).
/// If an initial backup already exists and the user has new skills/unmanaged entries, archives a
/// timestamped safety snapshot first so nothing is permanently lost.
pub fn start_from_scratch(
    state: &mut AppState,
    paths: &StoragePaths,
) -> CoreResult<(InitialBackupInfo, SyncReport)> {
    let backup_dir = initial_backup_dir(paths);
    let mp = manifest_path(&backup_dir);

    let (info, unmanaged_found) = if !mp.is_file() {
        let (manifest, unmanaged) =
            capture_snapshot_to_dir(state, paths, &backup_dir, "initial", "Initial State")?;
        let info = InitialBackupInfo {
            created_at: manifest.created_at,
            profiles_count: manifest.profiles_count,
            managed_skills_count: manifest.managed_skills_count,
            discovered_skills_count: manifest.discovered_skills_count,
            backup_dir: backup_dir.to_string_lossy().to_string(),
        };
        (info, unmanaged)
    } else {
        let unmanaged = sync::scan_unmanaged_entries(state, paths);
        // Archive current work into a recovery snapshot if anything new exists so 2nd scratch never loses data
        if !state.skills.is_empty() || !unmanaged.is_empty() {
            let label = format!("Before Reset ({})", Utc::now().format("%Y-%m-%d %H:%M"));
            let _ = save_setup_snapshot(state, paths, label);
        }
        let info = get_initial_backup_info(paths)
            .ok_or_else(|| CoreError::NotFound("Initial backup manifest unreadable".into()))?;
        (info, unmanaged)
    };

    // Clear managed skills and sync to cleanly unlink all managed symlinks
    let now = Utc::now();
    state.skills.clear();
    state.harness_profile_overrides.clear();
    state.profiles = vec![Profile {
        id: "default".to_string(),
        name: "Default".to_string(),
        description: "Clean slate profile".to_string(),
        color: "blue".to_string(),
        created_at: now,
        updated_at: now,
    }];
    state.active_global_profile_id = "default".to_string();

    let report = sync::sync_all(state, paths)?;

    for dir in [paths.vault_dir(), paths.baselines_dir(), paths.history_dir()] {
        if dir.exists() {
            fs::remove_dir_all(&dir)?;
        }
    }
    paths.ensure_dirs()?;

    // Remove unmanaged/discovered entries from harness directories (safely backed up above)
    for item in &unmanaged_found {
        if let Ok(meta) = fs::symlink_metadata(&item.original_path) {
            if meta.file_type().is_symlink() || meta.is_file() {
                fs::remove_file(&item.original_path)?;
            } else if meta.is_dir() {
                fs::remove_dir_all(&item.original_path)?;
            }
        }
    }

    state.managed_links = HashMap::new();
    save_state(paths, state)?;

    Ok((info, report))
}

pub fn restore_initial_state(
    state: &mut AppState,
    paths: &StoragePaths,
) -> CoreResult<SyncReport> {
    let dir = initial_backup_dir(paths);
    if !manifest_path(&dir).is_file() {
        return Err(CoreError::NotFound(
            "No initial state backup found to restore".into(),
        ));
    }
    restore_snapshot_from_dir(state, paths, &dir)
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
        let Ok(raw) = fs::read_to_string(manifest_path(&dir)) else {
            continue;
        };
        let Ok(m) = serde_json::from_str::<SnapshotManifest>(&raw) else {
            continue;
        };
        let id = if m.id.is_empty() {
            entry.file_name().to_string_lossy().to_string()
        } else {
            m.id
        };
        let name = if m.name.is_empty() { id.clone() } else { m.name };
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
    let dir = named_snapshot_dir(paths, &id)?;
    let (manifest, _) = capture_snapshot_to_dir(state, paths, &dir, &id, trimmed)?;

    Ok(SetupSnapshotInfo {
        id,
        name: trimmed.to_string(),
        created_at: manifest.created_at,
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
    let dir = named_snapshot_dir(paths, snapshot_id)?;
    if !manifest_path(&dir).is_file() {
        return Err(CoreError::NotFound(format!(
            "Saved setup '{}' not found",
            snapshot_id
        )));
    }
    restore_snapshot_from_dir(state, paths, &dir)
}

pub fn delete_setup_snapshot(paths: &StoragePaths, snapshot_id: &str) -> CoreResult<()> {
    let dir = named_snapshot_dir(paths, snapshot_id)?;
    if !dir.exists() {
        return Err(CoreError::NotFound(format!(
            "Saved setup '{}' not found",
            snapshot_id
        )));
    }
    fs::remove_dir_all(&dir)?;
    Ok(())
}
