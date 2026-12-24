import type { Dictionary } from './types.ts';

export const zhHK: Dictionary = {
  meta: {
    title: 'mynextrace — 賽事目錄',
    description: '香港及世界各地即將舉行的路跑、越野跑與 HYROX 賽事。',
  },
  header: {
    home: 'mynextrace 首頁',
    skipToMain: '跳至主要內容',
    navLabel: '主要導覽',
    sources: '資料來源',
    submitRace: '提交賽事',
    languageLabel: '語言',
    switchToEnglish: 'English',
    switchToChinese: '繁體中文',
    languageEnglishShort: 'EN',
    languageChineseShort: '繁中',
  },
  page: {
    title: '賽事目錄',
    lede: '香港及國際路跑、越野跑與 HYROX 賽事一覽。',
  },
  filters: {
    formLabel: '篩選賽事',
    discipline: '項目',
    region: '地區',
    month: '月份',
    status: '報名狀態',
    search: '搜尋',
    searchPlaceholder: '賽事名稱、城市、場地或系列',
    all: '全部',
    allMonths: '所有月份',
    past: '顯示已完結賽事',
    clear: '清除篩選',
    activeLabel: '目前篩選',
  },
  disciplines: {
    road: '路跑',
    trail: '越野跑',
    hyrox: 'HYROX',
  },
  regions: {
    hk: '香港',
    global: '國際大賽',
  },
  statuses: {
    open: '開放中',
    upcoming: '即將開放',
    ballot: '抽籤中',
    sold_out: '名額已滿',
    closed: '已截止',
    unknown: '未知',
  },
  series: {
    wmm: { label: 'WMM', full: '世界馬拉松大滿貫' },
    'utmb-world-series': { label: 'UTMB', full: 'UTMB 世界系列賽' },
    'world-athletics-label': {
      label: '世界田徑',
      full: '世界田徑標籤路跑賽',
    },
    hyrox: { label: 'HYROX', full: 'HYROX' },
    'hk-m-mark': { label: 'M 品牌', full: 'M 品牌賽事' },
    hkaaa: { label: 'HKAAA', full: '香港業餘田徑總會' },
  },
  race: {
    registration: '報名',
    categories: '組別',
    series: '系列',
    details: '賽事詳情',
    officialSite: '官方網站',
    opens: '開放報名',
    closes: '截止報名',
    ballot: '抽籤',
    ballotOpens: '抽籤開放',
    ballotCloses: '抽籤截止',
  },
  results: {
    count: '顯示 {shown} / {total} 場賽事',
    listLabel: '賽事時間表',
  },
  empty: {
    title: '沒有符合篩選條件的賽事',
    body: '請嘗試更改月份、地區或搜尋字詞，或清除篩選以查看全部 {total} 場賽事。',
    clearAll: '清除所有篩選',
  },
  detail: {
    breadcrumbLabel: '麵包屑導覽',
    backToDirectory: '返回賽事目錄',
    dateLabel: '賽事日期',
    locationLabel: '地點',
    registrationTitle: '報名資訊',
    timelineLabel: '報名時間表',
    generalRegistration: '一般報名',
    notAnnounced: '尚未公佈',
    officialRegistration: '官方報名／網站',
    officialWebsite: '官方網站',
    addToCalendar: '加入日曆 (.ics)',
    calendarHint:
      '全日日曆活動。如已公佈報名或抽籤開放日期，將自動加入提醒。',
    categoriesTitle: '組別與距離',
    categoryColumn: '組別',
    distanceColumn: '距離',
    elevationColumn: '累計爬升',
    noCategories: '未列出組別。',
    provenanceTitle: '資料來源與更正',
    sourcesLabel: '資料來源',
    lastVerifiedLabel: '上次核實',
    manualOverrideLabel: '手動覆寫',
    manualOverrideActive: '已啟用 — 以手動覆寫為準',
    manualOverrideInactive: '未啟用 — 僅來自自動化來源層',
    reportCorrection: '在 GitHub 回報更正',
    provenanceNote:
      '賽事資料為版本控制於 Git 的客觀數據。手動及社群覆寫永遠優先於自動化來源。',
    complianceLink: '閱讀來源合規審核',
  },
  sources: {
    pageTitle: '資料來源與貢獻',
    lede: 'mynextrace 如何收集、審核及合併賽事資料，以及你如何協助更正。',
    architectureTitle: 'Data-as-Repo 架構',
    architectureLede:
      '自動化來源快照與較高優先權的人手／社群層合併成一份公開的標準資料集。',
    architecture: {
      automatedTitle: 'Automated Source Layer（自動化來源層）',
      automatedBody:
        '排程 CI 抓取器將各來源快照寫入 data/sources/<source-id>.json，每次更新都會覆寫，且不會人手修改。',
      manualTitle: 'Manual / Community Override Layer（手動／社群覆寫層）',
      manualBadge: '較高優先權',
      manualBody:
        'data/manual/**/*.yaml 的人手整理賽事檔案及欄位級覆寫，在合併時永遠優先，讓社群更正勝過抓取數值。',
      canonicalTitle: 'Canonical Dataset（標準資料集）',
      canonicalBody:
        '經校驗、去重及合併的 JSON：data/canonical/races.json；本站靜態讀取，無需常駐後端。',
    },
    policyTitle: '合規政策',
    policy: [
      {
        title: '只收錄客觀事實',
        body: '僅擷取賽事名稱、日期、地點、組別／距離、報名時間／狀態及官方連結。絕不收集參賽者成績、個人資料（PII）或編輯文案。',
      },
      {
        title: '尊重技術及法律訊號',
        body: '在實作任何自動化連接器前，必須遵守 robots.txt、Content Signals（search、ai-train、ai-input、use）、服務條款及 Crawl-delay。',
      },
      {
        title: '絕不繞過保護機制',
        body: '不得繞過 WAF、Cloudflare Bot Management、CAPTCHA、登入牆或未公開的私人 token。若原本開放的端點出現反機械人挑戰，即停止抓取（fail closed）。',
      },
      {
        title: '不複製彙編內容',
        body: '不得大量複製媒體或商業彙編網站的賽事日曆；link-only 來源僅作人手發現用途。',
      },
      {
        title: '有禮貌地執行',
        body: '所有自動抓取器均使用 PoliteClient，具可識別的 User-Agent、每個主機最少 2 秒間隔（Crawl-delay 要求更長時從嚴）、回應快取及有界重試。',
      },
    ],
    tiersTitle: '狀態等級',
    tiers: {
      automated:
        '已核實合規；可由排程 CI 匯入至 data/sources/<source-id>.json。',
      'manual-curated':
        '根據官方主辦公告，維護於 data/manual/**/*.yaml。',
      'link-only':
        '僅作人手發現或連結至官方主辦頁面；絕不自動抓取。',
      excluded:
        '因服務條款、WAF 保護、停止更新或個人資料風險而明確排除。',
    },
    tableTitle: '已審核來源',
    tableCaption: '已審核資料來源、合規等級及存取審核結果',
    tableLastVerified:
      '審核台帳上次核實 {date} — 與 docs/sources.md 一致。',
    columns: {
      source: '來源',
      scope: '範圍',
      tier: '等級',
      findings: 'robots.txt／Content Signals／存取審核結果',
      rules: '速率限制及規則',
    },
    contributeTitle: '提交賽事或更正',
    contributeBody:
      '發現遺漏賽事或資料過時？請在 GitHub 提交 issue 或 pull request，提供客觀資料及官方連結。人手核實的資料永遠優先於自動化來源。',
    submitRace: '在 GitHub 提交賽事',
    sourcesDoc: '閱讀 docs/sources.md',
    contributingDoc: '閱讀 CONTRIBUTING.md',
  },
  footer: {
    tagline: '開放原始碼、以 Git 管理的賽事日曆。',
    navLabel: '頁尾導覽',
    github: 'GitHub',
    sources: '資料來源',
    submitRace: '提交賽事',
  },
};
