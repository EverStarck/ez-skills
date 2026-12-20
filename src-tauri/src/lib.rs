use ez_skills_core::models::{
    DiscoveredSkill, FileDiff, GitInspectResult, Harness, InitialBackupInfo,
    InstallGitBatchRequest, InstallSkillRequest, Profile, SetupSnapshotInfo, Skill,
    SkillFileEntry, SkillScope, SkillVersion, StateSnapshot, SyncReport, UpdateCheckResult,
};
use ez_skills_core::SkillManager;
use std::sync::{Arc, Mutex};
use tauri::State;

struct SharedManager(Arc<Mutex<SkillManager>>);

fn map_err(e: impl std::fmt::Display) -> String {
    e.to_string()
}

#[tauri::command]
fn get_snapshot(mgr: State<'_, SharedManager>) -> Result<StateSnapshot, String> {
    let mut guard = mgr.0.lock().map_err(map_err)?;
    guard.snapshot().map_err(map_err)
}

#[tauri::command]
fn create_profile(
    mgr: State<'_, SharedManager>,
    name: String,
    description: String,
    color: String,
) -> Result<Profile, String> {
    let mut guard = mgr.0.lock().map_err(map_err)?;
    guard.create_profile(name, description, color).map_err(map_err)
}

#[tauri::command]
fn update_profile(
    mgr: State<'_, SharedManager>,
    profile_id: String,
    name: String,
    description: String,
    color: String,
) -> Result<Profile, String> {
    let mut guard = mgr.0.lock().map_err(map_err)?;
    guard
        .update_profile(&profile_id, name, description, color)
        .map_err(map_err)
}

#[tauri::command]
fn delete_profile(mgr: State<'_, SharedManager>, profile_id: String) -> Result<SyncReport, String> {
    let mut guard = mgr.0.lock().map_err(map_err)?;
    guard.delete_profile(&profile_id).map_err(map_err)
}

#[tauri::command]
fn switch_global_profile(
    mgr: State<'_, SharedManager>,
    profile_id: String,
) -> Result<SyncReport, String> {
    let mut guard = mgr.0.lock().map_err(map_err)?;
    guard.switch_global_profile(&profile_id).map_err(map_err)
}

#[tauri::command]
fn switch_harness_profile(
    mgr: State<'_, SharedManager>,
    harness_id: String,
    profile_id: Option<String>,
) -> Result<SyncReport, String> {
    let mut guard = mgr.0.lock().map_err(map_err)?;
    guard
        .switch_harness_profile(&harness_id, profile_id)
        .map_err(map_err)
}

#[tauri::command]
fn toggle_harness(
    mgr: State<'_, SharedManager>,
    harness_id: String,
    enabled: bool,
) -> Result<SyncReport, String> {
    let mut guard = mgr.0.lock().map_err(map_err)?;
    guard.toggle_harness(&harness_id, enabled).map_err(map_err)
}

#[tauri::command]
fn add_custom_harness(
    mgr: State<'_, SharedManager>,
    name: String,
    skills_dir: String,
) -> Result<(Harness, SyncReport), String> {
    let mut guard = mgr.0.lock().map_err(map_err)?;
    guard.add_custom_harness(name, skills_dir).map_err(map_err)
}

#[tauri::command]
fn remove_custom_harness(
    mgr: State<'_, SharedManager>,
    harness_id: String,
) -> Result<SyncReport, String> {
    let mut guard = mgr.0.lock().map_err(map_err)?;
    guard.remove_custom_harness(&harness_id).map_err(map_err)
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
    let mut guard = mgr.0.lock().map_err(map_err)?;
    guard
        .import_discovered(path, slug, profile_id, scope, replace_original)
        .map_err(map_err)
}

#[tauri::command]
async fn inspect_git_source(
    mgr: State<'_, SharedManager>,
    source: String,
    branch: Option<String>,
) -> Result<GitInspectResult, String> {
    let shared = Arc::clone(&mgr.0);
    tokio::task::spawn_blocking(move || {
        let mut guard = shared.lock().map_err(map_err)?;
        guard
            .inspect_git_source(&source, branch.as_deref())
            .map_err(map_err)
    })
    .await
    .map_err(map_err)?
}

#[tauri::command]
async fn install_git_skills_batch(
    mgr: State<'_, SharedManager>,
    request: InstallGitBatchRequest,
) -> Result<(Vec<Skill>, SyncReport), String> {
    let shared = Arc::clone(&mgr.0);
    tokio::task::spawn_blocking(move || {
        let mut guard = shared.lock().map_err(map_err)?;
        guard.install_git_skills_batch(request).map_err(map_err)
    })
    .await
    .map_err(map_err)?
}

