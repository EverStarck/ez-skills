use crate::models::{
    CoreError, CoreResult, GitInspectResult, InstallSkillRequest, InstallSource,
    RemoteSkillCandidate, Skill, SkillOrigin, SkillScope,
};
use crate::skill_parser::{
    copy_dir_recursive, parse_skill_metadata, sanitize_slug, sha256_hex, should_ignore_rel_path,
};
use crate::store::StoragePaths;
use chrono::Utc;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;
use tempfile::TempDir;
use uuid::Uuid;
use walkdir::WalkDir;

#[derive(Debug, Clone)]
pub struct ParsedGitSpec {
    pub repo_url: String,
    pub display_repo: String,
    pub branch: Option<String>,
    pub subpath: Option<String>,
}

/// Parses GitHub shorthand (`owner/repo`, `owner/repo/subpath`), GitHub tree URLs, or full Git URLs.
pub fn parse_git_source(
    input: &str,
    explicit_branch: Option<&str>,
    explicit_subpath: Option<&str>,
) -> CoreResult<ParsedGitSpec> {
    let raw = input.trim().trim_end_matches('/');
    if raw.is_empty() {
        return Err(CoreError::InvalidInput("Git source cannot be empty".into()));
    }

    let repo_url: String;
    let display_repo: String;
    let mut branch: Option<String> = explicit_branch
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());
    let mut subpath: Option<String> = explicit_subpath
        .map(|s| s.trim().trim_matches('/').to_string())
        .filter(|s| !s.is_empty());

    if raw.starts_with("https://github.com/") || raw.starts_with("http://github.com/") {
        let stripped = raw
            .trim_start_matches("https://github.com/")
            .trim_start_matches("http://github.com/");
        let parts: Vec<&str> = stripped.split('/').filter(|s| !s.is_empty()).collect();
        if parts.len() < 2 {
            return Err(CoreError::InvalidInput(format!(
                "Invalid GitHub URL: {}",
                raw
            )));
        }
        let owner = parts[0];
        let repo = parts[1].trim_end_matches(".git");
        display_repo = format!("{}/{}", owner, repo);
        repo_url = format!("https://github.com/{}/{}.git", owner, repo);

        if parts.len() >= 4 && (parts[2] == "tree" || parts[2] == "blob") {
            if branch.is_none() {
                branch = Some(parts[3].to_string());
            }
            if parts.len() > 4 && subpath.is_none() {
                let mut rest = parts[4..].to_vec();
                if parts[2] == "blob"
                    && rest
                        .last()
                        .map(|f| f.eq_ignore_ascii_case("SKILL.md"))
                        .unwrap_or(false)
                {
                    rest.pop();
                }
                if !rest.is_empty() {
                    subpath = Some(rest.join("/"));
                }
            }
        }
    } else if raw.starts_with("http://")
        || raw.starts_with("https://")
        || raw.starts_with("git@")
        || raw.starts_with("ssh://")
        || raw.starts_with("file://")
    {
        repo_url = raw.to_string();
        display_repo = raw
            .trim_start_matches("https://")
            .trim_start_matches("http://")
            .trim_start_matches("git@")
            .trim_end_matches(".git")
            .replace(':', "/");
    } else {
        // GitHub shorthand: owner/repo or owner/repo/path/to/skill
        let parts: Vec<&str> = raw.split('/').filter(|s| !s.is_empty()).collect();
        if parts.len() < 2 {
            return Err(CoreError::InvalidInput(format!(
                "Use 'owner/repo', 'owner/repo/subpath', or a full Git URL (got '{}')",
                raw
            )));
        }
        let owner = parts[0];
        let repo = parts[1].trim_end_matches(".git");
        display_repo = format!("{}/{}", owner, repo);
        repo_url = format!("https://github.com/{}/{}.git", owner, repo);
        if parts.len() > 2 && subpath.is_none() {
            subpath = Some(parts[2..].join("/"));
        }
    }

    Ok(ParsedGitSpec {
        repo_url,
        display_repo,
        branch,
        subpath,
    })
}

pub fn git_shallow_clone(
    repo_url: &str,
    branch: Option<&str>,
    dest: &Path,
) -> CoreResult<(String, String)> {
    let mut cmd = Command::new("git");
    cmd.arg("clone").arg("--depth").arg("1");
    if let Some(b) = branch {
        cmd.arg("--branch").arg(b);
    }
    cmd.arg(repo_url).arg(dest);
    cmd.env("GIT_TERMINAL_PROMPT", "0");

    let output = cmd.output().map_err(|e| {
        CoreError::Git(format!(
            "Failed to execute git (is git installed?): {}",
            e
        ))
    })?;

    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
        return Err(CoreError::Git(if stderr.is_empty() {
            format!("git clone exited with status {}", output.status)
        } else {
            stderr
        }));
    }

    let sha_out = Command::new("git")
        .arg("-C")
        .arg(dest)
        .arg("rev-parse")
        .arg("HEAD")
        .output()?;
    let commit_sha = String::from_utf8_lossy(&sha_out.stdout).trim().to_string();

    let branch_out = Command::new("git")
        .arg("-C")
        .arg(dest)
        .arg("rev-parse")
        .arg("--abbrev-ref")
        .arg("HEAD")
        .output()?;
    let resolved_branch = String::from_utf8_lossy(&branch_out.stdout)
        .trim()
        .to_string();

    Ok((commit_sha, resolved_branch))
}

