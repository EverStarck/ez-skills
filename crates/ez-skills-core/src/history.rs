use crate::models::{CoreError, CoreResult, FileDiff, SkillVersion};
use crate::skill_parser::{copy_dir_recursive, sha256_hex, snapshot_dir_files};
use crate::store::StoragePaths;
use crate::updater::compute_directory_diffs;
use chrono::Utc;
use std::collections::BTreeMap;
use std::fs;
use std::path::PathBuf;

fn log_path(paths: &StoragePaths, skill_id: &str) -> PathBuf {
    paths.skill_history_dir(skill_id).join("log.json")
}

fn snapshot_path(paths: &StoragePaths, skill_id: &str, version_id: &str) -> PathBuf {
    paths
        .skill_history_dir(skill_id)
        .join("snapshots")
        .join(version_id)
}

fn load_log(paths: &StoragePaths, skill_id: &str) -> CoreResult<Vec<SkillVersion>> {
    let lp = log_path(paths, skill_id);
    if !lp.is_file() {
        return Ok(Vec::new());
    }
    let raw = fs::read_to_string(&lp)?;
    Ok(serde_json::from_str(&raw)?)
}

fn save_log(paths: &StoragePaths, skill_id: &str, log: &[SkillVersion]) -> CoreResult<()> {
    let dir = paths.skill_history_dir(skill_id);
    fs::create_dir_all(&dir)?;
    let lp = log_path(paths, skill_id);
    let tmp = dir.join("log.json.tmp");
    fs::write(&tmp, serde_json::to_string_pretty(log)?)?;
    fs::rename(&tmp, &lp)?;
    Ok(())
}

/// Ensure a skill has at least an initial version in its history log (bootstrapping from baseline + vault if needed).
pub fn ensure_initialized(paths: &StoragePaths, skill_id: &str) -> CoreResult<Vec<SkillVersion>> {
    let mut log = load_log(paths, skill_id)?;
    if !log.is_empty() {
        return Ok(log);
    }
    let vault_dir = paths.skill_vault_dir(skill_id);
    let baseline_dir = paths.skill_baseline_dir(skill_id);

    if baseline_dir.exists() {
        let base_map = snapshot_dir_files(&baseline_dir)?;
        let vault_map = snapshot_dir_files(&vault_dir)?;
        let v0 = record_dir_snapshot(paths, skill_id, &baseline_dir, "Initial baseline", &mut log)?;
        if base_map != vault_map {
            let _ = record_dir_snapshot(
                paths,
                skill_id,
                &vault_dir,
                "Current local changes",
                &mut log,
            )?;
        } else {
            let _ = v0;
        }
    } else if vault_dir.exists() {
        let _ = record_dir_snapshot(paths, skill_id, &vault_dir, "Initial version", &mut log)?;
    }

    Ok(log)
}

/// Record a new version snapshot of the skill's current vault directory.
pub fn record_vault_version(
    paths: &StoragePaths,
    skill_id: &str,
    message: &str,
) -> CoreResult<SkillVersion> {
    let mut log = ensure_initialized(paths, skill_id)?;
    let vault_dir = paths.skill_vault_dir(skill_id);
    record_dir_snapshot(paths, skill_id, &vault_dir, message, &mut log)
}

