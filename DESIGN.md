# ez skills — Design Specification

> A fast, native-feeling desktop manager for AI agent skills.
> Tauri v2 · Rust backend · React + TypeScript + plain CSS (custom properties) · macOS first, Linux supported.

This document specifies the visual language, layout, components, flows, and motion for ez skills. It is written to be implemented directly: every token is a CSS custom property, every dimension is in `px`, and every interaction lists its trigger, feedback, and timing.

---

## 0. Contents

1. Design philosophy & HIG principles
2. Design tokens (light & dark)
3. Window, layout & navigation architecture
4. Key user flows & micro-interactions
5. Component specs
6. Keyboard shortcuts
7. Copy & voice
8. Accessibility
9. Platform notes (macOS vs Linux)
10. Implementation checklist

---

## 1. Design Philosophy & Apple HIG Principles

ez skills should feel like an app Apple might ship in `/System/Applications/Utilities`: quiet, fast, and obvious. It is a utility the user opens, acts in for ten seconds, and closes. The design follows from that.

### 1.1 The three HIG pillars, applied

| Pillar | What it means here |
|---|---|
| **Clarity** | Text is legible at every size; SF Pro at system sizes. One primary action per view. Status is shown with a single, consistent vocabulary: dot = state, pill = action available, badge = count. |
| **Deference** | Chrome stays out of the way. The sidebar is translucent and recedes; content sits on a flat canvas. Accent color appears only on selection, focus, and the single primary button. |
| **Depth** | Hierarchy comes from layering, not decoration: sidebar (vibrancy) → canvas → inspector → sheets (elevated, dimmed backdrop) → popovers/menus (highest, with shadow). Motion confirms spatial relationships (sheets descend from the titlebar, the inspector slides from the right edge). |

### 1.2 Principles specific to ez skills

1. **Instant is a feature.** Profile switching is atomic symlink swapping that finishes in milliseconds. The UI must never be slower than the operation: no spinners for switches, optimistic state, and a toast that reports the real duration (`2ms`).
2. **State is always legible.** At any moment the user can answer three questions without clicking: *Which profile is active? Does any harness override it? Is anything out of date or modified?*
3. **Safe by default, never naggy.** Destructive or overwriting actions (Delete, Apply Update over local edits) get one clear confirmation that says what will happen. Nothing else asks "Are you sure?"
4. **Progressive disclosure.** Rows show name, description, and status. Origin details, files, and diffs live in the inspector. Advanced source options (branch, subpath) live behind a disclosure in the install sheet.
5. **Native over novel.** Use platform conventions: sidebar source lists, segmented controls, sheets, context menus, `⌘`-shortcuts, and hairline separators. No custom scrollbars, no glassmorphism cards, no gradients, no glow, no "AI sparkle" iconography.

### 1.3 Explicitly avoided

- Gradient backgrounds, gradient text, neon or purple "AI" accents.
- Drop shadows on in-flow content (rows, cards in the list). Shadows are reserved for floating layers.
- Icon-only buttons without tooltips; more than one filled (accent) button per view.
- Bold weights above `600`. Apple UI rarely uses `700` outside large titles.
- Uppercase-tracked labels everywhere. Use them for sidebar section headers only.
- Decorative illustration in empty states. Use a single SF Symbols–style glyph.

---

## 2. Design Tokens

All tokens live in `src/styles/tokens.css`. Components consume tokens only; no raw hex values in component CSS.

Theme resolution:
- Default: follow the OS via `prefers-color-scheme`.
- Override: `<html data-theme="light">` or `<html data-theme="dark">` (set from Settings → Appearance: System / Light / Dark).
- The dark block is declared twice (media query scoped to `:root:not([data-theme="light"])` and explicit `[data-theme="dark"]`) so an explicit choice always wins.

### 2.1 Full token sheet

