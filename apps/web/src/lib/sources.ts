import type { LocalizedText } from '@mynextrace/pipeline';

import type { SourceTier } from '../i18n/types';

export interface AuditedSource {
  id: string;
  name: string;
  host: string;
  scope: LocalizedText;
  tier: SourceTier;
  tierNote?: LocalizedText;
  findings: LocalizedText;
  rules: LocalizedText;
}

export const SOURCE_TIERS: readonly SourceTier[] = [
  'automated',
  'manual-curated',
  'link-only',
  'excluded',
];

export const AUDITED_SOURCES_LAST_VERIFIED = '2026-12-24';

export const AUDITED_SOURCES: readonly AuditedSource[] = [
  {
    id: 'utmb-world-series',
    name: 'UTMB World Series',
    host: 'api.utmb.world/search/races, utmb.world',
    scope: {
      en: 'Global & HK trail races',
      'zh-HK': '全球及香港越野賽',
    },
    tier: 'automated',
    findings: {
      en: 'utmb.world/robots.txt (HTTP 200): User-agent: * Disallow: (open; AI bots disallowed only on /runner/). Public JSON search endpoint api.utmb.world/search/races returns clean JSON (HTTP 200, no auth/WAF). Aligned with sanchpet/races.',
      'zh-HK':
        'utmb.world/robots.txt（HTTP 200）：User-agent: *、Disallow:（開放；僅 /runner/ 禁止 AI 機械人）。公開 JSON 搜尋端點 api.utmb.world/search/races 回傳乾淨 JSON（HTTP 200，無需驗證／無 WAF）。與 sanchpet/races 做法一致。',
    },
    rules: {
      en: '>= 2s between requests; fetch race calendar endpoints only, never /runner/ or results.',
      'zh-HK':
        '每次請求間隔 >= 2 秒；僅抓取賽事日曆端點，絕不抓取 /runner/ 或成績。',
    },
  },
  {
    id: 'data-gov-hk-m-mark',
    name: 'DATA.GOV.HK "M" Mark Events',
    host: 'cstb.gov.hk/datagovhk/cstbdiv011/resource.csv',
    scope: {
      en: 'Major Hong Kong sporting events',
      'zh-HK': '香港主要體育盛事',
    },
    tier: 'automated',
    findings: {
      en: 'Official Hong Kong Government Open Data (CSTB) CSV (HTTP 200). Publicly licensed bilingual (en, tc, sc) dataset with official organizer websites.',
      'zh-HK':
        '香港政府開放數據（CSTB）官方 CSV（HTTP 200）。公開授權的雙語（en、tc、sc）資料集，附官方主辦網站。',
    },
    rules: {
      en: 'Single CSV fetch per scheduled run; filter strictly to road running, trail running, and HYROX events.',
      'zh-HK':
        '每次排程執行只抓取一次 CSV；嚴格篩選路跑、越野跑及 HYROX 賽事。',
    },
  },
  {
    id: 'hyrox-official',
    name: 'HYROX Official',
    host: 'hyrox.com/find-my-race/, hyrox.com/wp-json/',
    scope: {
      en: 'Global & HK HYROX races',
      'zh-HK': '全球及香港 HYROX 賽事',
    },
    tier: 'automated',
    tierNote: {
      en: 'fail-closed',
      'zh-HK': '失敗即關閉',
    },
    findings: {
      en: 'hyrox.com/robots.txt (HTTP 200): User-agent: *, Content-Signal: search=yes,ai-train=no,use=reference, Allow: /. https://hyrox.com/find-my-race/ returned HTTP 200 clean HTML with no Cloudflare challenge and advertises WordPress REST API. Deterministic non-AI-training factual indexing complies with search=yes / use=reference.',
      'zh-HK':
        'hyrox.com/robots.txt（HTTP 200）：User-agent: *、Content-Signal: search=yes,ai-train=no,use=reference、Allow: /。https://hyrox.com/find-my-race/ 回傳 HTTP 200 正常 HTML，無 Cloudflare 挑戰，並提供 WordPress REST API。非 AI 訓練用途的確定性事實索引符合 search=yes / use=reference。',
    },
    rules: {
      en: '>= 3s between requests; fail closed to manual-curated if a WAF challenge ever appears.',
      'zh-HK':
        '每次請求間隔 >= 3 秒；若出現 WAF 挑戰即停止自動抓取並改以 manual-curated 維護。',
    },
  },
  {
    id: 'hkaaa',
    name: 'HKAAA',
    host: 'hkaaa.com',
    scope: {
      en: 'Hong Kong official athletics & road races',
      'zh-HK': '香港官方田徑及路跑賽事',
    },
    tier: 'manual-curated',
    tierNote: {
      en: 'candidate for automated post-MVP',
      'zh-HK': 'MVP 後可考慮自動化',
    },
    findings: {
      en: 'hkaaa.com/robots.txt (HTTP 200): User-agent: *, Content-Signal: search=yes,ai-train=no,use=reference, Allow: /.',
      'zh-HK':
        'hkaaa.com/robots.txt（HTTP 200）：User-agent: *、Content-Signal: search=yes,ai-train=no,use=reference、Allow: /。',
    },
    rules: {
      en: 'MVP curates key HKAAA road races in data/manual/hk/; revisit automated connector after verifying stable calendar HTML structure.',
      'zh-HK':
        'MVP 階段以 data/manual/hk/ 人手整理主要 HKAAA 路跑賽；待確認日曆 HTML 結構穩定後再研究自動連接器。',
    },
  },
  {
    id: 'world-marathon-majors',
    name: 'World Marathon Majors (WMM)',
    host: 'Tokyo, Boston, London, Sydney, Berlin, Chicago, New York',
    scope: {
      en: 'Global flagship marathons',
      'zh-HK': '全球旗艦馬拉松',
    },
    tier: 'manual-curated',
    findings: {
      en: 'Only 7 annual flagship races with complex ballot/qualifier/charity windows best maintained accurately by hand from official race sites.',
      'zh-HK':
        '僅 7 場年度旗艦賽事，抽籤／達標／慈善名額安排複雜，最宜按官方賽事網站人手維護。',
    },
    rules: {
      en: 'Maintained in data/manual/global/wmm.yaml.',
      'zh-HK': '維護於 data/manual/global/wmm.yaml。',
    },
  },
  {
    id: 'duv',
    name: 'DUV',
    host: 'statistik.d-u-v.org',
    scope: {
      en: 'Global & HK ultra/trail calendar',
      'zh-HK': '全球及香港超馬／越野賽日曆',
    },
    tier: 'manual-curated',
    tierNote: {
      en: 'post-MVP candidate',
      'zh-HK': 'MVP 後候選',
    },
    findings: {
      en: 'robots.txt (HTTP 200): User-agent: *, Crawl-delay: 20, Allow: /*.php, Disallow: /resubmit_event.php.',
      'zh-HK':
        'robots.txt（HTTP 200）：User-agent: *、Crawl-delay: 20、Allow: /*.php、Disallow: /resubmit_event.php。',
    },
    rules: {
      en: 'Deferred past MVP; any future connector must enforce >= 20s Crawl-delay and exclude participant results.',
      'zh-HK':
        'MVP 後再考慮；任何日後連接器必須遵守 >= 20 秒 Crawl-delay，並排除參賽者成績。',
    },
  },
  {
    id: 'world-athletics-label',
    name: 'World Athletics Label Road Races',
    host: 'worldathletics.org',
    scope: {
      en: 'Global label road races',
      'zh-HK': '全球標籤路跑賽',
    },
    tier: 'link-only',
    tierNote: {
      en: '+ manual-curated',
      'zh-HK': '另以 manual-curated 維護',
    },
    findings: {
      en: 'robots.txt (HTTP 200) allows /, but the live calendar relies on an undocumented GraphQL API with an embedded token (also marked link-only in sanchpet/races).',
      'zh-HK':
        'robots.txt（HTTP 200）允許 /，但即時日曆依賴內嵌 token 的未公開 GraphQL API（sanchpet/races 亦標示為 link-only）。',
    },
    rules: {
      en: 'Never scrape GraphQL; curate major Platinum/Gold Label highlights manually with official organizer links.',
      'zh-HK':
        '絕不抓取 GraphQL；以官方主辦連結人手整理主要白金／金標賽事。',
    },
  },
  {
    id: 'fitz',
    name: 'Fitz',
    host: 'fitz.hk',
    scope: {
      en: 'Hong Kong running/trail news & calendar',
      'zh-HK': '香港跑步／越野新聞及日曆',
    },
    tier: 'link-only',
    findings: {
      en: 'Editorial compilation protected by compilation copyright.',
      'zh-HK': '編輯彙編受彙編版權保護。',
    },
    rules: {
      en: 'Human discovery and outbound reference only; never scrape or bulk-copy.',
      'zh-HK': '僅作人手發現及對外引用；絕不抓取或大量複製。',
    },
  },
  {
    id: 'sportsoho',
    name: 'Sportsoho',
    host: 'sportsoho.com',
    scope: {
      en: 'Hong Kong race listing aggregator',
      'zh-HK': '香港賽事列表彙編網站',
    },
    tier: 'link-only',
    findings: {
      en: 'robots.txt (HTTP 200) contains only the Content Signals preamble comments without explicit User-agent / Allow / search=yes directives, and site is a commercial event compilation.',
      'zh-HK':
        'robots.txt（HTTP 200）只有 Content Signals 前言註解，沒有明確 User-agent／Allow／search=yes 指示，且網站屬商業活動彙編。',
    },
    rules: {
      en: 'Do not automate; keep link-only unless explicit permission and clear signals are established.',
      'zh-HK':
        '不作自動化；除非取得明確許可及清晰訊號，否則維持 link-only。',
    },
  },
  {
    id: 'racetimingsolutions-rts',
    name: 'RaceTimingSolutions (RTS)',
    host: 'racetimingsolutions.com',
    scope: {
      en: 'Hong Kong timing & results',
      'zh-HK': '香港計時及成績',
    },
    tier: 'excluded',
    findings: {
      en: 'Results/leaderboard paths protected by Cloudflare Bot Management and contain participant PII/results.',
      'zh-HK':
        '成績／排行榜路徑受 Cloudflare Bot Management 保護，並包含參賽者個人資料／成績。',
    },
    rules: {
      en: 'Never scrape results/leaderboards or bypass Cloudflare.',
      'zh-HK': '絕不抓取成績／排行榜或繞過 Cloudflare。',
    },
  },
  {
    id: 'itra',
    name: 'ITRA',
    host: 'itra.run',
    scope: {
      en: 'Global trail index',
      'zh-HK': '全球越野賽指數',
    },
    tier: 'excluded',
    findings: {
      en: 'Restrictive ToS and WAF protections.',
      'zh-HK': '嚴格服務條款及 WAF 保護。',
    },
    rules: {
      en: 'Excluded permanently.',
      'zh-HK': '永久排除。',
    },
  },
  {
    id: 'data-gov-hk-eventhk',
    name: 'DATA.GOV.HK EventHK',
    host: 'data.gov.hk',
    scope: {
      en: 'Legacy Hong Kong events dataset',
      'zh-HK': '舊版香港盛事資料集',
    },
    tier: 'excluded',
    findings: {
      en: 'Discontinued / no longer updated.',
      'zh-HK': '已停止更新／不再維護。',
    },
    rules: {
      en: 'Excluded permanently.',
      'zh-HK': '永久排除。',
    },
  },
];
