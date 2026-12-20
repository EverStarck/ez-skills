# Releasing & Auto-Updating ez skills

ez skills uses **Tauri v2's built-in signed updater** (`tauri-plugin-updater`), **GitHub Releases**, and an automatically synced **`ez-skills-mcp` sidecar binary**.

## One-Time Setup

### 1. Generate a Tauri Updater Signing Keypair
```bash
pnpm tauri signer generate -w ~/.tauri/ez-skills.key
```
This prints a **public key** and saves your **private key** to `~/.tauri/ez-skills.key`.

### 2. Configure `src-tauri/tauri.conf.json`
Update the `plugins.updater` section in `src-tauri/tauri.conf.json`:
- Replace `OWNER/ez-skills` with your actual GitHub `owner/repo`.
- Paste the generated **public key** into `"pubkey"`.

### 3. Add GitHub Actions Secrets
In your GitHub repository → **Settings → Secrets and variables → Actions**, add:
- `TAURI_SIGNING_PRIVATE_KEY` — contents of `~/.tauri/ez-skills.key`
- `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` — the password you chose (if any)

*(Optional, for Gatekeeper-free macOS installs with an Apple Developer ID)*:
- `APPLE_CERTIFICATE`, `APPLE_CERTIFICATE_PASSWORD`, `APPLE_SIGNING_IDENTITY`
- `APPLE_ID`, `APPLE_PASSWORD` (app-specific password), `APPLE_TEAM_ID`

---

## Shipping a New Version

1. Bump the version in `src-tauri/tauri.conf.json`, `Cargo.toml`, and `package.json` (e.g. `0.2.0`).
2. Commit and push a matching git tag:
   ```bash
   git tag v0.2.0
   git push origin main --tags
   ```
3. GitHub Actions (`.github/workflows/release.yml`) automatically:
   - Builds `ez-skills-mcp` sidecars for macOS (`aarch64` + `x86_64`) and Linux (`x86_64`).
   - Builds `.dmg`, `.app`, `.AppImage`, `.deb`, and `.rpm` bundles.
   - Signs the updater archives and publishes `latest.json` + all installers to the GitHub Release.
4. Existing users get notified inside **ez skills** (on launch or via **Settings → App Updates → Check for Updates**), click **Install**, and the app updates and relaunches—automatically syncing the updated `ez-skills-mcp` binary into `~/.ez-skills/bin/ez-skills-mcp` on first start.
