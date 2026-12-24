# ADR-0002: Three-Layer Data-as-Repo Storage and Manual-First Merge Precedence

- **Status**: Accepted
- **Date**: 2026-12-24

## Context

Automated race scrapers inevitably lag behind last-minute organizer announcements, omit Traditional Chinese (`zh-HK`) titles, or miss boutique Hong Kong local races and ballot windows. Conversely, maintaining every race purely by hand does not scale across hundreds of UTMB World Series or HYROX events.

## Decision

Adopt a **three-layer Data-as-Repo architecture** under `data/`:

1. **Source Layer (`data/sources/<source-id>.json`)**: Automated CI connectors write normalized per-source snapshots here. Each run overwrites only its own source file, keeping Git diffs isolated and reviewable.
2. **Manual Layer (`data/manual/**/*.yaml`)**: Human-curated races (e.g., World Marathon Majors, Hong Kong local races, World Athletics Label highlights) and field-level overrides targeting any automated race `id`. YAML is chosen for clean human readability and PR reviews.
3. **Canonical Dataset (`data/canonical/races.json`)**: Deterministically built by `packages/pipeline` (`merge` command) by combining all Source Layer files, deduplicating cross-source matches (by canonical `id` or explicit alias map), applying Manual Layer additions and field-level overrides with **strict manual precedence** (including `suppressed: true` to hide false positives), sorting deterministically, and validating against the Zod schema.

## Consequences

- **Positive**: Human corrections are never clobbered by the next scheduled CI run; PRs for race additions/corrections are tiny, human-readable YAML diffs; `apps/web` reads a single pre-validated `data/canonical/races.json` file with zero runtime API calls.
- **Negative**: Requires a deterministic merge step in CI and `./scripts/verify.sh` to ensure `data/canonical/races.json` never drifts from `data/sources/` + `data/manual/`.
