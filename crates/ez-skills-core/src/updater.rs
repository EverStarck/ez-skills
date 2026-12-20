use crate::installer::git_shallow_clone;
use crate::models::{
    CoreError, CoreResult, DiffHunk, DiffLine, DiffLineKind, FileDiff, FileDiffStatus, Skill,
    SkillOrigin, UpdateCheckResult,
};
use crate::skill_parser::{
    copy_dir_recursive, is_dir_modified_from_baseline, parse_skill_metadata, sha256_hex,
    snapshot_dir_files,
};
use crate::store::StoragePaths;
use chrono::Utc;
use similar::{ChangeTag, TextDiff};
use std::collections::{BTreeMap, BTreeSet};
use std::fs;
use std::path::{Path, PathBuf};
use tempfile::TempDir;

/// Check a single Git-origin skill against an already-cloned checkout directory (avoids redundant clones).
pub fn check_git_skill_against_checkout(
    skill: &Skill,
    checkout_dir: &Path,
    latest_sha: &str,
    paths: &StoragePaths,
) -> UpdateCheckResult {
    let now = Utc::now();
    let vault_dir = paths.skill_vault_dir(&skill.id);
    let baseline_dir = paths.skill_baseline_dir(&skill.id);
    let locally_modified = is_dir_modified_from_baseline(&vault_dir, &baseline_dir);

    let (subpath, commit_sha) = match &skill.origin {
        SkillOrigin::Git {
            subpath,
            commit_sha,
            ..
        } => (subpath.as_deref(), commit_sha.as_deref()),
        _ => {
            return check_skill_update(skill, paths);
        }
    };

    let upstream_dir = match subpath {
        Some(sub) if !sub.is_empty() => checkout_dir.join(sub),
        _ => checkout_dir.to_path_buf(),
    };
    if !upstream_dir.exists() {
        return UpdateCheckResult {
            skill_id: skill.id.clone(),
            has_update: false,
            current_ref: commit_sha.map(short_sha),
            latest_ref: Some(short_sha(latest_sha)),
            locally_modified,
            files_changed: 0,
            additions: 0,
            deletions: 0,
            diffs: Vec::new(),
            checked_at: now,
            error: Some(format!(
                "Upstream subpath '{}' no longer exists in repository",
                subpath.unwrap_or("")
            )),
        };
    }

    let local_map = match snapshot_dir_files(&vault_dir) {
        Ok(m) => m,
        Err(e) => {
            return UpdateCheckResult {
                skill_id: skill.id.clone(),
                has_update: false,
                current_ref: commit_sha.map(short_sha),
                latest_ref: Some(short_sha(latest_sha)),
                locally_modified,
                files_changed: 0,
                additions: 0,
                deletions: 0,
                diffs: Vec::new(),
                checked_at: now,
                error: Some(e.to_string()),
            };
        }
    };
    let upstream_map = match snapshot_dir_files(&upstream_dir) {
        Ok(m) => m,
        Err(e) => {
            return UpdateCheckResult {
                skill_id: skill.id.clone(),
                has_update: false,
                current_ref: commit_sha.map(short_sha),
                latest_ref: Some(short_sha(latest_sha)),
                locally_modified,
                files_changed: 0,
                additions: 0,
                deletions: 0,
                diffs: Vec::new(),
                checked_at: now,
                error: Some(e.to_string()),
            };
        }
    };

    let diffs = compute_directory_diffs(&local_map, &upstream_map);
    let additions = diffs.iter().map(|d| d.additions).sum();
    let deletions = diffs.iter().map(|d| d.deletions).sum();
    let sha_changed = commit_sha.map(|c| c != latest_sha).unwrap_or(true);
    let has_update = !diffs.is_empty() || sha_changed;

    UpdateCheckResult {
        skill_id: skill.id.clone(),
        has_update,
        current_ref: commit_sha.map(short_sha),
        latest_ref: Some(short_sha(latest_sha)),
        locally_modified,
        files_changed: diffs.len(),
        additions,
        deletions,
        diffs,
        checked_at: now,
        error: None,
    }
}

