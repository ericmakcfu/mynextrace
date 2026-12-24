import type {
  Discipline,
  LocalizedText,
  Race,
  Region,
  RegistrationStatus,
} from '@mynextrace/pipeline';

export type DisciplineFilter = 'all' | Discipline;
export type RegionFilter = 'all' | Region;
export type StatusFilter = 'all' | RegistrationStatus;

export interface DirectoryFilterState {
  discipline: DisciplineFilter;
  region: RegionFilter;
  month: string;
  status: StatusFilter;
  q: string;
  past: boolean;
}

export interface RaceFilterRecord {
  discipline: Discipline;
  region: Region;
  startDate: string;
  endDate?: string;
  status: RegistrationStatus;
  searchText: string;
}

export const DEFAULT_FILTER_STATE: DirectoryFilterState = {
  discipline: 'all',
  region: 'all',
  month: '',
  status: 'all',
  q: '',
  past: false,
};

const DISCIPLINES: ReadonlySet<string> = new Set<Discipline>([
  'road',
  'trail',
  'hyrox',
]);
const REGIONS: ReadonlySet<string> = new Set<Region>(['hk', 'global']);
const STATUSES: ReadonlySet<string> = new Set<RegistrationStatus>([
  'open',
  'upcoming',
  'ballot',
  'sold_out',
  'closed',
  'unknown',
]);
const MONTH_PATTERN = /^\d{4}-(?:0[1-9]|1[0-2])$/;

function localizedParts(text: LocalizedText | undefined): string[] {
  if (text === undefined) {
    return [];
  }
  const parts = [text.en];
  if (text['zh-HK'] !== undefined) {
    parts.push(text['zh-HK']);
  }
  return parts;
}

export function buildSearchText(
  race: Pick<Race, 'name' | 'city' | 'venue' | 'series'>,
): string {
  return [
    ...localizedParts(race.name),
    ...localizedParts(race.city),
    ...localizedParts(race.venue),
    ...race.series,
  ]
    .join('\n')
    .toLowerCase();
}

export function createFilterRecord(race: Race): RaceFilterRecord {
  return {
    discipline: race.discipline,
    region: race.region,
    startDate: race.startDate,
    ...(race.endDate !== undefined ? { endDate: race.endDate } : {}),
    status: race.registration.status,
    searchText: buildSearchText(race),
  };
}

export function toIsoDate(date: Date): string {
  const year = String(date.getFullYear()).padStart(4, '0');
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function matchesFilter(
  record: RaceFilterRecord,
  state: DirectoryFilterState,
  todayIso: string,
): boolean {
  if (state.discipline !== 'all' && record.discipline !== state.discipline) {
    return false;
  }
  if (state.region !== 'all' && record.region !== state.region) {
    return false;
  }
  if (state.month !== '' && record.startDate.slice(0, 7) !== state.month) {
    return false;
  }
  if (state.status !== 'all' && record.status !== state.status) {
    return false;
  }
  if (!state.past) {
    const lastDay = record.endDate ?? record.startDate;
    if (lastDay < todayIso) {
      return false;
    }
  }
  const needle = state.q.trim().toLowerCase();
  if (needle !== '' && !record.searchText.toLowerCase().includes(needle)) {
    return false;
  }
  return true;
}

export function filterRaces(
  races: Race[],
  state: DirectoryFilterState,
  today: string | Date = new Date(),
): Race[] {
  const todayIso = typeof today === 'string' ? today : toIsoDate(today);
  return races.filter((race) =>
    matchesFilter(createFilterRecord(race), state, todayIso),
  );
}

export function parseFilterParams(
  input: string | URLSearchParams,
): DirectoryFilterState {
  const params =
    typeof input === 'string'
      ? new URLSearchParams(input.startsWith('?') ? input.slice(1) : input)
      : input;

  const disciplineValue = params.get('discipline');
  const regionValue = params.get('region');
  const monthValue = params.get('month');
  const statusValue = params.get('status');
  const pastValue = params.get('past');

  return {
    discipline:
      disciplineValue !== null && DISCIPLINES.has(disciplineValue)
        ? (disciplineValue as Discipline)
        : 'all',
    region:
      regionValue !== null && REGIONS.has(regionValue)
        ? (regionValue as Region)
        : 'all',
    month:
      monthValue !== null && MONTH_PATTERN.test(monthValue) ? monthValue : '',
    status:
      statusValue !== null && STATUSES.has(statusValue)
        ? (statusValue as RegistrationStatus)
        : 'all',
    q: (params.get('q') ?? '').trim(),
    past: pastValue === '1' || pastValue === 'true',
  };
}

export function toFilterParams(state: DirectoryFilterState): URLSearchParams {
  const params = new URLSearchParams();
  if (state.discipline !== 'all') {
    params.set('discipline', state.discipline);
  }
  if (state.region !== 'all') {
    params.set('region', state.region);
  }
  if (MONTH_PATTERN.test(state.month)) {
    params.set('month', state.month);
  }
  if (state.status !== 'all') {
    params.set('status', state.status);
  }
  const q = state.q.trim();
  if (q !== '') {
    params.set('q', q);
  }
  if (state.past) {
    params.set('past', '1');
  }
  return params;
}

export function hasActiveFilters(state: DirectoryFilterState): boolean {
  return (
    state.discipline !== 'all' ||
    state.region !== 'all' ||
    state.month !== '' ||
    state.status !== 'all' ||
    state.q.trim() !== '' ||
    state.past
  );
}

export function getAvailableMonths(races: Race[]): string[] {
  const months = new Set<string>();
  for (const race of races) {
    months.add(race.startDate.slice(0, 7));
  }
  return [...months].sort();
}
