# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Stack

Monorepo (`pnpm` workspaces): Astro + TypeScript static frontend (`apps/web`), Node/TypeScript data pipeline (`packages/pipeline`), and Git-versioned JSON/YAML dataset (`data/`) with shared Zod schemas. Statically deployable (Cloudflare Pages / GitHub Pages / any static host).

## Users

- **Primary**: Hong Kong and international road runners, trail runners, and HYROX athletes who want a fast, noise-free calendar to discover upcoming races, check distances/categories and registration windows, and jump directly to official registration pages.
- **Secondary**: Open-source contributors and local running community members who submit missing races or correct dates, registration windows, and official links via pull requests or GitHub issues.

## Product Purpose

`mynextrace` is a lightweight, open-source, Data-as-Repo platform for browsing upcoming **road running, trail running, and HYROX** races. It eliminates scattered blog roundups and stale race listings by maintaining a Git-versioned dataset of objective race facts served through a fast, static-deployable web interface with no heavy database or always-on backend server.

Success means athletes can reliably scan and filter upcoming Hong Kong local races and major global series in seconds (in English or Traditional Chinese HK), trust every registration window and official link, and easily submit factual corrections.

## Positioning

A transparent, compliance-first, Git-backed race calendar where automated scheduled ingestion is strictly audited (`docs/sources.md`) and always yields to a higher-priority manual/community override layer — storing only objective event facts (never participant results, PII, or copied editorial compilations).

## Operating Context

- Athletes browse primarily on mobile and desktop browsers while planning seasonal race calendars and tracking registration/ballot openings.
- Data maintenance happens via scheduled GitHub Actions ingestion jobs and community pull requests/issues in `ericmakcfu/mynextrace`.
- Architecture draws inspiration from Data-as-Repo projects such as `sanchpet/races` and `shirlytomato/marathon-tracker`.

## Capabilities and Constraints

- **MVP Geographic & Series Scope**: Hong Kong local races plus major global series (World Marathon Majors, UTMB World Series, World Athletics Label Road Races, and major HYROX events), structured for future regional expansion.
- **Disciplines**: Road running, trail running, and HYROX.
- **Bilingual Support**: English (`en`) and Traditional Chinese — Hong Kong (`zh-HK`) for UI and race metadata; all GitHub repository documentation remains in English.
- **Data Scope**: Objective facts only (dates, locations, categories/distances, registration windows, official links). No participant results, personal data, or copied editorial descriptions.
- **Compliance-First Sourcing**: Strict compliance with `robots.txt`, Content Signals, Terms of Service, rate limits, and compilation copyright; no WAF/Cloudflare bypass; every source audited in `docs/sources.md` before automation.
- **Deployment**: Static-deployable frontend reading canonical repository data; zero always-on backend server or heavy database.
- **Undecided (to be locked in Step 2)**: Exact frontend framework/build tooling, canonical data schema format (JSON/YAML/etc.), exact filter/sort controls, and hosting target (e.g., Cloudflare Pages / GitHub Pages / Vercel).

## Brand Commitments

- **Name**: `mynextrace`
- **Voice**: Direct, factual, runner-centric, and bilingual (natural English and Hong Kong Traditional Chinese).

## Evidence on Hand

- Preliminary Hong Kong & global source compliance notes supplied by the owner (Fitz link-only; Sportsoho pending full Content Signals verification; RTS avoid results/leaderboard paths due to Cloudflare Bot Management; skip ITRA and discontinued DATA.GOV.HK `EventHK`; prioritize official sites, HKAAA, DATA.GOV.HK "M" Mark Events, DUV, UTMB public API, and World Athletics link-only — to be verified live before writing `docs/sources.md`).
- No existing race dataset or live deployment yet.

## Product Principles

1. **Facts over fluff**: Show exact dates, locations, categories, registration status/windows, and official links without editorial bloat.
2. **Compliance before automation**: Never scrape a source until its robots, Content Signals, ToS, and copyright posture are verified and recorded in `docs/sources.md`.
3. **Human truth wins**: Manual and community overrides always take precedence over automated scraper outputs.
4. **Zero-ops simplicity**: Keep both data and frontend lightweight, versioned in Git, and statically deployable.
5. **Bilingual by design**: Treat English and Traditional Chinese (HK) as first-class citizens in both schema and UI without duplicating maintenance burden.