/// Check whether an installed skill has upstream updates and compute structured unified diffs.
pub fn check_skill_update(skill: &Skill, paths: &StoragePaths) -> UpdateCheckResult {
    let now = Utc::now();
    let vault_dir = paths.skill_vault_dir(&skill.id);
    let baseline_dir = paths.skill_baseline_dir(&skill.id);
    let locally_modified = is_dir_modified_from_baseline(&vault_dir, &baseline_dir);

    match check_skill_update_inner(skill, &vault_dir, locally_modified, now) {
        Ok(res) => res,
        Err(e) => UpdateCheckResult {
            skill_id: skill.id.clone(),
            has_update: false,
            current_ref: current_ref_label(&skill.origin),
            latest_ref: None,
            locally_modified,
            files_changed: 0,
            additions: 0,
            deletions: 0,
            diffs: Vec::new(),
            checked_at: now,
            error: Some(e.to_string()),
        },
    }
}

fn check_skill_update_inner(
    skill: &Skill,
    vault_dir: &Path,
    locally_modified: bool,
    now: chrono::DateTime<Utc>,
) -> CoreResult<UpdateCheckResult> {
    match &skill.origin {
        SkillOrigin::Git {
            repo_url,
            branch,
            subpath,
            commit_sha,
            ..
        } => {
            let tmp = TempDir::new()?;
            let (latest_sha, _) = git_shallow_clone(repo_url, branch.as_deref(), tmp.path())?;
            let upstream_dir = match subpath {
                Some(sub) if !sub.is_empty() => tmp.path().join(sub),
                _ => tmp.path().to_path_buf(),
            };
            if !upstream_dir.exists() {
                return Err(CoreError::NotFound(format!(
                    "Upstream subpath '{}' no longer exists in repository",
                    subpath.as_deref().unwrap_or("")
                )));
            }

            let local_map = snapshot_dir_files(vault_dir)?;
            let upstream_map = snapshot_dir_files(&upstream_dir)?;
            let diffs = compute_directory_diffs(&local_map, &upstream_map);

            let additions = diffs.iter().map(|d| d.additions).sum();
            let deletions = diffs.iter().map(|d| d.deletions).sum();
            let sha_changed = commit_sha
                .as_deref()
                .map(|c| c != latest_sha)
                .unwrap_or(true);
            let has_update = !diffs.is_empty() || sha_changed;

            Ok(UpdateCheckResult {
                skill_id: skill.id.clone(),
                has_update,
                current_ref: commit_sha.as_deref().map(short_sha),
                latest_ref: Some(short_sha(&latest_sha)),
                locally_modified,
                files_changed: diffs.len(),
                additions,
                deletions,
                diffs,
                checked_at: now,
                error: None,
            })
        }

        SkillOrigin::Url { url, content_hash } => {
            let client = reqwest::blocking::Client::builder()
                .user_agent("ez-skills/0.1")
                .build()?;
            let body = client.get(url).send()?.error_for_status()?.text()?;
            let latest_hash = sha256_hex(body.as_bytes());

            let local_map = snapshot_dir_files(vault_dir)?;
            let mut upstream_map = BTreeMap::new();
            upstream_map.insert("SKILL.md".to_string(), body.into_bytes());

            let diffs = compute_directory_diffs(&local_map, &upstream_map);
            let additions = diffs.iter().map(|d| d.additions).sum();
            let deletions = diffs.iter().map(|d| d.deletions).sum();
            let has_update = !diffs.is_empty() || &latest_hash != content_hash;

            Ok(UpdateCheckResult {
                skill_id: skill.id.clone(),
                has_update,
                current_ref: Some(short_sha(content_hash)),
                latest_ref: Some(short_sha(&latest_hash)),
                locally_modified,
                files_changed: diffs.len(),
                additions,
                deletions,
                diffs,
                checked_at: now,
                error: None,
            })
        }

        SkillOrigin::Local { source_path } => {
            let src = PathBuf::from(source_path);
            if !src.exists() {
                return Err(CoreError::NotFound(format!(
                    "Original local path '{}' no longer exists",
                    source_path
                )));
            }
            let local_map = snapshot_dir_files(vault_dir)?;
            let upstream_map = if src.is_file() {
                let mut m = BTreeMap::new();
                m.insert("SKILL.md".to_string(), fs::read(&src)?);
                m
            } else {
                snapshot_dir_files(&src)?
            };

            let diffs = compute_directory_diffs(&local_map, &upstream_map);
            let additions = diffs.iter().map(|d| d.additions).sum();
            let deletions = diffs.iter().map(|d| d.deletions).sum();

            Ok(UpdateCheckResult {
                skill_id: skill.id.clone(),
                has_update: !diffs.is_empty(),
                current_ref: Some("vault".to_string()),
                latest_ref: Some("local source".to_string()),
                locally_modified,
                files_changed: diffs.len(),
                additions,
                deletions,
                diffs,
                checked_at: now,
                error: None,
            })
        }

        SkillOrigin::Custom => Ok(UpdateCheckResult {
            skill_id: skill.id.clone(),
            has_update: false,
            current_ref: None,
            latest_ref: None,
            locally_modified: false,
            files_changed: 0,
            additions: 0,
            deletions: 0,
            diffs: Vec::new(),
            checked_at: now,
            error: None,
        }),
    }
}

