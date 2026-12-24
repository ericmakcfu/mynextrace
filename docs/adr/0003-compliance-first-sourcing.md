# ADR-0003: Compliance-First Sourcing and Source Audit Ledger

- **Status**: Accepted
- **Date**: 2026-12-24

## Context

Many running websites protect calendars or results behind Cloudflare Bot Management, restrict automated scraping in their Terms of Service, declare Content Signals reservations, or publish copyrighted editorial compilations. Violating these boundaries creates legal, ethical, and operational risk for an open-source project.

## Decision

1. **Audit Before Code**: Every automated data source must be audited and approved in `docs/sources.md` before any connector code is merged.
2. **Objective Facts Only**: Connectors extract strictly factual event metadata (names, dates, locations, categories/distances, registration status/windows, official URLs). Never collect participant results, personal data (PII), or copyrighted editorial descriptions.
3. **Polite HTTP Client**: All fetchers share a single `PoliteClient` in `packages/pipeline` that identifies itself via a transparent `User-Agent` pointing to this repository, enforces per-host rate limits / `Crawl-delay`, supports response caching, and **fails closed** on HTTP 403/429 or Cloudflare/WAF challenges (never attempts bypass).
4. **Clear Tiers**: Each source in `docs/sources.md` is classified as `automated`, `manual-curated`, `link-only`, or `excluded`.

## Consequences

- **Positive**: High trust for open-source contributors and organizers; resilient CI jobs that do not engage in cat-and-mouse anti-bot arms races.
- **Negative**: Some popular aggregators (e.g., Fitz, Sportsoho, World Athletics GraphQL, ITRA) cannot be automated and rely on official organizer links or community YAML contributions.
