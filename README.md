<p align="center">
  <img src="./src-tauri/icons/128x128@2x.png" width="80" height="80" alt="ez skills logo" />
</p>

<h1 align="center">ez skills</h1>

<p align="center">
  A fast, native <strong>macOS &amp; Linux</strong> desktop manager for AI coding agent skills—built in <strong>Rust + Tauri v2</strong> with an Apple HIG interface and a built-in <strong>MCP server</strong>.
</p>

Switch skill profiles across **Claude Code, Codex, Cursor, OpenCode, Antigravity, Windsurf, Cline, Roo Code, Goose**, and custom harnesses in `<2ms` without restarting your AI tools.

---

## Download & Install

Grab the latest installer for **macOS** (Apple Silicon `aarch64.dmg` / Intel `x64.dmg`) or **Linux** (`.AppImage`, `.deb`, `.rpm`) from [GitHub Releases](https://github.com/EverStarck/ez-skills/releases/latest).

### macOS: `"ez skills.app" is damaged and can't be opened`
Because the app is not notarized with an Apple Developer ID yet, macOS quarantines downloaded `.dmg` builds and shows *"ez skills.app is damaged and can't be opened. You should move it to the Trash."*

After dragging **ez skills.app** into `/Applications`, remove the quarantine attribute once in Terminal:

```bash
xattr -cr "/Applications/ez skills.app"
```

Then open **ez skills** normally. Future updates are delivered automatically inside the app (via the **Update** pill next to **Settings**).

---

## Features

- **Instant Profile Switching (`<2ms`)** — Skills live in `~/.ez-skills/vault/` and are atomically symlinked into each enabled harness's skills directory. Switch globally (`⌘1`–`⌘9` or `⌘K`) or set per-harness profile overrides.
- **Multi-Harness Scoping** — Assign skills globally to all harnesses or target any combination of specific harnesses while editing a single shared copy.
- **Multi-Source Installer (`⌘N`)** — Install from GitHub shorthand (`owner/repo`, `owner/repo/subpath`), GitHub `/tree/...` or `/blob/.../SKILL.md` URLs (with single-clone batch install for multi-skill repos), raw HTTPS URLs, local folders, or custom skills.
- **Origin Tracking & Unified Diffs** — Saves each skill's origin (repo, branch, subpath, commit SHA, or URL/local path) alongside an upstream baseline to detect local customizations, preview Xcode-style unified diffs, and update safely (`Save Copy & Update` or `Apply Update`).
- **In-App Editor & Git-Style Version History** — Edit skill files live with `⌘S`, add optional version notes, inspect historical diffs, and roll back to any prior version.
- **Grouping Folders & Drag-and-Drop** — Organize related skills into collapsible folders, `⇧`/`⌘`-select multiple skills to bulk-group, and drag skills between folders or onto sidebar profiles (`⌥`-drop to copy).
- **Clean Slate & Saved Setups** — Bookmark your entire setup (profiles, skills, history, overrides, and discovered unmanaged skills) as named snapshots, or start from scratch with lossless initial-state recovery.
- **Built-in MCP Server (`ez-skills-mcp`)** — Let your AI agents install, list, switch, and update skills directly from chat. Automatically synced to `~/.ez-skills/bin/ez-skills-mcp` with every desktop app update.

---

## Keyboard Shortcuts

| Shortcut | Action |
|---|---|
| `⌘K` / `Ctrl+K` | Quick Profile Switcher (Global or per-harness) |
| `⌘1`–`⌘9` | Switch global profile instantly (with 5s Undo) |
| `⌘N` / `Ctrl+N` | Install Skill |
| `⌘F` / `Ctrl+F` | Search skills |
| `⌘R` / `Ctrl+R` | Check all skills for upstream updates |
| `⌥⌘I` | Toggle Inspector |
| `⇧⌘E` | Expand Inspector to full sheet |
| `⇧⌘S` | Toggle Sidebar |
| `⌘,` | Open Settings |

---

## MCP Server Integration

**ez skills** bundles a native Rust stdio MCP server automatically synced to `~/.ez-skills/bin/ez-skills-mcp`. Add it to any MCP-compatible harness (or copy the snippet from **Settings → MCP Server**):

```json
{
  "ez-skills": {
    "command": "/Users/<you>/.ez-skills/bin/ez-skills-mcp",
    "args": []
  }
}
```

Exposed tools: `list_profiles`, `list_harnesses`, `list_skills`, `install_skill`, `switch_profile`, `create_profile`, `delete_skill`, `check_updates`, `apply_update`.

---

## Development

### Prerequisites
- **Rust** (`>= 1.89`)
- **Node.js** (`>= 20`) & **pnpm** (`>= 10`)
- On Linux: `libwebkit2gtk-4.1-dev`, `libappindicator3-dev`, `librsvg2-dev`, `patchelf`

### Run Locally
```bash
pnpm install
pnpm tauri dev
```

### Build Native Bundle
```bash
pnpm tauri build
```

### Run Tests
```bash
cargo test --workspace
pnpm build
```

See [RELEASING.md](./RELEASING.md) for signed GitHub Releases and auto-updater setup.

---

## License

Licensed under the [MIT + NO CLAUDE License (MITNC-1.0)](./LICENSE).
