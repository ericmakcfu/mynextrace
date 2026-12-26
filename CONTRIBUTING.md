# 參與貢獻 mynextrace / Contributing to mynextrace

[繁體中文（香港）](#繁體中文香港) | [English](#english)

---

## 繁體中文（香港）

多謝你為 `mynextrace` 作出貢獻！無論係提交未收錄嘅香港／國際賽事、更正報名時間窗，抑或改進程式碼同合規抓取器，我哋都非常歡迎。

### 基本原則

- **只收錄客觀事實**：賽事紀錄只包含日期、地點、組別／距離／爬升、報名與抽籤時間窗、以及官方連結。請勿提交參加者個人成績、個人資料（PII）或複製自媒體／網誌嘅介紹文案。
- **合規行先**：任何自動化抓取來源都必須先於 [docs/sources.md](docs/sources.md) 完成審核，嚴格遵守 `robots.txt`、Content Signals、服務條款（ToS）同限速。嚴禁繞過 WAF／Cloudflare 驗證或整表搬運受版權保護嘅匯編。
- **人工層優先**：`data/manual/**/*.yaml` 內嘅人工資料與覆寫規則，永遠優先於自動化排程抓取結果。

---

### 如何提交新賽事或更正資料

你可以按熟悉程度揀以下兩種方式之一：

#### 方式一：透過 GitHub Issue 提交（最簡單，毋須寫程式）

1. 前往 [**賽事提交／更正表單**](https://github.com/ericmakcfu/mynextrace/issues/new?template=race_submission.yml)（或直接喺網站任何賽事詳情頁撳 **「在 GitHub 回報更正」**，系統會自動預填該場賽事資料）。
2. 填寫客觀事實：
   - **賽事名稱**：請提供英文名；如屬香港或常見中文名稱賽事，請一併提供繁體中文（香港）名稱。
   - **項目（Discipline）**：`Road Running`（路跑）、`Trail Running`（越野跑）或 `HYROX`。
   - **日期與地點**：以 `YYYY-MM-DD` 格式提供開始（及結束）日期與城市／場地。
   - **官方網址（Official URL）**：必須為主辦方或官方報名網站嘅 `https://` 連結（避免只貼社交媒體二手轉載）。
   - **詳細資料／更正內容**：各距離組別（如 42.2 km / 100 km ＋爬升米數）、一般報名／抽籤開放與截止日期，或指出現有資料邊一欄需要更正。
3. 維護者核實官方來源後，會將資料加入 `data/manual/` 並更新網站。

#### 方式二：透過 Pull Request 直接編輯 YAML（最快上線）

如果你熟悉 Git／GitHub，可以直接修改 `data/manual/` 下嘅 YAML 檔案並開 PR。**請勿直接手動編輯 `data/canonical/races.json`**，佢會由管線自動產生。

##### A. 新增賽事

按賽事性質揀對應檔案加入新項目：
- 香港本地路跑／越野／HYROX 賽事：`data/manual/hk/local-races.yaml`
- World Marathon Majors：`data/manual/global/wmm.yaml`
- World Athletics Label 等國際主要路跑賽：`data/manual/global/world-athletics.yaml`

標準 YAML 範例（所有日期使用 `'YYYY-MM-DD'`，網址必須係 `https://`）：

```yaml
- id: example-hk-trail-2027          # 唯一小寫 kebab-case slug＋年份
  name:
    en: Example Hong Kong Trail 2027 # 必填
    zh-HK: 範例香港越野賽 2027        # 選填（香港賽事強烈建議提供）
  discipline: trail                  # road | trail | hyrox
  region: hk                         # hk | global
  countryCode: HK                    # 兩位大寫 ISO 國家／地區代碼
  city:
    en: Hong Kong
    zh-HK: 香港
  venue:                             # 選填
    en: Pak Tam Chung, Sai Kung
    zh-HK: 西貢北潭涌
  startDate: '2027-02-14'            # 必填（YYYY-MM-DD）
  endDate: '2027-02-15'              # 選填（多日賽，必須 >= startDate）
  series:                            # 可留空 []；常見：wmm, utmb-world-series, hyrox, hk-m-mark, hkaaa, world-athletics-label
    - hk-m-mark
  categories:
    - name:
        en: 50K
        zh-HK: 50 公里
      distanceKm: 50                 # 選填（公里）
      elevationGainM: 2600           # 選填（總爬升米數，越野賽適用）
  registration:
    status: upcoming                 # open | upcoming | ballot | sold_out | closed | unknown
    opensAt: '2026-10-01'            # 選填
    closesAt: '2026-12-15'           # 選填
    ballotOpensAt: '2026-09-01'      # 選填（如有抽籤）
    ballotClosesAt: '2026-09-10'     # 選填
    url: https://example.com/register # 選填（獨立報名頁）
  officialUrl: https://example.com/  # 必填（官方網站）
  provenance:
    sources:
      - manual:hk-local
    lastVerifiedAt: '2026-12-26'     # 核實日期（YYYY-MM-DD）
```

##### B. 更正或覆寫現有賽事（包括自動抓取嘅賽事）

如果賽事本身由自動化來源（例如 UTMB、M 品牌、HYROX）抓取，或者你想為現有賽事補充繁中名稱、更新報名狀態／日期、甚至隱藏已取消或重複嘅項目，請喺 **`data/manual/overrides.yaml`** 加入欄位級覆寫：

```yaml
- id: utmb-example-race-2027         # 對應現有賽事 id
  aliases:                           # 選填：合併不同來源嘅別名 id
    - example-race-alias-2027
  name:
    zh-HK: 範例越野賽 2027            # 只寫要覆寫嘅欄位，其餘欄位自動保留
  registration:
    status: open
    opensAt: '2027-01-15'
  suppressed: false                  # 設為 true 可於最終網站隱藏（例如賽事取消或誤抓）
```

##### C. 重新產生資料集並驗證

改完 YAML 後，執行以下指令重新產生 `data/canonical/races.json` 並驗證格式與測試：

```bash
pnpm install --frozen-lockfile
pnpm pipeline:merge
./scripts/verify.sh
```

確認全部通過後，將修改過嘅 `data/manual/...` 同更新咗嘅 `data/canonical/races.json` 一齊 commit 並開 PR！

---

### 程式碼貢獻與本地驗證

1. Fork 並 clone 本倉庫，執行 `pnpm install --frozen-lockfile`。
2. 提交 PR 前必須確保標準驗證通過：

```bash
./scripts/verify.sh
```

視改動範圍可加跑進階檢查：

```bash
./scripts/verify.sh --integration
./scripts/verify.sh --build
./scripts/verify.sh --e2e
```

3. **Pull Request 規範**：
   - 每個 PR 聚焦單一改動，行為變更需附帶測試。
   - 如新增或改動自動化資料來源，必須先更新 [docs/sources.md](docs/sources.md)。
   - 請遵守本項目嘅 [行為準則（Code of Conduct）](CODE_OF_CONDUCT.md)。

---

## English

Thanks for contributing to `mynextrace`! Whether you are submitting a missing Hong Kong or global race, correcting a registration window, improving translations, or contributing code, your help is welcome.

### Guiding Principles

- **Objective Facts Only**: Race records store only factual event metadata (dates, locations, distances/categories/elevation, registration windows, and official links). Do not submit participant results, personal data (PII), or copied editorial descriptions.
- **Compliance First**: Any automated data source must be audited in [docs/sources.md](docs/sources.md) before implementation. Respect `robots.txt`, Content Signals, Terms of Service, and rate limits. Never bypass WAF/Cloudflare challenges or bulk-copy copyrighted compilations.
- **Manual Precedence**: Human and community entries under `data/manual/**/*.yaml` always take precedence over automated scheduled scraper outputs.

---

### How to Submit a Race or Correction

Choose whichever workflow suits you best:

#### Option 1: Submit via GitHub Issue (Easiest — No Coding Required)

1. Open the [**Race Submission / Correction form**](https://github.com/ericmakcfu/mynextrace/issues/new?template=race_submission.yml) (or click **"Report correction on GitHub"** on any Race Detail page on the site to pre-fill the race details).
2. Provide objective facts only:
   - **Race Name**: English name (required), plus Traditional Chinese (HK) name if applicable.
   - **Discipline**: `Road Running`, `Trail Running`, or `HYROX`.
   - **Date & Location**: Event start (and end) date in `YYYY-MM-DD`, plus city/venue.
   - **Official Event URL**: Official organizer or registration `https://` URL (avoid reposted social links when an official site exists).
   - **Details / Correction**: Distances/categories (plus elevation gain for trail races), registration or ballot open/close dates, or which existing field needs correction.
3. A maintainer will verify the official source and add the update to `data/manual/`.

#### Option 2: Submit a Pull Request Editing YAML (Fastest)

You can directly edit YAML files under `data/manual/` and open a PR. **Never hand-edit `data/canonical/races.json`** — it is generated deterministically by the pipeline.

##### A. Adding a New Race

Add a new entry to the matching curated file:
- Hong Kong local road, trail, or HYROX races: `data/manual/hk/local-races.yaml`
- World Marathon Majors: `data/manual/global/wmm.yaml`
- World Athletics Label and other major global road races: `data/manual/global/world-athletics.yaml`

Example YAML entry (dates must be `'YYYY-MM-DD'`, URLs must use `https://`):

```yaml
- id: example-hk-trail-2027          # Unique lowercase kebab-case slug + year
  name:
    en: Example Hong Kong Trail 2027 # Required
    zh-HK: 範例香港越野賽 2027        # Optional (recommended for HK races)
  discipline: trail                  # road | trail | hyrox
  region: hk                         # hk | global
  countryCode: HK                    # 2-letter uppercase ISO 3166-1 alpha-2 code
  city:
    en: Hong Kong
    zh-HK: 香港
  venue:                             # Optional
    en: Pak Tam Chung, Sai Kung
    zh-HK: 西貢北潭涌
  startDate: '2027-02-14'            # Required (YYYY-MM-DD)
  endDate: '2027-02-15'              # Optional (multi-day race, must be >= startDate)
  series:                            # Optional array: wmm, utmb-world-series, hyrox, hk-m-mark, hkaaa, world-athletics-label
    - hk-m-mark
  categories:
    - name:
        en: 50K
        zh-HK: 50 公里
      distanceKm: 50                 # Optional (km)
      elevationGainM: 2600           # Optional (elevation gain in meters)
  registration:
    status: upcoming                 # open | upcoming | ballot | sold_out | closed | unknown
    opensAt: '2026-10-01'            # Optional
    closesAt: '2026-12-15'           # Optional
    ballotOpensAt: '2026-09-01'      # Optional
    ballotClosesAt: '2026-09-10'     # Optional
    url: https://example.com/register # Optional (direct registration URL)
  officialUrl: https://example.com/  # Required (official event website)
  provenance:
    sources:
      - manual:hk-local
    lastVerifiedAt: '2026-12-26'     # Date verified (YYYY-MM-DD)
```

##### B. Correcting or Overriding an Existing Race

To correct an automated race (from UTMB, HK M-Mark, or HYROX), add a missing `zh-HK` translation, update a registration window, or hide a cancelled/duplicate event, add a field-level override to **`data/manual/overrides.yaml`**:

```yaml
- id: utmb-example-race-2027         # Existing race id
  aliases:                           # Optional: merge alternate source ids
    - example-race-alias-2027
  name:
    zh-HK: 範例越野賽 2027            # Only specify fields to override; others are preserved
  registration:
    status: open
    opensAt: '2027-01-15'
  suppressed: false                  # Set to true to exclude cancelled or invalid records
```

##### C. Rebuild & Verify Canonical Data

After editing YAML files, regenerate `data/canonical/races.json` and run verification:

```bash
pnpm install --frozen-lockfile
pnpm pipeline:merge
./scripts/verify.sh
```

Commit both your `data/manual/...` changes and the regenerated `data/canonical/races.json`, then open a PR!

---

### Code Contributions & Local Setup

1. Fork and clone the repository, then run `pnpm install --frozen-lockfile`.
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

3. **Pull Requests**:
   - Keep PRs focused on a single concern with tests covering behavioral changes.
   - Update [docs/sources.md](docs/sources.md) before adding or modifying any automated source connector.
   - Ensure `./scripts/verify.sh` passes locally and CI is green.
   - Follow the project's [Code of Conduct](CODE_OF_CONDUCT.md).
