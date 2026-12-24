---
version: 1
slug: "src-pages-index-astro"
primary_target: "src/pages/index.astro"
related_targets: ["src/pages/zh-hk/index.astro","src/pages/races/[id].astro","src/pages/sources.astro"]
---

# Surface Brief: mynextrace (Race Bib Sheet Redesign)

- **Scope**: All static bilingual web surfaces (`apps/web/src/pages/{index,zh-hk/index,races/[id],zh-hk/races/[id],sources,zh-hk/sources}.astro`, shared layout, components, and `apps/web/src/styles/global.css`)
- **Mode**: `Operate` (Race Directory) + `Read / Operate` (Race Detail, Sources & Contribute)
- **Audience**: Hong Kong and international road runners, trail runners, and HYROX athletes scanning upcoming races and registration windows on mobile and desktop.

## Direction contract

- **THESIS:** Replace generic sage/white SaaS admin tables with a daylight-legible **Race Bib & Corral Sheet** that feels like holding a real Tyvek race bib and start-line schedule, projecting speed, athletic tension, and factual authority without sacrificing Operate-mode scanability.
- **OWN-WORLD:** Tyvek bone-white paper (`#f6f4ee`) with crisp pure-white card/sheet insets (`#ffffff`), jet-black ink (`#111315`), heavy `2px` black top/section rules and sharp `2px–4px` corners (zero soft SaaS pill-box bloat), bold condensed bib-number dates (`Barlow Condensed` 700/800 + tabular numerals), electric signal-orange (`#e8451e`) for active controls and primary CTAs, and solid corral-band discipline strips (Road cobalt `#1652f0`, Trail pine `#0d6e4c`, HYROX signal-black/amber `#111315` + `#f5b700`).
- **STORY:** A runner opens `mynextrace`, immediately feels authentic race-day energy, scans upcoming HK and global races by month/discipline/registration status in seconds, and clicks straight to official registration or `.ics` calendar export.
- **FIRST VIEWPORT:** Sharp-edged utility masthead with `mynextrace` wordmark, Sources/Submit links, and stark black-bordered `EN / 繁中` toggle; tight ruled filter bar directly below (`Search`, `Month`, `Status`, `Show past`, and sharp-edged Discipline/Region corral selectors); race rows anchored by an oversized condensed bib-number date block + full-height left corral discipline strip + bold title + stamped registration status badge + crisp action column.
- **FORM:** Race Bib Sheet (grounded candidate #1, IMPECCABLE'S PICK, `seed:4b4fc7c71c984665`).
- **FINISH:** "unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance"
