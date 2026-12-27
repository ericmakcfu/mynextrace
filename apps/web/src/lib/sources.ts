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

export const SOURCES_LAST_VERIFIED = '2026-12-27';
export const AUDITED_SOURCES_LAST_VERIFIED = SOURCES_LAST_VERIFIED;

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
      en: 'hyrox.com/robots.txt (HTTP 200): User-agent: *, Content-Signal: search=yes,ai-train=no,use=reference, Allow: /. https://hyrox.com/find-my-race/ returned HTTP 200 clean HTML with no Cloudflare challenge. Deterministic non-AI-training factual indexing complies with search=yes / use=reference.',
      'zh-HK':
        'hyrox.com/robots.txt（HTTP 200）：User-agent: *、Content-Signal: search=yes,ai-train=no,use=reference、Allow: /。https://hyrox.com/find-my-race/ 回傳 HTTP 200 正常 HTML，無 Cloudflare 挑戰。非 AI 訓練用途的確定性事實索引符合 search=yes / use=reference。',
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
    host: 'hkaaa.com/{en,tc}/contest/contestlist',
    scope: {
      en: 'Hong Kong official & sanctioned road/trail races',
      'zh-HK': '香港官方及認可路跑／越野賽事',
    },
    tier: 'automated',
    tierNote: {
      en: 'fail-closed',
      'zh-HK': '失敗即關閉',
    },
    findings: {
      en: 'hkaaa.com/robots.txt (HTTP 200): User-agent: *, Content-Signal: search=yes,ai-train=no,use=reference, Allow: /. Public Next.js SSR pages embed structured bilingual competition JSON (Road Races, Trail Races, Cross Country Races).',
      'zh-HK':
        'hkaaa.com/robots.txt（HTTP 200）：User-agent: *、Content-Signal: search=yes,ai-train=no,use=reference、Allow: /。公開 Next.js SSR 頁面內嵌結構化雙語比賽 JSON（Road Races、Trail Races、Cross Country Races）。',
    },
    rules: {
      en: '>= 2s between requests (only 2 SSR pages: en + tc); filter out track & field and race walking; never fetch participant results.',
      'zh-HK':
        '每次請求間隔 >= 2 秒（僅 2 個 SSR 頁面：en + tc）；篩走田徑及競走項目；絕不抓取參賽者成績。',
    },
  },
  {
    id: 'bibly-hk',
    name: 'Bibly (Hong Kong)',
    host: 'bibly.run/races/country/hong-kong',
    scope: {
      en: 'Hong Kong primary race registration portal',
      'zh-HK': '香港主要賽事報名平台',
    },
    tier: 'automated',
    tierNote: {
      en: 'fail-closed',
      'zh-HK': '失敗即關閉',
    },
    findings: {
      en: 'bibly.run/robots.txt (HTTP 200): User-agent: *, Allow: / (explicitly disallows /api/, /account, /auth/, /organiser/, /receipt/, etc.). Public HK listing page and /events/* pages embed schema.org/ItemList and schema.org/SportsEvent JSON-LD.',
      'zh-HK':
        'bibly.run/robots.txt（HTTP 200）：User-agent: *、Allow: /（明確禁止 /api/、/account、/auth/、/organiser/、/receipt/ 等）。公開香港列表頁及 /events/* 頁面內嵌 schema.org/ItemList 及 schema.org/SportsEvent JSON-LD。',
    },
    rules: {
      en: '>= 2s between requests; fetch only public /races/country/hong-kong and /events/* pages; strictly obey all Disallow rules.',
      'zh-HK':
        '每次請求間隔 >= 2 秒；僅抓取公開的 /races/country/hong-kong 及 /events/* 頁面；嚴格遵守所有 Disallow 規則。',
    },
  },
  {
    id: 'duv-hk',
    name: 'DUV (Hong Kong Calendar)',
    host: 'statistik.d-u-v.org/calendar.php?country=HKG',
    scope: {
      en: 'Hong Kong ultra & trail calendar',
      'zh-HK': '香港超馬及越野賽日曆',
    },
    tier: 'automated',
    tierNote: {
      en: 'strict Crawl-delay: 20',
      'zh-HK': '嚴格遵守 Crawl-delay: 20',
    },
    findings: {
      en: 'robots.txt (HTTP 200): User-agent: *, Crawl-delay: 20, Allow: /*.php, Disallow: /resubmit_event.php. Single calendar page per year returns upcoming HK ultra/trail events (eventdetail.php).',
      'zh-HK':
        'robots.txt（HTTP 200）：User-agent: *、Crawl-delay: 20、Allow: /*.php、Disallow: /resubmit_event.php。每個年度單一賽事日曆頁回傳即將舉行的香港超馬／越野賽事（eventdetail.php）。',
    },
    rules: {
      en: 'Enforce >= 20s per-host delay in PoliteClient; fetch calendar listing pages only, never participant result tables or /resubmit_event.php.',
      'zh-HK':
        '在 PoliteClient 強制執行每主機 >= 20 秒延遲；僅抓取日曆列表頁，絕不抓取參賽者成績表或 /resubmit_event.php。',
    },
  },
  {
    id: 'hkmarathonpro',
    name: 'HK Marathon Promotion Society (HKMP)',
    host: 'hkmarathonpro.com',
    scope: {
      en: 'Hong Kong primary local road race organizer',
      'zh-HK': '香港主要本地路跑主辦機構',
    },
    tier: 'automated',
    tierNote: {
      en: 'fail-closed',
      'zh-HK': '失敗即關閉',
    },
    findings: {
      en: 'First-party race organizer website (robots.txt HTTP 404, no restrictions; homepage returns HTTP 200 Big5 HTML with upcoming race schedule).',
      'zh-HK':
        '第一方賽事主辦機構網站（robots.txt HTTP 404，無限制；首頁回傳 HTTP 200 Big5 HTML，附即將舉行的賽事時間表）。',
    },
    rules: {
      en: 'Single homepage fetch per run (>= 2s delay); extract objective schedule facts only, ignore winner/result links.',
      'zh-HK':
        '每次執行僅抓取一次首頁（>= 2 秒延遲）；僅擷取客觀賽程資料，忽略得獎／成績連結。',
    },
  },
  {
    id: 'action-asia',
    name: 'Action Asia Events',
    host: 'actionasiaevents.com',
    scope: {
      en: 'Hong Kong primary trail & road race organizer',
      'zh-HK': '香港主要越野及路跑主辦機構',
    },
    tier: 'automated',
    tierNote: {
      en: 'fail-closed',
      'zh-HK': '失敗即關閉',
    },
    findings: {
      en: 'robots.txt (HTTP 200): User-agent: *, Disallow: /wp-admin/, clean WordPress REST API (/wp-json/wp/v2/posts) and public WordPress pages.',
      'zh-HK':
        'robots.txt（HTTP 200）：User-agent: *、Disallow: /wp-admin/，清晰的 WordPress REST API（/wp-json/wp/v2/posts）及公開 WordPress 頁面。',
    },
    rules: {
      en: '>= 2s between requests; filter strictly to Hong Kong road/trail events; extract objective event facts and registration status/URLs only.',
      'zh-HK':
        '每次請求間隔 >= 2 秒；嚴格篩選香港路跑／越野賽事；僅擷取客觀賽事資料及報名狀態／連結。',
    },
  },
  {
    id: 'rts-raceresults',
    name: 'RTS / RaceResults HK',
    host: 'racetimingsolutions.com, raceresults.com.hk/event/*',
    scope: {
      en: 'Hong Kong primary race registration portal & timing host',
      'zh-HK': '香港主要賽事報名平台及計時機構',
    },
    tier: 'automated',
    tierNote: {
      en: 'fail-closed',
      'zh-HK': '失敗即關閉',
    },
    findings: {
      en: 'racetimingsolutions.com/robots.txt (HTTP 200) allows / (disallows /ajax/, /apps/, /leaderboard*.html, /livecoverage*.html); raceresults.com.hk/robots.txt (HTTP 200) allows public /event/<id> overview pages (disallows /event/*/registration/*, /results/certificate/*, /api/*, /profile/*, /diplom*, /embed*).',
      'zh-HK':
        'racetimingsolutions.com/robots.txt（HTTP 200）允許 /（禁止 /ajax/、/apps/、/leaderboard*.html、/livecoverage*.html）；raceresults.com.hk/robots.txt（HTTP 200）允許公開的 /event/<id> 概覽頁（禁止 /event/*/registration/*、/results/certificate/*、/api/*、/profile/*、/diplom*、/embed*）。',
    },
    rules: {
      en: '>= 2s between requests; discover /event/<id> links from racetimingsolutions.com/ and fetch public /event/<id> overview pages only; strictly never fetch /event/*/registration/*, /api/*, /results/*, /profile/*, or results.racetimingsolutions.com; filter out non-running (swim/triathlon/cycling) events.',
      'zh-HK':
        '每次請求間隔 >= 2 秒；從 racetimingsolutions.com/ 發現 /event/<id> 連結，僅抓取公開的 /event/<id> 概覽頁；嚴格絕不抓取 /event/*/registration/*、/api/*、/results/*、/profile/* 或 results.racetimingsolutions.com；篩走非跑步項目（游泳／三項鐵人／單車）。',
    },
  },
  {
    id: 'avohk',
    name: 'AVOHK',
    host: 'avohk.org',
    scope: {
      en: 'Hong Kong primary running club organizer (China Coast Marathon, Reservoir & 5K series)',
      'zh-HK': '香港主要跑步會主辦機構（中國海岸馬拉松、水塘及 5K 系列）',
    },
    tier: 'automated',
    tierNote: {
      en: 'fail-closed',
      'zh-HK': '失敗即關閉',
    },
    findings: {
      en: 'First-party non-profit running club (robots.txt HTTP 404, no restrictions; Apache HTTP 200 with no WAF). Public avohk-races category announces upcoming races and online entry status.',
      'zh-HK':
        '第一方非牟利跑步會（robots.txt HTTP 404，無限制；Apache HTTP 200，無 WAF）。公開的 avohk-races 分類公佈即將舉行的賽事及網上報名狀態。',
    },
    rules: {
      en: '>= 2s between requests; fetch bounded active race announcement pages only; skip past race result/photo recap posts and never collect participant results.',
      'zh-HK':
        '每次請求間隔 >= 2 秒；僅抓取有限數量的活躍賽事公告頁面；略過過去賽事成績／相片回顧帖文，絕不收集參賽者成績。',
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
    id: 'run2gather',
    name: 'Run2Gather',
    host: 'run2gather.com',
    scope: {
      en: 'Hong Kong virtual & physical race platform',
      'zh-HK': '香港虛擬及實體賽事平台',
    },
    tier: 'link-only',
    tierNote: {
      en: 'audited, deferred',
      'zh-HK': '已審核、暫緩',
    },
    findings: {
      en: 'robots.txt (HTTP 200): User-agent: *, Disallow: (open). Dedicated /events/run/physical-event and /events/trail/physical-event listings currently contain 0 upcoming 2027 physical races (virtual runs excluded from scope).',
      'zh-HK':
        'robots.txt（HTTP 200）：User-agent: *、Disallow:（開放）。專用的 /events/run/physical-event 及 /events/trail/physical-event 列表目前包含 0 場即將舉行的 2027 實體賽事（虛擬跑不在範圍內）。',
    },
    rules: {
      en: 'Deferred until active upcoming HK physical races appear regularly (avoids empty-snapshot noise); never ingest virtual challenges or training classes.',
      'zh-HK':
        '暫緩至香港實體賽事定期出現並持續更新（避免空快照雜訊）；絕不擷取虛擬挑戰或訓練課程。',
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
      en: 'robots.txt (HTTP 200) on www.sportsoho.com and event.sportsoho.com contains only the Content Signals preamble comments without explicit User-agent / Allow / search=yes directives (enrolment.sportsoho.com returned HTTP 520), and site is a commercial event compilation.',
      'zh-HK':
        'www.sportsoho.com 及 event.sportsoho.com 的 robots.txt（HTTP 200）只有 Content Signals 前言註解，沒有明確 User-agent／Allow／search=yes 指示（enrolment.sportsoho.com 回傳 HTTP 520），且網站屬商業活動彙編。',
    },
    rules: {
      en: 'Do not automate; keep link-only unless explicit permission and clear signals are established.',
      'zh-HK':
        '不作自動化；除非取得明確許可及清晰訊號，否則維持 link-only。',
    },
  },
  {
    id: 'startline-hk',
    name: 'Startline.hk',
    host: 'startline.hk',
    scope: {
      en: 'Hong Kong curated race calendar',
      'zh-HK': '香港精選賽事日曆',
    },
    tier: 'link-only',
    findings: {
      en: 'Third-party curated calendar compilation.',
      'zh-HK': '第三方精選賽事日曆彙編。',
    },
    rules: {
      en: 'Do not scrape or bulk-copy; rely on primary organizers and registration portals instead.',
      'zh-HK':
        '絕不抓取或大量複製；請改用主要主辦機構及報名平台資料。',
    },
  },
  {
    id: 'racetimingsolutions-rts',
    name: 'RaceTimingSolutions Results',
    host: 'results.racetimingsolutions.com',
    scope: {
      en: 'Hong Kong timing results & leaderboards',
      'zh-HK': '香港計時成績及排行榜',
    },
    tier: 'excluded',
    tierNote: {
      en: 'results/leaderboards',
      'zh-HK': '成績／排行榜',
    },
    findings: {
      en: 'Results/leaderboard subdomain and /leaderboard* / /livecoverage* paths are protected by Cloudflare Bot Management / robots.txt Disallow and contain participant PII/results. (Public upcoming event discovery on www.racetimingsolutions.com/ and raceresults.com.hk/event/<id> is audited separately above.)',
      'zh-HK':
        '成績／排行榜子網域及 /leaderboard*／/livecoverage* 路徑受 Cloudflare Bot Management／robots.txt Disallow 保護，並包含參賽者個人資料／成績。（www.racetimingsolutions.com/ 及 raceresults.com.hk/event/<id> 的公開即將舉行賽事探索已於上方另行審核。）',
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
