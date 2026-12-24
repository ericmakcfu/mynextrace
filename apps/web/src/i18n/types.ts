import type {
  Discipline,
  Region,
  RegistrationStatus,
} from '@mynextrace/pipeline';

export interface SeriesInfo {
  label: string;
  full: string;
}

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
  footer: {
    tagline: string;
    navLabel: string;
    github: string;
    sources: string;
    submitRace: string;
  };
}
