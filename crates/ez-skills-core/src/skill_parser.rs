use crate::models::{CoreError, CoreResult, SkillFileEntry};
use sha2::{Digest, Sha256};
use std::collections::BTreeMap;
use std::fs;
use std::path::{Component, Path, PathBuf};
use walkdir::WalkDir;

#[derive(Debug, Clone)]
pub struct ParsedSkillMeta {
    pub name: String,
    pub description: String,
}

/// Parse YAML frontmatter from SKILL.md if present, falling back to markdown H1 or slug.
pub fn parse_skill_metadata(skill_dir: &Path, fallback_slug: &str) -> ParsedSkillMeta {
    let skill_md = find_skill_md(skill_dir);
    if let Some(md_path) = skill_md {
        if let Ok(content) = fs::read_to_string(&md_path) {
            return parse_skill_md_content(&content, fallback_slug);
        }
    }
    ParsedSkillMeta {
        name: humanize_slug(fallback_slug),
        description: String::new(),
    }
}

pub fn find_skill_md(dir: &Path) -> Option<PathBuf> {
    for candidate in ["SKILL.md", "skill.md", "README.md"] {
        let p = dir.join(candidate);
        if p.is_file() {
            return Some(p);
        }
    }
    None
}

pub fn parse_skill_md_content(content: &str, fallback_slug: &str) -> ParsedSkillMeta {
    let mut name: Option<String> = None;
    let mut description: Option<String> = None;

    let trimmed = content.trim_start_matches('\u{feff}');
    if let Some(rest) = trimmed.strip_prefix("---") {
        if let Some(end_idx) = rest.find("\n---") {
            let frontmatter = &rest[..end_idx];
            let mut in_multiline_desc = false;
            let mut desc_lines: Vec<String> = Vec::new();

            for line in frontmatter.lines() {
                let raw = line.trim_end();
                if in_multiline_desc {
                    if raw.starts_with(' ') || raw.starts_with('\t') || raw.trim().is_empty() {
                        desc_lines.push(raw.trim().to_string());
                        continue;
                    } else {
                        in_multiline_desc = false;
                        description = Some(desc_lines.join(" ").trim().to_string());
                    }
                }
                if let Some((key, val)) = raw.split_once(':') {
                    let key = key.trim();
                    let val = val.trim();
                    match key {
                        "name" => {
                            let cleaned = unquote(val);
                            if !cleaned.is_empty() {
                                name = Some(cleaned);
                            }
                        }
                        "description" => {
                            if val == "|" || val == ">" || val == "|-" || val == ">-" {
                                in_multiline_desc = true;
                                desc_lines.clear();
                            } else {
                                let cleaned = unquote(val);
                                if !cleaned.is_empty() {
                                    description = Some(cleaned);
                                }
                            }
                        }
                        _ => {}
                    }
                }
            }
            if in_multiline_desc && !desc_lines.is_empty() {
                description = Some(desc_lines.join(" ").trim().to_string());
            }
        }
    }

    if name.is_none() {
        for line in content.lines() {
            let l = line.trim();
            if let Some(h1) = l.strip_prefix("# ") {
                let h1 = h1.trim();
                if !h1.is_empty() {
                    name = Some(h1.to_string());
                    break;
                }
            }
        }
    }

    ParsedSkillMeta {
        name: name.unwrap_or_else(|| humanize_slug(fallback_slug)),
        description: description.unwrap_or_default(),
    }
}

fn unquote(s: &str) -> String {
    let s = s.trim();
    if (s.starts_with('"') && s.ends_with('"')) || (s.starts_with('\'') && s.ends_with('\'')) {
        if s.len() >= 2 {
            return s[1..s.len() - 1].to_string();
        }
    }
    s.to_string()
}

pub fn sanitize_slug(raw: &str) -> String {
    let mut out = String::new();
    let mut prev_dash = false;
    for ch in raw.chars() {
        if ch.is_ascii_alphanumeric() {
            out.push(ch.to_ascii_lowercase());
            prev_dash = false;
        } else if (ch == '-' || ch == '_' || ch == ' ' || ch == '.') && !prev_dash && !out.is_empty()
        {
            out.push('-');
            prev_dash = true;
        }
    }
    let trimmed = out.trim_matches('-').to_string();
    if trimmed.is_empty() {
        "skill".to_string()
    } else {
        trimmed
    }
}

pub fn humanize_slug(slug: &str) -> String {
    slug.split(|c| c == '-' || c == '_')
        .filter(|s| !s.is_empty())
        .map(|word| {
            let mut chars = word.chars();
            match chars.next() {
                Some(first) => first.to_uppercase().collect::<String>() + chars.as_str(),
                None => String::new(),
            }
        })
        .collect::<Vec<_>>()
        .join(" ")
}

