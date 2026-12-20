use crate::harnesses::expand_tilde;
use crate::models::{
    CoreError, CoreResult, GitInspectResult, InstallSkillRequest, InstallSource,
    RemoteSkillCandidate, Skill, SkillOrigin, SkillScope,
};
use crate::skill_parser::{
    copy_dir_recursive, parse_skill_metadata, resolve_safe_subpath, sanitize_slug, sha256_hex,
    should_ignore_rel_path,
};
use crate::store::StoragePaths;
use chrono::Utc;
use std::fs;
use std::io::Read;
use std::net::IpAddr;
use std::path::Path;
use std::process::Command;
use std::time::Duration;
use tempfile::TempDir;
use uuid::Uuid;
use walkdir::WalkDir;

const HTTP_TIMEOUT_SECS: u64 = 30;
const HTTP_CONNECT_TIMEOUT_SECS: u64 = 10;
const MAX_HTTP_BYTES: u64 = 5 * 1024 * 1024; // 5 MB

#[derive(Debug, Clone)]
pub struct ParsedGitSpec {
    pub repo_url: String,
    pub display_repo: String,
    pub branch: Option<String>,
    pub subpath: Option<String>,
}

/// Validate a remote HTTP(S) URL and fetch its UTF-8 text body with timeout and size limits.
/// Blocks loopback, link-local, and private RFC1918 hosts to prevent SSRF.
pub fn http_get_text(url: &str) -> CoreResult<String> {
    let trimmed = url.trim();
    if !trimmed.starts_with("http://") && !trimmed.starts_with("https://") {
        return Err(CoreError::InvalidInput(
            "URL must start with http:// or https://".into(),
        ));
    }

    let parsed = reqwest::Url::parse(trimmed)
        .map_err(|e| CoreError::InvalidInput(format!("Invalid URL '{}': {}", trimmed, e)))?;
    if let Some(host) = parsed.host_str() {
        let lower = host.to_ascii_lowercase();
        if lower == "localhost"
            || lower.ends_with(".localhost")
            || lower.ends_with(".local")
            || lower == "metadata.google.internal"
        {
            return Err(CoreError::InvalidInput(format!(
                "Refusing to fetch local/internal host '{}'",
                host
            )));
        }
        if let Ok(ip) = host
            .trim_start_matches('[')
            .trim_end_matches(']')
            .parse::<IpAddr>()
        {
            if is_non_public_ip(ip) {
                return Err(CoreError::InvalidInput(format!(
                    "Refusing to fetch private/loopback IP '{}'",
                    ip
                )));
            }
        }
    }

    let client = reqwest::blocking::Client::builder()
        .user_agent("ez-skills/0.1")
        .timeout(Duration::from_secs(HTTP_TIMEOUT_SECS))
        .connect_timeout(Duration::from_secs(HTTP_CONNECT_TIMEOUT_SECS))
        .build()?;
    let resp = client.get(trimmed).send()?.error_for_status()?;
    let mut buf = Vec::new();
    let bytes_read = resp.take(MAX_HTTP_BYTES + 1).read_to_end(&mut buf)?;
    if bytes_read as u64 > MAX_HTTP_BYTES {
        return Err(CoreError::InvalidInput(format!(
            "Remote skill exceeds maximum size ({} MB)",
            MAX_HTTP_BYTES / (1024 * 1024)
        )));
    }
    String::from_utf8(buf)
        .map_err(|_| CoreError::InvalidInput("Remote URL did not return valid UTF-8 text".into()))
}

fn is_non_public_ip(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(v4) => {
            v4.is_loopback()
                || v4.is_private()
                || v4.is_link_local()
                || v4.is_unspecified()
                || v4.is_broadcast()
                || (v4.octets()[0] == 100 && (v4.octets()[1] & 0b1100_0000) == 64)
        }
        IpAddr::V6(v6) => {
            v6.is_loopback()
                || v6.is_unspecified()
                || (v6.segments()[0] & 0xfe00) == 0xfc00
                || (v6.segments()[0] & 0xffc0) == 0xfe80
        }
    }
}