```css
/* ==========================================================================
   ez skills — design tokens
   ========================================================================== */

:root {
  color-scheme: light dark;

  /* ---------- Typography ---------- */
  --font-text: -apple-system, BlinkMacSystemFont, "SF Pro Text", "Inter",
               "Segoe UI", "Cantarell", "Ubuntu", system-ui, sans-serif;
  --font-display: -apple-system, BlinkMacSystemFont, "SF Pro Display", "Inter",
                  "Segoe UI", "Cantarell", system-ui, sans-serif;
  --font-mono: "SF Mono", ui-monospace, "Menlo", "JetBrains Mono",
               "DejaVu Sans Mono", "Liberation Mono", monospace;

  /* macOS type ramp (size / line-height / weight / tracking) */
  --text-large-title: 600 26px/32px var(--font-display);   /* empty-state titles only */
  --text-title-1:     600 20px/25px var(--font-display);   /* sheet titles */
  --text-title-2:     600 17px/22px var(--font-display);   /* inspector skill name */
  --text-title-3:     600 15px/20px var(--font-text);      /* section titles */
  --text-headline:    600 13px/16px var(--font-text);      /* row title, emphasized labels */
  --text-body:        400 13px/18px var(--font-text);      /* default UI text */
  --text-callout:     400 12px/16px var(--font-text);      /* descriptions, secondary text */
  --text-subheadline: 400 11px/14px var(--font-text);      /* metadata, captions */
  --text-footnote:    500 10px/13px var(--font-text);      /* sidebar section headers, badges */
  --text-mono:        400 12px/18px var(--font-mono);      /* diff, editor */
  --text-mono-small:  400 11px/16px var(--font-mono);      /* SHAs, paths */

  --tracking-tight: -0.01em;   /* title-1, title-2, large-title */
  --tracking-normal: 0;
  --tracking-caps: 0.06em;     /* uppercase section headers */

  /* ---------- Accent & semantic (light) ---------- */
  --accent:            #007AFF;               /* systemBlue */
  --accent-hover:      #0068DA;
  --accent-pressed:    #0058B8;
  --accent-contrast:   #FFFFFF;               /* text on accent fill */
  --accent-tint:       rgba(0, 122, 255, 0.10);
  --accent-tint-strong:rgba(0, 122, 255, 0.16);
  --focus-ring:        rgba(0, 122, 255, 0.50);

  --green:             #34C759;               /* active, added lines */
  --green-text:        #248A3D;               /* AA text on light bg */
  --green-tint:        rgba(52, 199, 89, 0.12);
  --amber:             #FF9F0A;               /* modified, warnings, override */
  --amber-text:        #B25000;
  --amber-tint:        rgba(255, 159, 10, 0.14);
  --red:               #FF3B30;               /* destructive, removed lines */
  --red-text:          #D70015;
  --red-tint:          rgba(255, 59, 48, 0.10);
  --gray:              #8E8E93;               /* inactive dots, neutral glyphs */

  /* ---------- Labels (text) ---------- */
  --label-primary:     rgba(0, 0, 0, 0.85);
  --label-secondary:   rgba(0, 0, 0, 0.55);
  --label-tertiary:    rgba(0, 0, 0, 0.30);
  --label-quaternary:  rgba(0, 0, 0, 0.18);
  --label-link:        var(--accent);

  /* ---------- Surfaces ---------- */
  --bg-window:         #FFFFFF;               /* fallback behind everything */
  --bg-sidebar:        rgba(236, 236, 238, 0.72);   /* over native vibrancy */
  --bg-sidebar-solid:  #ECECEE;               /* Linux / reduced transparency */
  --bg-canvas:         #FFFFFF;               /* main content */
  --bg-toolbar:        rgba(255, 255, 255, 0.80);
  --bg-toolbar-solid:  #FFFFFF;
  --bg-inspector:      #FAFAFA;
  --bg-elevated:       #FFFFFF;               /* sheets, popovers, menus */
  --bg-control:        #FFFFFF;               /* bordered buttons, text fields */
  --bg-control-sunken: rgba(0, 0, 0, 0.05);   /* search field, segmented track */
  --bg-code:           #FBFBFC;               /* editor, diff canvas */
  --bg-hover:          rgba(0, 0, 0, 0.04);
  --bg-pressed:        rgba(0, 0, 0, 0.08);
  --bg-selected:       rgba(0, 0, 0, 0.07);   /* selected row when window/list unfocused */
  --bg-selected-focus: var(--accent-tint-strong);  /* selected row, list focused */
  --bg-sidebar-selected: rgba(0, 0, 0, 0.08);
  --backdrop:          rgba(0, 0, 0, 0.18);   /* behind sheets */

  /* ---------- Separators / borders ---------- */
  --hairline:          0.5px;                 /* use on 2x displays; see 2.3 */
  --separator:         rgba(0, 0, 0, 0.10);
  --separator-strong:  rgba(0, 0, 0, 0.16);
  --border-control:    rgba(0, 0, 0, 0.14);
  --border-elevated:   rgba(0, 0, 0, 0.10);   /* outline on sheets/popovers */

  /* ---------- Diff ---------- */
  --diff-add-bg:       rgba(52, 199, 89, 0.12);
  --diff-add-gutter:   rgba(52, 199, 89, 0.22);
  --diff-add-text:     #1D6B31;
  --diff-del-bg:       rgba(255, 59, 48, 0.10);
  --diff-del-gutter:   rgba(255, 59, 48, 0.20);
  --diff-del-text:     #A3141E;
  --diff-hunk-bg:      rgba(0, 122, 255, 0.06);
  --diff-hunk-text:    rgba(0, 0, 0, 0.50);
  --diff-word-add:     rgba(52, 199, 89, 0.30);
  --diff-word-del:     rgba(255, 59, 48, 0.26);
  --diff-line-no:      rgba(0, 0, 0, 0.30);

  /* ---------- Radii ---------- */
  --radius-xs: 4px;    /* badges, small pills inside rows, checkbox */
  --radius-sm: 6px;    /* buttons, text fields, sidebar items, segmented segments */
  --radius-md: 8px;    /* rows (hover/selected surface), menus, segmented track */
  --radius-lg: 10px;   /* cards, popovers, toast */
  --radius-xl: 12px;   /* sheets */
  --radius-pill: 999px;

  /* ---------- Spacing (4px grid) ---------- */
  --space-1: 2px;
  --space-2: 4px;
  --space-3: 6px;
  --space-4: 8px;
  --space-5: 10px;
  --space-6: 12px;
  --space-7: 16px;
  --space-8: 20px;
  --space-9: 24px;
  --space-10: 32px;

  /* ---------- Elevation ---------- */
  --shadow-0: none;
  --shadow-control: 0 0.5px 1px rgba(0, 0, 0, 0.12);           /* bordered buttons */
  --shadow-segment: 0 1px 2px rgba(0, 0, 0, 0.10),
                    0 0 0 0.5px rgba(0, 0, 0, 0.06);           /* selected segment */
  --shadow-popover: 0 0 0 0.5px var(--border-elevated),
                    0 4px 12px rgba(0, 0, 0, 0.10),
                    0 12px 32px rgba(0, 0, 0, 0.12);
  --shadow-sheet:   0 0 0 0.5px var(--border-elevated),
                    0 10px 30px rgba(0, 0, 0, 0.16),
                    0 30px 80px rgba(0, 0, 0, 0.18);
  --shadow-toast:   0 0 0 0.5px var(--border-elevated),
                    0 6px 20px rgba(0, 0, 0, 0.14);

  /* ---------- Materials ---------- */
  --blur-toolbar: saturate(180%) blur(20px);
  --blur-popover: saturate(180%) blur(30px);

  /* ---------- Motion ---------- */
  --ease-standard:  cubic-bezier(0.2, 0, 0, 1);       /* default for everything */
  --ease-decelerate:cubic-bezier(0, 0, 0, 1);         /* entering */
  --ease-accelerate:cubic-bezier(0.3, 0, 1, 1);       /* exiting */
  --ease-spring:    cubic-bezier(0.34, 1.32, 0.64, 1);/* tiny overshoot: switch dot only */

  --dur-instant: 80ms;    /* hover, press */
  --dur-fast:    140ms;   /* selection, segmented thumb, pill state */
  --dur-base:    200ms;   /* popovers, inspector content swap */
  --dur-slow:    280ms;   /* sheets, inspector open/close */
  --dur-toast:   2400ms;  /* toast visible time */

  /* ---------- Layout ---------- */
  --sidebar-width: 240px;
  --sidebar-min: 200px;
  --sidebar-max: 320px;
  --toolbar-height: 52px;
  --inspector-width: 380px;
  --inspector-min: 320px;
  --inspector-max: 560px;
  --row-height: 56px;            /* skill row, 2-line */
  --row-height-compact: 32px;    /* sidebar item, list in popovers */
  --traffic-light-inset: 78px;   /* macOS overlay titlebar safe area */
  --control-height: 28px;        /* buttons, fields, segmented (regular) */
  --control-height-sm: 22px;     /* small buttons, pills in toolbar */
  --control-height-lg: 32px;     /* sheet primary buttons */

  /* ---------- Z layers ---------- */
  --z-content: 0;
  --z-toolbar: 10;
  --z-inspector: 20;
  --z-backdrop: 100;
  --z-sheet: 110;
  --z-popover: 200;
  --z-toast: 300;
}

/* ---------- Dark (system) ---------- */
@media (prefers-color-scheme: dark) {
  :root:not([data-theme="light"]) {
    --accent:            #0A84FF;
    --accent-hover:      #3395FF;
    --accent-pressed:    #0070E0;
    --accent-tint:       rgba(10, 132, 255, 0.18);
    --accent-tint-strong:rgba(10, 132, 255, 0.28);
    --focus-ring:        rgba(10, 132, 255, 0.60);

    --green:             #30D158;
    --green-text:        #30D158;
    --green-tint:        rgba(48, 209, 88, 0.16);
    --amber:             #FFD60A;
    --amber-text:        #FFB340;
    --amber-tint:        rgba(255, 179, 64, 0.16);
    --red:               #FF453A;
    --red-text:          #FF6961;
    --red-tint:          rgba(255, 69, 58, 0.16);
    --gray:              #98989D;

    --label-primary:     rgba(255, 255, 255, 0.88);
    --label-secondary:   rgba(255, 255, 255, 0.55);
    --label-tertiary:    rgba(255, 255, 255, 0.28);
    --label-quaternary:  rgba(255, 255, 255, 0.16);

    --bg-window:         #1E1E1E;
    --bg-sidebar:        rgba(40, 40, 42, 0.62);
    --bg-sidebar-solid:  #2A2A2C;
    --bg-canvas:         #1E1E1E;
    --bg-toolbar:        rgba(30, 30, 30, 0.80);
    --bg-toolbar-solid:  #1E1E1E;
    --bg-inspector:      #232325;
    --bg-elevated:       #2C2C2E;
    --bg-control:        rgba(255, 255, 255, 0.08);
    --bg-control-sunken: rgba(255, 255, 255, 0.07);
    --bg-code:           #1A1A1C;
    --bg-hover:          rgba(255, 255, 255, 0.05);
    --bg-pressed:        rgba(255, 255, 255, 0.09);
    --bg-selected:       rgba(255, 255, 255, 0.08);
    --bg-sidebar-selected: rgba(255, 255, 255, 0.10);
    --backdrop:          rgba(0, 0, 0, 0.40);

    --separator:         rgba(255, 255, 255, 0.09);
    --separator-strong:  rgba(255, 255, 255, 0.15);
    --border-control:    rgba(255, 255, 255, 0.12);
    --border-elevated:   rgba(255, 255, 255, 0.12);

    --diff-add-bg:       rgba(48, 209, 88, 0.13);
    --diff-add-gutter:   rgba(48, 209, 88, 0.24);
    --diff-add-text:     #7EE2A0;
    --diff-del-bg:       rgba(255, 69, 58, 0.13);
    --diff-del-gutter:   rgba(255, 69, 58, 0.24);
    --diff-del-text:     #FF9A93;
    --diff-hunk-bg:      rgba(10, 132, 255, 0.10);
    --diff-hunk-text:    rgba(255, 255, 255, 0.50);
    --diff-word-add:     rgba(48, 209, 88, 0.34);
    --diff-word-del:     rgba(255, 69, 58, 0.34);
    --diff-line-no:      rgba(255, 255, 255, 0.28);

    --shadow-control: 0 0.5px 1px rgba(0, 0, 0, 0.30);
    --shadow-segment: 0 1px 2px rgba(0, 0, 0, 0.35),
                      0 0 0 0.5px rgba(255, 255, 255, 0.06);
    --shadow-popover: 0 0 0 0.5px var(--border-elevated),
                      0 4px 12px rgba(0, 0, 0, 0.30),
                      0 12px 32px rgba(0, 0, 0, 0.40);
    --shadow-sheet:   0 0 0 0.5px var(--border-elevated),
                      0 10px 30px rgba(0, 0, 0, 0.40),
                      0 30px 80px rgba(0, 0, 0, 0.50);
    --shadow-toast:   0 0 0 0.5px var(--border-elevated),
                      0 6px 20px rgba(0, 0, 0, 0.40);
  }
}

/* ---------- Dark (explicit) ---------- */
/* Duplicate of the block above, selector: */
[data-theme="dark"] { /* …same values as the dark media block… */ }

/* In implementation, generate both from one source (a CSS file with
   `@import` of a shared partial, or a tiny build step) so they never drift. */
```

> Note on amber in dark mode: the dot/badge color uses `--amber` (`#FFD60A` reads as yellow on dark; switch to `#FF9F0A` if testing shows it looks like a "warning" rather than "modified"). Amber **text** always uses `--amber-text`.

### 2.2 Semantic color map (one meaning per color)

| Token | Meaning in ez skills | Used by |
|---|---|---|
| `--accent` | Selection, focus, primary action, links, "update available" | Primary button, selected sidebar glyph, focus rings, Update pill |
| `--green` | Active / live / added | Active profile dot, harness "linked" dot, `+` diff lines |
| `--amber` | Locally modified / overridden / caution | Modified dot, per-harness override badge, conflict banner |
| `--red` | Destructive / removed / error | Delete actions, `-` diff lines, broken-symlink state |
| `--gray` | Inactive / unknown | Inactive profile dot, undetected harness |

### 2.3 Hairlines

- Separators are `1px solid var(--separator)` by default.
- On `(-webkit-min-device-pixel-ratio: 2)` use `0.5px` (`var(--hairline)`). WebKit (Tauri on macOS) renders true hairlines; WebKitGTK on Linux generally does too, but test and fall back to `1px` if any line vanishes.

```css
.hairline-b { box-shadow: inset 0 calc(-1 * var(--hairline-w, 1px)) 0 var(--separator); }
@media (min-resolution: 2dppx) { :root { --hairline-w: 0.5px; } }
```

Prefer inset `box-shadow` over `border` for hairlines so they never shift layout.

