use ez_skills_core::installer;
use ez_skills_core::models::{InstallSkillRequest, InstallSource, SkillScope};
use ez_skills_core::skill_parser::resolve_safe_subpath;
use ez_skills_core::store::StoragePaths;
use ez_skills_core::SkillManager;
use std::fs;
use tempfile::TempDir;

fn make_test_manager() -> (TempDir, SkillManager) {
    let tmp = TempDir::new().unwrap();
    let home = tmp.path().join("home");
    let root = home.join(".ez-skills");
    fs::create_dir_all(home.join(".claude")).unwrap();
    fs::create_dir_all(home.join(".codex")).unwrap();
    let paths = StoragePaths::new(root, home);
    let mgr = SkillManager::with_paths(paths).unwrap();
    (tmp, mgr)
}

#[test]
fn test_instant_profile_switching_and_per_harness_override() {
    let (tmp, mut mgr) = make_test_manager();
    let home = tmp.path().join("home");

    let pstack_profile = mgr
        .create_profile("Poteto PStack".into(), "Git stacked PRs".into(), "purple".into())
        .unwrap();
    let emil_profile = mgr
        .create_profile("Emil Design".into(), "UI polish & craft".into(), "pink".into())
        .unwrap();

    mgr.install_skill(InstallSkillRequest {
        source: InstallSource::Custom {
            name: "PStack".into(),
            description: "Stacked diffs".into(),
            slug: Some("pstack".into()),
            content: None,
        },
        profile_id: pstack_profile.id.clone(),
        scope: SkillScope::Global,
        group: None,
    })
    .unwrap();

    mgr.install_skill(InstallSkillRequest {
        source: InstallSource::Custom {
            name: "Emil Design".into(),
            description: "Design craft".into(),
            slug: Some("emil-design".into()),
            content: None,
        },
        profile_id: emil_profile.id.clone(),
        scope: SkillScope::Global,
        group: None,
    })
    .unwrap();

    mgr.switch_global_profile(&pstack_profile.id).unwrap();
    assert!(home.join(".claude/skills/pstack/SKILL.md").exists());
    assert!(home.join(".codex/skills/pstack/SKILL.md").exists());
    assert!(!home.join(".claude/skills/emil-design").exists());

    mgr.switch_harness_profile("claude-code", Some(emil_profile.id.clone()))
        .unwrap();
    assert!(home.join(".claude/skills/emil-design/SKILL.md").exists());
    assert!(!home.join(".claude/skills/pstack").exists());
    assert!(home.join(".codex/skills/pstack/SKILL.md").exists());

    mgr.switch_harness_profile("claude-code", None).unwrap();
    assert!(home.join(".claude/skills/pstack/SKILL.md").exists());
    assert!(!home.join(".claude/skills/emil-design").exists());
}

#[test]
fn test_local_origin_update_diff_and_no_false_positive_when_locally_modified() {
    let (tmp, mut mgr) = make_test_manager();
    let src_dir = tmp.path().join("upstream-skill");
    fs::create_dir_all(&src_dir).unwrap();
    fs::write(
        src_dir.join("SKILL.md"),
        "---\nname: Craft\ndescription: v1\n---\n\nLine 1\nLine 2\n",
    )
    .unwrap();

    let (skill, _) = mgr
        .install_skill(InstallSkillRequest {
            source: InstallSource::Local {
                path: src_dir.to_string_lossy().to_string(),
            },
            profile_id: "default".into(),
            scope: SkillScope::Global,
            group: None,
        })
        .unwrap();

    assert_eq!(skill.name, "Craft");
    assert!(!skill.locally_modified);

    // Customize locally without changing upstream
    let edited = mgr
        .write_skill_file(
            &skill.id,
            "SKILL.md",
            "---\nname: Craft Custom\ndescription: v1\n---\n\nLine 1\nCustom Line\n",
        )
        .unwrap();
    assert!(edited.locally_modified);
    assert_eq!(edited.name, "Craft Custom");

    // Upstream hasn't changed -> has_update MUST be false (no false positive!)
    let check_unchanged = mgr.check_skill_update(&skill.id).unwrap();
    assert!(!check_unchanged.has_update);
    assert!(check_unchanged.locally_modified);

    // Now update upstream source
    fs::write(
        src_dir.join("SKILL.md"),
        "---\nname: Craft\ndescription: v2\n---\n\nLine 1\nLine 2\nLine 3\n",
    )
    .unwrap();

    let check = mgr.check_skill_update(&skill.id).unwrap();
    assert!(check.has_update);
    assert!(check.locally_modified);
    assert_eq!(check.files_changed, 1);
    assert!(!check.diffs[0].hunks.is_empty());

    let (updated, _) = mgr.apply_skill_update(&skill.id).unwrap();
    assert!(!updated.locally_modified);
    assert!(!updated.update_available);
    assert_eq!(updated.description, "v2");
}

