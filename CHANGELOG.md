# Changelog

## [1.3.1](https://github.com/ericmakcfu/mynextrace/compare/v1.3.0...v1.3.1) (2026-12-28)


### Bug Fixes

* **admin:** avoid hardcoding live manual YAML counts in unit test ([#12](https://github.com/ericmakcfu/mynextrace/issues/12)) ([0c346fa](https://github.com/ericmakcfu/mynextrace/commit/0c346fa1341fb7f22c50c2fff4ce90434955065e))

## [1.3.0](https://github.com/ericmakcfu/mynextrace/compare/v1.2.0...v1.3.0) (2026-12-28)


### Features

* **admin:** add static Git-backed backstage workbench and canonical sync workflow ([#10](https://github.com/ericmakcfu/mynextrace/issues/10)) ([c63bd43](https://github.com/ericmakcfu/mynextrace/commit/c63bd43a73e8085189eb927f84a86bef5d3b6154))

## [1.2.0](https://github.com/ericmakcfu/mynextrace/compare/v1.1.0...v1.2.0) (2026-12-27)


### Features

* **pipeline:** add AVOHK official club races connector ([839d3c9](https://github.com/ericmakcfu/mynextrace/commit/839d3c9c818bd2146e8ec3b160d739525a570e97))
* **pipeline:** add RTS / RaceResults HK compliant connector ([9bf8156](https://github.com/ericmakcfu/mynextrace/commit/9bf8156a75fe9af0d90a2ed9e2f23282f9d3c92d))
* **pipeline:** extract live registration status and organizer URLs in connectors ([ec4711a](https://github.com/ericmakcfu/mynextrace/commit/ec4711a6b4aab35b150a639a38210adcba09341d))
* **pipeline:** wire Wave 2 HK connectors, tune sponsor dedup, and sync /sources/ UI ([1994b00](https://github.com/ericmakcfu/mynextrace/commit/1994b009099bc0cb75d6eb761930ed3defcc091a))


### Bug Fixes

* **pipeline:** harden AVOHK ColorMag scoping and registration link filtering ([bf29825](https://github.com/ericmakcfu/mynextrace/commit/bf29825c4e76683247dfc1e904c6440eee19590f))
* **pipeline:** increase fetch timeouts, add retry backoff, and log error causes ([deb5bdf](https://github.com/ericmakcfu/mynextrace/commit/deb5bdfc0cbe7edc608cdbd621198eadebfb7db6))
* **pipeline:** scope registration status extraction and harden connector guards ([10e452c](https://github.com/ericmakcfu/mynextrace/commit/10e452c1eefbc0b2aefa1612f6d6761cead73301))


### Documentation

* **sources:** audit Wave 2 HK sources (RTS/RaceResults, AVOHK, Run2Gather, Sportsoho) ([6713f2d](https://github.com/ericmakcfu/mynextrace/commit/6713f2d058b2db9b2be856deb4913d4baace44f7))

## [1.1.0](https://github.com/ericmakcfu/mynextrace/compare/v1.0.0...v1.1.0) (2026-12-27)


### Features

* **pipeline:** add Bibly Hong Kong connector ([bbb305d](https://github.com/ericmakcfu/mynextrace/commit/bbb305d917c77f0398dbaad20efabd2fdabe251a))
* **pipeline:** add HK Marathon Pro and Action Asia connectors ([2103a66](https://github.com/ericmakcfu/mynextrace/commit/2103a66c071984a7f706b718a13cca7da447d06c))
* **pipeline:** add HKAAA and DUV Hong Kong connectors ([9e6aff1](https://github.com/ericmakcfu/mynextrace/commit/9e6aff1353538dc620b7fad810a72b15229c55d1))
* **pipeline:** wire 8 connectors, fuzzy dedup, DUV delay floor, and sources UI parity ([999b789](https://github.com/ericmakcfu/mynextrace/commit/999b7899c189b0b952a5fb1343901950d10db7bd))


### Bug Fixes

* **pipeline:** harden fuzzy dedup date, title, and manual isolation ([aaa26d8](https://github.com/ericmakcfu/mynextrace/commit/aaa26d8918598c544197cd2a321a9af3a0487cbb))
* **pipeline:** harden HKMP link filtering and Action Asia date parsing ([9eedf1c](https://github.com/ericmakcfu/mynextrace/commit/9eedf1c87700744aebc4f2ad1c0121166118b3f9))


### Documentation

* audit Wave 1 Hong Kong primary race sources in docs/sources.md ([e1259fd](https://github.com/ericmakcfu/mynextrace/commit/e1259fd8f2d44f3be2b96439eb0e5f0b8f9ec300))

## 1.0.0 (2026-12-26)


### Features

* add bilingual race directory with multi-facet filtering and URL sync ([a8f5564](https://github.com/ericmakcfu/mynextrace/commit/a8f556482822badf9ef1b4158280565c0c78a497))
* add GitHub Pages subpath support, release automation, and deploy workflows ([fd8323b](https://github.com/ericmakcfu/mynextrace/commit/fd8323b69ca65f0c7f29d243c4e263598439ab4b))
* **pipeline:** add PoliteClient and compliant UTMB, HK M Mark, HYROX connectors ([e393959](https://github.com/ericmakcfu/mynextrace/commit/e393959c06b732f8bc9cec7bf2c343ee560da068))
* **pipeline:** add snapshot safety guard and scheduled ingestion workflow ([c05b97f](https://github.com/ericmakcfu/mynextrace/commit/c05b97f5e8ab0c0637bc204f5835e187090f0548))
* scaffold monorepo, canonical schema, merge pipeline, seed data, and Stage B CI ([fdb3e50](https://github.com/ericmakcfu/mynextrace/commit/fdb3e502addc596e004ff68692b121a0e33f2f26))
* **web:** add bilingual race detail, ICS export, correction link, and sources page ([1054394](https://github.com/ericmakcfu/mynextrace/commit/1054394383164d51a3d234c14226503ed19659f4))
* **web:** replace UI with Race Bib Sheet visual world ([68e8511](https://github.com/ericmakcfu/mynextrace/commit/68e8511861aaf789e3c79a1b2791b90458be0abc))


### Bug Fixes

* harden directory accessibility with skip link and semantic series list ([5df97ad](https://github.com/ericmakcfu/mynextrace/commit/5df97ad4aaee4daf53c28c870b27e7c61920ebdc))
* harden manual override precedence, date ranges, series merge, and CI pnpm setup ([032375e](https://github.com/ericmakcfu/mynextrace/commit/032375e446a46362cffe66e2692032d3820705d3))
* **pipeline:** continue ingestion on partial source failure ([4e8e676](https://github.com/ericmakcfu/mynextrace/commit/4e8e67614c17e4fc69bca77ebb521616f11af898))
* **pipeline:** correct UTMB city parsing and harden compliance guards ([4549ca7](https://github.com/ericmakcfu/mynextrace/commit/4549ca791865c2338535952852c50cd8e24cdc8e))


### Documentation

* add GLOSSARY, ADRs, source compliance ledger, and local tracker config ([25ddffd](https://github.com/ericmakcfu/mynextrace/commit/25ddffdb4e67bcd0151fe37504dac05a31581947))
* add zh-HK translations (Chinese-first) and detailed race submission guide ([323d36e](https://github.com/ericmakcfu/mynextrace/commit/323d36ed926af2a74699e625bf816508a95a57d0))
* lock DESIGN.md visual system from initial Directory UI ([5c74c67](https://github.com/ericmakcfu/mynextrace/commit/5c74c67d488c326cf037f9a864b0c37fbe165f6c))
* update DESIGN.md and surface brief for Race Bib Sheet redesign ([d8b2fbe](https://github.com/ericmakcfu/mynextrace/commit/d8b2fbe2184199f75c0fc5bdcd4cfbe31bdd3b90))
