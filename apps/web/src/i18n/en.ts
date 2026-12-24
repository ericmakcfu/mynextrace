import type { Dictionary } from './types';

export const en: Dictionary = {
  meta: {
    title: 'mynextrace — Race Directory',
    description:
      'Upcoming road running, trail running, and HYROX races in Hong Kong and worldwide.',
  },
  header: {
    home: 'mynextrace home',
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
  footer: {
    tagline: 'Open-source, Git-backed race calendar.',
    navLabel: 'Footer',
    github: 'GitHub',
    sources: 'Sources',
    submitRace: 'Submit a Race',
  },
};