/// Parses GitHub shorthand (`owner/repo`, `owner/repo/subpath`), GitHub tree/blob URLs, or full Git URLs.
pub fn parse_git_source(
    input: &str,
    explicit_branch: Option<&str>,
    explicit_subpath: Option<&str>,
) -> CoreResult<ParsedGitSpec> {
    let raw = input.trim().trim_end_matches('/');
    if raw.is_empty() {
        return Err(CoreError::InvalidInput("Git source cannot be empty".into()));
    }
    if raw.starts_with('-') {
        return Err(CoreError::InvalidInput(
            "Git source cannot start with '-'".into(),
        ));
    }
    if raw.starts_with("file://") {
        return Err(CoreError::InvalidInput(
            "file:// git sources are not allowed; use Local install instead".into(),
        ));
    }

    let repo_url: String;
    let display_repo: String;
    let mut branch: Option<String> = explicit_branch
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());
    let mut subpath: Option<String> = explicit_subpath
        .map(|s| s.trim().trim_matches('/').to_string())
        .filter(|s| !s.is_empty());

    if let Some(ref b) = branch {
        if b.starts_with('-') {
            return Err(CoreError::InvalidInput(
                "Branch name cannot start with '-'".into(),
            ));
        }
    }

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
                if parts[3].starts_with('-') {
                    return Err(CoreError::InvalidInput(
                        "Branch name cannot start with '-'".into(),
                    ));
                }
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

