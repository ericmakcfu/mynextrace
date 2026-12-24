# Glossary

Canonical domain vocabulary for `mynextrace`. Use these exact terms in specs, schemas, code, tests, and UI copy.

| Term | Definition | Avoid / Notes |
| --- | --- | --- |
| **Race** | A single dated occurrence (edition) of a running or HYROX event (e.g., Standard Chartered Hong Kong Marathon 2027), identified by a stable slug `id` (`<slug>-<year>` or `<slug>-<yyyy-mm>`). | Do not call this "event" in schema keys; reserve `Race` as the top-level entity. |
| **Discipline** | One of the three supported competition types: `road`, `trail`, or `hyrox`. | Do not use "category" or "type" for discipline. |
| **Category** | A distance or division offered within a single Race (e.g., `42.2 km Marathon`, `100 km`, `HYROX Pro Singles`, `HYROX Doubles`). | Distinct from `Discipline`. |
| **Series** | A recognized international or local race circuit that a Race may belong to (e.g., `wmm`, `utmb-world-series`, `world-athletics-label`, `hyrox`, `hk-m-mark`, `hkaaa`). | Optional array on a Race; a race may belong to zero, one, or multiple series. |
| **Region** | Geographic grouping used for filtering and MVP scoping: `hk` (Hong Kong local) or `global` (international), alongside ISO 3166-1 alpha-2 `countryCode` (e.g., `HK`, `JP`, `US`, `FR`) and city/venue strings. | Always store ISO `countryCode` so future regional expansion requires no schema migration. |
| **Registration Window** | Objective dates/timestamps for registration phases: `opensAt`, `closesAt`, `ballotOpensAt`, `ballotClosesAt`, and `url` (direct registration URL when distinct from `officialUrl`). | All fields optional; never fabricate dates. |
| **Registration Status** | Normalized registration state for a Race: `open`, `upcoming`, `ballot`, `sold_out`, `closed`, or `unknown`. | Derived from source or manual override; never guessed from prose. |
| **Source Layer** | Automated per-source snapshot files stored in `data/sources/<source-id>.json`, refreshed by scheduled CI runs. | Treated as lower-priority input; overwritten on every fetch. |
| **Manual Layer** | Human-curated race files and field-level overrides stored in `data/manual/**/*.yaml`. | Always takes precedence over the Source Layer during merge. |
| **Canonical Dataset** | The single validated, deduplicated, merged JSON artifact (`data/canonical/races.json`) produced by `packages/pipeline` and consumed by `apps/web`. | Never edited by hand; regenerated deterministically from Source Layer + Manual Layer. |
| **Provenance** | Audit metadata attached to every canonical Race (`sources[]`, `lastVerifiedAt`, `hasManualOverride`) so users and contributors know where facts came from. | Required on every canonical record. |
| **Localized Text** | Bilingual string object `{ en: string, "zh-HK"?: string }` used for race names, venues, and category labels. | `en` is always required; `zh-HK` falls back to `en` when absent. |
