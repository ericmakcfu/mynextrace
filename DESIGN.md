---
name: mynextrace
description: Daylight-legible Race Bib Sheet bilingual calendar for road running, trail running, and HYROX.
colors:
  signal-orange: "#e8451e"
  signal-orange-deep: "#c73412"
  signal-orange-ink: "#b53010"
  signal-orange-tint: "#fff2ee"
  tyvek-bone: "#f6f4ee"
  sheet-white: "#ffffff"
  paper-well: "#ebe7dc"
  row-hover: "#faf8f2"
  ink-jet: "#111315"
  ink-graphite: "#43484e"
  ink-subtle: "#555b62"
  rule-graphite: "#c8c3b6"
  corral-road: "#1652f0"
  corral-trail: "#0d6e4c"
  corral-hyrox: "#111315"
  corral-hyrox-amber: "#f5b700"
  status-danger: "#b91c1c"
typography:
  display:
    fontFamily: "'Barlow Condensed', 'Arial Narrow', 'DIN Condensed', system-ui, 'Noto Sans TC', 'PingFang HK', 'Microsoft JhengHei', sans-serif"
    fontSize: "2.25rem"
    fontWeight: 800
    lineHeight: 0.95
    letterSpacing: "-0.01em"
  headline:
    fontFamily: "'Barlow Condensed', 'Arial Narrow', 'DIN Condensed', system-ui, 'Noto Sans TC', 'PingFang HK', 'Microsoft JhengHei', sans-serif"
    fontSize: "1.75rem"
    fontWeight: 800
    lineHeight: 1.05
    letterSpacing: "0.01em"
  title:
    fontFamily: "system-ui, -apple-system, 'Segoe UI', 'Noto Sans TC', 'PingFang HK', 'Microsoft JhengHei', sans-serif"
    fontSize: "1.125rem"
    fontWeight: 700
    lineHeight: 1.3
  body:
    fontFamily: "system-ui, -apple-system, 'Segoe UI', 'Noto Sans TC', 'PingFang HK', 'Microsoft JhengHei', sans-serif"
    fontSize: "1rem"
    fontWeight: 400
    lineHeight: 1.5
  label:
    fontFamily: "'Barlow Condensed', 'Arial Narrow', 'DIN Condensed', system-ui, 'Noto Sans TC', 'PingFang HK', 'Microsoft JhengHei', sans-serif"
    fontSize: "0.875rem"
    fontWeight: 700
    lineHeight: 1.2
    letterSpacing: "0.04em"
rounded:
  sm: "2px"
  md: "4px"
spacing:
  sm: "0.5rem"
  md: "1rem"
  lg: "1.5rem"
  xl: "2rem"
components:
  button-primary:
    backgroundColor: "{colors.signal-orange}"
    textColor: "{colors.sheet-white}"
    rounded: "{rounded.sm}"
    padding: "0.65rem 1.25rem"
  button-secondary:
    backgroundColor: "{colors.sheet-white}"
    textColor: "{colors.ink-jet}"
    rounded: "{rounded.sm}"
    padding: "0.55rem 1rem"
  corral-active:
    backgroundColor: "{colors.ink-jet}"
    textColor: "{colors.sheet-white}"
    rounded: "{rounded.sm}"
    padding: "0 0.9rem"
  race-sheet:
    backgroundColor: "{colors.sheet-white}"
    textColor: "{colors.ink-jet}"
    rounded: "{rounded.sm}"
    padding: "1rem 1.25rem"
---

# Design System: mynextrace

## Overview

**Creative North Star: "The Race Bib Sheet"**

`mynextrace` is designed like a physical Tyvek race bib and start-line corral sheet: daylight-legible bone paper, heavy `2px` jet-black structural rules, oversized condensed bib-number dates, and high-visibility corral color strips. Athletes opening the calendar should immediately feel race-day clarity, speed, and factual authority — never soft, rounded corporate SaaS chrome.

Every surface stays disciplined around Operate and Read usability: zero decorative drop shadows, sharp `2px`–`4px` corners, tabular numerals on every date and distance, and unambiguous semantic color coding for Road, Trail, and HYROX events across both English and Hong Kong Traditional Chinese.

**Key Characteristics:**
- Daylight Tyvek bone paper (`#f6f4ee`) anchored by `2px solid #111315` top/section rules
- Expressive `Barlow Condensed` display & bib-number numerals paired with crisp bilingual CJK/Latin system sans
- Full-height 6px left corral strips decoding Road (cobalt), Trail (pine), and HYROX (jet-black + amber)
- High-contrast stamped registration status badges and Track Signal Orange (`#e8451e`) primary CTAs

## Colors

A stark, high-contrast daylight athletic palette built on Tyvek bone neutrals, jet-black ink, and signal-orange action accents.

### Primary
- **Signal Orange** (`#e8451e`) / **Deep** (`#c73412`) / **Ink** (`#b53010`): Primary registration CTAs, active language toggle, focus rings, and high-contrast text links (`#b53010` ensures >= 4.5:1 AA on bone/white).
- **Signal Orange Tint** (`#fff2ee`): Subtle highlight for ballot stamps and active tinted callouts.

### Corral Discipline Accents
- **Road Cobalt** (`#1652f0`, tint `#e8efff`, ink `#0f3bb3`): Road running corral strip and discipline stamp.
- **Trail Pine** (`#0d6e4c`, tint `#e3f3ec`, ink `#084f36`): Trail running corral strip, discipline stamp, and open registration emphasis.
- **HYROX Jet & Amber** (`#111315` + `#f5b700`): HYROX corral strip and dark high-contrast discipline stamp.

