---
name: mynextrace
description: Lightweight, high-scanability bilingual race calendar for road running, trail running, and HYROX.
colors:
  pine-accent: "#0c5a45"
  pine-deep: "#084434"
  pine-tint: "#e3f0eb"
  pine-tint-strong: "#d5e8e0"
  canvas-sage: "#f4f6f4"
  surface-paper: "#ffffff"
  surface-mist: "#eef1ee"
  surface-hover: "#fafbfa"
  ink-charcoal: "#17201d"
  ink-muted: "#52605b"
  ink-subtle: "#5f6b66"
  border-hairline: "#d5dcd8"
  border-strong: "#7f8c86"
typography:
  headline:
    fontFamily: "system-ui, -apple-system, 'Segoe UI', 'Noto Sans TC', 'PingFang HK', 'Microsoft JhengHei', sans-serif"
    fontSize: "1.75rem"
    fontWeight: 700
    lineHeight: 1.2
    letterSpacing: "-0.02em"
  title:
    fontFamily: "system-ui, -apple-system, 'Segoe UI', 'Noto Sans TC', 'PingFang HK', 'Microsoft JhengHei', sans-serif"
    fontSize: "1.125rem"
    fontWeight: 700
    lineHeight: 1.3
    letterSpacing: "-0.02em"
  body:
    fontFamily: "system-ui, -apple-system, 'Segoe UI', 'Noto Sans TC', 'PingFang HK', 'Microsoft JhengHei', sans-serif"
    fontSize: "1rem"
    fontWeight: 400
    lineHeight: 1.5
  label:
    fontFamily: "system-ui, -apple-system, 'Segoe UI', 'Noto Sans TC', 'PingFang HK', 'Microsoft JhengHei', sans-serif"
    fontSize: "0.8125rem"
    fontWeight: 600
    lineHeight: 1.4
rounded:
  md: "10px"
  lg: "14px"
  pill: "999px"
spacing:
  sm: "0.5rem"
  md: "1rem"
  lg: "1.5rem"
  xl: "2rem"
components:
  pill-active:
    backgroundColor: "{colors.pine-accent}"
    textColor: "{colors.surface-paper}"
    rounded: "{rounded.pill}"
    padding: "0 0.85rem"
  button-secondary:
    backgroundColor: "{colors.surface-paper}"
    textColor: "{colors.ink-charcoal}"
    rounded: "{rounded.md}"
    padding: "0.55rem 1rem"
  card-surface:
    backgroundColor: "{colors.surface-paper}"
    textColor: "{colors.ink-charcoal}"
    rounded: "{rounded.lg}"
    padding: "1rem 1.25rem"
---

# Design System: mynextrace

## Overview

**Creative North Star: "The Race Timing Sheet"**

`mynextrace` is built with athletic restraint and schedule precision. Runners arrive to answer concrete questions—when is the race, where is it, what distances exist, and is registration open—not to wade through marketing copy or decorative gradients. Every surface prioritizes immediate scanability, crisp tabular alignment, and calm contrast across English and Hong Kong Traditional Chinese.

The visual system relies on light-mode paper surfaces over a subtle cool-sage canvas, anchored by deep pine green for active controls and links. Discipline and registration badges carry understated, WCAG-AA-compliant semantic tints so runners can distinguish Road, Trail, and HYROX events at a glance without visual noise.

**Key Characteristics:**
- Operate-first schedule clarity with zero marketing hero bloat
- Flat tonal layering and crisp 1px borders instead of heavy drop shadows
- Tabular numerals (`font-variant-numeric: tabular-nums`) for every date, distance, elevation, and count
- Bilingual parity (`en` and `zh-HK`) with native system CJK font fallbacks and accessible 40px+ touch targets

## Colors

A calm, daylight-legible light palette built on cool sage neutrals and deep pine accents.

### Primary
- **Pine Accent** (`#0c5a45`): Active filter pills, active language toggle, primary links, focus outlines, and caret color.
- **Pine Deep** (`#084434`): Hover/active emphasis for primary actions.
- **Pine Tint** (`#e3f0eb`) / **Pine Tint Strong** (`#d5e8e0`): Subtle selection highlights and active tinted controls.

### Neutral
- **Canvas Sage** (`#f4f6f4`): Page background canvas.
- **Surface Paper** (`#ffffff`): Header, race cards/rows, detail panels, and form controls.
- **Surface Mist** (`#eef1ee`): Filter panel well and muted hover surfaces.
- **Ink Charcoal** (`#17201d`): Primary headings, race names, and dates.
- **Ink Muted** (`#52605b`) / **Ink Subtle** (`#5f6b66`): Secondary metadata, venues, and helper labels.
- **Border Hairline** (`#d5dcd8`) / **Border Strong** (`#7f8c86`): Card separators and interactive control borders.

