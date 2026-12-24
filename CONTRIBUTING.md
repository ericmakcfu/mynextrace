# Contributing to mynextrace

Thanks for contributing to `mynextrace`!

## Guiding Principles

- **Objective Facts Only**: Race records store only factual event metadata (dates, locations, distances/categories, registration windows, official links). Do not submit participant results, personal data, or copied editorial text.
- **Compliance First**: Any automated data source must be audited in `docs/sources.md` before implementation. Respect `robots.txt`, Content Signals, Terms of Service, and rate limits. Never bypass WAF/Cloudflare challenges or bulk-copy copyrighted compilations.
- **English Docs**: Keep all GitHub issues, PRs, code comments, and repository documentation in English. Bilingual (English + Traditional Chinese HK) strings belong in race data and UI locale files.

## Local Setup

1. Fork and clone the repository.
2. Run the canonical verification script before opening a PR:

```bash
./scripts/verify.sh
```

Optional deeper checks (as wired for this repo):

```bash
./scripts/verify.sh --integration
./scripts/verify.sh --build
./scripts/verify.sh --e2e
```

## Pull Requests

- Keep PRs focused on a single concern with tests covering behavioral changes.
- Ensure `./scripts/verify.sh` passes locally and CI is green.
- Follow the project's [Code of Conduct](CODE_OF_CONDUCT.md).
