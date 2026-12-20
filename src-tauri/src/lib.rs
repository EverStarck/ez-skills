mod sidecar;

use ez_skills_core::installer;
use ez_skills_core::manager::check_all_skills_unlocked;
use ez_skills_core::models::{
    CoreResult, DiscoveredSkill, FileDiff, GitInspectResult, Harness, InitialBackupInfo,
    InstallGitBatchRequest, InstallSkillRequest, Profile, SetupSnapshotInfo, Skill, SkillFileEntry,
    SkillScope, SkillVersion, StateSnapshot, SyncReport, UpdateCheckResult,
};
use ez_skills_core::updater;
use ez_skills_core::{CachedGitCheckout, SkillManager};
use std::sync::{Arc, Mutex};
use tauri::State;

struct SharedManager(Arc<Mutex<SkillManager>>);

fn map_err(e: impl std::fmt::Display) -> String {
    e.to_string()
}

impl SharedManager {
    fn run<T>(&self, f: impl FnOnce(&mut SkillManager) -> CoreResult<T>) -> Result<T, String> {
        let mut guard = self.0.lock().map_err(map_err)?;
        f(&mut guard).map_err(map_err)
    }

    async fn blocking<T: Send + 'static>(
        &self,
        f: impl FnOnce(&mut SkillManager) -> CoreResult<T> + Send + 'static,
    ) -> Result<T, String> {
        let shared = Arc::clone(&self.0);
        tokio::task::spawn_blocking(move || {
            let mut guard = shared.lock().map_err(map_err)?;
            f(&mut guard).map_err(map_err)
        })
        .await
        .map_err(map_err)?
    }
}

#[tauri::command]
fn get_snapshot(mgr: State<'_, SharedManager>) -> Result<StateSnapshot, String> {
    mgr.run(|m| m.snapshot())
}

#[tauri::command]
fn create_profile(
    mgr: State<'_, SharedManager>,
    name: String,
    description: String,
    color: String,
) -> Result<Profile, String> {
    mgr.run(|m| m.create_profile(name, description, color))
}

#[tauri::command]
fn update_profile(
    mgr: State<'_, SharedManager>,
    profile_id: String,
    name: String,
    description: String,
    color: String,
) -> Result<Profile, String> {
    mgr.run(|m| m.update_profile(&profile_id, name, description, color))
}

#[tauri::command]
fn delete_profile(mgr: State<'_, SharedManager>, profile_id: String) -> Result<SyncReport, String> {
    mgr.run(|m| m.delete_profile(&profile_id))
}

#[tauri::command]
fn switch_global_profile(
    mgr: State<'_, SharedManager>,
    profile_id: String,
) -> Result<SyncReport, String> {
    mgr.run(|m| m.switch_global_profile(&profile_id))
}

#[tauri::command]
fn switch_harness_profile(
    mgr: State<'_, SharedManager>,
    harness_id: String,
    profile_id: Option<String>,
) -> Result<SyncReport, String> {
    mgr.run(|m| m.switch_harness_profile(&harness_id, profile_id))
}

#[tauri::command]
fn toggle_harness(
    mgr: State<'_, SharedManager>,
    harness_id: String,
    enabled: bool,
) -> Result<SyncReport, String> {
    mgr.run(|m| m.toggle_harness(&harness_id, enabled))
}

#[tauri::command]
fn add_custom_harness(
    mgr: State<'_, SharedManager>,
    name: String,
    skills_dir: String,
) -> Result<(Harness, SyncReport), String> {
    mgr.run(|m| m.add_custom_harness(name, skills_dir))
}

#[tauri::command]
fn remove_custom_harness(
    mgr: State<'_, SharedManager>,
    harness_id: String,
) -> Result<SyncReport, String> {
    mgr.run(|m| m.remove_custom_harness(&harness_id))
}

#[tauri::command]
fn discover_unmanaged(mgr: State<'_, SharedManager>) -> Result<Vec<DiscoveredSkill>, String> {
    let guard = mgr.0.lock().map_err(map_err)?;
    Ok(guard.discover_unmanaged())
}

#[tauri::command]
fn import_discovered(
    mgr: State<'_, SharedManager>,
    path: String,
    slug: String,
    profile_id: String,
    scope: SkillScope,
    replace_original: bool,
) -> Result<(Skill, SyncReport), String> {
    mgr.run(|m| m.import_discovered(path, slug, profile_id, scope, replace_original))
}

