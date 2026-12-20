use ez_skills_core::models::SkillScope;
use ez_skills_core::SkillManager;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::io::{self, BufRead, Write};

const PROTOCOL_VERSION: &str = "2024-11-05";

#[derive(Debug, Deserialize)]
struct JsonRpcRequest {
    #[allow(dead_code)]
    jsonrpc: Option<String>,
    id: Option<Value>,
    method: String,
    #[serde(default)]
    params: Value,
}

#[derive(Debug, Serialize)]
struct JsonRpcResponse {
    jsonrpc: &'static str,
    id: Value,
    #[serde(skip_serializing_if = "Option::is_none")]
    result: Option<Value>,
    #[serde(skip_serializing_if = "Option::is_none")]
    error: Option<JsonRpcError>,
}

#[derive(Debug, Serialize)]
struct JsonRpcError {
    code: i64,
    message: String,
}

fn main() {
    let stdin = io::stdin();
    let stdout = io::stdout();
    let mut out = stdout.lock();

    for line in stdin.lock().lines() {
        let Ok(line) = line else { break };
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }

        let req: JsonRpcRequest = match serde_json::from_str(trimmed) {
            Ok(r) => r,
            Err(e) => {
                let resp = JsonRpcResponse {
                    jsonrpc: "2.0",
                    id: Value::Null,
                    result: None,
                    error: Some(JsonRpcError {
                        code: -32700,
                        message: format!("Parse error: {}", e),
                    }),
                };
                let _ = write_json(&mut out, &resp);
                continue;
            }
        };

        let Some(id) = req.id else {
            continue;
        };

        let resp = match handle_request(&req.method, &req.params) {
            Ok(result) => JsonRpcResponse {
                jsonrpc: "2.0",
                id,
                result: Some(result),
                error: None,
            },
            Err((code, message)) => JsonRpcResponse {
                jsonrpc: "2.0",
                id,
                result: None,
                error: Some(JsonRpcError { code, message }),
            },
        };

        if write_json(&mut out, &resp).is_err() {
            break;
        }
    }
}

fn write_json(out: &mut impl Write, val: &impl Serialize) -> io::Result<()> {
    serde_json::to_writer(&mut *out, val)?;
    out.write_all(b"\n")?;
    out.flush()
}

fn to_pretty_json(val: &impl Serialize) -> Result<String, String> {
    serde_json::to_string_pretty(val).map_err(|e| e.to_string())
}

fn handle_request(method: &str, params: &Value) -> Result<Value, (i64, String)> {
    match method {
        "initialize" => Ok(json!({
            "protocolVersion": PROTOCOL_VERSION,
            "capabilities": { "tools": {} },
            "serverInfo": {
                "name": "ez-skills",
                "version": env!("CARGO_PKG_VERSION")
            }
        })),

        "ping" => Ok(json!({})),

        "tools/list" => Ok(json!({ "tools": tool_definitions() })),

        "tools/call" => {
            let name = params
                .get("name")
                .and_then(|v| v.as_str())
                .ok_or((-32602, "Missing tool name".to_string()))?;
            let args = params.get("arguments").cloned().unwrap_or_else(|| json!({}));

            match dispatch_tool(name, &args) {
                Ok(text) => Ok(json!({
                    "content": [{ "type": "text", "text": text }],
                    "isError": false
                })),
                Err(err) => Ok(json!({
                    "content": [{ "type": "text", "text": format!("Error: {}", err) }],
                    "isError": true
                })),
            }
        }

        other => Err((-32601, format!("Method not found: {}", other))),
    }
}

