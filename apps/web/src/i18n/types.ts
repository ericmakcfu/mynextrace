import type {
  Discipline,
  Region,
  RegistrationStatus,
} from '@mynextrace/pipeline';

export interface SeriesInfo {
  label: string;
  full: string;
}

export type SourceTier =
  | 'automated'
  | 'manual-curated'
  | 'link-only'
  | 'excluded';

export interface Dictionary {
  meta: {
    title: string;
    description: string;
  };
  header: {
    home: string;
    skipToMain: string;
    navLabel: string;
    sources: string;
    submitRace: string;
    languageLabel: string;
    switchToEnglish: string;
    switchToChinese: string;
    languageEnglishShort: string;
    languageChineseShort: string;
  };
  page: {
    title: string;
    lede: string;
  };
  filters: {
    formLabel: string;
    discipline: string;
    region: string;
    month: string;
    status: string;
    search: string;
    searchPlaceholder: string;
    all: string;
    allMonths: string;
    past: string;
    clear: string;
    activeLabel: string;
  };
  disciplines: Record<Discipline, string>;
  regions: Record<Region, string>;
  statuses: Record<RegistrationStatus, string>;
  series: Record<string, SeriesInfo>;
  race: {
    registration: string;
    categories: string;
    series: string;
    details: string;
    officialSite: string;
    opens: string;
    closes: string;
    ballot: string;
    ballotOpens: string;
    ballotCloses: string;
  };
  results: {
    count: string;
    listLabel: string;
  };
  empty: {
    title: string;
    body: string;
    clearAll: string;
  };
  detail: {
    breadcrumbLabel: string;
    backToDirectory: string;
    dateLabel: string;
    locationLabel: string;
    registrationTitle: string;
    timelineLabel: string;
    generalRegistration: string;
    notAnnounced: string;
    officialRegistration: string;
    officialWebsite: string;
    addToCalendar: string;
    calendarHint: string;
    categoriesTitle: string;
    categoryColumn: string;
    distanceColumn: string;
    elevationColumn: string;
    noCategories: string;
    provenanceTitle: string;
    sourcesLabel: string;
    lastVerifiedLabel: string;
    manualOverrideLabel: string;
    manualOverrideActive: string;
    manualOverrideInactive: string;
    reportCorrection: string;
    provenanceNote: string;
    complianceLink: string;
  };
  sources: {
    pageTitle: string;
    lede: string;
    architectureTitle: string;
    architectureLede: string;
    architecture: {
      automatedTitle: string;
      automatedBody: string;
      manualTitle: string;
      manualBadge: string;
      manualBody: string;
      canonicalTitle: string;
      canonicalBody: string;
    };
    policyTitle: string;
    policy: Array<{ title: string; body: string }>;
    tiersTitle: string;
    tiers: Record<SourceTier, string>;
    tableTitle: string;
    tableCaption: string;
    tableLastVerified: string;
    columns: {
      source: string;
      scope: string;
      tier: string;
      findings: string;
      rules: string;
    };
    contributeTitle: string;
    contributeBody: string;
    submitRace: string;
    sourcesDoc: string;
    contributingDoc: string;
  };
  footer: {
    tagline: string;
    navLabel: string;
    github: string;
    sources: string;
    submitRace: string;
  };
}