/// Apply the latest upstream version to the skill's vault and baseline directories.
pub fn apply_skill_update(skill: &mut Skill, paths: &StoragePaths) -> CoreResult<()> {
    let vault_dir = paths.skill_vault_dir(&skill.id);
    let baseline_dir = paths.skill_baseline_dir(&skill.id);
    let now = Utc::now();

    match &mut skill.origin {
        SkillOrigin::Git {
            repo_url,
            branch,
            subpath,
            commit_sha,
            ..
        } => {
            let tmp = TempDir::new()?;
            let (latest_sha, _) = git_shallow_clone(repo_url, branch.as_deref(), tmp.path())?;
            let upstream_dir = match subpath {
                Some(sub) if !sub.is_empty() => tmp.path().join(sub),
                _ => tmp.path().to_path_buf(),
            };
            if !upstream_dir.exists() {
                return Err(CoreError::NotFound(
                    "Upstream subpath no longer exists in repository".into(),
                ));
            }
            copy_dir_recursive(&upstream_dir, &vault_dir)?;
            copy_dir_recursive(&upstream_dir, &baseline_dir)?;
            *commit_sha = Some(latest_sha);
        }

        SkillOrigin::Url { url, content_hash } => {
            let client = reqwest::blocking::Client::builder()
                .user_agent("ez-skills/0.1")
                .build()?;
            let body = client.get(&*url).send()?.error_for_status()?.text()?;
            let latest_hash = sha256_hex(body.as_bytes());
            fs::create_dir_all(&vault_dir)?;
            fs::create_dir_all(&baseline_dir)?;
            fs::write(vault_dir.join("SKILL.md"), &body)?;
            fs::write(baseline_dir.join("SKILL.md"), &body)?;
            *content_hash = latest_hash;
        }

        SkillOrigin::Local { source_path } => {
            let src = PathBuf::from(&*source_path);
            if !src.exists() {
                return Err(CoreError::NotFound(format!(
                    "Local source '{}' no longer exists",
                    source_path
                )));
            }
            if src.is_file() {
                let bytes = fs::read(&src)?;
                fs::create_dir_all(&vault_dir)?;
                fs::create_dir_all(&baseline_dir)?;
                fs::write(vault_dir.join("SKILL.md"), &bytes)?;
                fs::write(baseline_dir.join("SKILL.md"), &bytes)?;
            } else {
                copy_dir_recursive(&src, &vault_dir)?;
                copy_dir_recursive(&src, &baseline_dir)?;
            }
        }

        SkillOrigin::Custom => {
            return Err(CoreError::InvalidInput(
                "Custom skills have no remote origin to update from".into(),
            ));
        }
    }

    let parsed = parse_skill_metadata(&vault_dir, &skill.slug);
    skill.name = parsed.name;
    skill.description = parsed.description;
    skill.updated_at = now;
    skill.last_checked_at = Some(now);
    skill.locally_modified = false;
    skill.update_available = false;
    skill.latest_ref = None;

    Ok(())
}

