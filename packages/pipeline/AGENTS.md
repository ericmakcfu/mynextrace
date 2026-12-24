# packages/pipeline Agent Rules

## Scope & Boundaries
- Owns: Compliant scheduled fetchers, normalization, schema validation, deduplication, and automated-plus-manual merge pipeline.
- Every automated connector MUST have an approved compliance entry in `docs/sources.md` before implementation.
- Never bypass WAF/Cloudflare challenges, scrape participant results/PII, or copy copyrighted compilations.
- Manual/community overrides in `data/` always take precedence over automated outputs.

## Local Commands
- Fast check: `./scripts/verify.sh`
- Scoped test: wired in Batch 1 once the pipeline runtime is locked.

## Repo-Local Skills
<!-- Add pointers here only after /retro distills a recurring pattern into .agents/skills/pipeline-<topic>/SKILL.md -->
- None yet.