fn tool_definitions() -> Value {
    json!([
        {
            "name": "list_profiles",
            "description": "List all ez skills profiles, which profile is active globally, and any per-harness profile overrides.",
            "inputSchema": { "type": "object", "properties": {} }
        },
        {
            "name": "list_harnesses",
            "description": "List all detected and configured AI harnesses (Claude Code, Codex, Cursor, OpenCode, Antigravity, etc.) and their skills directories.",
            "inputSchema": { "type": "object", "properties": {} }
        },
        {
            "name": "list_skills",
            "description": "List installed skills in ez skills, optionally filtered by profile name/id or harness id.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "profile": { "type": "string", "description": "Optional profile name or id" },
                    "harness": { "type": "string", "description": "Optional harness id or name" }
                }
            }
        },
        {
            "name": "install_skill",
            "description": "Install an AI skill into ez skills from a GitHub/Git URL (supports owner/repo, tree/blob URLs including SKILL.md links) or public HTTPS raw URL, and immediately symlink it into target harnesses.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "source": {
                        "type": "string",
                        "description": "GitHub shorthand (owner/repo), GitHub URL (including /tree/... or /blob/.../SKILL.md), Git URL, or public HTTPS raw URL"
                    },
                    "profile": {
                        "type": "string",
                        "description": "Target profile name or id (defaults to active global profile)"
                    },
                    "harnesses": {
                        "type": "array",
                        "items": { "type": "string" },
                        "description": "Optional list of harness ids/names (e.g. ['claude-code', 'codex']). Omit or pass ['all'] for Global (all enabled harnesses)."
                    },
                    "branch": { "type": "string", "description": "Optional git branch/tag" },
                    "subpath": { "type": "string", "description": "Optional subpath inside git repo" }
                },
                "required": ["source"]
            }
        },
        {
            "name": "switch_profile",
            "description": "Instantly switch the active skill profile globally or for a specific AI harness.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "profile": {
                        "type": "string",
                        "description": "Profile name or id to activate (or 'global' when clearing a harness override)"
                    },
                    "harness": {
                        "type": "string",
                        "description": "Optional harness id/name to override. Omit to switch globally."
                    }
                },
                "required": ["profile"]
            }
        },
        {
            "name": "create_profile",
            "description": "Create a new ez skills profile.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "name": { "type": "string" },
                    "description": { "type": "string" }
                },
                "required": ["name"]
            }
        },
        {
            "name": "delete_skill",
            "description": "Delete a skill from its profile & vault, or remove it from a single harness only.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "skill": { "type": "string", "description": "Skill id, slug, or name" },
                    "profile": { "type": "string", "description": "Optional profile name or id to disambiguate skills with the same slug" },
                    "harnessOnly": { "type": "string", "description": "Optional harness id/name to unlink from only, keeping the skill in the profile and other harnesses" }
                },
                "required": ["skill"]
            }
        },
        {
            "name": "check_updates",
            "description": "Check installed skills against their saved origin (Git/URL/Local) for upstream updates and diffs.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "skill": { "type": "string", "description": "Optional skill id, slug, or name. Omit to check all skills." },
                    "profile": { "type": "string", "description": "Optional profile name or id to disambiguate skills" }
                }
            }
        },
        {
            "name": "apply_update",
            "description": "Apply the latest upstream update to an installed skill.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "skill": { "type": "string", "description": "Skill id, slug, or name" },
                    "profile": { "type": "string", "description": "Optional profile name or id to disambiguate skills" }
                },
                "required": ["skill"]
            }
        }
    ])
}