/// Runs git clone/inspect WITHOUT holding the global Mutex so the UI remains responsive.
#[tauri::command]
async fn inspect_git_source(
    mgr: State<'_, SharedManager>,
    source: String,
    branch: Option<String>,
) -> Result<GitInspectResult, String> {
    let shared = Arc::clone(&mgr.0);
    tokio::task::spawn_blocking(move || {
        let (res, dir) =
            installer::inspect_git_source_with_checkout(&source, branch.as_deref())
                .map_err(map_err)?;
        let mut guard = shared.lock().map_err(map_err)?;
        guard.set_cached_checkout(CachedGitCheckout {
            repo_url: res.repo_url.clone(),
            display_repo: res.display_repo.clone(),
            branch: res.branch.clone(),
            commit_sha: res.commit_sha.clone(),
            dir,
        });
        Ok(res)
    })
    .await
    .map_err(map_err)?
}

#[tauri::command]
async fn install_git_skills_batch(
    mgr: State<'_, SharedManager>,
    request: InstallGitBatchRequest,
) -> Result<(Vec<Skill>, SyncReport), String> {
    mgr.blocking(move |m| m.install_git_skills_batch(request))
        .await
}

/// Runs network/git install WITHOUT holding the global Mutex, locking only to commit state.
#[tauri::command]
async fn install_skill(
    mgr: State<'_, SharedManager>,
    request: InstallSkillRequest,
) -> Result<(Skill, SyncReport), String> {
    let shared = Arc::clone(&mgr.0);
    tokio::task::spawn_blocking(move || {
        let paths = {
            let guard = shared.lock().map_err(map_err)?;
            guard.paths().clone()
        };
        let profile_id = request.profile_id.clone();
        let skill = installer::install_skill(request, &paths).map_err(map_err)?;
        let mut guard = shared.lock().map_err(map_err)?;
        let (mut committed, report) = guard
            .commit_installed_skills(&profile_id, vec![skill])
            .map_err(map_err)?;
        Ok((committed.remove(0), report))
    })
    .await
    .map_err(map_err)?
}

#[tauri::command]
fn move_skill(
    mgr: State<'_, SharedManager>,
    skill_id: String,
    target_profile_id: String,
    target_scope: Option<SkillScope>,
) -> Result<(Skill, SyncReport), String> {
    mgr.run(|m| m.move_skill(&skill_id, target_profile_id, target_scope))
}

#[tauri::command]
fn move_skills_batch(
    mgr: State<'_, SharedManager>,
    skill_ids: Vec<String>,
    target_profile_id: String,
    target_scope: Option<SkillScope>,
) -> Result<(Vec<Skill>, SyncReport), String> {
    mgr.run(|m| m.move_skills_batch(&skill_ids, target_profile_id, target_scope))
}

#[tauri::command]
fn copy_skill(
    mgr: State<'_, SharedManager>,
    skill_id: String,
    target_profile_id: String,
    target_scope: Option<SkillScope>,
) -> Result<(Skill, SyncReport), String> {
    mgr.run(|m| m.copy_skill(&skill_id, target_profile_id, target_scope))
}

#[tauri::command]
fn copy_skills_batch(
    mgr: State<'_, SharedManager>,
    skill_ids: Vec<String>,
    target_profile_id: String,
    target_scope: Option<SkillScope>,
) -> Result<(Vec<Skill>, SyncReport), String> {
    mgr.run(|m| m.copy_skills_batch(&skill_ids, target_profile_id, target_scope))
}

#[tauri::command]
fn toggle_skill(
    mgr: State<'_, SharedManager>,
    skill_id: String,
    enabled: bool,
) -> Result<(Skill, SyncReport), String> {
    mgr.run(|m| m.toggle_skill(&skill_id, enabled))
}

#[tauri::command]
fn set_skill_group(
    mgr: State<'_, SharedManager>,
    skill_id: String,
    group: Option<String>,
) -> Result<Skill, String> {
    mgr.run(|m| m.set_skill_group(&skill_id, group))
}

#[tauri::command]
fn set_skills_group_batch(
    mgr: State<'_, SharedManager>,
    skill_ids: Vec<String>,
    group: Option<String>,
) -> Result<Vec<Skill>, String> {
    mgr.run(|m| m.set_skills_group_batch(&skill_ids, group))
}

