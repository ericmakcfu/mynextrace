# AGENTS.md

Repository instructions for AI coding agents working in `mynextrace`.

## Project Overview

`mynextrace` is an open-source, lightweight Data-as-Repo platform for browsing upcoming **road running, trail running, and HYROX** races (MVP: Hong Kong local races + major global series). Bilingual UI/data (English + Traditional Chinese HK); all GitHub documentation and code comments remain in English.

## Canonical Verification

Run before committing or opening a PR:

```bash
./scripts/verify.sh
```

Optional deeper checks (wired in Stage B): `--integration`, `--build`, `--e2e`.

## Repository Map & Routing

| Path | Responsibility | Scoped Rules | Repo-Local Skills |
| --- | --- | --- | --- |
| `apps/web/` | Static-deployable bilingual web frontend | [apps/web/AGENTS.md](apps/web/AGENTS.md) | None yet |
| `packages/pipeline/` | Compliant CI fetchers, schema validation, merge logic | [packages/pipeline/AGENTS.md](packages/pipeline/AGENTS.md) | None yet |
| `data/` | Canonical race dataset & manual override layer | [data/AGENTS.md](data/AGENTS.md) | None yet |
| `docs/` | Source compliance audit (`docs/sources.md`), ADRs, agent docs | — | — |
| `scripts/` | Verification and repository automation scripts | — | — |

Store any future repo-local skills under `.agents/skills/<folder>-<topic>/SKILL.md` and register pointers in the matching subfolder `AGENTS.md` and the table above.

## Non-Negotiable Constraints

- **Objective facts only**: Store dates, locations, categories, registration windows, and official links. Never store participant results, PII, or copied editorial prose.
- **Compliance first**: Every automated source must be audited in `docs/sources.md` before implementation. Respect `robots.txt`, Content Signals, ToS, and rate limits. Never bypass WAF/Cloudflare challenges or bulk-copy copyrighted compilations.
- **Manual precedence**: Human/community overrides always take precedence over automated scraper outputs.
- **English docs**: Keep all GitHub docs, ADRs, issues, PRs, and commit messages in English.

## Key References

- Product truth: [PRODUCT.md](PRODUCT.md)
- Visual design system: `DESIGN.md` (created once initial UI lands)
- Domain glossary: `GLOSSARY.md` (created via `/domain-modeling`)
- Architecture decisions: `docs/adr/`
- Source compliance ledger: `docs/sources.md`

## Agent skills

### Issue tracker

Issues and specs are tracked as local markdown files under `.scratch/<feature-slug>/` (gitignored). See `docs/agents/issue-tracker.md`.

### Triage labels

Default five canonical triage labels (`needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`). See `docs/agents/triage-labels.md`.

### Domain docs

Single-context layout (`GLOSSARY.md` and `docs/adr/` at repo root). See `docs/agents/domain.md`.