/// Compute unified diffs between local vault files and upstream files.
pub fn compute_directory_diffs(
    local: &BTreeMap<String, Vec<u8>>,
    upstream: &BTreeMap<String, Vec<u8>>,
) -> Vec<FileDiff> {
    let mut all_paths = BTreeSet::new();
    for k in local.keys() {
        all_paths.insert(k.clone());
    }
    for k in upstream.keys() {
        all_paths.insert(k.clone());
    }

    let mut diffs = Vec::new();
    for path in all_paths {
        let old_bytes = local.get(&path);
        let new_bytes = upstream.get(&path);
        if old_bytes == new_bytes {
            continue;
        }

        let status = match (old_bytes, new_bytes) {
            (None, Some(_)) => FileDiffStatus::Added,
            (Some(_), None) => FileDiffStatus::Removed,
            (Some(_), Some(_)) => FileDiffStatus::Modified,
            (None, None) => continue,
        };

        let old_text = old_bytes
            .map(|b| String::from_utf8_lossy(b).to_string())
            .unwrap_or_default();
        let new_text = new_bytes
            .map(|b| String::from_utf8_lossy(b).to_string())
            .unwrap_or_default();

        let (hunks, additions, deletions) = build_unified_hunks(&old_text, &new_text);
        diffs.push(FileDiff {
            path,
            status,
            additions,
            deletions,
            hunks,
        });
    }

    diffs
}

fn build_unified_hunks(old_text: &str, new_text: &str) -> (Vec<DiffHunk>, usize, usize) {
    let diff = TextDiff::from_lines(old_text, new_text);
    let mut hunks = Vec::new();
    let mut total_add = 0usize;
    let mut total_del = 0usize;

    for group in diff.grouped_ops(3) {
        let mut lines = Vec::new();
        let mut old_start = None;
        let mut new_start = None;
        let mut old_count = 0usize;
        let mut new_count = 0usize;

        for op in group {
            for change in diff.iter_changes(&op) {
                let old_line = change.old_index().map(|i| i + 1);
                let new_line = change.new_index().map(|i| i + 1);

                if old_start.is_none() {
                    old_start = old_line;
                }
                if new_start.is_none() {
                    new_start = new_line;
                }

                let kind = match change.tag() {
                    ChangeTag::Equal => {
                        old_count += 1;
                        new_count += 1;
                        DiffLineKind::Context
                    }
                    ChangeTag::Insert => {
                        new_count += 1;
                        total_add += 1;
                        DiffLineKind::Add
                    }
                    ChangeTag::Delete => {
                        old_count += 1;
                        total_del += 1;
                        DiffLineKind::Delete
                    }
                };

                let content = change
                    .value()
                    .trim_end_matches('\n')
                    .trim_end_matches('\r')
                    .to_string();

                lines.push(DiffLine {
                    kind,
                    old_line,
                    new_line,
                    content,
                });
            }
        }

        let header = format!(
            "@@ -{},{} +{},{} @@",
            old_start.unwrap_or(0),
            old_count,
            new_start.unwrap_or(0),
            new_count
        );
        hunks.push(DiffHunk { header, lines });
    }

    (hunks, total_add, total_del)
}

fn current_ref_label(origin: &SkillOrigin) -> Option<String> {
    match origin {
        SkillOrigin::Git { commit_sha, .. } => commit_sha.as_deref().map(short_sha),
        SkillOrigin::Url { content_hash, .. } => Some(short_sha(content_hash)),
        SkillOrigin::Local { .. } => Some("vault".to_string()),
        SkillOrigin::Custom => None,
    }
}

fn short_sha(s: &str) -> String {
    s.chars().take(7).collect()
}
