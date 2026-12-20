import type { Harness } from "../../types";

export const WELCOME_STORAGE_KEY = "ez-skills-welcome-v1";

export interface StepMeta {
  id: "welcome" | "vault" | "profiles" | "install" | "snapshots" | "agents";
  shortLabel: string;
  eyebrow: string;
  headline: string;
}

export const ONBOARDING_STEPS: StepMeta[] = [
  {
    id: "welcome",
    shortLabel: "Welcome",
    eyebrow: "WELCOME",
    headline: "Every agent’s skills, in one place.",
  },
  {
    id: "vault",
    shortLabel: "The Vault",
    eyebrow: "THE VAULT",
    headline: "One copy. Linked everywhere.",
  },
  {
    id: "profiles",
    shortLabel: "Profiles",
    eyebrow: "PROFILES",
    headline: "Switch your whole toolkit in a keystroke.",
  },
  {
    id: "install",
    shortLabel: "Install & Update",
    eyebrow: "INSTALL & UPDATE",
    headline: "Install from anywhere. See what changed.",
  },
  {
    id: "snapshots",
    shortLabel: "Setups & Recovery",
    eyebrow: "SETUPS & RECOVERY",
    headline: "Save setups. Start fresh safely.",
  },
  {
    id: "agents",
    shortLabel: "Agents & Shortcuts",
    eyebrow: "YOU’RE ALL SET",
    headline: "Let your agents manage skills too.",
  },
];

export const DEMO_HARNESSES: Pick<Harness, "id" | "name">[] = [
  { id: "claude-code", name: "Claude Code" },
  { id: "codex", name: "Codex" },
  { id: "cursor", name: "Cursor" },
];

export function collapseHomePath(fullPath: string): string {
  if (!fullPath) return "~/.ez-skills/vault";
  const normalized = fullPath.replace(/^\/Users\/[^/]+/, "~").replace(/^\/home\/[^/]+/, "~");
  return normalized;
}

export function profileColorValue(color?: string): string {
  switch (color) {
    case "blue":
      return "var(--accent)";
    case "green":
      return "var(--green)";
    case "amber":
    case "orange":
      return "var(--amber)";
    case "red":
      return "var(--red)";
    case "purple":
      return "#AF52DE";
    case "pink":
      return "#FF2D55";
    case "teal":
      return "#30B0C7";
    case "gray":
      return "var(--gray)";
    default:
      if (color && (color.startsWith("#") || color.startsWith("rgb") || color.startsWith("var("))) {
        return color;
      }
      return "var(--accent)";
  }
}
