use crate::harnesses::{default_harnesses, refresh_harness_detection};
use crate::models::{AppState, CoreError, CoreResult, Profile};
use chrono::Utc;
use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};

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

    pub fn vault_dir(&self) -> PathBuf {
        self.root_dir.join("vault")
    }

    pub fn baselines_dir(&self) -> PathBuf {
        self.root_dir.join("baselines")
    }

    pub fn history_dir(&self) -> PathBuf {
        self.root_dir.join("history")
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

pub fn load_or_init_state(paths: &StoragePaths) -> CoreResult<AppState> {
    paths.ensure_dirs()?;
    let state_path = paths.state_file();
    if state_path.exists() {
        let raw = fs::read_to_string(&state_path)?;
        let mut state: AppState = serde_json::from_str(&raw)?;
        refresh_harness_detection(&mut state.harnesses, &paths.home_dir);
        if state.profiles.is_empty() {
            let default_profile = make_default_profile();
            state.active_global_profile_id = default_profile.id.clone();
            state.profiles.push(default_profile);
        }
        save_state(paths, &state)?;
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
    let tmp_path = paths.root_dir.join("state.json.tmp");
    let json = serde_json::to_string_pretty(state)?;
    fs::write(&tmp_path, json)?;
    fs::rename(&tmp_path, &state_path)?;
    Ok(())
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

pub fn is_path_inside(child: &Path, parent: &Path) -> bool {
    let norm_child = fs::canonicalize(child).unwrap_or_else(|_| child.to_path_buf());
    let norm_parent = fs::canonicalize(parent).unwrap_or_else(|_| parent.to_path_buf());
    norm_child.starts_with(&norm_parent)
}
