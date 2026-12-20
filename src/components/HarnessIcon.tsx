import React from "react";
import claudeCodeSvg from "@lobehub/icons-static-svg/icons/claudecode.svg?raw";
import openaiSvg from "@lobehub/icons-static-svg/icons/openai.svg?raw";
import cursorSvg from "@lobehub/icons-static-svg/icons/cursor.svg?raw";
import opencodeSvg from "@lobehub/icons-static-svg/icons/opencode.svg?raw";
import antigravitySvg from "@lobehub/icons-static-svg/icons/antigravity.svg?raw";
import windsurfSvg from "@lobehub/icons-static-svg/icons/windsurf.svg?raw";
import gooseSvg from "@lobehub/icons-static-svg/icons/goose.svg?raw";
import clineSvg from "@lobehub/icons-static-svg/icons/cline.svg?raw";
import roocodeSvg from "@lobehub/icons-static-svg/icons/roocode.svg?raw";

interface HarnessIconProps {
  id: string;
  name?: string;
  size?: number;
}

const RAW_ICONS: Record<string, string> = {
  "claude-code": claudeCodeSvg,
  codex: openaiSvg,
  cursor: cursorSvg,
  opencode: opencodeSvg,
  antigravity: antigravitySvg,
  windsurf: windsurfSvg,
  goose: gooseSvg,
  cline: clineSvg,
  "roo-code": roocodeSvg,
};

export const HarnessIcon: React.FC<HarnessIconProps> = ({
  id,
  name,
  size = 15,
}) => {
  const raw = RAW_ICONS[id];
  if (raw) {
    return (
      <span
        aria-hidden="true"
        style={{
          width: size,
          height: size,
          fontSize: size,
          lineHeight: 1,
          display: "inline-flex",
          alignItems: "center",
          justifyContent: "center",
          flexShrink: 0,
        }}
        dangerouslySetInnerHTML={{ __html: raw }}
      />
    );
  }

  if (id === "agents") {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        aria-hidden="true"
      >
        <circle cx="12" cy="5.5" r="2.4" stroke="currentColor" strokeWidth="1.65" />
        <circle cx="5.8" cy="17.2" r="2.4" stroke="currentColor" strokeWidth="1.65" />
        <circle cx="18.2" cy="17.2" r="2.4" stroke="currentColor" strokeWidth="1.65" />
        <path
          d="M10.8 7.7L7 15M13.2 7.7L17 15M8.2 17.2h7.6"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="round"
        />
      </svg>
    );
  }

  // Custom harnesses — 16px rounded-square monogram
  const initial = (name?.trim()[0] || id[0] || "H").toUpperCase();
  return (
    <span
      aria-hidden="true"
      style={{
        width: size,
        height: size,
        borderRadius: 4,
        background: "var(--bg-control-sunken)",
        boxShadow: "inset 0 0 0 0.5px var(--border-control)",
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        font: "var(--text-footnote)",
        fontWeight: 600,
        color: "currentColor",
        lineHeight: 1,
      }}
    >
      {initial}
    </span>
  );
};
