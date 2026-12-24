# mynextrace

A lightweight, open-source, Data-as-Repo platform for browsing upcoming **road running, trail running, and HYROX** races — starting with Hong Kong local events and major global series.

## Why It Exists

Runners and hybrid athletes often juggle fragmented calendars, outdated blog roundups, and scattered registration announcements across road, trail, and HYROX events. `mynextrace` solves this with a transparent, Git-versioned dataset of objective race facts (dates, locations, categories, registration windows, and official links) paired with a fast, static-deployable web interface — with zero heavy databases or always-on backend servers.

## Core Capabilities

- **Data-as-Repo Architecture**: Stores only objective race facts in structured repository files, combining compliant scheduled CI ingestion with a higher-priority manual and community override layer.
- **Multi-Discipline Coverage (MVP)**: Covers Hong Kong local races alongside major international series (World Marathon Majors, UTMB World Series, World Athletics Label Road Races, and major HYROX events), designed to expand to more regions over time.
- **Bilingual Support**: English and Traditional Chinese (Hong Kong) UI and race metadata support, while keeping all repository documentation in English.
- **Compliance-First Sourcing**: Strict adherence to `robots.txt`, Content Signals, Terms of Service, rate limits, and copyright boundaries — documented and audited in `docs/sources.md`.

## Repository Layout

- `apps/web/` — Static-deployable bilingual web frontend
- `packages/pipeline/` — Compliant scheduled fetchers, schema validation, and merge pipeline (automated + manual override precedence)
- `data/` — Canonical race dataset and manual/community overrides
- `docs/` — Source compliance audit (`docs/sources.md`), ADRs (`docs/adr/`), and agent workflow configs (`docs/agents/`)

## Built With

- `pnpm` TypeScript monorepo (`apps/web` + `packages/pipeline` + `data/`)
- **Astro** static site (`output: 'static'`) with bilingual `en` / `zh-HK` routes and Playwright E2E
- **Node.js 22 + Zod + Vitest** compliant data pipeline with polite HTTP client and snapshot safety guard
- **GitHub Actions** for PR verification (`ci.yml`), scheduled compliant ingestion (`ingest-races.yml`), and Release Please

## Quickstart

```bash
# 1. Clone and install dependencies
git clone https://github.com/ericmakcfu/mynextrace.git && cd mynextrace
pnpm install --frozen-lockfile

# 2. Run canonical verification (typecheck, lint, unit tests, canonical data check)
./scripts/verify.sh

# 3. Build static site or start local dev server
pnpm build
pnpm --filter web dev
```

## Contributing & License

Contributions — including new race submissions, corrections, and compliant source connectors — are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md) and [LICENSE](LICENSE).