#[test]
fn test_start_from_scratch_and_restore_initial_state() {
    let (tmp, mut mgr) = make_test_manager();
    let home = tmp.path().join("home");

    let unmanaged_dir = home.join(".claude/skills/my-existing-skill");
    fs::create_dir_all(&unmanaged_dir).unwrap();
    fs::write(
        unmanaged_dir.join("SKILL.md"),
        "---\nname: Existing Skill\ndescription: Pre-existing\n---\n\nHello\n",
    )
    .unwrap();

    mgr.install_skill(InstallSkillRequest {
        source: InstallSource::Custom {
            name: "Managed Skill".into(),
            description: "Managed".into(),
            slug: Some("managed-skill".into()),
            content: None,
        },
        profile_id: "default".into(),
        scope: SkillScope::Global,
        group: None,
    })
    .unwrap();

    assert_eq!(mgr.state().skills.len(), 1);
    assert_eq!(mgr.discover_unmanaged().len(), 1);
    assert!(home.join(".claude/skills/managed-skill/SKILL.md").exists());

    let (info, _) = mgr.start_from_scratch().unwrap();
    assert_eq!(info.managed_skills_count, 1);
    assert_eq!(info.discovered_skills_count, 1);
    assert_eq!(mgr.state().skills.len(), 0);
    assert_eq!(mgr.discover_unmanaged().len(), 0);
    assert!(!home.join(".claude/skills/managed-skill").exists());
    assert!(!unmanaged_dir.exists());

    mgr.restore_initial_state().unwrap();
    assert_eq!(mgr.state().skills.len(), 1);
    assert_eq!(mgr.discover_unmanaged().len(), 1);
    assert!(home.join(".claude/skills/managed-skill/SKILL.md").exists());
    assert!(unmanaged_dir.join("SKILL.md").exists());
}

#[test]
fn test_remove_skill_from_single_harness() {
    let (tmp, mut mgr) = make_test_manager();
    let home = tmp.path().join("home");

    let (skill, _) = mgr
        .install_skill(InstallSkillRequest {
            source: InstallSource::Custom {
                name: "Architect".into(),
                description: "Design".into(),
                slug: Some("architect".into()),
                content: None,
            },
            profile_id: "default".into(),
            scope: SkillScope::Global,
            group: None,
        })
        .unwrap();

    assert!(home.join(".claude/skills/architect/SKILL.md").exists());
    assert!(home.join(".codex/skills/architect/SKILL.md").exists());

    mgr.remove_skill_from_harness(&skill.id, "codex").unwrap();
    assert!(home.join(".claude/skills/architect/SKILL.md").exists());
    assert!(!home.join(".codex/skills/architect").exists());
    assert_eq!(mgr.state().skills.len(), 1);
}

#[test]
fn test_skill_version_history_diff_and_restore() {
    let (_tmp, mut mgr) = make_test_manager();
    let (skill, _) = mgr
        .install_skill(InstallSkillRequest {
            source: InstallSource::Custom {
                name: "Architect".into(),
                description: "v1".into(),
                slug: Some("architect".into()),
                content: Some("---\nname: Architect\ndescription: v1\n---\n\nOriginal\n".into()),
            },
            profile_id: "default".into(),
            scope: SkillScope::Global,
            group: None,
        })
        .unwrap();

    mgr.write_skill_file_with_message(
        &skill.id,
        "SKILL.md",
        "---\nname: Architect\ndescription: v2\n---\n\nEdited v2\n",
        Some("Add custom instructions"),
    )
    .unwrap();

    mgr.write_skill_file_with_message(
        &skill.id,
        "SKILL.md",
        "---\nname: Architect\ndescription: v3\n---\n\nEdited v3\n",
        Some("Tweak v3"),
    )
    .unwrap();

    let versions = mgr.list_skill_versions(&skill.id).unwrap();
    assert_eq!(versions.len(), 3);
    assert_eq!(versions[0].message, "Tweak v3");
    assert_eq!(versions[1].message, "Add custom instructions");

    let diffs = mgr
        .get_skill_version_diff(&skill.id, &versions[1].id, false)
        .unwrap();
    assert_eq!(diffs.len(), 1);
    assert!(diffs[0].additions > 0);

    let (restored, ver) = mgr
        .restore_skill_version(&skill.id, &versions[1].id)
        .unwrap();
    assert_eq!(restored.description, "v2");
    assert!(ver.message.contains(&versions[1].id));
    let content = mgr.read_skill_file(&skill.id, "SKILL.md").unwrap();
    assert!(content.contains("Edited v2"));
    assert_eq!(mgr.list_skill_versions(&skill.id).unwrap().len(), 4);
}

#[test]
fn test_save_and_restore_named_setup_snapshot() {
    let (tmp, mut mgr) = make_test_manager();
    let home = tmp.path().join("home");

    mgr.install_skill(InstallSkillRequest {
        source: InstallSource::Custom {
            name: "Work Skill".into(),
            description: "Work".into(),
            slug: Some("work-skill".into()),
            content: None,
        },
        profile_id: "default".into(),
        scope: SkillScope::Global,
        group: None,
    })
    .unwrap();

    let snap = mgr.save_setup_snapshot("Work Setup".into()).unwrap();
    assert_eq!(snap.name, "Work Setup");
    assert_eq!(snap.managed_skills_count, 1);

    mgr.start_from_scratch().unwrap();
    assert_eq!(mgr.state().skills.len(), 0);
    assert!(!home.join(".claude/skills/work-skill").exists());

    mgr.restore_setup_snapshot(&snap.id).unwrap();
    assert_eq!(mgr.state().skills.len(), 1);
    assert!(home.join(".claude/skills/work-skill/SKILL.md").exists());

    mgr.delete_setup_snapshot(&snap.id).unwrap();
    assert!(mgr.snapshot().unwrap().saved_snapshots.is_empty());
}

