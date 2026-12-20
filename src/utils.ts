import type { AppState, Harness, SkillOrigin, SkillScope } from "./types";

export function getEffectiveProfileId(state: AppState, harnessId: string): string {
  return state.harnessProfileOverrides[harnessId] ?? state.activeGlobalProfileId;
}

export function getVisibleHarnesses(harnesses: Harness[]): Harness[] {
  return harnesses.filter((h) => h.installed || h.enabled || h.custom);
}

export function scopeMatchesHarness(scope: SkillScope, harnessId: string): boolean {
  if (scope.type === "global") return true;
  return scope.harnessIds.includes(harnessId);
}

export function scopeHarnessIds(scope: SkillScope): string[] {
  if (scope.type === "global") return [];
  return scope.harnessIds;
}

export function formatScopeLabel(
  scope: SkillScope,
  harnesses: Harness[]
): { short: string; full: string } | null {
  if (scope.type === "global") return null;
  const ids = scopeHarnessIds(scope);
  if (ids.length === 0) return { short: "No harnesses", full: "No harnesses selected" };
  const names = ids.map(
    (id) => harnesses.find((h) => h.id === id)?.name ?? id
  );
  const full = names.join(", ");
  if (names.length === 1) {
    return { short: `${names[0]} only`, full: `Scoped to ${names[0]}` };
  }
  if (names.length === 2) {
    return { short: `${names[0]}, ${names[1]}`, full: `Scoped to ${full}` };
  }
  return { short: `${names.length} harnesses`, full: `Scoped to ${full}` };
}

export function formatRelativeTime(iso: string | null | undefined): string {
  if (!iso) return "Never";
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return "Unknown";
  const diffSec = Math.max(0, Math.floor((Date.now() - then) / 1000));
  if (diffSec < 45) return "just now";
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 30) return `${diffDay}d ago`;
  const diffMo = Math.floor(diffDay / 30);
  return `${diffMo}mo ago`;
}

export function formatDurationMs(ms: number): string {
  if (ms < 1) return "<1ms";
  if (ms < 1000) return `${ms}ms`;
  return `${(ms / 1000).toFixed(1)}s`;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function originBadgeInfo(origin: SkillOrigin): {
  label: string;
  tooltip: string;
  kind: "github" | "git" | "url" | "local" | "custom";
} {
  switch (origin.type) {
    case "git": {
      const isGithub = origin.repoUrl.includes("github.com");
      const parts = [origin.displayRepo];
      if (origin.branch) parts.push(origin.branch);
      if (origin.subpath) parts.push(`/${origin.subpath}`);
      return {
        label: isGithub ? "GitHub" : "Git",
        tooltip: parts.join(" · "),
        kind: isGithub ? "github" : "git",
      };
    }
    case "url":
      return {
        label: "URL",
        tooltip: origin.url,
        kind: "url",
      };
    case "local":
      return {
        label: "Local",
        tooltip: origin.sourcePath,
        kind: "local",
      };
    case "custom":
      return {
        label: "Custom",
        tooltip: "Created in ez skills",
        kind: "custom",
      };
  }
}

export function modKey(platform: string): string {
  return platform === "macos" ? "⌘" : "Ctrl+";
}
