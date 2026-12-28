# Surface Brief: Backstage Admin (`/admin/`, `/zh-hk/admin/`)

## Surface Mode
**Operate** — high-signal, keyboard-friendly maintainer workbench for triaging community race issues, editing manual/override records, inspecting YAML diffs, and publishing atomic Git commits.

## Visual World & Binding Reference
- Inherits the locked [DESIGN.md](../../DESIGN.md) **"The Race Bib Sheet"** design system without inventing a separate visual world:
  - Canvas ground: Tyvek Bone (`#f6f4ee`)
  - Panels, table rows, editor sheet, inputs: Sheet White (`#ffffff`) with `1px solid #c8c3b6` hairlines and `2px solid #111315` structural section rules
  - Filter / toolbar wells: Paper Well (`#ebe7dc`)
  - Primary actions (Publish, Save to Batch, Connect): Signal Orange (`#e8451e`, hover `#c73412`)
  - Discipline corral strips (`6px` left border) & stamps: Road Cobalt (`#1652f0`), Trail Pine (`#0d6e4c`), HYROX Jet + Amber (`#111315` / `#f5b700`)
  - Typography: `Barlow Condensed` for display titles, bib dates, counts, and uppercase structural labels; system sans + CJK (`Noto Sans TC` / `PingFang HK`) for forms and metadata; monospace (`ui-monospace, SFMono-Regular, Menlo, monospace`) for race IDs, commit SHAs, file paths, and YAML diff preview.
  - Corners: sharp `2px`–`4px`; zero decorative drop shadows.

## User Job & Hierarchy
1. **Connect & Orient (Top Workbench Bar)**: Confirm connected repo (`ericmakcfu/mynextrace`), branch (`main`), loaded HEAD short SHA, and quick access to Refresh / Token settings.
2. **Switch Work Queue (Primary Tabs)**:
   - **Races**: Scan, search, and filter all canonical + manual + suppressed races; click any row to edit/override/delete, or click "+ Add Race".
   - **Community Issues (`N`)**: Review open `race-data` GitHub Issues; inspect parsed fields; click "Draft Race from Issue" (auto-prefills editor and links `#N`) or "Link to Existing Race".
   - **Staged Batch (`N`)**: Review every queued add/edit/delete/suppress operation, linked `#N` issues, file-by-file YAML diff preview, commit message (`Closes #N` auto-generated), publish target (`Push to main` vs `Open PR`), and execute Publish.
3. **Edit Record (Slide-Over / Split Editor Panel)**: Structured bilingual form (`en` + `zh-HK`) with real-time Zod validation, source provenance indicator (Manual file vs Automated Override), and repeatable Category rows.
4. **Persistent Staged Batch Strip**: Whenever >= 1 change is staged, a high-contrast sticky bar surfaces pending change count, linked issue count, and one-click jump to Review & Publish.

## Data Ranges & Edge States
- **Unauthenticated**: Clean, focused Token Setup panel explaining required Fine-grained PAT scopes (`Contents: Read & Write`, `Issues: Read`, optional `Pull requests: Read & Write`), storage mode toggle (`localStorage` vs `sessionStorage`), and "Connect to GitHub" CTA. No broken empty tables behind a modal.
- **Loading**: Explicit inline loading status for GitHub tree/file fetch and issue fetch; buttons disabled during publish with clear step feedback (creating blobs -> tree -> commit -> updating ref).
- **Empty**: Zero matching search/filter results, zero open `race-data` issues, or zero staged changes each show crisp, factual guidance (e.g., reset filters, or click "+ Add Race").
- **Dense**: 200+ races in the canonical dataset — compact single-line/two-line table rows with tabular dates, corral strip, layer badge (`Manual` / `Auto` / `Override` / `Suppressed` / `Staged`), and instant client-side filtering.
- **Validation & Conflict Errors**:
  - Inline field-level Zod errors inside the editor before staging.
  - Head-SHA mismatch (`409` / stale `main`) surfaces a prominent danger banner (`#b91c1c`) with a "Reload latest from GitHub" action while preserving staged draft backup if possible.
  - API rate-limit / `401` / `403` errors show actionable permission guidance.

## Security & Accessibility Guardrails
- `<meta name="robots" content="noindex, nofollow" />` on admin pages.
- Not linked in public header/footer navigation.
- Render all untrusted GitHub Issue content via `textContent` / safe DOM construction (never raw `innerHTML`).
- Full keyboard navigation, visible `:focus-visible` Signal Orange outlines, `aria-live="polite"` status announcements, and responsive layout down to `375px` mobile width.

## Anti-Goals
- No bloated SaaS sidebar with nested accordions or dashboard vanity charts.
- No rounded pastel cards, soft shadows, or glassmorphism.
- No raw YAML textarea as the primary editing experience (structured form first; read-only diff preview for verification).
- No silent overwrites of remote `main` without checking `baseHeadSha`.