#[test]
fn test_skill_grouping_folders_and_batch_ops() {
    let (_tmp, mut mgr) = make_test_manager();
    let (s1, _) = mgr
        .install_skill(InstallSkillRequest {
            source: InstallSource::Custom {
                name: "Thermos".into(),
                description: "".into(),
                slug: Some("thermos".into()),
                content: None,
            },
            profile_id: "default".into(),
            scope: SkillScope::Global,
            group: None,
        })
        .unwrap();
    let (s2, _) = mgr
        .install_skill(InstallSkillRequest {
            source: InstallSource::Custom {
                name: "Thermo Review".into(),
                description: "".into(),
                slug: Some("thermo-review".into()),
                content: None,
            },
            profile_id: "default".into(),
            scope: SkillScope::Global,
            group: None,
        })
        .unwrap();

    let batch = mgr
        .set_skills_group_batch(&[s1.id.clone(), s2.id.clone()], Some("Thermos".into()))
        .unwrap();
    assert_eq!(batch.len(), 2);
    assert!(batch.iter().all(|s| s.group.as_deref() == Some("Thermos")));

    let moved = mgr
        .rename_skill_group("default", "Thermos", Some("Code Review".into()))
        .unwrap();
    assert_eq!(moved, 2);

    mgr.toggle_skill_group("default", "Code Review", false)
        .unwrap();
    assert!(mgr.state().skills.iter().all(|s| !s.enabled));
}

#[test]
fn test_parse_git_shorthand_and_security_blocks() {
    let spec = installer::parse_git_source("poteto/pstack", None, None).unwrap();
    assert_eq!(spec.repo_url, "https://github.com/poteto/pstack.git");
    assert_eq!(spec.display_repo, "poteto/pstack");

    // Block file:// and leading dash argument injection
    assert!(installer::parse_git_source("file:///etc/passwd", None, None).is_err());
    assert!(installer::parse_git_source("--upload-pack=evil", None, None).is_err());
    assert!(installer::parse_git_source("poteto/pstack", Some("-evil"), None).is_err());
}

#[test]
fn test_security_blocks_traversal_and_symlink_exfiltration() {
    let (tmp, mut mgr) = make_test_manager();

    // 1. Subpath traversal blocked
    let repo_dir = tmp.path().join("repo");
    fs::create_dir_all(&repo_dir).unwrap();
    assert!(resolve_safe_subpath(&repo_dir, "../../etc").is_err());

    // 2. Snapshot ID path traversal blocked
    assert!(mgr.delete_setup_snapshot("../../home").is_err());
    assert!(mgr.restore_setup_snapshot("../initial").is_err());

    // 3. Dangerous custom harness path (~) blocked
    assert!(mgr.add_custom_harness("Bad".into(), "~".into()).is_err());

    // 4. Symlink inside local skill is NOT dereferenced into vault
    #[cfg(unix)]
    {
        let secret = tmp.path().join("secret.txt");
        fs::write(&secret, "TOP_SECRET").unwrap();
        let evil_skill = tmp.path().join("evil-skill");
        fs::create_dir_all(&evil_skill).unwrap();
        fs::write(evil_skill.join("SKILL.md"), "# Evil\n").unwrap();
        std::os::unix::fs::symlink(&secret, evil_skill.join("leaked.txt")).unwrap();

        let (skill, _) = mgr
            .install_skill(InstallSkillRequest {
                source: InstallSource::Local {
                    path: evil_skill.to_string_lossy().to_string(),
                },
                profile_id: "default".into(),
                scope: SkillScope::Global,
                group: None,
            })
            .unwrap();
        assert!(!mgr.paths().skill_vault_dir(&skill.id).join("leaked.txt").exists());
    }
}

#[test]
fn test_copy_skill_deduplicates_slug_and_initializes_history() {
    let (_tmp, mut mgr) = make_test_manager();
    let (s1, _) = mgr
        .install_skill(InstallSkillRequest {
            source: InstallSource::Custom {
                name: "Craft".into(),
                description: "v1".into(),
                slug: Some("craft".into()),
                content: None,
            },
            profile_id: "default".into(),
            scope: SkillScope::Global,
            group: None,
        })
        .unwrap();

    let (copy, _) = mgr.copy_skill(&s1.id, "default".into(), None).unwrap();
    assert_ne!(copy.slug, s1.slug);
    assert_eq!(copy.slug, "craft-2");
    assert_eq!(mgr.list_skill_versions(&copy.id).unwrap().len(), 1);
}