#[tauri::command]
fn rename_skill_group(
    mgr: State<'_, SharedManager>,
    profile_id: String,
    old_group: String,
    new_group: Option<String>,
) -> Result<usize, String> {
    mgr.run(|m| m.rename_skill_group(&profile_id, &old_group, new_group))
}

#[tauri::command]
fn toggle_skill_group(
    mgr: State<'_, SharedManager>,
    profile_id: String,
    group: String,
    enabled: bool,
) -> Result<SyncReport, String> {
    mgr.run(|m| m.toggle_skill_group(&profile_id, &group, enabled))
}

#[tauri::command]
fn remove_skill_from_harness(
    mgr: State<'_, SharedManager>,
    skill_id: String,
    harness_id: String,
) -> Result<(Skill, SyncReport), String> {
    mgr.run(|m| m.remove_skill_from_harness(&skill_id, &harness_id))
}

#[tauri::command]
fn delete_skill(mgr: State<'_, SharedManager>, skill_id: String) -> Result<SyncReport, String> {
    mgr.run(|m| m.delete_skill(&skill_id))
}

#[tauri::command]
fn list_skill_files(
    mgr: State<'_, SharedManager>,
    skill_id: String,
) -> Result<Vec<SkillFileEntry>, String> {
    mgr.run(|m| m.list_skill_files(&skill_id))
}

#[tauri::command]
fn read_skill_file(
    mgr: State<'_, SharedManager>,
    skill_id: String,
    relative_path: String,
) -> Result<String, String> {
    mgr.run(|m| m.read_skill_file(&skill_id, &relative_path))
}

#[tauri::command]
fn write_skill_file(
    mgr: State<'_, SharedManager>,
    skill_id: String,
    relative_path: String,
    content: String,
    commit_message: Option<String>,
) -> Result<Skill, String> {
    mgr.run(|m| {
        m.write_skill_file_with_message(
            &skill_id,
            &relative_path,
            &content,
            commit_message.as_deref(),
        )
    })
}

#[tauri::command]
fn list_skill_versions(
    mgr: State<'_, SharedManager>,
    skill_id: String,
) -> Result<Vec<SkillVersion>, String> {
    mgr.run(|m| m.list_skill_versions(&skill_id))
}

#[tauri::command]
fn get_skill_version_diff(
    mgr: State<'_, SharedManager>,
    skill_id: String,
    version_id: String,
    compare_to_current: bool,
) -> Result<Vec<FileDiff>, String> {
    mgr.run(|m| m.get_skill_version_diff(&skill_id, &version_id, compare_to_current))
}

#[tauri::command]
fn restore_skill_version(
    mgr: State<'_, SharedManager>,
    skill_id: String,
    version_id: String,
) -> Result<(Skill, SkillVersion), String> {
    mgr.run(|m| m.restore_skill_version(&skill_id, &version_id))
}

#[tauri::command]
fn delete_skill_file(
    mgr: State<'_, SharedManager>,
    skill_id: String,
    relative_path: String,
) -> Result<Skill, String> {
    mgr.run(|m| m.delete_skill_file(&skill_id, &relative_path))
}

#[tauri::command]
fn revert_local_changes(mgr: State<'_, SharedManager>, skill_id: String) -> Result<Skill, String> {
    mgr.run(|m| m.revert_local_changes(&skill_id))
}

#[tauri::command]
fn local_diff(mgr: State<'_, SharedManager>, skill_id: String) -> Result<Vec<FileDiff>, String> {
    mgr.run(|m| m.local_diff(&skill_id))
}

/// Checks upstream WITHOUT holding the global Mutex so the UI stays interactive.
#[tauri::command]
async fn check_skill_update(
    mgr: State<'_, SharedManager>,
    skill_id: String,
) -> Result<UpdateCheckResult, String> {
    let shared = Arc::clone(&mgr.0);
    tokio::task::spawn_blocking(move || {
        let (skill, paths) = {
            let guard = shared.lock().map_err(map_err)?;
            (
                guard.get_skill_clone(&skill_id).map_err(map_err)?,
                guard.paths().clone(),
            )
        };
        let result = updater::check_skill_update(&skill, &paths);
        let mut guard = shared.lock().map_err(map_err)?;
        guard
            .commit_update_results(std::slice::from_ref(&result))
            .map_err(map_err)?;
        Ok(result)
    })
    .await
    .map_err(map_err)?
}