#[tauri::command]
async fn install_skill(
    mgr: State<'_, SharedManager>,
    request: InstallSkillRequest,
) -> Result<(Skill, SyncReport), String> {
    let shared = Arc::clone(&mgr.0);
    tokio::task::spawn_blocking(move || {
        let mut guard = shared.lock().map_err(map_err)?;
        guard.install_skill(request).map_err(map_err)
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
    let mut guard = mgr.0.lock().map_err(map_err)?;
    guard
        .move_skill(&skill_id, target_profile_id, target_scope)
        .map_err(map_err)
}

#[tauri::command]
fn copy_skill(
    mgr: State<'_, SharedManager>,
    skill_id: String,
    target_profile_id: String,
    target_scope: Option<SkillScope>,
) -> Result<(Skill, SyncReport), String> {
    let mut guard = mgr.0.lock().map_err(map_err)?;
    guard
        .copy_skill(&skill_id, target_profile_id, target_scope)
        .map_err(map_err)
}

#[tauri::command]
fn toggle_skill(
    mgr: State<'_, SharedManager>,
    skill_id: String,
    enabled: bool,
) -> Result<(Skill, SyncReport), String> {
    let mut guard = mgr.0.lock().map_err(map_err)?;
    guard.toggle_skill(&skill_id, enabled).map_err(map_err)
}

#[tauri::command]
fn set_skill_group(
    mgr: State<'_, SharedManager>,
    skill_id: String,
    group: Option<String>,
) -> Result<Skill, String> {
    let mut guard = mgr.0.lock().map_err(map_err)?;
    guard.set_skill_group(&skill_id, group).map_err(map_err)
}

#[tauri::command]
fn rename_skill_group(
    mgr: State<'_, SharedManager>,
    profile_id: String,
    old_group: String,
    new_group: Option<String>,
) -> Result<usize, String> {
    let mut guard = mgr.0.lock().map_err(map_err)?;
    guard
        .rename_skill_group(&profile_id, &old_group, new_group)
        .map_err(map_err)
}

#[tauri::command]
fn toggle_skill_group(
    mgr: State<'_, SharedManager>,
    profile_id: String,
    group: String,
    enabled: bool,
) -> Result<SyncReport, String> {
    let mut guard = mgr.0.lock().map_err(map_err)?;
    guard
        .toggle_skill_group(&profile_id, &group, enabled)
        .map_err(map_err)
}

#[tauri::command]
fn remove_skill_from_harness(
    mgr: State<'_, SharedManager>,
    skill_id: String,
    harness_id: String,
) -> Result<(Skill, SyncReport), String> {
    let mut guard = mgr.0.lock().map_err(map_err)?;
    guard
        .remove_skill_from_harness(&skill_id, &harness_id)
        .map_err(map_err)
}

#[tauri::command]
fn delete_skill(mgr: State<'_, SharedManager>, skill_id: String) -> Result<SyncReport, String> {
    let mut guard = mgr.0.lock().map_err(map_err)?;
    guard.delete_skill(&skill_id).map_err(map_err)
}

#[tauri::command]
fn list_skill_files(
    mgr: State<'_, SharedManager>,
    skill_id: String,
) -> Result<Vec<SkillFileEntry>, String> {
    let guard = mgr.0.lock().map_err(map_err)?;
    guard.list_skill_files(&skill_id).map_err(map_err)
}

#[tauri::command]
fn read_skill_file(
    mgr: State<'_, SharedManager>,
    skill_id: String,
    relative_path: String,
) -> Result<String, String> {
    let guard = mgr.0.lock().map_err(map_err)?;
    guard
        .read_skill_file(&skill_id, &relative_path)
        .map_err(map_err)
}

#[tauri::command]
fn write_skill_file(
    mgr: State<'_, SharedManager>,
    skill_id: String,
    relative_path: String,
    content: String,
    commit_message: Option<String>,
) -> Result<Skill, String> {
    let mut guard = mgr.0.lock().map_err(map_err)?;
    guard
        .write_skill_file_with_message(&skill_id, &relative_path, &content, commit_message.as_deref())
        .map_err(map_err)
}

#[tauri::command]
fn list_skill_versions(
    mgr: State<'_, SharedManager>,
    skill_id: String,
) -> Result<Vec<SkillVersion>, String> {
    let guard = mgr.0.lock().map_err(map_err)?;
    guard.list_skill_versions(&skill_id).map_err(map_err)
}

#[tauri::command]
fn get_skill_version_diff(
    mgr: State<'_, SharedManager>,
    skill_id: String,
    version_id: String,
    compare_to_current: bool,
) -> Result<Vec<FileDiff>, String> {
    let guard = mgr.0.lock().map_err(map_err)?;
    guard
        .get_skill_version_diff(&skill_id, &version_id, compare_to_current)
        .map_err(map_err)
}

#[tauri::command]
fn restore_skill_version(
    mgr: State<'_, SharedManager>,
    skill_id: String,
    version_id: String,
) -> Result<(Skill, SkillVersion), String> {
    let mut guard = mgr.0.lock().map_err(map_err)?;
    guard
        .restore_skill_version(&skill_id, &version_id)
        .map_err(map_err)
}

#[tauri::command]
fn delete_skill_file(
    mgr: State<'_, SharedManager>,
    skill_id: String,
    relative_path: String,
) -> Result<Skill, String> {
    let mut guard = mgr.0.lock().map_err(map_err)?;
    guard
        .delete_skill_file(&skill_id, &relative_path)
        .map_err(map_err)
}

#[tauri::command]
fn revert_local_changes(mgr: State<'_, SharedManager>, skill_id: String) -> Result<Skill, String> {
    let mut guard = mgr.0.lock().map_err(map_err)?;
    guard.revert_local_changes(&skill_id).map_err(map_err)
}

#[tauri::command]
fn local_diff(mgr: State<'_, SharedManager>, skill_id: String) -> Result<Vec<FileDiff>, String> {
    let guard = mgr.0.lock().map_err(map_err)?;
    guard.local_diff(&skill_id).map_err(map_err)
}

#[tauri::command]
async fn check_skill_update(
    mgr: State<'_, SharedManager>,
    skill_id: String,
) -> Result<UpdateCheckResult, String> {
    let shared = Arc::clone(&mgr.0);
    tokio::task::spawn_blocking(move || {
        let mut guard = shared.lock().map_err(map_err)?;
        guard.check_skill_update(&skill_id).map_err(map_err)
    })
    .await
    .map_err(map_err)?
}

#[tauri::command]
async fn check_all_updates(
    mgr: State<'_, SharedManager>,
) -> Result<Vec<UpdateCheckResult>, String> {
    let shared = Arc::clone(&mgr.0);
    tokio::task::spawn_blocking(move || {
        let mut guard = shared.lock().map_err(map_err)?;
        guard.check_all_updates().map_err(map_err)
    })
    .await
    .map_err(map_err)?
}

#[tauri::command]
async fn apply_skill_update(
    mgr: State<'_, SharedManager>,
    skill_id: String,
) -> Result<(Skill, SyncReport), String> {
    let shared = Arc::clone(&mgr.0);
    tokio::task::spawn_blocking(move || {
        let mut guard = shared.lock().map_err(map_err)?;
        guard.apply_skill_update(&skill_id).map_err(map_err)
    })
    .await
    .map_err(map_err)?
}

#[tauri::command]
fn sync_now(mgr: State<'_, SharedManager>) -> Result<SyncReport, String> {
    let mut guard = mgr.0.lock().map_err(map_err)?;
    guard.sync_now().map_err(map_err)
}

#[tauri::command]
fn start_from_scratch(
    mgr: State<'_, SharedManager>,
) -> Result<(InitialBackupInfo, SyncReport), String> {
    let mut guard = mgr.0.lock().map_err(map_err)?;
    guard.start_from_scratch().map_err(map_err)
}

#[tauri::command]
fn restore_initial_state(mgr: State<'_, SharedManager>) -> Result<SyncReport, String> {
    let mut guard = mgr.0.lock().map_err(map_err)?;
    guard.restore_initial_state().map_err(map_err)
}

#[tauri::command]
fn save_setup_snapshot(
    mgr: State<'_, SharedManager>,
    name: String,
) -> Result<SetupSnapshotInfo, String> {
    let guard = mgr.0.lock().map_err(map_err)?;
    guard.save_setup_snapshot(name).map_err(map_err)
}

#[tauri::command]
fn restore_setup_snapshot(
    mgr: State<'_, SharedManager>,
    snapshot_id: String,
) -> Result<SyncReport, String> {
    let mut guard = mgr.0.lock().map_err(map_err)?;
    guard.restore_setup_snapshot(&snapshot_id).map_err(map_err)
}

#[tauri::command]
fn delete_setup_snapshot(
    mgr: State<'_, SharedManager>,
    snapshot_id: String,
) -> Result<(), String> {
    let guard = mgr.0.lock().map_err(map_err)?;
    guard.delete_setup_snapshot(&snapshot_id).map_err(map_err)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let manager = SkillManager::new().expect("Failed to initialize ez skills manager");
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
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
            copy_skill,
            toggle_skill,
            set_skill_group,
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
