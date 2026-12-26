# mynextrace

[繁體中文（香港）](#繁體中文香港) | [English](#english)

---

## 繁體中文（香港）

一個輕量、開源、採用 **Data-as-Repo** 架構嘅平台，方便跑手同混合體能運動員瀏覽即將舉行嘅**路跑、越野跑及 HYROX** 賽事——由香港本地賽事同世界各地主要大賽系列起步。

### 點解要有 mynextrace

跑手往往要喺唔同主辦方網站、過期網誌整理同分散嘅社交帖文之間周圍搵賽事日期同報名時間。`mynextrace` 以公開透明、由 Git 版本控制嘅**客觀賽事事實**資料集（日期、地點、組別、報名時間窗、官方連結），配搭極速、可純靜態部署嘅網頁介面解決呢個問題——毋須大型資料庫或長開後端伺服器。

### 核心功能

- **Data-as-Repo 架構**：倉庫內只儲存客觀賽事事實，結合合規排程 CI 自動抓取，以及優先權更高嘅**人工／社群覆寫層**（人工修正永遠蓋過自動化抓取）。
- **多項目覆蓋（MVP）**：收錄香港本地路跑、越野跑與 HYROX 賽事，以及國際主要大賽系列（World Marathon Majors、UTMB World Series、World Athletics Label Road Races、主要 HYROX 賽事），結構預留日後擴展至更多地區。
- **英繁雙語支援**：網站介面與賽事資料全面支援英文（`en`）及繁體中文（香港 `zh-HK`），並支援跨語言關鍵字搜尋與一鍵 `.ics` 日曆匯出。
- **合規行先**：嚴格遵守 `robots.txt`、Content Signals、服務條款（ToS）、請求限速及匯編版權界線，所有來源均先於 [docs/sources.md](docs/sources.md) 審核紀錄。

### 倉庫結構

- `apps/web/` — 可靜態部署嘅雙語網頁前端（Astro）
- `packages/pipeline/` — 合規排程抓取器、Zod Schema 驗證、防呆安全閘與合併管線
- `data/` — 人工／社群 YAML 覆寫層、來源快照與正規化賽事資料集（`data/canonical/races.json`）
- `docs/` — 資料來源合規審核紀錄（`docs/sources.md`）、架構決策紀錄（`docs/adr/`）與開發規範

### 技術棧

- `pnpm` TypeScript Monorepo（`apps/web` + `packages/pipeline` + `data/`）
- **Astro** 純靜態網站（`output: 'static'`），支援 `en` / `zh-HK` 雙語路由與 Playwright E2E 測試
- **Node.js 22 + Zod + Vitest** 合規數據管線（內置限速 `PoliteClient` 與快照安全閘）
- **GitHub Actions** 負責 PR 驗證（`ci.yml`）、定期合規資料抓取開 PR（`ingest-races.yml`）及 Release Please 自動發版

### 快速開始

```bash
# 1. Clone 倉庫並安裝依賴
git clone https://github.com/ericmakcfu/mynextrace.git && cd mynextrace
pnpm install --frozen-lockfile

# 2. 執行標準驗證（typecheck、lint、單元測試、資料集一致性檢查）
./scripts/verify.sh

# 3. 建置靜態網站或啟動本地開發伺服器
pnpm build
pnpm --filter web dev
```

### 參與貢獻與授權

歡迎提交新賽事、更正日期／報名時間窗、改善雙語翻譯或新增合規資料來源！詳情請參閱 [CONTRIBUTING.md](CONTRIBUTING.md)、[CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md) 及 [LICENSE](LICENSE)。

---

## English

A lightweight, open-source, Data-as-Repo platform for browsing upcoming **road running, trail running, and HYROX** races — starting with Hong Kong local events and major global series.

### Why It Exists

Runners and hybrid athletes often juggle fragmented calendars, outdated blog roundups, and scattered registration announcements across road, trail, and HYROX events. `mynextrace` solves this with a transparent, Git-versioned dataset of objective race facts (dates, locations, categories, registration windows, and official links) paired with a fast, static-deployable web interface — with zero heavy databases or always-on backend servers.

### Core Capabilities

- **Data-as-Repo Architecture**: Stores only objective race facts in structured repository files, combining compliant scheduled CI ingestion with a higher-priority manual and community override layer.
- **Multi-Discipline Coverage (MVP)**: Covers Hong Kong local races alongside major international series (World Marathon Majors, UTMB World Series, World Athletics Label Road Races, and major HYROX events), designed to expand to more regions over time.
- **Bilingual Support**: Full English (`en`) and Traditional Chinese (Hong Kong, `zh-HK`) UI, race metadata, cross-language search, and one-click `.ics` calendar export.
- **Compliance-First Sourcing**: Strict adherence to `robots.txt`, Content Signals, Terms of Service, rate limits, and copyright boundaries — documented and audited in [docs/sources.md](docs/sources.md).

### Repository Layout

- `apps/web/` — Static-deployable bilingual web frontend (Astro)
- `packages/pipeline/` — Compliant scheduled fetchers, Zod schema validation, snapshot safety guard, and merge pipeline
- `data/` — Manual/community YAML overrides, automated source snapshots, and canonical race dataset (`data/canonical/races.json`)
- `docs/` — Source compliance audit (`docs/sources.md`), ADRs (`docs/adr/`), and agent workflow configs (`docs/agents/`)

### Built With

- `pnpm` TypeScript monorepo (`apps/web` + `packages/pipeline` + `data/`)
- **Astro** static site (`output: 'static'`) with bilingual `en` / `zh-HK` routes and Playwright E2E
- **Node.js 22 + Zod + Vitest** compliant data pipeline with polite HTTP client and snapshot safety guard
- **GitHub Actions** for PR verification (`ci.yml`), scheduled compliant ingestion (`ingest-races.yml`), and Release Please

### Quickstart

```bash
# 1. Clone and install dependencies
git clone https://github.com/ericmakcfu/mynextrace.git && cd mynextrace
pnpm install --frozen-lockfile

# 2. Run canonical verification (typecheck, lint, unit tests, canonical data check)
./scripts/verify.sh

# 3. Build static site or start local dev server
pnpm build
pnpm --filter web dev
```

### Contributing & License

Contributions — including new race submissions, factual corrections, and compliant source connectors — are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md), [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md), and [LICENSE](LICENSE).