/// Checks all upstream skills WITHOUT holding the global Mutex.
#[tauri::command]
async fn check_all_updates(
    mgr: State<'_, SharedManager>,
) -> Result<Vec<UpdateCheckResult>, String> {
    let shared = Arc::clone(&mgr.0);
    tokio::task::spawn_blocking(move || {
        let (skills_snapshot, paths) = {
            let guard = shared.lock().map_err(map_err)?;
            (guard.state().skills.clone(), guard.paths().clone())
        };
        let results = check_all_skills_unlocked(skills_snapshot, &paths).map_err(map_err)?;
        let mut guard = shared.lock().map_err(map_err)?;
        guard.commit_update_results(&results).map_err(map_err)?;
        Ok(results)
    })
    .await
    .map_err(map_err)?
}

/// Applies upstream update WITHOUT holding the global Mutex during git/HTTP I/O.
#[tauri::command]
async fn apply_skill_update(
    mgr: State<'_, SharedManager>,
    skill_id: String,
) -> Result<(Skill, SyncReport), String> {
    let shared = Arc::clone(&mgr.0);
    tokio::task::spawn_blocking(move || {
        let (mut skill, paths) = {
            let guard = shared.lock().map_err(map_err)?;
            (
                guard.get_skill_clone(&skill_id).map_err(map_err)?,
                guard.paths().clone(),
            )
        };
        updater::apply_skill_update(&mut skill, &paths).map_err(map_err)?;
        let mut guard = shared.lock().map_err(map_err)?;
        guard.commit_applied_update(skill).map_err(map_err)
    })
    .await
    .map_err(map_err)?
}

#[tauri::command]
fn sync_now(mgr: State<'_, SharedManager>) -> Result<SyncReport, String> {
    mgr.run(|m| m.sync_now())
}

#[tauri::command]
async fn start_from_scratch(
    mgr: State<'_, SharedManager>,
) -> Result<(InitialBackupInfo, SyncReport), String> {
    mgr.blocking(|m| m.start_from_scratch()).await
}

#[tauri::command]
async fn restore_initial_state(mgr: State<'_, SharedManager>) -> Result<SyncReport, String> {
    mgr.blocking(|m| m.restore_initial_state()).await
}

#[tauri::command]
async fn save_setup_snapshot(
    mgr: State<'_, SharedManager>,
    name: String,
) -> Result<SetupSnapshotInfo, String> {
    mgr.blocking(move |m| m.save_setup_snapshot(name)).await
}

#[tauri::command]
async fn restore_setup_snapshot(
    mgr: State<'_, SharedManager>,
    snapshot_id: String,
) -> Result<SyncReport, String> {
    mgr.blocking(move |m| m.restore_setup_snapshot(&snapshot_id))
        .await
}

#[tauri::command]
async fn delete_setup_snapshot(
    mgr: State<'_, SharedManager>,
    snapshot_id: String,
) -> Result<(), String> {
    mgr.blocking(move |m| m.delete_setup_snapshot(&snapshot_id))
        .await
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let manager = SkillManager::new().expect("Failed to initialize ez skills manager");
    sidecar::sync_bundled_mcp_binary(manager.paths());

    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(SharedManager(Arc::new(Mutex::new(manager))))
        .invoke_handler(tauri::generate_handler![
            get_snapshot,
            create_profile,
            update_profile,
            delete_profile,
            switch_global_profile,
            switch_harness_profile,
            toggle_harness,
            add_custom_harness,
            remove_custom_harness,
            discover_unmanaged,
            import_discovered,
            inspect_git_source,
            install_git_skills_batch,
            install_skill,
            move_skill,
            move_skills_batch,
            copy_skill,
            copy_skills_batch,
            toggle_skill,
            set_skill_group,
            set_skills_group_batch,
            rename_skill_group,
            toggle_skill_group,
            remove_skill_from_harness,
            delete_skill,
            list_skill_files,
            read_skill_file,
            write_skill_file,
            list_skill_versions,
            get_skill_version_diff,
            restore_skill_version,
            delete_skill_file,
            revert_local_changes,
            local_diff,
            check_skill_update,
            check_all_updates,
            apply_skill_update,
            sync_now,
            start_from_scratch,
            restore_initial_state,
            save_setup_snapshot,
            restore_setup_snapshot,
            delete_setup_snapshot,
        ])
        .run(tauri::generate_context!())
        .expect("error while running ez skills");
}