### Neutral
- **Tyvek Bone** (`#f6f4ee`): Page canvas ground.
- **Sheet White** (`#ffffff`): Header, race rows, detail panels, and form inputs.
- **Paper Well** (`#ebe7dc`): Filter bar well and subtle muted fills.
- **Ink Jet** (`#111315`): Primary text, active filter corral fills, and `2px` structural top rules.
- **Ink Graphite** (`#43484e`) / **Ink Subtle** (`#555b62`): Secondary metadata, venues, and labels.
- **Rule Graphite** (`#c8c3b6`): Inner hairlines and table row dividers.

**The Corral Strip Rule.** Every race row and detail sheet carries its discipline color as a crisp structural left-edge bar or stamped tag rather than soft pastel pill backgrounds.

## Typography

**Display & Bib Numerals:** `'Barlow Condensed'` (weights 600, 700, 800, loaded via Google Fonts with `display=swap` and `'Arial Narrow' / 'DIN Condensed'` fallback) for oversized bib-number dates, page headlines, section headers, and uppercase stamped badges.

**Body & Bilingual UI:** System sans-serif + CJK stack (`system-ui, -apple-system, 'Segoe UI', 'Noto Sans TC', 'PingFang HK', 'Microsoft JhengHei', sans-serif`) for crisp English and Hong Kong Traditional Chinese race titles, venues, and readable prose.

### Hierarchy
- **Display / Bib Date** (`800`, `1.85rem`–`2.25rem`, `0.95` line-height, `tabular-nums`): Oversized race dates (`7–10`, `17`, `21–24`) anchored over compact uppercase `MON YYYY`.
- **Headline (`h1`)** (`800`, `1.75rem`–`2.5rem`, uppercase `Barlow Condensed`): Page titles (`RACE DIRECTORY`, `SOURCES & CONTRIBUTE`) and race detail titles.
- **Title** (`700`, `1.125rem`, `1.3` line-height): Race names in the schedule.
- **Body** (`400`, `1rem`, `1.5` line-height, max `65ch`): Venues, descriptions, and compliance prose.
- **Label / Stamp** (`700`, `0.8125rem`–`0.875rem`, uppercase `Barlow Condensed`, `0.04em` tracking): Filter labels, corral buttons, and registration stamps.

**The Tabular Alignment Rule.** Always apply `font-variant-numeric: tabular-nums` to dates, distances, elevation gains, and counts.

## Layout

- Centered `.shell` container capped at `74rem` (`1184px`) with fluid horizontal padding (`clamp(1rem, 3vw, 2rem)`).
- Tight vertical cadence (`gap: 1.25rem`) keeping the filter well and first three race rows directly above the fold on desktop.
- Responsive stacking collapses multi-column desktop schedule rows cleanly at `375px`+ with zero horizontal overflow.

## Elevation & Depth

Zero drop shadows. Hierarchy is established purely through paper-to-white tonal shifts (`--bg` → `--surface-muted` → `--surface`), `1px` graphite hairlines, and `2px solid #111315` structural top rules.

## Shapes

- **Sharp athletic corners (`2px`–`4px`)**: `--radius-sm: 2px` on buttons, badges, stamps, and sheets; `--radius-md: 4px` maximum on form controls. Never use `14px` rounded SaaS cards or `999px` pill buttons.

## Components

- **Masthead Header**: White surface with `2px solid #111315` bottom rule, bold `mynextrace` wordmark (`translate="no"`), uppercase nav links, sharp black-bordered `EN | 繁中` toggle with Signal Orange active block, and visually-hidden-until-focused skip link (`#main-content`).
- **Filter Well**: `--surface-muted` (`#ebe7dc`) box with `2px solid #111315` top rule, sharp white inputs/selects with black borders, and solid `#111315` active corral buttons (with Signal Orange accent border).
- **Race Bib Row**: White bordered row with full-height 6px left corral strip, vertical hairline separating the oversized `Barlow Condensed` bib date block from the race title/location/series tags, stamped registration status + window hint, black-bordered `RACE DETAILS` button, and Signal Orange `OFFICIAL SITE ↗` link.
- **Registration & Provenance Panels**: White sheets with `2px solid #111315` top rules, Signal Orange primary `OFFICIAL REGISTRATION / WEBSITE ↗` CTA, black-bordered `ADD TO CALENDAR (.ICS)` button, and crisp tabular category/source tables.

## Do's and Don'ts

### Do:
- **Do** reuse CSS custom properties from `apps/web/src/styles/global.css` (`--bg`, `--surface`, `--ink`, `--accent`, `--accent-ink`, `--road`, `--trail`, `--hyrox`, `--radius-sm`).
- **Do** use `Barlow Condensed` with `tabular-nums` for dates, headings, and stamped labels while keeping bilingual race titles/body in `--font-sans`.
- **Do** maintain WCAG AA contrast (`>= 4.5:1` for normal text using `--accent-ink: #b53010`, `>= 3:1` for large bold CTAs on `#e8451e`), `:focus-visible`, `touch-action: manipulation`, and `>= 40px` touch targets.

### Don't:
- **Don't** reintroduce soft rounded SaaS cards (`12px+`), pill buttons (`999px`), drop shadows, or pale pastel badge fills.
- **Don't** use raw `#e8451e` for small body text on light backgrounds (always use `--accent-ink: #b53010`).
- **Don't** omit `rel="noopener noreferrer"` on external `target="_blank"` links or use `innerHTML` for dynamic text.