fn record_dir_snapshot(
    paths: &StoragePaths,
    skill_id: &str,
    source_dir: &std::path::Path,
    message: &str,
    log: &mut Vec<SkillVersion>,
) -> CoreResult<SkillVersion> {
    let new_map = snapshot_dir_files(source_dir)?;
    let parent_id = log.last().map(|v| v.id.clone());

    let prev_map = if let Some(ref pid) = parent_id {
        let prev_dir = snapshot_path(paths, skill_id, pid);
        if prev_dir.exists() {
            snapshot_dir_files(&prev_dir)?
        } else {
            BTreeMap::new()
        }
    } else {
        BTreeMap::new()
    };

    let diffs = compute_directory_diffs(&prev_map, &new_map);
    let files_changed = diffs.len();
    let additions: usize = diffs.iter().map(|d| d.additions).sum();
    let deletions: usize = diffs.iter().map(|d| d.deletions).sum();

    let now = Utc::now();
    let mut hash_seed = format!("{}:{}:", now.timestamp_nanos_opt().unwrap_or(0), message);
    for (k, v) in &new_map {
        hash_seed.push_str(k);
        hash_seed.push_str(&v.len().to_string());
    }
    let full_hash = sha256_hex(hash_seed.as_bytes());
    let mut version_id: String = full_hash.chars().take(7).collect();
    // Avoid collision
    let mut suffix = 1usize;
    while log.iter().any(|v| v.id == version_id) {
        version_id = format!("{}{}", &full_hash[..6], suffix);
        suffix += 1;
    }

    let snap_dir = snapshot_path(paths, skill_id, &version_id);
    copy_dir_recursive(source_dir, &snap_dir)?;

    let version = SkillVersion {
        id: version_id,
        message: message.to_string(),
        created_at: now,
        parent_id,
        files_changed,
        additions,
        deletions,
    };
    log.push(version.clone());
    save_log(paths, skill_id, log)?;
    Ok(version)
}

/// List all versions for a skill, newest first.
pub fn list_versions(paths: &StoragePaths, skill_id: &str) -> CoreResult<Vec<SkillVersion>> {
    let mut log = ensure_initialized(paths, skill_id)?;
    log.reverse();
    Ok(log)
}

/// Compute unified diffs for a version:
/// - `compare_to_current = false`: parent -> version (what changed in that commit)
/// - `compare_to_current = true`: current vault -> version (what resetting to this version will change)
pub fn version_diff(
    paths: &StoragePaths,
    skill_id: &str,
    version_id: &str,
    compare_to_current: bool,
) -> CoreResult<Vec<FileDiff>> {
    let log = ensure_initialized(paths, skill_id)?;
    let version = log
        .iter()
        .find(|v| v.id == version_id)
        .ok_or_else(|| CoreError::NotFound(format!("Version '{}' not found", version_id)))?;

    let target_dir = snapshot_path(paths, skill_id, &version.id);
    if !target_dir.exists() {
        return Err(CoreError::NotFound(format!(
            "Snapshot for version '{}' is missing",
            version_id
        )));
    }
    let target_map = snapshot_dir_files(&target_dir)?;

    let base_map = if compare_to_current {
        snapshot_dir_files(&paths.skill_vault_dir(skill_id))?
    } else if let Some(ref pid) = version.parent_id {
        let parent_dir = snapshot_path(paths, skill_id, pid);
        if parent_dir.exists() {
            snapshot_dir_files(&parent_dir)?
        } else {
            BTreeMap::new()
        }
    } else {
        BTreeMap::new()
    };

    Ok(compute_directory_diffs(&base_map, &target_map))
}

/// Restore a skill's vault files to a specific historical version and record a new commit entry.
pub fn restore_version(
    paths: &StoragePaths,
    skill_id: &str,
    version_id: &str,
) -> CoreResult<SkillVersion> {
    let log = ensure_initialized(paths, skill_id)?;
    if !log.iter().any(|v| v.id == version_id) {
        return Err(CoreError::NotFound(format!(
            "Version '{}' not found",
            version_id
        )));
    }
    let target_dir = snapshot_path(paths, skill_id, version_id);
    if !target_dir.exists() {
        return Err(CoreError::NotFound(format!(
            "Snapshot for version '{}' is missing",
            version_id
        )));
    }

    let vault_dir = paths.skill_vault_dir(skill_id);
    copy_dir_recursive(&target_dir, &vault_dir)?;

    record_vault_version(paths, skill_id, &format!("Restored version {}", version_id))
}
