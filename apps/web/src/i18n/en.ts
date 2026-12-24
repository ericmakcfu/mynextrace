import type { Dictionary } from './types.ts';

export const en: Dictionary = {
  meta: {
    title: 'mynextrace — Race Directory',
    description:
      'Upcoming road running, trail running, and HYROX races in Hong Kong and worldwide.',
  },
  header: {
    home: 'mynextrace home',
    skipToMain: 'Skip to main content',
    navLabel: 'Primary',
    sources: 'Sources',
    submitRace: 'Submit a Race',
    languageLabel: 'Language',
    switchToEnglish: 'English',
    switchToChinese: '繁體中文',
    languageEnglishShort: 'EN',
    languageChineseShort: '繁中',
  },
  page: {
    title: 'Race Directory',
    lede: 'Upcoming road running, trail running, and HYROX races in Hong Kong and worldwide.',
  },
  filters: {
    formLabel: 'Filter races',
    discipline: 'Discipline',
    region: 'Region',
    month: 'Month',
    status: 'Registration status',
    search: 'Search',
    searchPlaceholder: 'Race, city, venue, or series',
    all: 'All',
    allMonths: 'All months',
    past: 'Show past races',
    clear: 'Clear filters',
    activeLabel: 'Active filters',
  },
  disciplines: {
    road: 'Road',
    trail: 'Trail',
    hyrox: 'HYROX',
  },
  regions: {
    hk: 'Hong Kong',
    global: 'Global',
  },
  statuses: {
    open: 'Open',
    upcoming: 'Upcoming',
    ballot: 'Ballot',
    sold_out: 'Sold Out',
    closed: 'Closed',
    unknown: 'Unknown',
  },
  series: {
    wmm: { label: 'WMM', full: 'World Marathon Majors' },
    'utmb-world-series': { label: 'UTMB', full: 'UTMB World Series' },
    'world-athletics-label': {
      label: 'World Athletics',
      full: 'World Athletics Label Road Race',
    },
    hyrox: { label: 'HYROX', full: 'HYROX' },
    'hk-m-mark': { label: 'M Mark', full: 'M Mark Event' },
    hkaaa: { label: 'HKAAA', full: 'HKAAA' },
  },
  race: {
    registration: 'Registration',
    categories: 'Categories',
    series: 'Series',
    details: 'Race details',
    officialSite: 'Official site',
    opens: 'Opens',
    closes: 'Closes',
    ballot: 'Ballot',
    ballotOpens: 'Ballot opens',
    ballotCloses: 'Ballot closes',
  },
  results: {
    count: 'Showing {shown} of {total} races',
    listLabel: 'Race schedule',
  },
  empty: {
    title: 'No races match these filters',
    body: 'Try a different month, region, or search term, or clear the active filters to see all {total} races.',
    clearAll: 'Clear all filters',
  },
  detail: {
    breadcrumbLabel: 'Breadcrumb',
    backToDirectory: 'Back to race directory',
    dateLabel: 'Race dates',
    locationLabel: 'Location',
    registrationTitle: 'Registration',
    timelineLabel: 'Registration timeline',
    generalRegistration: 'General registration',
    notAnnounced: 'Not announced',
    officialRegistration: 'Official Registration / Website',
    officialWebsite: 'Official website',
    addToCalendar: 'Add to Calendar (.ics)',
    calendarHint:
      'All-day calendar events. Reminders are added automatically when registration or ballot opening dates are announced.',
    categoriesTitle: 'Categories & distances',
    categoryColumn: 'Category',
    distanceColumn: 'Distance',
    elevationColumn: 'Elevation gain',
    noCategories: 'No categories listed.',
    provenanceTitle: 'Provenance & corrections',
    sourcesLabel: 'Sources',
    lastVerifiedLabel: 'Last verified',
    manualOverrideLabel: 'Manual override',
    manualOverrideActive: 'Active — manual override takes precedence',
    manualOverrideInactive: 'Not active — automated source layer only',
    reportCorrection: 'Report correction on GitHub',
    provenanceNote:
      'Race facts are objective data versioned in Git. Manual and community overrides always take precedence over automated sources.',
    complianceLink: 'Read the compliance ledger',
  },
  sources: {
    pageTitle: 'Sources & Contribute',
    lede: 'How mynextrace sources, audits, and merges race facts — and how you can contribute corrections.',
    architectureTitle: 'Data-as-Repo architecture',
    architectureLede:
      'Automated source snapshots and a higher-priority manual layer merge into one public canonical dataset.',
    architecture: {
      automatedTitle: 'Automated Source Layer',
      automatedBody:
        'Scheduled CI fetchers write per-source snapshots to data/sources/<source-id>.json. Snapshots are overwritten on every refresh and never edited by hand.',
      manualTitle: 'Manual / Community Override Layer',
      manualBadge: 'Higher priority',
      manualBody:
        'Human-curated race files and field-level overrides in data/manual/**/*.yaml always win during merge, so community corrections beat scraped values.',
      canonicalTitle: 'Canonical Dataset',
      canonicalBody:
        'Validated, deduplicated, merged JSON at data/canonical/races.json; this static site reads it directly with no runtime backend.',
    },
    policyTitle: 'Compliance policy',
    policy: [
      {
        title: 'Objective facts only',
        body: 'Extract only race names, dates, locations, categories/distances, registration windows/status, and official URLs. Never collect participant results, personal data (PII), or editorial copy.',
      },
      {
        title: 'Respect technical and legal signals',
        body: 'Honor robots.txt, Content Signals (search, ai-train, ai-input, use), Terms of Service, and Crawl-delay before implementing any automated connector.',
      },
      {
        title: 'Never bypass protections',
        body: 'Do not bypass WAFs, Cloudflare Bot Management, CAPTCHAs, login walls, or undocumented private tokens. Fail closed if a previously open endpoint introduces anti-bot challenges.',
      },
      {
        title: 'No compilation copying',
        body: 'Do not bulk-copy curated calendars from media or commercial aggregators. Link-only sources stay for human discovery only.',
      },
      {
        title: 'Polite execution',
        body: 'All automated fetchers use PoliteClient with an identifiable User-Agent, a minimum 2-second per-host delay (or higher when Crawl-delay requires), response caching, and bounded retries.',
      },
    ],
    tiersTitle: 'Status tiers',
    tiers: {
      automated:
        'Verified compliant; eligible for scheduled CI ingestion into data/sources/<source-id>.json.',
      'manual-curated':
        'Maintained in data/manual/**/*.yaml using official organizer announcements.',
      'link-only':
        'Used only for human discovery or linking to official organizer pages; never scraped automatically.',
      excluded:
        'Explicitly prohibited due to ToS, WAF protections, discontinuation, or PII risk.',
    },
    tableTitle: 'Audited sources',
    tableCaption: 'Audited data sources, compliance tiers, and access findings',
    tableLastVerified:
      'Audit ledger last verified {date} — mirrors docs/sources.md.',
    columns: {
      source: 'Source',
      scope: 'Scope',
      tier: 'Tier',
      findings: 'robots.txt / Content Signals / Access findings',
      rules: 'Rate limit & rules',
    },
    contributeTitle: 'Contribute a race or correction',
    contributeBody:
      'Missing a race or spotted outdated facts? Open a GitHub issue or pull request with objective details and an official link. Human truth always wins over automated sources.',
    submitRace: 'Submit a race on GitHub',
    sourcesDoc: 'Read docs/sources.md',
    contributingDoc: 'Read CONTRIBUTING.md',
  },
  footer: {
    tagline: 'Open-source, Git-backed race calendar.',
    navLabel: 'Footer',
    github: 'GitHub',
    sources: 'Sources',
    submitRace: 'Submit a Race',
  },
};
