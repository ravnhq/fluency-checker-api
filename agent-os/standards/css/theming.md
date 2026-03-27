# Theming

## Color Tokens

Two token layers in `src/styles.css`:

1. **Brand tokens** — semantic names tied to product identity (ocean/tropical theme):
   - `--sea-ink`, `--sea-ink-soft` — text colors
   - `--lagoon`, `--lagoon-deep` — accent/link colors
   - `--palm` — green accent
   - `--sand`, `--foam` — background tones
   - `--surface`, `--surface-strong` — card/glass backgrounds

2. **shadcn tokens** — oklch-based (`--background`, `--foreground`, `--primary`, etc.) for component library compatibility.

Use brand tokens for custom UI. Use shadcn tokens inside shadcn components.

## Dark Mode

Three-state system:

- `[data-theme="dark"]` — explicit dark
- `[data-theme="light"]` — explicit light
- No attribute — follows `prefers-color-scheme`

Both brand and shadcn tokens are overridden in dark mode.

## Custom CSS Classes

Create a CSS class (not inline Tailwind) when:

- The style involves complex visuals (gradients, multi-layer shadows, pseudo-elements)
- The same combination appears 3+ times

Examples: `.island-shell`, `.feature-card`, `.nav-link`

Use inline Tailwind for spacing, layout, and simple one-off styles.

## Stack

- Tailwind v4 — no `tailwind.config.js`, configured via CSS imports
- shadcn/ui nova preset (`@import "shadcn/tailwind.css"`)
- `@theme inline` block maps CSS vars to Tailwind tokens
- `@custom-variant dark` for dark mode variant
