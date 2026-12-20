use crate::harnesses::{default_harnesses, refresh_harness_detection};
use crate::models::{AppState, CoreError, CoreResult, Profile};
use chrono::Utc;
use std::collections::HashMap;
use std::fs::{self, File, OpenOptions};
use std::io::Write;
use std::path::{Component, Path, PathBuf};
use tempfile::NamedTempFile;

#[derive(Debug, Clone)]
pub struct StoragePaths {
    pub root_dir: PathBuf,
    pub home_dir: PathBuf,
}

impl StoragePaths {
    pub fn default_paths() -> CoreResult<Self> {
        let home_dir = dirs::home_dir()
            .ok_or_else(|| CoreError::NotFound("Could not determine home directory".into()))?;
        let root_dir = home_dir.join(".ez-skills");
        Ok(Self { root_dir, home_dir })
    }

    pub fn new(root_dir: PathBuf, home_dir: PathBuf) -> Self {
        Self { root_dir, home_dir }
    }

    pub fn state_file(&self) -> PathBuf {
        self.root_dir.join("state.json")
    }

    pub fn lock_file(&self) -> PathBuf {
        self.root_dir.join("state.lock")
    }

    pub fn vault_dir(&self) -> PathBuf {
        self.root_dir.join("vault")
    }

    pub fn baselines_dir(&self) -> PathBuf {
        self.root_dir.join("baselines")
    }

    pub fn history_dir(&self) -> PathBuf {
        self.root_dir.join("history")
    }

    pub fn mcp_binary_path(&self) -> PathBuf {
        self.root_dir
            .join("bin")
            .join(format!("ez-skills-mcp{}", std::env::consts::EXE_SUFFIX))
    }

    pub fn skill_vault_dir(&self, skill_id: &str) -> PathBuf {
        self.vault_dir().join(skill_id)
    }

    pub fn skill_baseline_dir(&self, skill_id: &str) -> PathBuf {
        self.baselines_dir().join(skill_id)
    }

    pub fn skill_history_dir(&self, skill_id: &str) -> PathBuf {
        self.history_dir().join(skill_id)
    }

    pub fn ensure_dirs(&self) -> CoreResult<()> {
        fs::create_dir_all(&self.root_dir)?;
        fs::create_dir_all(self.vault_dir())?;
        fs::create_dir_all(self.baselines_dir())?;
        fs::create_dir_all(self.history_dir())?;
        Ok(())
    }
}

/// Cross-process advisory exclusive lock on `~/.ez-skills/state.lock`.
/// Automatically released when the returned `File` is dropped.
pub fn lock_exclusive(paths: &StoragePaths) -> CoreResult<File> {
    paths.ensure_dirs()?;
    let file = OpenOptions::new()
        .create(true)
        .read(true)
        .write(true)
        .open(paths.lock_file())?;
    file.lock()?;
    Ok(file)
}

/// Atomically write bytes to `target_path` using a unique sibling temporary file.
pub fn atomic_write_file(target_path: &Path, content: &[u8]) -> CoreResult<()> {
    atomic_write_inner(target_path, content, false)
}

/// Atomically write an executable binary to `target_path`, setting `0o755` on the temp file
/// BEFORE persisting so there is no non-executable window or symlink-following chmod.
pub fn atomic_write_executable_file(target_path: &Path, content: &[u8]) -> CoreResult<()> {
    atomic_write_inner(target_path, content, true)
}

fn atomic_write_inner(target_path: &Path, content: &[u8], executable: bool) -> CoreResult<()> {
    let parent = target_path
        .parent()
        .ok_or_else(|| CoreError::InvalidInput("Target path has no parent directory".into()))?;
    fs::create_dir_all(parent)?;
    let mut tmp = NamedTempFile::new_in(parent)?;
    tmp.write_all(content)?;
    tmp.flush()?;
    #[cfg(unix)]
    if executable {
        use std::os::unix::fs::PermissionsExt;
        tmp.as_file()
            .set_permissions(fs::Permissions::from_mode(0o755))?;
    }
    #[cfg(not(unix))]
    let _ = executable;
    tmp.persist(target_path).map_err(|e| CoreError::Io(e.error))?;
    Ok(())
}