### 2.4 Iconography

- Style: SF Symbols–like, 1.5px stroke at 16px, rounded caps and joins. Use **Lucide** (stroke 1.5) as the cross-platform set; it pairs well with SF Pro.
- Sizes: `16px` default (toolbar, sidebar, row actions), `14px` inside pills, `12px` inside badges, `32px` for empty states.
- Color: `--label-secondary` by default; `--accent` when selected in sidebar; never multicolor.
- Origin glyphs: GitHub = `github` mark (monochrome), Git = `git-branch`, URL = `link`, Local = `folder`.
- Harness glyphs: use a neutral generic glyph per harness (e.g. `terminal`, `code`, `square-dashed`) rather than third-party logos, unless the project later ships licensed brand marks. A 16px rounded-square monogram (first letter, `--text-footnote`, `--bg-control-sunken`) is the fallback for custom harnesses.

---

## 3. Window, Layout & Navigation Architecture

### 3.1 Window

| Property | Value |
|---|---|
| Default size | `1180 × 760` |
| Minimum size | `860 × 540` |
| Titlebar | macOS: `titleBarStyle: "Overlay"`, `hiddenTitle: true`, traffic lights at native position. Linux: `decorations: false` + custom 52px toolbar with window controls on the right (see §9). |
| Vibrancy | macOS: `windowEffects: { effects: ["sidebar"], state: "followsWindowActiveState" }` applied to the window; the canvas and inspector paint opaque surfaces over it so only the sidebar shows vibrancy. |
| Background | `transparent: true` on macOS (required for vibrancy), `--bg-window` on Linux. |

### 3.2 Structure: 2-column + inspector

```
┌──────────────────────────────────────────────────────────────────────────────────────────┐
│ ● ● ●   ┆ Sidebar ║ ‹Scope pill: Global · Emil Design ▾›   [⌕ Search ⌘F      ]  ⟳  [+ Install Skill] │ 52px toolbar (drag region)
│         ┆         ║────────────────────────────────────────────────────────────┬─────────────────────│
│ PROFILES          ║  Emil Design                                    12 skills  │ INSPECTOR (380px)   │
│ ● Default         ║  ────────────────────────────────────────────────────────  │ [Overview|Customize|│
│ ● Emil Design   ✓ ║  ▢  emil-design-eng          ⌂ GitHub   • Modified  ⋯     │  Updates]           │
│ ○ Poteto PStack   ║     Encodes UI polish philosophy…                          │                     │
│ + New Profile     ║  ────────────────────────────────────────────────────────  │  emil-design-eng    │
│                   ║  ▢  animation-vocabulary     ⌂ Git     [Update]       ⋯    │  Origin  github…    │
│ HARNESSES         ║     Reverse-lookup glossary…                               │  Commit  a1b2c3d    │
│ ▣ Claude Code   8 ║  ────────────────────────────────────────────────────────  │  …                  │
│ ▣ Codex   4 [EMIL]║                                                            │                     │
│ ▣ Cursor        8 ║                                                            │                     │
│ + Add Harness     ║                                                            │                     │
│                   ║                                                            │                     │
│ LIBRARY           ║                                                            │                     │
│ ↻ Updates       3 ║                                                            │                     │
│ ⊙ Discovered    5 ║                                                            │                     │
│                   ║                                                            │                     │
│ ⚙ Settings        ║                                                            │                     │
└──────────────────────────────────────────────────────────────────────────────────────────┘
   240px sidebar        flexible content (min 440px)                                380px
```

- **Sidebar**: full window height, under the traffic lights. Translucent.
- **Toolbar**: spans content + inspector (to the right of the sidebar), `52px`, unified with titlebar, `data-tauri-drag-region`.
- **Content**: list of skills for the current scope.
- **Inspector**: right pane, opens when a skill is selected, toggle with `⌥⌘I` or the toolbar inspector button. Collapses to a slide-over sheet below `1040px` window width.

Responsive rules:

| Window width | Behavior |
|---|---|
| ≥ 1040px | Sidebar + content + docked inspector. |
| 860–1039px | Sidebar + content; inspector becomes a slide-over (overlays content from right, `--shadow-popover` on its left edge, closes on `Esc` or click outside). |
| Sidebar collapsed (`⌃⌘S`) | Toolbar inset shifts from `16px` to `var(--traffic-light-inset)`. |

Splitters: sidebar and inspector widths are draggable (1px hit line expanded to an 8px invisible grip, `cursor: col-resize`), persisted in app state. Double-click a splitter resets to default.

### 3.3 Sidebar (`240px`)

```css
.sidebar {
  width: var(--sidebar-width);
  background: var(--bg-sidebar);        /* sits over native vibrancy on macOS */
  padding: var(--toolbar-height) var(--space-5) var(--space-5);  /* 52px top clears traffic lights */
  box-shadow: inset -1px 0 0 var(--separator);
  display: flex; flex-direction: column; gap: var(--space-7);
  overflow-y: auto;
  -webkit-user-select: none; user-select: none;
}
```

The top `52px` of the sidebar is also a `data-tauri-drag-region` (empty, holds the traffic lights on macOS).

**Section header**: `--text-footnote`, uppercase, `--tracking-caps`, `--label-tertiary`, `padding: 0 8px`, height `20px`. Hover reveals a trailing `+` (16px, `--label-secondary`) for Profiles and Harnesses. Click on the header text collapses the section (chevron appears on hover, rotates 90° in `--dur-fast`).

**Sections, top to bottom:**

1. **Profiles**
   - One item per profile. Leading **status dot** (8px):
     - Green filled = active globally.
     - Green ring (1.5px stroke, hollow) = active on at least one harness via override, not globally.
     - Gray hollow = inactive.
   - Label: profile name (`--text-body`), truncates with ellipsis.
   - Trailing: skill count (`--text-subheadline`, `--label-tertiary`, tabular-nums). On hover, the count is replaced by a `⌘1`–`⌘9` hint for the first nine profiles.
   - **Click = view** that profile's skills. **Double-click or click the dot = activate** globally. The dot has its own 20×20 hit target and tooltip "Activate globally". This split keeps browsing separate from switching. (Setting: "Single-click activates profile" for users who want one-click switching; off by default.)
   - Context menu: Activate Globally · Activate for ▸ (harness list) · Rename · Duplicate · Reveal in Finder · Delete Profile…
   - Last item: `+ New Profile` (`--label-secondary`). Click turns it into an inline text field; `Return` commits, `Esc` cancels.
   - Drag to reorder; order defines `⌘1`–`⌘9`.

2. **Harnesses**
   - One item per detected/configured harness: Claude Code, Codex, Cursor, OpenCode, Antigravity/Gemini, Agents, plus custom paths.
   - Leading 16px glyph. Label: harness name.
   - Trailing, right to left: active skill count; if the harness overrides the global profile, an **override badge** with the profile name abbreviated (max 10 chars, ellipsis), amber tint (§5.4).
   - Not-detected harnesses: label `--label-tertiary`, trailing text "Not found" on hover; still listed if the user has configured them.
   - Disabled (opted out of global switching): glyph and label at 50% opacity, trailing `pause` glyph.
   - Broken links (symlink target missing): trailing red `!` badge, tooltip "3 broken links · Repair".
   - Click = view the harness: content list shows the skills currently live in that harness's skills directory, with a header control to pick its profile.
   - Context menu: Use Global Profile · Override with ▸ (profiles) · Exclude from Global Switching · Reveal Skills Folder · Edit Path… · Remove Harness (custom only).
   - Last item: `+ Add Harness` opens the Add Harness sheet (name, skills directory path picker, glyph).

3. **Library**
   - **Updates**: `refresh-cw` glyph, trailing count badge (accent fill) when > 0. Spins once (`360°`, `600ms`, `--ease-standard`) while a check runs; never loops infinitely; uses a 1.5px progress ring around the glyph if a check takes > 1s.
   - **Discovered**: `scan-search` glyph, trailing count badge (neutral fill) of unmanaged skills found in harness directories.

4. **Footer** (pinned bottom, separated by `--space-7` gap, not a line): `Settings` item (`⌘,`). Linux and macOS both show it; on macOS it also exists in the app menu.

**Sidebar item** dimensions: height `28px` (macOS source-list "medium" row), padding `0 8px`, gap `8px`, radius `--radius-sm`. See §5.1.

### 3.4 Toolbar (`52px` unified titlebar)

```css
.toolbar {
  height: var(--toolbar-height);
  display: flex; align-items: center; gap: var(--space-4);
  padding: 0 var(--space-6) 0 var(--space-7);         /* 12px right, 16px left (sidebar visible) */
  background: var(--bg-toolbar);
  -webkit-backdrop-filter: var(--blur-toolbar); backdrop-filter: var(--blur-toolbar);
  box-shadow: inset 0 -1px 0 var(--separator);       /* appears only when content scrolls under it */
  position: sticky; top: 0; z-index: var(--z-toolbar);
}
.toolbar[data-sidebar-collapsed="true"] { padding-left: var(--traffic-light-inset); }
```

- The whole toolbar has `data-tauri-drag-region`. Interactive children stop the drag (Tauri ignores drag on elements that are interactive when the attribute is only on the container; verify with the `data-tauri-drag-region` on the container plus empty spacer `div`s).
- Bottom separator is hidden (`opacity: 0`) when the list is scrolled to top, fades in (`--dur-fast`) once scrolled. Same behavior as macOS unified toolbars.
- Double-click empty toolbar area = zoom window (macOS behavior; respect `AppleActionOnDoubleClick` via Tauri `toggleMaximize`).

