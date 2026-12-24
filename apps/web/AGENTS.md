# apps/web Agent Rules

## Scope & Boundaries
- Owns: Static-deployable bilingual (en / zh-HK) web frontend for browsing and filtering races.
- Reads canonical generated/merged race data from `data/`; never runs live scrapers or writes directly to `data/` at runtime.
- Do not couple UI components to scraper-specific internals in `packages/pipeline/`.

## Local Commands
- Fast check: `./scripts/verify.sh`
- Scoped test / build: wired in Batch 1 once the frontend stack is locked.

## Repo-Local Skills
<!-- Add pointers here only after /retro distills a recurring pattern into .agents/skills/web-<topic>/SKILL.md -->
- None yet.