/// Install multiple skills from a single already-cloned git checkout (zero extra network calls).
pub fn install_skills_from_checkout(
    checkout_dir: &Path,
    repo_url: &str,
    display_repo: &str,
    branch: &str,
    commit_sha: &str,
    subpaths: &[String],
    profile_id: &str,
    scope: &SkillScope,
    paths: &StoragePaths,
) -> CoreResult<Vec<Skill>> {
    paths.ensure_dirs()?;
    let now = Utc::now();
    let mut installed = Vec::with_capacity(subpaths.len());

    for raw_sub in subpaths {
        let sub = raw_sub.trim().trim_matches('/');
        let source_dir = if sub.is_empty() {
            checkout_dir.to_path_buf()
        } else {
            let p = checkout_dir.join(sub);
            if !p.is_dir() {
                return Err(CoreError::NotFound(format!(
                    "Subpath '{}' not found in {}",
                    sub, display_repo
                )));
            }
            p
        };

        let skill_id = Uuid::new_v4().to_string();
        let vault_dest = paths.skill_vault_dir(&skill_id);
        let baseline_dest = paths.skill_baseline_dir(&skill_id);

        copy_dir_recursive(&source_dir, &vault_dest)?;
        copy_dir_recursive(&source_dir, &baseline_dest)?;

        let raw_slug = if !sub.is_empty() {
            sub.rsplit('/').next().unwrap_or("skill")
        } else {
            display_repo.rsplit('/').next().unwrap_or("skill")
        };
        let slug = sanitize_slug(raw_slug);
        let parsed = parse_skill_metadata(&vault_dest, &slug);

        installed.push(Skill {
            id: skill_id,
            slug,
            name: parsed.name,
            description: parsed.description,
            profile_id: profile_id.to_string(),
            group: None,
            scope: scope.clone(),
            enabled: true,
            origin: SkillOrigin::Git {
                repo_url: repo_url.to_string(),
                display_repo: display_repo.to_string(),
                branch: Some(branch.to_string()),
                subpath: if sub.is_empty() {
                    None
                } else {
                    Some(sub.to_string())
                },
                commit_sha: Some(commit_sha.to_string()),
            },
            installed_at: now,
            updated_at: now,
            last_checked_at: Some(now),
            locally_modified: false,
            update_available: false,
            latest_ref: None,
        });
    }

    Ok(installed)
}

/// Inspect a git repository to discover one or more skills inside it, returning the TempDir so it can be reused for instant batch install.
pub fn inspect_git_source_with_checkout(
    source: &str,
    branch: Option<&str>,
) -> CoreResult<(GitInspectResult, TempDir)> {
    let spec = parse_git_source(source, branch, None)?;
    let tmp = TempDir::new()?;
    let (commit_sha, resolved_branch) =
        git_shallow_clone(&spec.repo_url, spec.branch.as_deref(), tmp.path())?;

    let search_root = if let Some(ref sub) = spec.subpath {
        let p = tmp.path().join(sub);
        if !p.exists() {
            return Err(CoreError::NotFound(format!(
                "Subpath '{}' not found in {}",
                sub, spec.display_repo
            )));
        }
        p
    } else {
        tmp.path().to_path_buf()
    };

    let mut candidates = Vec::new();
    for entry in WalkDir::new(&search_root)
        .max_depth(4)
        .follow_links(false)
        .into_iter()
        .flatten()
    {
        if !entry.file_type().is_file() {
            continue;
        }
        let fname = entry.file_name().to_string_lossy();
        if !fname.eq_ignore_ascii_case("SKILL.md") {
            continue;
        }
        let Some(skill_dir) = entry.path().parent() else {
            continue;
        };
        let rel = skill_dir
            .strip_prefix(tmp.path())
            .unwrap_or(Path::new(""))
            .to_string_lossy()
            .replace('\\', "/");
        if should_ignore_rel_path(&rel) {
            continue;
        }
        let folder_name = skill_dir
            .file_name()
            .map(|n| n.to_string_lossy().to_string())
            .filter(|_| !rel.is_empty())
            .unwrap_or_else(|| {
                spec.display_repo
                    .rsplit('/')
                    .next()
                    .unwrap_or("skill")
                    .to_string()
            });
        let slug = sanitize_slug(&folder_name);
        let parsed = parse_skill_metadata(skill_dir, &slug);
        candidates.push(RemoteSkillCandidate {
            subpath: rel,
            slug,
            name: parsed.name,
            description: parsed.description,
        });
    }

    candidates.sort_by(|a, b| a.name.cmp(&b.name));

    let result = GitInspectResult {
        repo_url: spec.repo_url,
        display_repo: spec.display_repo,
        branch: spec.branch.unwrap_or(resolved_branch),
        commit_sha,
        candidates,
    };
    Ok((result, tmp))
}

