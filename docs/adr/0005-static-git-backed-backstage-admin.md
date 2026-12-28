# ADR-0005: Static Git-Backed Backstage Admin with CI Canonical Sync

- **Status**: Accepted
- **Date**: 2026-12-28

## Context

Maintaining Hong Kong local races, bilingual (`zh-HK`) titles, registration windows, and community-submitted race requests (`race-data` GitHub Issues) currently requires cloning the repository, hand-editing YAML files under `data/manual/`, running `pnpm pipeline:merge`, and committing manually. We want a fast, mobile- and desktop-friendly backstage UI that allows batching multiple race additions, edits, and deletions/suppressions into a single wrapped Git commit while linking and auto-closing community GitHub Issues — without introducing an always-on backend server or external database.

In addition, `main` is protected by the repository `"Master Rule"` ruleset (requiring PRs and status checks, with Admin/Maintain bypass), and `deploy-pages.yml` triggers on `push` to `main` touching `data/canonical/races.json`.

## Decision

1. **Static `/admin` Surface inside `apps/web`**:
   - Add bilingual, `noindex` static routes (`/admin/` and `/zh-hk/admin/`) inside `apps/web`, reusing the existing `DESIGN.md` ("The Race Bib Sheet") visual system and `@mynextrace/pipeline/schema` Zod validators.
   - Authenticate directly from the browser using a user-supplied **GitHub Fine-grained Personal Access Token (PAT)** stored locally in browser storage (`localStorage` or `sessionStorage`), calling `https://api.github.com` directly with zero backend proxy.

2. **Manual-Layer-Only Atomic Commits via GitHub Git Data API**:
   - The backstage reads `data/manual/**/*.yaml` and `data/canonical/races.json` from `main`, stages multiple add/edit/delete/suppress operations into a single draft batch, and writes only to `data/manual/**/*.yaml` (new manual races routed by region/series to their target YAML file; edits/suppressions of automated races written as field-level entries in `data/manual/overrides.yaml`).
   - Publishing creates a single atomic multi-file commit via the GitHub Git Data API (`git/blobs` -> `git/trees` -> `git/commits` -> `git/refs`), defaulting to direct push to `main` (using the maintainer's ruleset bypass) with an explicit option to open a Conventional Commit PR instead.
   - Linked community issues (`#N`) are appended as `Closes #N` lines in the commit message (or PR body) so GitHub closes them automatically upon landing on `main`.

3. **Automated Canonical Sync & Pages Deploy via GitHub Actions**:
   - Add `.github/workflows/sync-canonical-data.yml` triggered on `push` to `main` when `data/manual/**` changes.
   - The workflow runs `pnpm pipeline:merge` and `./scripts/verify.sh --build`.
   - When `secrets.INGEST_BOT_TOKEN` is configured, it commits the regenerated `data/canonical/races.json` to `main` and invokes `./.github/workflows/deploy-pages.yml` via `workflow_call` (avoiding GitHub's `GITHUB_TOKEN` anti-recursion restriction). When `secrets.INGEST_BOT_TOKEN` is absent, it falls back to opening an auto-merge PR matching `ingest-races.yml`.

## Consequences

- **Positive**: Preserves zero-ops static hosting and the three-layer Data-as-Repo architecture (ADR-0002); keeps browser bundle lightweight by leaving full deduplication/merge in `packages/pipeline` CI; supports batch edits and automatic issue closure from any browser.
- **Negative**: Maintainers must provision a Fine-grained PAT (`Contents: Read & Write`, `Issues: Read`, optional `Pull requests: Read & Write`) per browser; canonical `races.json` and live site updates lag by ~1–2 minutes while `sync-canonical-data.yml` and `deploy-pages.yml` complete.