pub fn load_or_init_state(paths: &StoragePaths) -> CoreResult<AppState> {
    paths.ensure_dirs()?;
    let state_path = paths.state_file();
    if state_path.exists() {
        let raw = fs::read_to_string(&state_path)?;
        let mut state: AppState = serde_json::from_str(&raw)?;
        let prev_harnesses = state.harnesses.clone();
        refresh_harness_detection(&mut state.harnesses, &paths.home_dir);
        let mut dirty = state.harnesses != prev_harnesses;
        if state.profiles.is_empty() {
            let default_profile = make_default_profile();
            state.active_global_profile_id = default_profile.id.clone();
            state.profiles.push(default_profile);
            dirty = true;
        }
        if dirty {
            save_state(paths, &state)?;
        }
        return Ok(state);
    }

    let default_profile = make_default_profile();
    let harnesses = default_harnesses(&paths.home_dir);
    let state = AppState {
        version: 1,
        active_global_profile_id: default_profile.id.clone(),
        harness_profile_overrides: HashMap::new(),
        profiles: vec![default_profile],
        harnesses,
        skills: Vec::new(),
        managed_links: HashMap::new(),
    };
    save_state(paths, &state)?;
    Ok(state)
}

pub fn save_state(paths: &StoragePaths, state: &AppState) -> CoreResult<()> {
    paths.ensure_dirs()?;
    let state_path = paths.state_file();
    let json = serde_json::to_string_pretty(state)?;
    atomic_write_file(&state_path, json.as_bytes())
}

fn make_default_profile() -> Profile {
    let now = Utc::now();
    Profile {
        id: "default".to_string(),
        name: "Default".to_string(),
        description: "Base skills active across your AI harnesses".to_string(),
        color: "blue".to_string(),
        created_at: now,
        updated_at: now,
    }
}

/// Normalize a path lexically (collapsing `.` and `..`) without requiring it to exist on disk.
fn normalize_lexical(path: &Path) -> PathBuf {
    let mut out = PathBuf::new();
    for comp in path.components() {
        match comp {
            Component::CurDir => {}
            Component::ParentDir => {
                out.pop();
            }
            other => out.push(other.as_os_str()),
        }
    }
    out
}

/// Best-effort canonicalization that handles broken leaf paths by canonicalizing the nearest existing ancestor.
pub fn canonicalize_best_effort(path: &Path) -> PathBuf {
    if let Ok(c) = fs::canonicalize(path) {
        return c;
    }
    let mut current = normalize_lexical(path);
    let mut tail: Vec<std::ffi::OsString> = Vec::new();
    loop {
        if let Ok(c) = fs::canonicalize(&current) {
            let mut result = c;
            for part in tail.into_iter().rev() {
                result.push(part);
            }
            return result;
        }
        match current.file_name() {
            Some(name) => {
                tail.push(name.to_os_string());
                if !current.pop() {
                    break;
                }
            }
            None => break,
        }
    }
    normalize_lexical(path)
}

pub fn is_path_inside(child: &Path, parent: &Path) -> bool {
    let norm_child = canonicalize_best_effort(child);
    let norm_parent = canonicalize_best_effort(parent);
    norm_child.starts_with(&norm_parent)
}

/// Returns true if a symlink at `link_path` pointing to `raw_target` targets a path inside `vault_dir`.
/// Properly resolves relative targets against `link_path.parent()` and handles broken links on macOS `/var`.
pub fn is_managed_symlink_target(link_path: &Path, raw_target: &Path, vault_dir: &Path) -> bool {
    let resolved = if raw_target.is_absolute() {
        raw_target.to_path_buf()
    } else {
        link_path
            .parent()
            .unwrap_or_else(|| Path::new("."))
            .join(raw_target)
    };
    resolved.starts_with(vault_dir) || is_path_inside(&resolved, vault_dir)
}