/// Inspect a git repository to discover one or more skills inside it.
pub fn inspect_git_source(source: &str, branch: Option<&str>) -> CoreResult<GitInspectResult> {
    let (res, _tmp) = inspect_git_source_with_checkout(source, branch)?;
    Ok(res)
}

pub fn install_skill(
    req: InstallSkillRequest,
    paths: &StoragePaths,
) -> CoreResult<Skill> {
    paths.ensure_dirs()?;
    let skill_id = Uuid::new_v4().to_string();
    let vault_dest = paths.skill_vault_dir(&skill_id);
    let baseline_dest = paths.skill_baseline_dir(&skill_id);
    let now = Utc::now();

    match req.source {
        InstallSource::Git {
            source,
            branch,
            subpath,
        } => {
            let spec = parse_git_source(&source, branch.as_deref(), subpath.as_deref())?;
            let tmp = TempDir::new()?;
            let (commit_sha, resolved_branch) =
                git_shallow_clone(&spec.repo_url, spec.branch.as_deref(), tmp.path())?;

            let source_dir: PathBuf = match &spec.subpath {
                Some(sub) if !sub.is_empty() => {
                    let p = tmp.path().join(sub);
                    if !p.is_dir() {
                        return Err(CoreError::NotFound(format!(
                            "Subpath '{}' not found in {}",
                            sub, spec.display_repo
                        )));
                    }
                    p
                }
                _ => tmp.path().to_path_buf(),
            };

            copy_dir_recursive(&source_dir, &vault_dest)?;
            copy_dir_recursive(&source_dir, &baseline_dest)?;

            let raw_slug = spec
                .subpath
                .as_deref()
                .and_then(|s| s.rsplit('/').next())
                .filter(|s| !s.is_empty())
                .unwrap_or_else(|| {
                    spec.display_repo.rsplit('/').next().unwrap_or("skill")
                });
            let slug = sanitize_slug(raw_slug);
            let parsed = parse_skill_metadata(&vault_dest, &slug);

            Ok(Skill {
                id: skill_id,
                slug,
                name: parsed.name,
                description: parsed.description,
                profile_id: req.profile_id,
                group: None,
                scope: req.scope,
                enabled: true,
                origin: SkillOrigin::Git {
                    repo_url: spec.repo_url,
                    display_repo: spec.display_repo,
                    branch: Some(spec.branch.unwrap_or(resolved_branch)),
                    subpath: spec.subpath,
                    commit_sha: Some(commit_sha),
                },
                installed_at: now,
                updated_at: now,
                last_checked_at: Some(now),
                locally_modified: false,
                update_available: false,
                latest_ref: None,
            })
        }

        InstallSource::Url { url, slug } => {
            let trimmed = url.trim().to_string();
            if !trimmed.starts_with("http://") && !trimmed.starts_with("https://") {
                return Err(CoreError::InvalidInput(
                    "URL must start with http:// or https://".into(),
                ));
            }
            let client = reqwest::blocking::Client::builder()
                .user_agent("ez-skills/0.1")
                .build()?;
            let body = client.get(&trimmed).send()?.error_for_status()?.text()?;
            let content_hash = sha256_hex(body.as_bytes());

            fs::create_dir_all(&vault_dest)?;
            fs::create_dir_all(&baseline_dest)?;
            fs::write(vault_dest.join("SKILL.md"), &body)?;
            fs::write(baseline_dest.join("SKILL.md"), &body)?;

            let inferred_slug = slug
                .filter(|s| !s.trim().is_empty())
                .unwrap_or_else(|| infer_slug_from_url(&trimmed));
            let clean_slug = sanitize_slug(&inferred_slug);
            let parsed = parse_skill_metadata(&vault_dest, &clean_slug);

            Ok(Skill {
                id: skill_id,
                slug: clean_slug,
                name: parsed.name,
                description: parsed.description,
                profile_id: req.profile_id,
                group: None,
                scope: req.scope,
                enabled: true,
                origin: SkillOrigin::Url {
                    url: trimmed,
                    content_hash,
                },
                installed_at: now,
                updated_at: now,
                last_checked_at: Some(now),
                locally_modified: false,
                update_available: false,
                latest_ref: None,
            })
        }

        InstallSource::Local { path } => {
            let src = PathBuf::from(path.trim());
            if !src.exists() {
                return Err(CoreError::NotFound(format!(
                    "Local path does not exist: {}",
                    src.display()
                )));
            }
            if src.is_file() {
                fs::create_dir_all(&vault_dest)?;
                fs::create_dir_all(&baseline_dest)?;
                let content = fs::read(&src)?;
                fs::write(vault_dest.join("SKILL.md"), &content)?;
                fs::write(baseline_dest.join("SKILL.md"), &content)?;
            } else {
                copy_dir_recursive(&src, &vault_dest)?;
                copy_dir_recursive(&src, &baseline_dest)?;
            }

            let folder_name = src
                .file_stem()
                .map(|s| s.to_string_lossy().to_string())
                .unwrap_or_else(|| "local-skill".to_string());
            let slug = sanitize_slug(&folder_name);
            let parsed = parse_skill_metadata(&vault_dest, &slug);

            Ok(Skill {
                id: skill_id,
                slug,
                name: parsed.name,
                description: parsed.description,
                profile_id: req.profile_id,
                group: None,
                scope: req.scope,
                enabled: true,
                origin: SkillOrigin::Local {
                    source_path: src.to_string_lossy().to_string(),
                },
                installed_at: now,
                updated_at: now,
                last_checked_at: Some(now),
                locally_modified: false,
                update_available: false,
                latest_ref: None,
            })
        }

        InstallSource::Custom {
            name,
            description,
            slug,
            content,
        } => {
            let trimmed_name = name.trim();
            if trimmed_name.is_empty() {
                return Err(CoreError::InvalidInput("Skill name cannot be empty".into()));
            }
            let clean_slug = sanitize_slug(slug.as_deref().unwrap_or(trimmed_name));
            let body = content.unwrap_or_else(|| {
                format!(
                    "---\nname: {}\ndescription: {}\n---\n\n# {}\n\nDescribe when and how the AI harness should apply this skill.\n",
                    trimmed_name,
                    description.trim(),
                    trimmed_name
                )
            });

            fs::create_dir_all(&vault_dest)?;
            fs::write(vault_dest.join("SKILL.md"), &body)?;

            Ok(Skill {
                id: skill_id,
                slug: clean_slug,
                name: trimmed_name.to_string(),
                description: description.trim().to_string(),
                profile_id: req.profile_id,
                group: None,
                scope: req.scope,
                enabled: true,
                origin: SkillOrigin::Custom,
                installed_at: now,
                updated_at: now,
                last_checked_at: None,
                locally_modified: false,
                update_available: false,
                latest_ref: None,
            })
        }
    }
}

