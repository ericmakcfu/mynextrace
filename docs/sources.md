# Data Source Compliance Audit Ledger

Every data source considered for `mynextrace` must be audited and recorded here **before** any automated connector is implemented.

## Compliance Policy

1. **Objective facts only**: Extract only race names, dates, locations, categories/distances, registration windows/status, and official URLs. Never collect participant results, personal data (PII), or editorial copy.
2. **Respect technical and legal signals**: Honor `robots.txt`, Content Signals (`search`, `ai-train`, `ai-input`, `use`), Terms of Service, and `Crawl-delay`.
3. **Never bypass protections**: Do not bypass WAFs, Cloudflare Bot Management, CAPTCHAs, login walls, or undocumented private tokens. Fail closed if a previously open endpoint introduces anti-bot challenges.
4. **No compilation copying**: Do not bulk-copy curated calendars from media or commercial aggregators.
5. **Polite execution**: All automated fetchers use `PoliteClient` with an identifiable `User-Agent`, minimum 2-second per-host delay (or higher if `Crawl-delay` requires), response caching, and bounded retries.

## Status Tiers

- **`automated`**: Verified compliant; eligible for scheduled CI ingestion into `data/sources/<source-id>.json`.
- **`manual-curated`**: Maintained in `data/manual/**/*.yaml` using official organizer announcements.
- **`link-only`**: Used only for human discovery or linking to official organizer pages; **never** scraped automatically.
- **`excluded`**: Explicitly prohibited (ToS/WAF/discontinued/PII risk).

## Audited Sources (Last Verified: 2026-12-27)