**The Quiet Signal Rule.** Reserve saturated color exclusively for active states, primary CTAs, and semantic discipline/status badges; keep structural chrome strictly neutral.

## Typography

**Display / Body / Label Fonts:** System sans-serif stack (`system-ui, -apple-system, 'Segoe UI', 'Noto Sans TC', 'PingFang HK', 'Microsoft JhengHei', sans-serif`) for instant zero-network-latency rendering and crisp Traditional Chinese (HK) glyphs.

### Hierarchy
- **Headline (`h1`)** (`700`, `1.75rem`, `1.2` line-height, `-0.02em` tracking): Page titles (`Race Directory`, race detail titles, `Sources & Contribute`).
- **Title** (`700`, `1.125rem`, `1.3` line-height, `-0.02em` tracking): Brand mark, race row titles, and section headings.
- **Body** (`400`, `1rem`, `1.5` line-height): Primary descriptions, venue details, and readable prose (max `65ch`).
- **Label** (`600`, `0.8125rem`, `1.4` line-height): Form labels, badges, pills, and compact metadata.

**The Tabular Alignment Rule.** Always apply `font-variant-numeric: tabular-nums` to dates, distances, elevation gains, and result counts so rows scan vertically like a timing sheet.

## Layout

- Centered container (`.shell`) capped at `74rem` (`1184px`) with fluid horizontal padding (`clamp(1rem, 3vw, 2rem)`).
- Vertical flow (`gap: 1.25rem`, main padding `1.75rem 0 3rem`) keeping the filter panel and schedule directly above the fold.
- Responsive breakpoints stack multi-column desktop schedule rows cleanly into single-column cards at mobile widths (`375px`+), with zero horizontal overflow.

## Elevation & Depth

Flat tonal layering with crisp 1px borders (`--border` and `--border-strong`) and subtle surface shifts (`--bg` → `--surface-muted` → `--surface` → `--surface-row-hover`). No heavy drop shadows.

## Shapes

- **Large containers & cards (`14px`)**: Filter panel, race cards, detail sections, and empty state containers.
- **Controls & buttons (`10px`)**: Inputs, selects, secondary buttons, and skip link.
- **Pills & switchers (`999px`)**: Discipline/Region filter pills, active filter chips, and the EN/繁中 language switcher.

## Components

- **Header Utility Bar**: White surface with bottom hairline border, 3-column grid (`brand`, `nav`, `lang`), `translate="no"` on `mynextrace`, and visually-hidden-until-focused skip link (`#main-content`).
- **Language Switcher**: Pill-shaped bordered segmented toggle (`EN` / `繁中`) with `min-width: 44px`, `min-height: 40px`, and Pine Accent active fill; preserves URL filter query parameters across routes.
- **Filter Panel & Pills**: Muted sage container holding search input, Month/Status selects, past-races toggle, and pill groups (`40px+` touch targets, `touch-action: manipulation`, clear `2px` Pine Accent `:focus-visible` outline).
- **Race Row / Card**: White bordered schedule row with fixed-width tabular date column on desktop, race title + alternate-language subtitle, semantic discipline badge + `<ul>` series tags, registration status badge + window hint, and Detail + Official Site actions.
- **Empty State**: Calm bordered panel explaining no matches with a single prominent reset button.

## Do's and Don'ts

### Do:
- **Do** reuse the CSS custom properties in `apps/web/src/styles/global.css` (`--bg`, `--surface`, `--ink`, `--accent`, `--border`, `--radius-*`) across all new pages (`Race Detail`, `Sources & Contribute`).
- **Do** keep `tabular-nums` on every date, distance, elevation, and count.
- **Do** ensure every interactive element has `:focus-visible`, `touch-action: manipulation`, and `>= 40px` touch target height on mobile.
- **Do** provide graceful `en` fallback whenever `zh-HK` text is absent.

### Don't:
- **Don't** add marketing hero banners, decorative gradients, stock photos, or drop-shadow bloat to `Operate` or `Read` surfaces.
- **Don't** introduce raw un-tokenized hex colors that diverge from `apps/web/src/styles/global.css`.
- **Don't** omit `rel="noopener noreferrer"` on external `target="_blank"` links or use `innerHTML` for untrusted/dynamic text.