/// Clone a git repository safely: symlinks disabled, file:// protocol blocked, `--` before positional args.
pub fn git_shallow_clone(
    repo_url: &str,
    branch: Option<&str>,
    dest: &Path,
) -> CoreResult<(String, String)> {
    if repo_url.trim().starts_with('-') {
        return Err(CoreError::InvalidInput(
            "Repository URL cannot start with '-'".into(),
        ));
    }
    if repo_url.trim().starts_with("file://") {
        return Err(CoreError::InvalidInput(
            "file:// git sources are not allowed".into(),
        ));
    }
    if let Some(b) = branch {
        if b.trim().starts_with('-') {
            return Err(CoreError::InvalidInput(
                "Branch name cannot start with '-'".into(),
            ));
        }
    }

    let mut cmd = Command::new("git");
    cmd.arg("clone")
        .arg("--depth")
        .arg("1")
        .arg("-c")
        .arg("core.symlinks=false")
        .arg("-c")
        .arg("protocol.file.allow=never");
    if let Some(b) = branch {
        cmd.arg("--branch").arg(b);
    }
    cmd.arg("--").arg(repo_url).arg(dest);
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

/// Install one or more skills from an already-cloned git checkout (zero extra network calls).
/// Cleans up all newly created vault/baseline directories if any subpath fails.
pub fn install_skills_from_checkout(
    checkout_dir: &Path,
    repo_url: &str,
    display_repo: &str,
    branch: &str,
    commit_sha: &str,
    subpaths: &[String],
    profile_id: &str,
    scope: &SkillScope,
    group: Option<&str>,
    paths: &StoragePaths,
) -> CoreResult<Vec<Skill>> {
    paths.ensure_dirs()?;
    let now = Utc::now();
    let clean_group = group
        .map(|g| g.trim().to_string())
        .filter(|g| !g.is_empty());
    let mut installed: Vec<Skill> = Vec::with_capacity(subpaths.len());

    let result: CoreResult<()> = (|| {
        for raw_sub in subpaths {
            let sub = raw_sub.trim().trim_matches('/');
            let source_dir = resolve_safe_subpath(checkout_dir, sub)?;
            if !source_dir.is_dir() {
                return Err(CoreError::NotFound(format!(
                    "Subpath '{}' is not a directory in {}",
                    sub, display_repo
                )));
            }

            let skill_id = Uuid::new_v4().to_string();
            let vault_dest = paths.skill_vault_dir(&skill_id);
            let baseline_dest = paths.skill_baseline_dir(&skill_id);

            if let Err(e) = copy_dir_recursive(&source_dir, &vault_dest)
                .and_then(|_| copy_dir_recursive(&source_dir, &baseline_dest))
            {
                let _ = fs::remove_dir_all(&vault_dest);
                let _ = fs::remove_dir_all(&baseline_dest);
                return Err(e);
            }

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
                group: clean_group.clone(),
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
        Ok(())
    })();

    if let Err(e) = result {
        for skill in &installed {
            let _ = fs::remove_dir_all(paths.skill_vault_dir(&skill.id));
            let _ = fs::remove_dir_all(paths.skill_baseline_dir(&skill.id));
        }
        return Err(e);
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
        resolve_safe_subpath(tmp.path(), sub)?
    } else {
        fs::canonicalize(tmp.path())?
    };
    let canon_root = fs::canonicalize(tmp.path())?;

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
            .strip_prefix(&canon_root)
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

pub fn install_skill(req: InstallSkillRequest, paths: &StoragePaths) -> CoreResult<Skill> {
    paths.ensure_dirs()?;
    let now = Utc::now();
    let clean_group = req
        .group
        .as_deref()
        .map(|g| g.trim().to_string())
        .filter(|g| !g.is_empty());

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
            let eff_branch = spec.branch.unwrap_or(resolved_branch);
            let subpaths = vec![spec.subpath.unwrap_or_default()];
            let mut skills = install_skills_from_checkout(
                tmp.path(),
                &spec.repo_url,
                &spec.display_repo,
                &eff_branch,
                &commit_sha,
                &subpaths,
                &req.profile_id,
                &req.scope,
                clean_group.as_deref(),
                paths,
            )?;
            Ok(skills.remove(0))
        }

        InstallSource::Url { url, slug } => {
            let trimmed = url.trim().to_string();
            let body = http_get_text(&trimmed)?;
            let content_hash = sha256_hex(body.as_bytes());

            let skill_id = Uuid::new_v4().to_string();
            let vault_dest = paths.skill_vault_dir(&skill_id);
            let baseline_dest = paths.skill_baseline_dir(&skill_id);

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
                group: clean_group,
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
            let src = expand_tilde(path.trim(), &paths.home_dir);
            if !src.exists() {
                return Err(CoreError::NotFound(format!(
                    "Local path does not exist: {}",
                    src.display()
                )));
            }
            let skill_id = Uuid::new_v4().to_string();
            let vault_dest = paths.skill_vault_dir(&skill_id);
            let baseline_dest = paths.skill_baseline_dir(&skill_id);

            let copy_res = if src.is_file() {
                (|| -> CoreResult<()> {
                    fs::create_dir_all(&vault_dest)?;
                    fs::create_dir_all(&baseline_dest)?;
                    let content = fs::read(&src)?;
                    fs::write(vault_dest.join("SKILL.md"), &content)?;
                    fs::write(baseline_dest.join("SKILL.md"), &content)?;
                    Ok(())
                })()
            } else {
                copy_dir_recursive(&src, &vault_dest)
                    .and_then(|_| copy_dir_recursive(&src, &baseline_dest))
            };
            if let Err(e) = copy_res {
                let _ = fs::remove_dir_all(&vault_dest);
                let _ = fs::remove_dir_all(&baseline_dest);
                return Err(e);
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
                group: clean_group,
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
            let skill_id = Uuid::new_v4().to_string();
            let vault_dest = paths.skill_vault_dir(&skill_id);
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
                group: clean_group,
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

/// Copy an existing discovered skill into vault + baseline. Does NOT delete `source_path`
/// so the caller can commit state first and remove the original only after persistence succeeds.
pub fn import_existing_skill(
    source_path: &Path,
    slug: &str,
    profile_id: String,
    scope: SkillScope,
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

    if let Err(e) = copy_dir_recursive(source_path, &vault_dest)
        .and_then(|_| copy_dir_recursive(source_path, &baseline_dest))
    {
        let _ = fs::remove_dir_all(&vault_dest);
        let _ = fs::remove_dir_all(&baseline_dest);
        return Err(e);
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

pub fn remove_path_entry(path: &Path) -> CoreResult<()> {
    let meta = fs::symlink_metadata(path)?;
    if meta.file_type().is_symlink() || meta.is_file() {
        fs::remove_file(path)?;
    } else if meta.is_dir() {
        fs::remove_dir_all(path)?;
    }
    Ok(())
}