/// Safely resolve a relative path inside a skill directory, blocking path traversal.
pub fn resolve_safe_relative(base: &Path, relative_path: &str) -> CoreResult<PathBuf> {
    let rel = Path::new(relative_path);
    if rel.is_absolute() {
        return Err(CoreError::InvalidInput(
            "Relative file path cannot be absolute".into(),
        ));
    }
    let mut clean = PathBuf::new();
    for comp in rel.components() {
        match comp {
            Component::Normal(c) => clean.push(c),
            Component::CurDir => {}
            _ => {
                return Err(CoreError::InvalidInput(
                    "Invalid path traversal component".into(),
                ))
            }
        }
    }
    if clean.as_os_str().is_empty() {
        return Err(CoreError::InvalidInput("Empty file path".into()));
    }
    Ok(base.join(clean))
}

pub fn list_skill_files(dir: &Path) -> CoreResult<Vec<SkillFileEntry>> {
    let mut entries = Vec::new();
    if !dir.exists() {
        return Ok(entries);
    }
    for entry in WalkDir::new(dir).follow_links(false).into_iter().flatten() {
        if !entry.file_type().is_file() {
            continue;
        }
        let path = entry.path();
        let rel = match path.strip_prefix(dir) {
            Ok(r) => r,
            Err(_) => continue,
        };
        let rel_str = rel.to_string_lossy().replace('\\', "/");
        if should_ignore_rel_path(&rel_str) {
            continue;
        }
        let meta = entry.metadata().ok();
        let size_bytes = meta.map(|m| m.len()).unwrap_or(0);
        let is_text = is_probably_text(path);
        entries.push(SkillFileEntry {
            relative_path: rel_str,
            size_bytes,
            is_text,
        });
    }
    entries.sort_by(|a, b| {
        let a_is_skill = a.relative_path.eq_ignore_ascii_case("SKILL.md");
        let b_is_skill = b.relative_path.eq_ignore_ascii_case("SKILL.md");
        b_is_skill
            .cmp(&a_is_skill)
            .then_with(|| a.relative_path.cmp(&b.relative_path))
    });
    Ok(entries)
}

pub fn should_ignore_rel_path(rel: &str) -> bool {
    rel.split('/').any(|seg| {
        seg == ".git" || seg == ".DS_Store" || seg == "node_modules" || seg == "__pycache__"
    })
}

fn is_probably_text(path: &Path) -> bool {
    if let Ok(bytes) = fs::read(path) {
        let sample = &bytes[..bytes.len().min(4096)];
        !sample.contains(&0)
    } else {
        false
    }
}

pub fn copy_dir_recursive(src: &Path, dst: &Path) -> CoreResult<()> {
    if dst.exists() {
        fs::remove_dir_all(dst)?;
    }
    fs::create_dir_all(dst)?;
    for entry in WalkDir::new(src).follow_links(true).into_iter().flatten() {
        let path = entry.path();
        let rel = match path.strip_prefix(src) {
            Ok(r) => r,
            Err(_) => continue,
        };
        if rel.as_os_str().is_empty() {
            continue;
        }
        let rel_str = rel.to_string_lossy().replace('\\', "/");
        if should_ignore_rel_path(&rel_str) {
            continue;
        }
        let target = dst.join(rel);
        if entry.file_type().is_dir() {
            fs::create_dir_all(&target)?;
        } else if entry.file_type().is_file() {
            if let Some(parent) = target.parent() {
                fs::create_dir_all(parent)?;
            }
            fs::copy(path, &target)?;
        }
    }
    Ok(())
}

/// Read all non-ignored files in a directory into a sorted map of relative_path -> bytes.
pub fn snapshot_dir_files(dir: &Path) -> CoreResult<BTreeMap<String, Vec<u8>>> {
    let mut map = BTreeMap::new();
    if !dir.exists() {
        return Ok(map);
    }
    for entry in WalkDir::new(dir).follow_links(false).into_iter().flatten() {
        if !entry.file_type().is_file() {
            continue;
        }
        let path = entry.path();
        let rel = match path.strip_prefix(dir) {
            Ok(r) => r,
            Err(_) => continue,
        };
        let rel_str = rel.to_string_lossy().replace('\\', "/");
        if should_ignore_rel_path(&rel_str) {
            continue;
        }
        let bytes = fs::read(path)?;
        map.insert(rel_str, bytes);
    }
    Ok(map)
}

/// Returns true if vault directory differs from its saved baseline directory.
pub fn is_dir_modified_from_baseline(vault_dir: &Path, baseline_dir: &Path) -> bool {
    if !baseline_dir.exists() {
        return false;
    }
    let Ok(vault_map) = snapshot_dir_files(vault_dir) else {
        return false;
    };
    let Ok(base_map) = snapshot_dir_files(baseline_dir) else {
        return false;
    };
    vault_map != base_map
}

pub fn sha256_hex(bytes: &[u8]) -> String {
    let mut hasher = Sha256::new();
    hasher.update(bytes);
    format!("{:x}", hasher.finalize())
}
