use crate::models::Harness;
use std::path::{Path, PathBuf};

struct BuiltinHarnessSpec {
    id: &'static str,
    name: &'static str,
    detect_rel: &'static str,
    skills_rel: &'static str,
}

const BUILTIN_HARNESSES: &[BuiltinHarnessSpec] = &[
    BuiltinHarnessSpec {
        id: "claude-code",
        name: "Claude Code",
        detect_rel: ".claude",
        skills_rel: ".claude/skills",
    },
    BuiltinHarnessSpec {
        id: "codex",
        name: "Codex",
        detect_rel: ".codex",
        skills_rel: ".codex/skills",
    },
    BuiltinHarnessSpec {
        id: "cursor",
        name: "Cursor",
        detect_rel: ".cursor",
        skills_rel: ".cursor/skills",
    },
    BuiltinHarnessSpec {
        id: "opencode",
        name: "OpenCode",
        detect_rel: ".config/opencode",
        skills_rel: ".config/opencode/skills",
    },
    BuiltinHarnessSpec {
        id: "antigravity",
        name: "Antigravity",
        detect_rel: ".gemini",
        skills_rel: ".gemini/antigravity/skills",
    },
    BuiltinHarnessSpec {
        id: "agents",
        name: "Shared Agents",
        detect_rel: ".agents",
        skills_rel: ".agents/skills",
    },
    BuiltinHarnessSpec {
        id: "windsurf",
        name: "Windsurf",
        detect_rel: ".codeium/windsurf",
        skills_rel: ".codeium/windsurf/skills",
    },
    BuiltinHarnessSpec {
        id: "cline",
        name: "Cline",
        detect_rel: ".cline",
        skills_rel: ".cline/skills",
    },
    BuiltinHarnessSpec {
        id: "roo-code",
        name: "Roo Code",
        detect_rel: ".roo",
        skills_rel: ".roo/skills",
    },
    BuiltinHarnessSpec {
        id: "goose",
        name: "Goose",
        detect_rel: ".config/goose",
        skills_rel: ".config/goose/skills",
    },
];

pub fn expand_tilde(path: &str, home: &Path) -> PathBuf {
    if let Some(rest) = path.strip_prefix("~/") {
        home.join(rest)
    } else if path == "~" {
        home.to_path_buf()
    } else {
        PathBuf::from(path)
    }
}

pub fn default_harnesses(home: &Path) -> Vec<Harness> {
    BUILTIN_HARNESSES
        .iter()
        .map(|spec| {
            let detect_dir = home.join(spec.detect_rel);
            let skills_dir = home.join(spec.skills_rel);
            let installed = detect_dir.exists() || skills_dir.exists();
            Harness {
                id: spec.id.to_string(),
                name: spec.name.to_string(),
                skills_dir: skills_dir.to_string_lossy().to_string(),
                detect_dir: detect_dir.to_string_lossy().to_string(),
                installed,
                enabled: installed,
                custom: false,
            }
        })
        .collect()
}

pub fn refresh_harness_detection(harnesses: &mut Vec<Harness>, home: &Path) {
    // Update existing harnesses' installed flags
    for h in harnesses.iter_mut() {
        let detect_path = expand_tilde(&h.detect_dir, home);
        let skills_path = expand_tilde(&h.skills_dir, home);
        h.installed = detect_path.exists() || skills_path.exists();
    }

    // Add any newly introduced builtin harnesses not yet in state
    for spec in BUILTIN_HARNESSES {
        if !harnesses.iter().any(|h| h.id == spec.id) {
            let detect_dir = home.join(spec.detect_rel);
            let skills_dir = home.join(spec.skills_rel);
            let installed = detect_dir.exists() || skills_dir.exists();
            harnesses.push(Harness {
                id: spec.id.to_string(),
                name: spec.name.to_string(),
                skills_dir: skills_dir.to_string_lossy().to_string(),
                detect_dir: detect_dir.to_string_lossy().to_string(),
                installed,
                enabled: installed,
                custom: false,
            });
        }
    }
}