fn dispatch_tool(name: &str, args: &Value) -> Result<String, String> {
    let mut mgr = SkillManager::new().map_err(|e| e.to_string())?;

    match name {
        "list_profiles" => {
            let snap = mgr.snapshot().map_err(|e| e.to_string())?;
            let out = json!({
                "activeGlobalProfileId": snap.state.active_global_profile_id,
                "harnessProfileOverrides": snap.state.harness_profile_overrides,
                "profiles": snap.state.profiles.iter().map(|p| {
                    let count = snap.state.skills.iter().filter(|s| s.profile_id == p.id).count();
                    json!({
                        "id": p.id,
                        "name": p.name,
                        "description": p.description,
                        "skillsCount": count,
                    })
                }).collect::<Vec<_>>()
            });
            to_pretty_json(&out)
        }

        "list_harnesses" => {
            let snap = mgr.snapshot().map_err(|e| e.to_string())?;
            let out: Vec<Value> = snap
                .state
                .harnesses
                .iter()
                .map(|h| {
                    let eff_profile = snap
                        .state
                        .harness_profile_overrides
                        .get(&h.id)
                        .unwrap_or(&snap.state.active_global_profile_id);
                    json!({
                        "id": h.id,
                        "name": h.name,
                        "skillsDir": h.skills_dir,
                        "installed": h.installed,
                        "enabled": h.enabled,
                        "effectiveProfileId": eff_profile,
                    })
                })
                .collect();
            to_pretty_json(&out)
        }

        "list_skills" => {
            let snap = mgr.snapshot().map_err(|e| e.to_string())?;
            let resolved_profile = match args.get("profile").and_then(|v| v.as_str()) {
                Some(q) if !q.trim().is_empty() => Some(
                    snap.state
                        .resolve_profile_id(q)
                        .ok_or_else(|| format!("Profile '{}' not found", q))?,
                ),
                _ => None,
            };
            let resolved_harness = match args.get("harness").and_then(|v| v.as_str()) {
                Some(q) if !q.trim().is_empty() => Some(
                    snap.state
                        .resolve_harness_id(q)
                        .ok_or_else(|| format!("Harness '{}' not found", q))?,
                ),
                _ => None,
            };

            let skills: Vec<Value> = snap
                .state
                .skills
                .iter()
                .filter(|s| {
                    resolved_profile
                        .as_ref()
                        .map(|pid| &s.profile_id == pid)
                        .unwrap_or(true)
                        && resolved_harness
                            .as_ref()
                            .map(|hid| s.scope.matches_harness(hid))
                            .unwrap_or(true)
                })
                .map(|s| {
                    json!({
                        "id": s.id,
                        "slug": s.slug,
                        "name": s.name,
                        "description": s.description,
                        "profileId": s.profile_id,
                        "group": s.group,
                        "scope": s.scope,
                        "enabled": s.enabled,
                        "origin": s.origin,
                        "locallyModified": s.locally_modified,
                        "updateAvailable": s.update_available,
                    })
                })
                .collect();
            to_pretty_json(&skills)
        }

        "install_skill" => {
            let source_raw = args
                .get("source")
                .and_then(|v| v.as_str())
                .ok_or("Missing 'source'")?
                .trim();
            let profile_id = match args.get("profile").and_then(|v| v.as_str()) {
                Some(p) if !p.trim().is_empty() => mgr
                    .state()
                    .resolve_profile_id(p)
                    .ok_or_else(|| format!("Profile '{}' not found", p))?,
                _ => mgr.state().active_global_profile_id.clone(),
            };
            let scope = parse_scope(&mgr, args.get("harnesses"))?;
            let branch = args.get("branch").and_then(|v| v.as_str()).map(String::from);
            let subpath = args.get("subpath").and_then(|v| v.as_str()).map(String::from);

            let (installed, skipped, report) = mgr
                .resolve_and_install_source(source_raw, profile_id, scope, branch, subpath, false)
                .map_err(|e| e.to_string())?;

            to_pretty_json(&json!({
                "installed": installed.iter().map(|s| json!({
                    "id": s.id,
                    "slug": s.slug,
                    "name": s.name,
                    "description": s.description,
                    "profileId": s.profile_id,
                    "scope": s.scope,
                    "origin": s.origin,
                })).collect::<Vec<_>>(),
                "skippedExisting": skipped,
                "sync": report
            }))
        }

        "switch_profile" => {
            let profile_arg = args
                .get("profile")
                .and_then(|v| v.as_str())
                .ok_or("Missing 'profile'")?;
            if let Some(h) = args.get("harness").and_then(|v| v.as_str()) {
                let hid = mgr
                    .state()
                    .resolve_harness_id(h)
                    .ok_or_else(|| format!("Harness '{}' not found", h))?;
                let pid_opt = if profile_arg.eq_ignore_ascii_case("global") {
                    None
                } else {
                    Some(
                        mgr.state()
                            .resolve_profile_id(profile_arg)
                            .ok_or_else(|| format!("Profile '{}' not found", profile_arg))?,
                    )
                };
                let report = mgr
                    .switch_harness_profile(&hid, pid_opt)
                    .map_err(|e| e.to_string())?;
                to_pretty_json(&report)
            } else {
                let pid = mgr
                    .state()
                    .resolve_profile_id(profile_arg)
                    .ok_or_else(|| format!("Profile '{}' not found", profile_arg))?;
                let report = mgr
                    .switch_global_profile(&pid)
                    .map_err(|e| e.to_string())?;
                to_pretty_json(&report)
            }
        }

        "create_profile" => {
            let name = args
                .get("name")
                .and_then(|v| v.as_str())
                .ok_or("Missing 'name'")?
                .to_string();
            let description = args
                .get("description")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .to_string();
            let profile = mgr
                .create_profile(name, description, "blue".to_string())
                .map_err(|e| e.to_string())?;
            to_pretty_json(&profile)
        }

        "delete_skill" => {
            let skill_q = args
                .get("skill")
                .and_then(|v| v.as_str())
                .ok_or("Missing 'skill'")?;
            let profile_filter = args.get("profile").and_then(|v| v.as_str());
            let skill_id = mgr
                .state()
                .resolve_skill_id(skill_q, profile_filter)
                .map_err(|e| e.to_string())?;

            if let Some(h) = args.get("harnessOnly").and_then(|v| v.as_str()) {
                let hid = mgr
                    .state()
                    .resolve_harness_id(h)
                    .ok_or_else(|| format!("Harness '{}' not found", h))?;
                let (skill, report) = mgr
                    .remove_skill_from_harness(&skill_id, &hid)
                    .map_err(|e| e.to_string())?;
                to_pretty_json(&json!({
                    "removedFromHarness": hid,
                    "skill": skill.name,
                    "sync": report
                }))
            } else {
                let report = mgr.delete_skill(&skill_id).map_err(|e| e.to_string())?;
                to_pretty_json(&report)
            }
        }

        "check_updates" => {
            if let Some(skill_q) = args.get("skill").and_then(|v| v.as_str()) {
                let profile_filter = args.get("profile").and_then(|v| v.as_str());
                let skill_id = mgr
                    .state()
                    .resolve_skill_id(skill_q, profile_filter)
                    .map_err(|e| e.to_string())?;
                let res = mgr
                    .check_skill_update(&skill_id)
                    .map_err(|e| e.to_string())?;
                to_pretty_json(&res)
            } else {
                let results = mgr.check_all_updates().map_err(|e| e.to_string())?;
                to_pretty_json(&results)
            }
        }

        "apply_update" => {
            let skill_q = args
                .get("skill")
                .and_then(|v| v.as_str())
                .ok_or("Missing 'skill'")?;
            let profile_filter = args.get("profile").and_then(|v| v.as_str());
            let skill_id = mgr
                .state()
                .resolve_skill_id(skill_q, profile_filter)
                .map_err(|e| e.to_string())?;
            let (skill, report) = mgr
                .apply_skill_update(&skill_id)
                .map_err(|e| e.to_string())?;
            to_pretty_json(&json!({
                "updated": skill.name,
                "sync": report
            }))
        }

        other => Err(format!("Unknown tool: {}", other)),
    }
}

fn parse_scope(mgr: &SkillManager, harnesses_val: Option<&Value>) -> Result<SkillScope, String> {
    let Some(arr) = harnesses_val.and_then(|v| v.as_array()) else {
        return Ok(SkillScope::Global);
    };
    if arr.is_empty() {
        return Ok(SkillScope::Global);
    }
    let mut ids = Vec::new();
    for item in arr {
        let Some(s) = item.as_str() else { continue };
        if s.eq_ignore_ascii_case("all") || s.eq_ignore_ascii_case("global") {
            return Ok(SkillScope::Global);
        }
        let hid = mgr
            .state()
            .resolve_harness_id(s)
            .ok_or_else(|| format!("Harness '{}' not found", s))?;
        if !ids.contains(&hid) {
            ids.push(hid);
        }
    }
    if ids.is_empty() {
        Ok(SkillScope::Global)
    } else {
        Ok(SkillScope::Harnesses { harness_ids: ids })
    }
}