| Source | Scope | Tier | `robots.txt` / Content Signals / Access Findings | Rate Limit & Rules |
| --- | --- | --- | --- | --- |
| **UTMB World Series** (`api.utmb.world/search/races`, `utmb.world`) | Global & HK trail races | `automated` | `utmb.world/robots.txt` (`HTTP 200`): `User-agent: *` `Disallow:` (open; AI bots disallowed only on `/runner/`). Public JSON search endpoint `api.utmb.world/search/races` returns clean JSON (`HTTP 200`, no auth/WAF). Aligned with `sanchpet/races`. | >= 2s between requests; fetch race calendar endpoints only, never `/runner/` or results. |
| **DATA.GOV.HK "M" Mark Events** (`cstb.gov.hk/datagovhk/cstbdiv011/resource.csv`) | Major Hong Kong sporting events | `automated` | Official Hong Kong Government Open Data (CSTB) CSV (`HTTP 200`). Publicly licensed bilingual (`en`, `tc`, `sc`) dataset with official organizer websites. | Single CSV fetch per scheduled run; filter strictly to road running, trail running, and HYROX events. |
| **HYROX Official** (`hyrox.com/find-my-race/`, `hyrox.com/wp-json/`) | Global & HK HYROX races | `automated` (fail-closed) | `hyrox.com/robots.txt` (`HTTP 200`): `User-agent: *`, `Content-Signal: search=yes,ai-train=no,use=reference`, `Allow: /`. `https://hyrox.com/find-my-race/` returned `HTTP 200` clean HTML with no Cloudflare challenge. Deterministic non-AI-training factual indexing complies with `search=yes` / `use=reference`. | >= 3s between requests; fail closed to `manual-curated` if WAF challenge ever appears. |
| **HKAAA** (`hkaaa.com/{en,tc}/contest/contestlist`) | Hong Kong official & sanctioned road/trail races | `automated` (fail-closed) | `hkaaa.com/robots.txt` (`HTTP 200`): `User-agent: *`, `Content-Signal: search=yes,ai-train=no,use=reference`, `Allow: /`. Public Next.js SSR pages embed structured bilingual competition JSON (`Road Races`, `Trail Races`, `Cross Country Races`). | >= 2s between requests (only 2 SSR pages: `en` + `tc`); filter out track & field and race walking; never fetch participant results. |
| **Bibly (Hong Kong)** (`bibly.run/races/country/hong-kong`) | Hong Kong primary race registration portal | `automated` (fail-closed) | `bibly.run/robots.txt` (`HTTP 200`): `User-agent: *`, `Allow: /` (explicitly disallows `/api/`, `/account`, `/auth/`, `/organiser/`, `/receipt/`, etc.). Public HK listing page and `/events/*` pages embed `schema.org/ItemList` and `schema.org/SportsEvent` JSON-LD. | >= 2s between requests; fetch only public `/races/country/hong-kong` and `/events/*` pages; strictly obey all `Disallow` rules. |
| **DUV (Hong Kong Calendar)** (`statistik.d-u-v.org/calendar.php?country=HKG`) | Hong Kong ultra & trail calendar | `automated` (strict `Crawl-delay: 20`) | `robots.txt` (`HTTP 200`): `User-agent: *`, `Crawl-delay: 20`, `Allow: /*.php`, `Disallow: /resubmit_event.php`. Single calendar page per year returns upcoming HK ultra/trail events (`eventdetail.php`). | Enforce >= 20s per-host delay in `PoliteClient`; fetch calendar listing pages only, never participant result tables or `/resubmit_event.php`. |
| **HK Marathon Promotion Society (HKMP)** (`hkmarathonpro.com`) | Hong Kong primary local road race organizer | `automated` (fail-closed) | First-party race organizer website (`robots.txt` HTTP 404, no restrictions; homepage returns HTTP 200 Big5 HTML with upcoming race schedule). | Single homepage fetch per run (>= 2s delay); extract objective schedule facts only, ignore winner/result links. |
| **Action Asia Events** (`actionasiaevents.com`) | Hong Kong primary trail & road race organizer | `automated` (fail-closed) | `robots.txt` (`HTTP 200`): `User-agent: *`, `Disallow: /wp-admin/`, clean WordPress sitemap (`post-sitemap.xml`) and public WordPress pages. | >= 2s between requests; filter strictly to Hong Kong road/trail events; extract objective event facts only. |
| **World Marathon Majors (WMM)** (Tokyo, Boston, London, Sydney, Berlin, Chicago, New York) | Global flagship marathons | `manual-curated` | Only 7 annual flagship races with complex ballot/qualifier/charity windows best maintained accurately by hand from official race sites. | Maintained in `data/manual/global/wmm.yaml`. |
| **World Athletics Label Road Races** (`worldathletics.org`) | Global label road races | `link-only` + `manual-curated` | `robots.txt` (`HTTP 200`) allows `/`, but the live calendar relies on an undocumented GraphQL API with an embedded token (also marked `link-only` in `sanchpet/races`). | Never scrape GraphQL; curate major Platinum/Gold Label highlights manually with official organizer links. |
| **Fitz** (`fitz.hk`) | Hong Kong running/trail news & calendar | `link-only` | Editorial compilation protected by compilation copyright. | Human discovery and outbound reference only; never scrape or bulk-copy. |
| **Sportsoho** (`sportsoho.com`) | Hong Kong race listing aggregator | `link-only` | `robots.txt` (`HTTP 200`) contains only the Content Signals preamble comments without explicit `User-agent` / `Allow` / `search=yes` directives, and site is a commercial event compilation. | Do not automate; keep `link-only` unless explicit permission and clear signals are established. |
| **Startline.hk** (`startline.hk`) | Hong Kong curated race calendar | `link-only` | Third-party curated calendar compilation. | Do not scrape or bulk-copy; rely on primary organizers and registration portals instead. |
| **RaceTimingSolutions (RTS)** (`results.racetimingsolutions.com`) | Hong Kong timing & results | `excluded` (results/leaderboards) | Results/leaderboard subdomain and `/leaderboard*`/`/livecoverage*` paths are protected by Cloudflare Bot Management / `robots.txt` `Disallow` and contain participant PII/results. (Main upcoming event links & `raceresults.com.hk/event/*` deferred to Wave 2 audit.) | Never scrape results/leaderboards or bypass Cloudflare. |
| **ITRA** (`itra.run`) | Global trail index | `excluded` | Restrictive ToS and WAF protections. | Excluded permanently. |
| **DATA.GOV.HK `EventHK`** | Legacy HK events dataset | `excluded` | Discontinued / no longer updated. | Excluded permanently. |
