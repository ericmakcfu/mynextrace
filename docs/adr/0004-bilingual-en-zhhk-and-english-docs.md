# ADR-0004: Bilingual (en / zh-HK) Product Data & UI with English-Only Repository Docs

- **Status**: Accepted
- **Date**: 2026-12-24

## Context

The MVP serves Hong Kong local runners (many of whom search and read race names in Traditional Chinese HK) alongside international runners, while maintaining an open-source GitHub repository accessible to global contributors.

## Decision

- **Repository Documentation**: All GitHub docs (`README.md`, `CONTRIBUTING.md`, `docs/sources.md`, ADRs, `GLOSSARY.md`, issues, PRs, code comments) are written strictly in **English**.
- **Race Data Schema**: Human-facing fields (`name`, `venue`, `city`, category labels) use a `LocalizedText` object (`{ en: string, "zh-HK"?: string }`). `en` is required; `zh-HK` is optional and gracefully falls back to `en` in the UI.
- **Web Frontend (`apps/web`)**: Ships full UI chrome in both `en` and `zh-HK` with an instant language switcher persisted in URL/localStorage, and supports searching across both English and Traditional Chinese race names regardless of active UI language.

## Consequences

- **Positive**: Natural experience for Hong Kong and global athletes without duplicating race records per language; global contributors can collaborate seamlessly on code and docs.
- **Negative**: Contributors adding Hong Kong races should ideally supply both `en` and `zh-HK` names, though `en`-only records remain valid.