**Left → right:**

1. **Sidebar toggle** (macOS: only when sidebar collapsed or window narrow) — 28×28 icon button `sidebar-left`.
2. **Scope pill** (quick switcher). Shows what is being viewed and what is live:
   - Viewing a profile: `[● Emil Design ▾]`, dot reflects that profile's active state.
   - Viewing a harness: `[▣ Codex · ● Emil Design ▾]`.
   - Height `28px`, padding `0 10px 0 8px`, radius `--radius-pill`, background `--bg-control-sunken`, `--text-headline`, trailing `chevron-down` 12px `--label-tertiary`. Hover: `--bg-pressed`.
   - Click or `⌘K` opens the **Quick Switcher popover** (§4.1).
3. **Title area**: none beyond the pill. Do not duplicate the profile name as a big title in the toolbar.
4. **Flexible spacer** (drag region).
5. **Search field** — width `220px` (expands to `280px` on focus, `--dur-base`), height `28px`, `--bg-control-sunken`, radius `--radius-sm`, leading `search` 14px glyph, placeholder "Search skills", trailing `⌘F` hint in `--label-quaternary` that hides when focused or non-empty; trailing clear `x-circle` when non-empty. Filters the current list live (name, description, origin). `Esc` clears, second `Esc` blurs.
6. **Check for Updates** — 28×28 bordered-less icon button `refresh-cw`, tooltip "Check for Updates (⌘R)". Scope-aware: checks the skills in the current view.
7. **Inspector toggle** — 28×28 icon button `panel-right`, pressed state when inspector is shown.
8. **Primary button** `+ Install Skill` — height `28px`, padding `0 12px`, `--accent` fill, `--accent-contrast` text, `--text-headline` weight 500, radius `--radius-sm`, leading `plus` 14px glyph. The only filled button in the main window.

### 3.5 Main content area

Background `--bg-canvas`. Max readable width is not constrained (it is a list), but text in rows truncates at one line.

**List header** (inside the scroll area, scrolls away):
- Height `44px`, padding `0 20px`.
- Left: view title (`--text-title-3`), e.g. "Emil Design" or "Claude Code".
- Right: secondary text `12 skills · 1 modified · 2 updates` (`--text-callout`, `--label-secondary`), then a sort/filter menu button (`arrow-up-down` 16px) with: Sort by Name / Recently Installed / Recently Updated; Show: All / Modified / Updates Available.
- For a **harness view**, the header right side is a segmented choice: `Use Global (Default)` / `Override ▾` — see §4.1.

**Skill list**:
- Single column of rows (§5.3), `padding: 0 12px` so row hover surfaces have side margin, rows separated by a hairline inset `16px` from the leading edge (like macOS lists). No cards with borders.
- Keyboard: `↑/↓` move selection, `Return` opens Customize, `Space` toggles inspector (Quick Look parity), `⌫` triggers delete confirm, `⌘C`/`⌘V` not used (avoid confusing copy semantics; use the Move/Copy popover).
- Multi-select with `⌘`-click and `⇧`-click; the inspector then shows a multi-selection summary with bulk actions: Move…, Copy…, Check for Updates, Delete…
- Drag rows onto a sidebar profile to **move**; hold `⌥` while dropping to **copy** (cursor shows `+` badge; drop target highlights with `--accent-tint-strong` and 1px `--accent` inset ring).

**Grid mode**: not offered. One good list beats two mediocre layouts.

### 3.6 Inspector (`380px`)

```css
.inspector {
  width: var(--inspector-width);
  background: var(--bg-inspector);
  box-shadow: inset 1px 0 0 var(--separator);
  display: flex; flex-direction: column;
}
```

- **Header** (sticky, `padding: 16px 16px 12px`):
  - Skill name `--text-title-2`, `--tracking-tight`, selectable text.
  - Below: origin badge + status pills (Modified / Update available) in a row, gap `6px`.
  - Then a full-width **segmented control** (§5.2): `Overview` · `Customize` · `Updates`. The Updates segment shows a small accent dot when an update exists.
- **Body** scrolls independently. Tab switch crossfades content (`opacity`, `--dur-fast`), no slide.
- When **Customize** or **Updates** is active and the window is ≥ 1240px, the inspector auto-widens to `520px` (animated `width`, `--dur-slow`, `--ease-standard`) and restores on leaving. The user's manual width overrides this.
- **Expand** button (`maximize-2`, 16px, top-right of header): opens the current tab in a large sheet (`min(1000px, 92vw) × min(720px, 88vh)`) for serious editing/diff review. `⌘⇧E` toggles.

**Overview tab**

Grouped "form" layout, macOS Settings style: label column `96px`, `--text-callout --label-secondary`, right-aligned; value column `--text-body`.

| Group | Rows |
|---|---|
| About | Description (multi-line, full text from `SKILL.md` frontmatter) |
| Origin | Source (badge + `owner/repo` link or path, `--text-mono-small`), Branch, Subpath, Commit (`a1b2c3d`, copy button on hover), Installed (relative date, absolute in tooltip), Last checked |
| Availability | Profiles containing this skill (chips), Live in (harness chips with green dot if currently linked) |
| Files | Count + total size, "Reveal in Finder" link |

Footer actions (bottom-pinned, `padding: 12px 16px`, hairline top): `Move…` `Copy…` (bordered buttons) on the left; `Delete…` (plain, `--red-text`) on the right.

**Customize tab** — see §4.6.
**Updates tab** — see §4.5.

### 3.7 Utility views

- **Updates view** (sidebar → Updates): content list shows only skills with updates across all profiles, grouped by profile with sticky group headers (`--text-footnote` caps). Header right: `Update All (3)` bordered button; if any have local modifications, the button becomes `Update All…` and opens a confirmation listing which modified skills would be overwritten, with per-skill checkboxes (modified ones unchecked by default).
- **Discovered view**: lists unmanaged skills found in harness folders. Row trailing action: `Import` (bordered small button) and a profile picker. Header: `Import All…` (opens Install sheet on "Import Existing" with all pre-selected). Rows show the harness path instead of an origin badge.
- **Settings**: a sheet-free standard view in the content area, grouped form: Appearance (System/Light/Dark), Switching (Single-click activates; Show switch toast), Updates (Check automatically: Never / Daily / Weekly; GitHub token field for rate limits, stored in OS keychain), Harnesses (paths), Advanced (Reveal data folder, Export profiles).

---

## 4. Key User Flows & Micro-interactions

### 4.1 Instant profile switching

Two scopes, one mental model:

- **Global**: the profile all *enabled, non-overridden* harnesses point to.
- **Per-harness override**: a harness pins its own profile regardless of global.

**Entry points**
1. Sidebar profile dot click or double-click (global).
2. `⌘1`–`⌘9` (global, by sidebar order).
3. `⌘K` Quick Switcher (global or per-harness).
4. Harness view header: `Use Global` / `Override ▾`.
5. Harness context menu: Override with ▸ / Use Global Profile.
6. Profile context menu: Activate for ▸ harness.

**Quick Switcher popover (`⌘K`)**

```
┌───────────────────────────────────────┐  width 360px, anchored under scope pill
│ [ Global ▾ ]  ⌕ Switch to profile…    │  scope selector + filter field (autofocus)
│───────────────────────────────────────│
│ ● Default            12 skills   ⌘1   │
│ ● Emil Design   ✓     4 skills   ⌘2   │  ✓ = currently active in chosen scope
│ ○ Poteto PStack       9 skills   ⌘3   │
│───────────────────────────────────────│
│ ↵ Switch   ⌥↵ Switch for this harness │  footer hints, --text-subheadline, tertiary
└───────────────────────────────────────┘
```

- Scope selector menu: `Global`, separator, each harness (with its current profile in secondary text). Default scope = the harness being viewed if in a harness view, otherwise Global.
- Type to filter (fuzzy on name). `↑/↓` move, `Return` switch, `Esc` close.
- In Global scope, harnesses with an override are listed in a footnote line: "Codex keeps its override (Poteto PStack)", with a link "Clear overrides".

**Feedback sequence (all within one frame of the backend returning)**
1. Optimistic: on click, the sidebar dots update immediately (`--dur-fast` crossfade; the newly active dot scales `0.6 → 1` with `--ease-spring`, `--dur-base`).
2. Backend performs the atomic swap and returns `{ profile, scope, harnesses, skillCount, elapsedMs }`.
3. Toast appears bottom-center: **"Switched Claude Code to Emil Design · 4 skills active · 2ms"** (per-harness) or **"Switched to Emil Design · 6 harnesses · 4 skills · 3ms"** (global).
4. Harness counts in the sidebar tick to new values (no counting animation; just swap with a `--dur-fast` opacity fade).
5. On failure, revert optimistic state, toast becomes an error toast: "Couldn't switch Cursor — permission denied on ~/.cursor/skills" with `Details` action. Partial failures report which harnesses succeeded.

No modal confirmation for switching. It is instant and reversible: the toast offers `Undo` (`⌘Z`) for 5s, which re-activates the previous profile.

**Per-harness override UI (harness view header)**

```
Claude Code                         [ Use Global │ Override ▾ ]
~/.claude/skills · following Global → Emil Design
```