pub fn import_existing_skill(
    source_path: &Path,
    slug: &str,
    profile_id: String,
    scope: SkillScope,
    replace_original: bool,
    paths: &StoragePaths,
) -> CoreResult<Skill> {
    if !source_path.exists() {
        return Err(CoreError::NotFound(format!(
            "Skill path does not exist: {}",
            source_path.display()
        )));
    }
    let skill_id = Uuid::new_v4().to_string();
    let vault_dest = paths.skill_vault_dir(&skill_id);
    let baseline_dest = paths.skill_baseline_dir(&skill_id);

    copy_dir_recursive(source_path, &vault_dest)?;
    copy_dir_recursive(source_path, &baseline_dest)?;

    if replace_original {
        let meta = fs::symlink_metadata(source_path)?;
        if meta.file_type().is_symlink() || meta.is_file() {
            fs::remove_file(source_path)?;
        } else if meta.is_dir() {
            fs::remove_dir_all(source_path)?;
        }
    }

    let clean_slug = sanitize_slug(slug);
    let parsed = parse_skill_metadata(&vault_dest, &clean_slug);
    let now = Utc::now();

    Ok(Skill {
        id: skill_id,
        slug: clean_slug,
        name: parsed.name,
        description: parsed.description,
        profile_id,
        group: None,
        scope,
        enabled: true,
        origin: SkillOrigin::Local {
            source_path: source_path.to_string_lossy().to_string(),
        },
        installed_at: now,
        updated_at: now,
        last_checked_at: None,
        locally_modified: false,
        update_available: false,
        latest_ref: None,
    })
}

fn infer_slug_from_url(url: &str) -> String {
    let clean = url.split('?').next().unwrap_or(url).trim_end_matches('/');
    let parts: Vec<&str> = clean.split('/').collect();
    if let Some(last) = parts.last() {
        if last.eq_ignore_ascii_case("SKILL.md") && parts.len() >= 2 {
            return parts[parts.len() - 2].to_string();
        }
        return last
            .trim_end_matches(".md")
            .trim_end_matches(".txt")
            .to_string();
    }
    "url-skill".to_string()
}
