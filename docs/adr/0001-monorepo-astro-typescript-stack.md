# ADR-0001: Monorepo with Astro + TypeScript Web App and Node/TypeScript Pipeline

- **Status**: Accepted
- **Date**: 2026-12-24

## Context

`mynextrace` needs a fast, static-deployable bilingual web frontend (`apps/web`), a compliant scheduled data ingestion and merge pipeline (`packages/pipeline`), and a Git-versioned dataset (`data/`). The owner selected a monorepo layout (`apps/web` + `packages/pipeline` + `data/`) and wants lightweight maintenance, strong schema guarantees, and zero always-on backend servers.

## Decision

Use a **`pnpm` workspaces** monorepo powered by **TypeScript (Node.js 22 LTS)** across both packages:

- **`packages/pipeline`**: Node + TypeScript CLI/library using **Zod** for canonical race schema definitions and validation, polite HTTP fetching with `robots.txt` / rate-limit enforcement, normalization, deduplication, and deterministic merging into `data/canonical/races.json`.
- **`apps/web`**: **Astro** static site (`output: 'static'`) with TypeScript and lightweight client-side interactivity for multi-facet filtering, URL-synced query state, `.ics` export, and bilingual (`en` / `zh-HK`) routing/switching.
- **Shared Contract**: `packages/pipeline` exports the Zod schema and TypeScript types (`Race`, `Discipline`, `RegistrationStatus`, etc.) consumed directly by `apps/web` at build time so schema drift is impossible.

## Consequences

- **Positive**: Single language (TypeScript) and single package manager (`pnpm`) across the entire repo; fast static HTML generation with great SEO and minimal JS payload; zero database or server runtime cost; simple `./scripts/verify.sh` and CI setup.
- **Negative**: Contributors accustomed to Python scrapers (`sanchpet/races`) will write TypeScript fetchers instead. Mitigated by clean, small, well-tested connector modules using native `fetch` + lightweight HTML/CSV parsers.