- Segmented control with two segments. Selecting `Override` opens a profile menu immediately; choosing a profile applies it. While overridden, the second segment reads `Override: Poteto PStack ▾`.
- Sub-line (`--text-callout --label-secondary`, path in `--text-mono-small`) explains the current state in words.

### 4.2 Install Skill sheet (`⌘N`)

Sheet: `560px` wide, height fits content (max `80vh`), descends from under the toolbar (see §5.5).

```
┌──────────────────────────────────────────────────────────┐
│ Install Skill                                            │ title-1
│                                                          │
│ [ GitHub │ Git URL │ Direct URL │ Local Folder │ Import ] │ segmented, full width
│                                                          │
│ Repository                                               │
│ [ owner/repo or owner/repo/path/to/skill            ]   │ mono placeholder
│ ✓ Found 3 skills in emilkowalski/skills                  │ live validation line
│                                                          │
│ ▸ Advanced  (branch, subpath)                            │ disclosure
│                                                          │
│ ┌ Skills to install ───────────────────────────────────┐ │ appears when repo has >1 skill
│ │ ☑ emil-design-eng       UI polish philosophy…        │ │
│ │ ☑ animation-vocabulary  Glossary of motion terms…    │ │
│ │ ☐ review-animations     …                            │ │
│ └──────────────────────────────────────────────────────┘ │
│                                                          │
│ Install to      [ Emil Design ▾ ]                        │
│ After install   (•) Keep current activation              │
│                 ( ) Activate Emil Design globally         │
│                 ( ) Activate for [ Claude Code ▾ ] only   │
│──────────────────────────────────────────────────────────│
│                                   [ Cancel ] [ Install 2 ]│ footer
└──────────────────────────────────────────────────────────┘
```

Per source:

| Segment | Fields | Validation |
|---|---|---|
| **GitHub** | `owner/repo[/subpath]` (accepts pasted `https://github.com/...` and normalizes it, showing "Recognized GitHub URL" in secondary text) | Debounced 400ms; resolves default branch and lists `SKILL.md` folders. Status line: spinner (12px) "Looking up…", then ✓ green "Found N skills", or ✕ red "Repository not found or private". |
| **Git URL** | URL (`https://`, `ssh://`, `git@`), Advanced: branch/tag/commit, subpath | Same status line; SSH relies on the user's agent. |
| **Direct URL** | Raw URL to `SKILL.md` or a `.zip`/`.tar.gz` | HEAD request; shows content type and size. |
| **Local Folder** | Path field + `Choose…` button (native dialog). Option: `(•) Copy into ez skills  ( ) Link to folder (live edits)` | Checks for `SKILL.md`; shows skill name from frontmatter. |
| **Import** | List of discovered unmanaged skills grouped by harness, with checkboxes and per-row "Origin: Unknown · Set…" link | Import moves the folder into ez skills' store and replaces it with a symlink; explained in a single callout line: "Imported skills are moved into ez skills and linked back, so harnesses see no change." |

- Primary button label reflects count: `Install`, `Install 2`, `Import 3`. Disabled until validation passes.
- `Return` = Install, `Esc` = Cancel, `⌘1`–`⌘5` switch segment while the sheet is focused.
- Install progress: the primary button becomes a determinate inline progress (label "Installing 1 of 2…", button width locked to avoid jitter). The sheet stays open until done, then closes and the list scrolls to and briefly highlights the new rows (`--accent-tint` background fading out over `1200ms`).
- Conflict (same skill name exists in target profile): inline row warning, amber, with choices `Replace` / `Keep Both (rename)` / `Skip`.

### 4.3 Move / Copy between profiles

Entry: row `⋯` menu → `Move to…` / `Copy to…`, inspector footer buttons, context menu, drag to sidebar (`⌥` = copy), or `⌘⇧M`.

**Popover** (anchored to the trigger, `280px`):

```
┌──────────────────────────────────┐
│ [ Move │ Copy ]                  │  segmented, preselected by entry point
│ ⌕ Filter profiles                │
│──────────────────────────────────│
│ ○ Default                        │
│ ○ Poteto PStack   already has it │  disabled, tertiary text
│ + New Profile…                   │
│──────────────────────────────────│
│              [ Cancel ] [ Move ] │
└──────────────────────────────────┘
```

- Single click on a profile row selects; double-click commits.
- Moving out of an active profile shows a one-line note in the popover: "Removes it from Claude Code and Cursor right away."
- After commit: toast "Moved emil-design-eng to Default" with `Undo`. When moved out of the current view, the row collapses (`height → 0`, `opacity → 0`, `--dur-base`, `--ease-accelerate`).

### 4.4 Delete

- `⌫` on selection, or menu → `Delete…`.
- **Alert** (small centered sheet, `400px`): title "Delete "emil-design-eng"?", body "It will be removed from Emil Design and from 2 harnesses using that profile. Local customizations will be lost." Buttons: `Cancel` (default, `Esc`) and `Delete` (red text bordered button; not filled). If the skill is in other profiles, a checkbox: "Also delete from Default and Poteto PStack".
- Deleted skill folders go to the OS Trash (macOS) / XDG trash (Linux), so the toast can offer `Undo` for 5s.

### 4.5 Updates & Diff

**Checking**
- `⌘R` or toolbar button checks the current scope. `⌥⌘R` checks everything.
- Rows being checked show a 12px spinner in place of the update pill slot; results resolve per row as they arrive (no global blocking).
- Result toast: "3 updates available" with `Show` (navigates to Updates view) or "All 12 skills are up to date".
- Rate-limit or network failures show per-row `!` with tooltip and a single toast summary.

**Updates tab (inspector)**

```
┌─────────────────────────────────────────────┐
│ ⚠ You've modified 2 files. Updating will     │  conflict banner (amber), only if modified
│   overwrite your changes.                    │
│   [Keep My Changes ▾]  [View My Changes]     │
│─────────────────────────────────────────────│
│ a1b2c3d  →  f9e8d7c        main · 4 commits │  version line, mono
│ "Tighten motion guidance; add easing table" │  latest commit subject, callout
│─────────────────────────────────────────────│
│ [SKILL.md +12 −3] [easing.md +40] [old.md −]│  file pills, horizontally scrollable
│─────────────────────────────────────────────│
│ @@ -14,7 +14,9 @@ ## Motion                 │  hunk header
│ 14 14   Prefer ease-out for entering…        │
│ 15    − Use 300ms for all transitions.       │
│    15 + Use 150–250ms; scale with distance.  │
│    16 + Never animate layout on scroll.      │
│ 16 17   …                                    │
│ ⋯ 22 unchanged lines ⋯                       │  expandable
│─────────────────────────────────────────────│
│ [ Skip This Version ]        [ Apply Update ]│  footer
└─────────────────────────────────────────────┘
```

