use ez_skills_core::store::{atomic_write_executable_file, StoragePaths};
use std::fs;

/// Sync the bundled `ez-skills-mcp` sidecar (next to the desktop executable) into
/// `~/.ez-skills/bin/ez-skills-mcp` whenever the bundled binary differs or lacks `+x`.
pub fn sync_bundled_mcp_binary(paths: &StoragePaths) {
    let Ok(exe) = std::env::current_exe() else {
        return;
    };
    let Some(exe_dir) = exe.parent() else {
        return;
    };
    let bundled = exe_dir.join(format!("ez-skills-mcp{}", std::env::consts::EXE_SUFFIX));
    if !bundled.is_file() {
        return;
    }
    let bundled_bytes = match fs::read(&bundled) {
        Ok(b) => b,
        Err(e) => {
            eprintln!("ez-skills: failed reading bundled MCP binary: {}", e);
            return;
        }
    };

    let dst = paths.mcp_binary_path();
    if let Ok(existing_bytes) = fs::read(&dst) {
        if existing_bytes == bundled_bytes {
            // Ensure executable bit is intact even if a prior run left it non-executable
            #[cfg(unix)]
            {
                use std::os::unix::fs::PermissionsExt;
                if let Ok(meta) = fs::symlink_metadata(&dst) {
                    if !meta.file_type().is_symlink() && (meta.permissions().mode() & 0o111) == 0 {
                        let _ = fs::set_permissions(&dst, fs::Permissions::from_mode(0o755));
                    }
                }
            }
            return;
        }
    }

    if let Err(e) = atomic_write_executable_file(&dst, &bundled_bytes) {
        eprintln!(
            "ez-skills: failed syncing MCP binary to {}: {}",
            dst.display(),
            e
        );
    }
}