- **Version line**: `installed SHA → upstream SHA` (`--text-mono-small`), branch, commit count; for raw URLs, show "Content changed · fetched 2 min ago" instead.
- **File pills**: one per changed file, `--radius-pill`, height `22px`, `--bg-control-sunken`; filename `--text-mono-small`, then `+N` in `--green-text` and `−N` in `--red-text`. Added files show a leading green `+` glyph; deleted files show red `−` and strikethrough name; renamed show `old → new`. Selected pill uses `--accent-tint-strong` background and `--accent` text. Clicking scrolls the diff to that file (all files render in one scroll; pills act as an index; the current file's pill highlights as you scroll).
- **Diff view**: see §5.6.
- **Conflict banner** (only if the skill is locally modified and upstream changed the same files; if upstream changed other files only, the banner is softer: "Your edits to `SKILL.md` will be kept; upstream changes 2 other files."):
  - Amber tint background, 1px `--amber` left inset bar, `alert-triangle` glyph in `--amber-text`.
  - `Keep My Changes ▾` menu: **Keep my changes** (apply upstream only to unmodified files; default) · **Overwrite with upstream** · **Save my version as a copy, then update** (creates `name-custom` in the same profile).
  - `View My Changes` toggles the diff source to "Upstream (original) ↔ Mine" so users see what they'd lose.
- **Diff source switch** (small segmented above pills when modified): `Upstream changes` / `My changes` / `Mine vs New`.
- **Apply Update** (filled accent, the only filled button in the inspector): if overwriting is involved, label becomes `Overwrite & Update` in red-tinted bordered style and requires the conflict choice to be made. On success: toast "Updated animation-vocabulary to f9e8d7c", the update pill disappears with a `--dur-base` fade, version line updates.
- **Skip This Version**: hides this upstream SHA from update counts until a newer one appears.

### 4.6 Customize (in-app editing)

Inspector `Customize` tab (auto-widens to 520px), or expanded sheet for comfort.

```
┌───────────────┬──────────────────────────────┐
│ FILES         │ SKILL.md            • Edited │  file header
│ ▾ emil-design │──────────────────────────────│
│   SKILL.md  • │  1  ---                      │
│   ▸ refs      │  2  name: emil-design-eng    │
│     easing.md │  3  description: …           │
│ + New File    │  …                           │
│               │                              │
│               │                              │
│───────────────┴──────────────────────────────│
│ ● Modified from upstream (2 files)  [Revert ▾] [Save ⌘S] │
└──────────────────────────────────────────────┘
```

- **File tree** (`160px`, collapsible with a splitter): `--text-callout`, row height `24px`, folder disclosure chevrons, amber `•` after files modified vs upstream, blue `•` for unsaved edits. Context menu: New File, New Folder, Rename, Delete, Reveal, Revert to Upstream.
- **Editor**: CodeMirror 6 with a minimal theme from tokens: `--bg-code`, `--text-mono`, line numbers in `--diff-line-no`, active line `--bg-hover`, selection `--accent-tint-strong`, caret `--accent`. Markdown highlighting only (headings bold, frontmatter keys `--label-secondary`, code spans `--bg-control-sunken`). Soft-wrap on. No minimap.
- **Saving**: explicit `⌘S` (and auto-save on blur/tab switch after 1s idle; setting). Saved edits write to the skill's store folder; since harnesses use symlinks, they see the change immediately — say so once in the first-save toast: "Saved · live in Claude Code and Cursor".
- **Modified indicator**: once any file differs from the recorded upstream commit, the skill is "Modified": amber dot in the row, `Modified` pill in the inspector header, bottom bar text "Modified from upstream (N files)". `Revert ▾` menu: Revert This File / Revert All to Upstream (alert confirm).
- Frontmatter validation: if `name`/`description` missing or malformed YAML, show an inline red underline and a bottom-bar message; Save still allowed (warn, don't block).

### 4.7 First run & harness detection

1. Single welcome view in content area (no multi-step wizard): title "Welcome to ez skills", one line of explanation, and a checklist of detected harnesses with their skill counts and checkboxes ("Manage this harness").
2. Primary: `Import 23 Skills into "Default"`. Secondary: `Start Empty`.
3. Import runs the Import Existing flow and lands on the Default profile view with a toast.

### 4.8 Toasts

- Position: bottom-center of the content area (not window), `24px` from bottom.
- Size: height `36px`, padding `0 14px`, radius `--radius-lg`, `--bg-elevated` with `--blur-popover`, `--shadow-toast`, `--text-body`.
- Content: optional 16px leading glyph (`check` green for success, `alert-triangle` amber, `x-octagon` red), message, optional action buttons (plain accent text, e.g. `Undo`, `Show`), separated by a hairline vertical divider.
- Timing (`--dur-toast` visible, pauses on hover): enter `translateY(8px) scale(0.98) → 0, 1` + opacity, `--dur-base`, `--ease-decelerate`; exit opacity + `translateY(4px)`, `--dur-fast`, `--ease-accelerate`.
- Stacking: new toast replaces the old one (crossfade), never stacks more than one. Errors stay until dismissed.
- Timing metric: render `· 2ms` in `--label-secondary` with `font-variant-numeric: tabular-nums`. Show `<1ms` for sub-millisecond results.

### 4.9 Micro-interaction table

| Element | Trigger | Response | Duration / curve |
|---|---|---|---|
| Sidebar item | hover | `--bg-hover` | `--dur-instant` |
| Sidebar item | select | `--bg-sidebar-selected`, glyph → `--accent` | `--dur-fast` |
| Profile dot | activate | fill crossfade + scale 0.6 → 1 | `--dur-base`, `--ease-spring` |
| Skill row | hover | bg `--bg-hover`; quick actions fade in | `--dur-instant` |
| Skill row | select | bg `--bg-selected-focus` (or `--bg-selected` if list unfocused) | `--dur-fast` |
| Segmented thumb | change | thumb slides (`transform: translateX`) | `--dur-fast`, `--ease-standard` |
| Sheet | open | backdrop fade; sheet `translateY(-12px) → 0`, opacity 0 → 1 | `--dur-slow`, `--ease-decelerate` |
| Sheet | close | reverse | `--dur-base`, `--ease-accelerate` |
| Popover/menu | open | `scale(0.97) → 1`, opacity, origin at anchor | `--dur-base`, `--ease-decelerate` |
| Popover/menu | close | opacity only | `--dur-instant` |
| Inspector | open/close | width 0 ↔ 380px (content fades after width settles) | `--dur-slow`, `--ease-standard` |
| Update pill | appears | opacity + scale 0.9 → 1 | `--dur-fast` |
| Row removal | move/delete | height → 0, opacity → 0 | `--dur-base`, `--ease-accelerate` |
| Buttons | press | `--bg-pressed` / `--accent-pressed`; **no** scale | `--dur-instant` |

Only `transform` and `opacity` animate, except the inspector width and row-removal height (both on elements with `contain: layout`). Respect `prefers-reduced-motion: reduce`: all durations become `0.01ms` except opacity fades, which stay at `--dur-fast`; remove scale/translate.

---

## 5. Component Specs

All interactive components: `cursor: default` (macOS convention; no pointer cursor on buttons), visible focus ring on keyboard focus only (`:focus-visible`): `box-shadow: 0 0 0 3px var(--focus-ring)` with `outline: none`, radius matches the component.

### 5.1 Sidebar Item

```
[ dot/glyph 16 ] [ label · flex · ellipsis ] [ trailing: badge | count | hint ]
```

| Prop | Value |
|---|---|
| Height | `28px` |
| Padding | `0 8px` |
| Gap | `8px` |
| Radius | `--radius-sm` |
| Font | `--text-body`, `--label-primary` |
| Leading | 16px glyph (`--label-secondary`) or 8px status dot centered in 16px box |
| Trailing count | `--text-subheadline`, `--label-tertiary`, tabular-nums |
| Hover | `--bg-hover` |
| Selected | `--bg-sidebar-selected`; glyph `--accent`; label weight stays 400 (macOS does not bold selection) |
| Selected + window inactive | glyph returns to `--label-secondary` |
| Drop target | `--accent-tint-strong` + `inset 0 0 0 1px var(--accent)` |
| Editing (rename/new) | inline 22px text field, `--bg-control`, 1px `--accent` ring |

Status dot: `8px` circle. Active = `--green` fill + `0 0 0 2px var(--green-tint)` halo. Override-active = transparent fill, `1.5px solid var(--green)`. Inactive = `1.5px solid var(--label-quaternary)`.

### 5.2 Segmented Control

| Prop | Regular | Small |
|---|---|---|
| Height | `28px` | `22px` |
| Track | `--bg-control-sunken`, radius `--radius-md`, padding `2px` | radius `--radius-sm` |
| Segment | flex 1 (or intrinsic for toolbar use), `--text-callout` weight 500, `--label-secondary` | `--text-subheadline` |
| Selected thumb | `--bg-elevated` (light) / `rgba(255,255,255,0.14)` (dark), radius `--radius-sm`, `--shadow-segment`; label `--label-primary` | same |
| Dividers | 1px × 12px `--separator` between unselected adjacent segments; hidden next to thumb | same |
| Motion | single absolutely positioned thumb translating between segments, `--dur-fast` | same |
| Keyboard | `role="tablist"`, `←/→` move, segments are `role="tab"` | |
| Badge dot | 6px `--accent` circle, top-right of label, `4px` offset | |

### 5.3 Skill Row

```
┌───────────────────────────────────────────────────────────────────────────────┐
│ [glyph 20]  emil-design-eng  • ·  [⌂ GitHub]  [Update]          [⇄][✎][⟳][⋯]  │  line 1
│             Encodes Emil Kowalski's philosophy on UI polish, component…        │  line 2
└───────────────────────────────────────────────────────────────────────────────┘
```

| Prop | Value |
|---|---|
| Height | `56px` (`--row-height`) |
| Padding | `0 12px 0 10px`, margin `0` inside list padding `12px` |
| Radius (hover/selected surface) | `--radius-md` |
| Separator | hairline at bottom, inset `42px` left (aligned to text), hidden on hover/selected and on the row above a hovered/selected row |
| Leading | 20px glyph `file-text` in `--label-tertiary` (or harness monogram in Discovered) |
| Line 1 | name `--text-headline` `--label-primary`; then **Modified dot** (6px `--amber`, `4px` gap, tooltip "Modified locally"); then origin badge (§5.4), then **Update pill** if available |
| Line 2 | description `--text-callout` `--label-secondary`, 1 line, ellipsis |
| Quick actions | right-aligned, 24×24 icon buttons, 4px gap: Move to Profile (`arrow-right-left`), Customize (`pencil`), Check Update (`refresh-cw`), More (`more-horizontal`). Visible on hover, on selection, and on keyboard focus within row; hidden (`opacity: 0`, still in layout to avoid reflow) otherwise. Each has a tooltip with shortcut. |
| Trailing metadata (when actions hidden) | relative "updated 3d ago" in `--text-subheadline --label-tertiary`, crossfades with actions |
| States | hover `--bg-hover`; selected `--bg-selected-focus`; selected+unfocused `--bg-selected`; checking = 12px spinner in update slot; broken link = red `!` badge after name; disabled (harness view, skill not linked) = 50% opacity |
| More menu | Customize · Move to… · Copy to… · Check for Update · ─ · Reveal in Finder · Copy Origin URL · ─ · Delete… (red) |
| Context menu | identical to More menu |
| a11y | `role="option"` in a `role="listbox"` with `aria-multiselectable`; quick actions reachable via `Tab` when row focused |

### 5.4 Badges & Pills

Three shapes, three jobs. Never mix them.

**Origin badge** (static, informational)
- Height `18px`, padding `0 6px`, radius `--radius-xs`, `--bg-control-sunken`, `--text-subheadline` weight 500, `--label-secondary`, leading 12px glyph, gap `4px`.
- Labels: `GitHub`, `Git`, `URL`, `Local`, `Linked` (local folder linked live), `Unknown` (imported without origin, `--label-tertiary`).
- Tooltip: full origin (`emilkowalski/skills · main · /emil-design-eng`).

**Status pill** (actionable)
- Height `20px`, padding `0 8px`, radius `--radius-pill`, `--text-subheadline` weight 600.
- `Update`: `--accent-tint` bg, `--accent` text. Click → inspector Updates tab.
- `Modified` (inspector header only; rows use the dot): `--amber-tint` bg, `--amber-text` text.
- `Conflict`: `--red-tint`, `--red-text` (upstream changed files you edited).
- Hover: tint deepens to `--accent-tint-strong` (or equivalent).

**Count badge** (numbers in sidebar)
- Min-width `18px`, height `16px`, padding `0 5px`, radius `--radius-pill`, `--text-footnote` weight 600, tabular-nums.
- Accent (Updates): `--accent` bg, `--accent-contrast` text.
- Neutral (Discovered): `--bg-pressed` bg, `--label-secondary` text.
- When the sidebar item is selected, accent badge stays accent (do not invert).

**Override badge** (harness item)
- Height `16px`, padding `0 6px`, radius `--radius-xs`, `--amber-tint` bg, `--amber-text`, `--text-footnote` weight 600, max-width `84px` with ellipsis. Content: overriding profile name. Tooltip: "Overrides Global (Emil Design) with Poteto PStack".

### 5.5 Modal Sheets & Alerts

| Prop | Sheet | Alert |
|---|---|---|
| Width | `560px` (Install), `480px` (Add Harness, New Profile), `min(1000px, 92vw)` (expanded editor/diff) | `400px` |
| Position | horizontally centered over content+inspector, top `= --toolbar-height - 4px` (appears to come out of the toolbar) | centered vertically at 30% |
| Surface | `--bg-elevated`, radius `--radius-xl`, `--shadow-sheet`, `overflow: hidden` | same |
| Backdrop | `--backdrop` over the whole window **except** the sidebar on macOS keeps vibrancy visible beneath; click backdrop does nothing for forms (prevents data loss), closes for read-only sheets | same |
| Padding | `20px 24px` | `20px` |
| Title | `--text-title-1`, `--tracking-tight`, margin-bottom `16px` | `--text-title-3` + body `--text-body` |
| Form rows | label column `110px`, `--text-body` right-aligned `--label-secondary`; control column flex; row gap `12px` | — |
| Footer | hairline top, `padding: 12px 24px`, buttons right-aligned, gap `8px`; destructive/secondary buttons left-aligned if present | buttons right-aligned |
| Buttons | height `--control-height` (28px); primary filled accent; `Cancel` bordered | — |
| Keyboard | `Esc` cancels, `Return` triggers default button, `⌘.` cancels; focus trapped; first field autofocused | same |
| Motion | see §4.9 | same |
| a11y | `role="dialog"`, `aria-modal="true"`, `aria-labelledby` → title | `role="alertdialog"` |

Only one sheet at a time. A sheet that needs a sub-decision uses an inline disclosure or an alert, never a second sheet.

**Buttons** (used throughout):

| Variant | Spec |
|---|---|
| Primary | `--accent` bg, `--accent-contrast`, `--text-body` weight 500, radius `--radius-sm`, height 28, padding `0 12px`; hover `--accent-hover`; pressed `--accent-pressed`; disabled 40% opacity |
| Bordered | `--bg-control`, `inset 0 0 0 0.5px var(--border-control)`, `--shadow-control`, `--label-primary` |
| Plain | no bg; `--accent` text; hover `--bg-hover` |
| Destructive | bordered with `--red-text` label; never a red fill except "Overwrite & Update" confirmation in an alert |
| Icon | 28×28 (toolbar) or 24×24 (rows), radius `--radius-sm`, glyph `--label-secondary`, hover `--bg-hover`, pressed `--bg-pressed`, active/toggled `--bg-pressed` + glyph `--label-primary` |

**Text field**: height 28, `--bg-control`, `inset 0 0 0 0.5px var(--border-control)`, radius `--radius-sm`, padding `0 8px`, `--text-body`; focus: border `--accent` + focus ring. Monospace variant uses `--text-mono` (URLs, paths, SHAs).

### 5.6 Diff Viewer

Unified diff, Xcode-like: calm, dense, monospace, no heavy chrome.

```css
.diff {
  font: var(--text-mono);
  background: var(--bg-code);
  font-variant-ligatures: none;
  tab-size: 4;
  -webkit-user-select: text; user-select: text;
}
.diff-file-header {        /* sticky per file */
  position: sticky; top: 0;
  height: 32px; padding: 0 12px;
  display: flex; align-items: center; gap: 8px;
  background: var(--bg-inspector);
  box-shadow: inset 0 -1px 0 var(--separator);
  font: var(--text-headline);
}
.diff-hunk {
  height: 24px; padding: 0 12px;
  background: var(--diff-hunk-bg);
  color: var(--diff-hunk-text);
  font: var(--text-mono-small);
}
.diff-line {
  display: grid;
  grid-template-columns: 36px 36px 16px 1fr;   /* old no. | new no. | sign | code */
  min-height: 18px;
}
.diff-line .ln { color: var(--diff-line-no); text-align: right; padding-right: 8px; user-select: none; }
.diff-line .sign { text-align: center; user-select: none; }
.diff-line.add  { background: var(--diff-add-bg); }
.diff-line.add  .ln, .diff-line.add .sign { background: var(--diff-add-gutter); color: var(--diff-add-text); }
.diff-line.del  { background: var(--diff-del-bg); }
.diff-line.del  .ln, .diff-line.del .sign { background: var(--diff-del-gutter); color: var(--diff-del-text); }
.diff-line .w-add { background: var(--diff-word-add); border-radius: 2px; }
.diff-line .w-del { background: var(--diff-word-del); border-radius: 2px; }
```

| Element | Spec |
|---|---|
| File header | file glyph, path (`--text-mono-small`), `+N −N` counts, trailing chevron to collapse file, "Open in Customize" icon button for modified files |
| Hunk header | `@@ -14,7 +14,9 @@` followed by nearest heading/context (`## Motion`) in `--label-secondary` |
| Lines | old/new line numbers in gutters; `+` / `−` sign column (use U+2212 for minus); code wraps (`white-space: pre-wrap; word-break: break-word`) with hanging indent matching the code column |
| Intra-line highlights | word-level diff for changed line pairs (`w-add` / `w-del`) |
| Collapsed context | row "⋯ 22 unchanged lines" (`--text-subheadline`, `--label-tertiary`, center) clickable to expand by 20 lines or all (`⌥`-click) |
| Context lines | 3 above/below each hunk |
| Binary/large files | placeholder row: "Binary file changed · 12 KB → 14 KB" |
| Whole-file add/delete | header shows "New file" / "Deleted" pill; body collapsed by default if > 200 lines |
| Empty diff | "No changes in this file" |
| Keyboard | `j`/`k` next/previous hunk, `n`/`p` next/previous file, `⌘F` searches within diff when focused |
| Performance | virtualize lines beyond 2,000; compute diff in Rust (`similar` crate) and send pre-tokenized line arrays |
| Color-blind safety | color is never the only signal: sign column and line numbers carry meaning |

**Conflict banner** (top of Updates tab):
- `padding: 10px 12px`, radius `--radius-md`, `--amber-tint` bg, `inset 3px 0 0 var(--amber)`, margin `12px 16px 0`.
- Glyph 16px `alert-triangle` `--amber-text`; title `--text-headline`; body `--text-callout`; actions are small (22px) bordered buttons.
- Red variant (`--red-tint`, `--red`) when upstream changed the same lines the user edited.

### 5.7 Empty States

Centered in the content area, max-width `320px`, vertical center slightly above middle (`translateY(-8%)`).

| Prop | Value |
|---|---|
| Glyph | 32px, stroke 1.25, `--label-tertiary` |
| Title | `--text-title-3`, `--label-primary`, margin-top `12px` |
| Body | `--text-callout`, `--label-secondary`, center, margin-top `4px` |
| Action | one bordered or primary button, margin-top `16px` (primary only when it is the obvious next step) |

Copy:

| View | Glyph | Title | Body | Action |
|---|---|---|---|---|
| Empty profile | `package` | No skills in Emil Design | Install a skill from GitHub, a URL, or a folder. | `Install Skill` (primary) |
| Harness with no skills | `folder-open` | Codex has no skills | It follows Global → Emil Design, which is empty. | `Choose Profile…` |
| Search, no results | `search` | No results for "anim" | Check the spelling or search all profiles. | `Search All Profiles` (plain) |
| Updates, none | `check-circle` | Everything is up to date | Last checked 2 minutes ago. | `Check Again` |
| Discovered, none | `scan-search` | No unmanaged skills | Skills added outside ez skills will appear here. | — |
| Harness not found | `circle-dashed` | Cursor isn't installed | Expected skills at ~/.cursor/skills | `Choose Folder…` |
| No inspector selection | — | (inspector shows) Select a skill to see details | — | — |

### 5.8 Menus & Popovers

- Surface: `--bg-elevated` at 92% + `--blur-popover`, radius `--radius-md` (menus) / `--radius-lg` (popovers), `--shadow-popover`, padding `4px`.
- Menu item: height `24px`, padding `0 10px`, radius `--radius-xs`, `--text-body`; hover/keyboard highlight = `--accent` bg + `--accent-contrast` text (native macOS menu behavior); shortcut right-aligned in `--label-tertiary` (inverted on highlight); separators `1px --separator` with `4px` vertical margin; submenu chevron.
- Prefer **native context menus** via Tauri's `Menu` API for right-click (fully native look); use the HTML menu component only for in-content dropdowns (scope selector, sort).
- Popovers have no arrow on macOS Sequoia style; offset `6px` from anchor.

### 5.9 Tooltips

- Delay `600ms` (subsequent tooltips within 1s show instantly), `--bg-elevated`, `--text-subheadline`, padding `4px 8px`, radius `--radius-xs`, `--shadow-popover`. Include shortcut: "Check for Updates  ⌘R".

---

## 6. Keyboard Shortcuts

Also mirrored in the native app menu (macOS) so they're discoverable.

| Shortcut | Action | Menu |
|---|---|---|
| `⌘K` | Quick Profile Switcher | Profile ▸ Switch Profile… |
| `⌘1` – `⌘9` | Activate profile N globally | Profile ▸ (list) |
| `⌥⌘1` – `⌥⌘9` | Activate profile N for the viewed harness (Linux: `Ctrl+Shift+1–9`) | Profile ▸ Activate for Harness |
| `⌘N` | Install Skill | File ▸ Install Skill… |
| `⇧⌘N` | New Profile | File ▸ New Profile |
| `⌘F` | Focus search | Edit ▸ Find |
| `⌘R` | Check for updates (current view) | Skill ▸ Check for Updates |
| `⌥⌘R` | Check all skills for updates | Skill ▸ Check All |
| `⇧⌘U` | Go to Updates view | View ▸ Updates |
| `⌘E` | Customize selected skill | Skill ▸ Customize |
| `⇧⌘M` | Move / Copy selected skill… | Skill ▸ Move to… |
| `⌘⌫` / `⌫` | Delete selected skill… | Skill ▸ Delete… |
| `⌘S` | Save file (Customize) | File ▸ Save |
| `⌘Z` | Undo last switch / move / delete (within 5s toast window; then app-level undo stack) | Edit ▸ Undo |
| `⌥⌘I` | Toggle inspector | View ▸ Show Inspector |
| `⌃⌘S` | Toggle sidebar | View ▸ Show Sidebar |
| `⇧⌘E` | Expand inspector tab to sheet | View ▸ Expand |
| `⌘[` / `⌘]` | Previous / next inspector tab | View |
| `⌘,` | Settings | ez skills ▸ Settings… |
| `Space` | Toggle inspector for selection | — |
| `Return` | Customize selection | — |
| `Esc` | Close popover/sheet, clear search, deselect | — |

On Linux, `⌘` maps to `Ctrl` and `⌥` to `Alt`; shortcut hints render as `Ctrl+K` (with `+`, Linux convention). `Ctrl+Alt+digit` can collide with desktop workspace bindings (GNOME, KDE), so on Linux the per-harness switch uses `Ctrl+Shift+digit`. All shortcuts are listed (and rebindable) in Settings ▸ Shortcuts.

---

## 7. Copy & Voice

- Plain, short, specific. Sentence case everywhere except proper names ("Claude Code", "Emil Design").
- Verbs on buttons: Install, Import, Switch, Move, Copy, Update, Apply Update, Revert, Delete. Never "OK".
- Ellipsis (`…`, U+2026) on any command that opens further UI before acting.
- Say what happens on disk when it matters: "Removes it from Claude Code and Cursor right away."
- Numbers: tabular figures; durations `2ms`, `<1ms`, `1.2s`; dates relative ("3d ago") with absolute tooltip.
- No exclamation marks, no emoji, no "AI-powered", no "magic".
- Product name is always lowercase `ez skills`, including at sentence start in the UI (menu bar: "ez skills").

---

## 8. Accessibility

- **Contrast**: body text ≥ 4.5:1 against its surface in both themes; secondary text ≥ 4.5:1 on `--bg-canvas` (`--label-secondary` at 55% passes on white and on `#1E1E1E`); tertiary text is decorative or paired with a stronger signal.
- **Not color alone**: modified = dot **and** tooltip **and** "Modified" in inspector; diff uses signs; active profile uses filled vs hollow dot shape.
- **Keyboard**: every action reachable without a pointer; logical focus order sidebar → toolbar → list → inspector (`F6` cycles panes, matching macOS); roving tabindex in lists.
- **Screen readers**: sidebar is `role="navigation"` with `aria-label`; profile items announce "Emil Design, active globally, 4 skills"; toast region `aria-live="polite"` (errors `assertive`).
- **Reduced motion**: see §4.9.
- **Reduced transparency** (`prefers-reduced-transparency: reduce`, and always on Linux without compositor): use `--bg-sidebar-solid` / `--bg-toolbar-solid`, drop backdrop blur.
- **Increased contrast** (`prefers-contrast: more`): separators and control borders double alpha; `--label-secondary` → 70%.
- **Text size**: respect browser zoom (`⌘+`/`⌘−` mapped to webview zoom, 85%–150%); layout tested at 125%.
- Hit targets: minimum 24×24 for icon buttons inside rows, 28×28 in toolbar.

---

## 9. Platform Notes

### macOS

- `tauri.conf.json` window: `"titleBarStyle": "Overlay"`, `"hiddenTitle": true`, `"transparent": true`, `"trafficLightPosition": { "x": 20, "y": 26 }` (vertically centered in the 52px toolbar). Apply vibrancy with `window-vibrancy` (`NSVisualEffectMaterial::Sidebar`) or Tauri v2 `windowEffects`.
- Sidebar top padding `52px` (traffic lights live there). When the sidebar is collapsed, toolbar gets `padding-left: 78px`.
- Use native menus (app menu + context menus) via Tauri Menu API.
- Window inactive state: listen to window focus/blur, set `<html data-window-active="false">`; reduce selection tint to `--bg-selected`, sidebar glyph accent → secondary, primary button stays accent (macOS keeps default buttons colored only in key windows; acceptable compromise).

### Linux

- `decorations: false`; the 52px toolbar renders window controls on the **right** (minimize, maximize, close: 24px circular icon buttons, `--label-secondary` glyphs, `--bg-hover` on hover, close hover `--red` bg + white glyph). Respect `gtk-decoration-layout` if readable via backend (left-side controls on some setups); otherwise default right.
- No traffic-light inset. The sidebar's top `52px` becomes a drag-region strip holding the app name `ez skills` (`--text-headline`, `--label-secondary`, `padding-left: 16px`), vertically centered to match the toolbar; sections start `12px` below it.
- No vibrancy: use `--bg-sidebar-solid`, `--bg-toolbar-solid`.
- Font fallbacks: Inter (if bundled) → Cantarell/Ubuntu → system-ui. Bundle Inter Variable and JetBrains Mono for consistency (~400 KB) if visual parity matters; otherwise rely on system.
- `-webkit-font-smoothing: antialiased` only on macOS dark mode surfaces (avoid on Linux, where it degrades rendering).
- Shortcut glyphs render as text (`Ctrl+K`) — see §6.

Platform detection: backend exposes `platform()`; set `<html data-platform="macos|linux">` before first paint (inline in `index.html` via Tauri `os` plugin or an injected global) to avoid layout flash.

```css
[data-platform="macos"] .sidebar { padding-top: var(--toolbar-height); }
[data-platform="linux"] .sidebar { padding-top: 0; }
[data-platform="linux"] .toolbar { padding-left: var(--space-7); }
[data-platform="macos"] .toolbar[data-sidebar-collapsed="true"] { padding-left: var(--traffic-light-inset); }
```

---

## 10. Implementation Checklist

Global CSS baseline:

```css
html, body, #root { height: 100%; margin: 0; }
body {
  font: var(--text-body);
  color: var(--label-primary);
  background: transparent;                 /* macOS vibrancy shows through sidebar */
  -webkit-font-smoothing: antialiased;     /* macOS only via [data-platform] */
  -webkit-user-select: none; user-select: none;   /* app chrome is not selectable */
  cursor: default;
  overflow: hidden;
}
.selectable, input, textarea, .cm-editor, .diff { -webkit-user-select: text; user-select: text; }
:focus { outline: none; }
:focus-visible { box-shadow: 0 0 0 3px var(--focus-ring); }
::selection { background: var(--accent-tint-strong); }
* { font-variant-numeric: tabular-nums; }   /* scope to numeric elements if it affects text */
```

Build order (each step usable on its own):

1. Tokens + app shell (sidebar, toolbar with drag region, empty content, inspector frame), platform/theme attributes.
2. Sidebar items, profile dots, count badges; profile switching with optimistic state + toast.
3. Skill rows, list keyboard model, origin badges, quick actions, context menus.
4. Inspector Overview + segmented control.
5. Install sheet (GitHub first, then the other sources), Import Existing, first run.
6. Move/Copy popover, drag-to-sidebar, delete alert, undo.
7. Updates check, Updates view, diff viewer, conflict banner, apply.
8. Customize editor (CodeMirror), file tree, modified tracking, revert.
9. Settings, Add Harness sheet, Linux window controls, a11y pass, reduced motion/transparency pass.

Definition of done for visual quality:
- Side-by-side with Finder/Notes/System Settings in both themes, nothing looks louder than them.
- Exactly one filled accent button visible per view (excluding alerts).
- Every number that can change (counts, durations) uses tabular figures and doesn't shift layout.
- No layout shift on hover anywhere (quick actions reserve their space).
- Profile switch from keypress to toast < 50ms perceived; no spinner ever shown for a switch.
