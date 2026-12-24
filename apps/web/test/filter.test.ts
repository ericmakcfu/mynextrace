import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import type { Race } from '@mynextrace/pipeline';

import { localizeText } from '../src/i18n/index.ts';
import {
  DEFAULT_FILTER_STATE,
  filterRaces,
  getAvailableMonths,
  hasActiveFilters,
  parseFilterParams,
  toFilterParams,
  type DirectoryFilterState,
} from '../src/lib/filter.ts';

function makeRace(overrides: Partial<Race> & Pick<Race, 'id' | 'name'>): Race {
  return {
    discipline: 'road',
    region: 'hk',
    countryCode: 'HK',
    city: { en: 'Hong Kong', 'zh-HK': '香港' },
    venue: { en: 'Victoria Park', 'zh-HK': '維多利亞公園' },
    startDate: '2027-01-17',
    series: [],
    categories: [
      {
        name: { en: 'Marathon', 'zh-HK': '全馬' },
        distanceKm: 42.195,
      },
    ],
    registration: { status: 'closed' },
    officialUrl: 'https://example.com/race',
    provenance: {
      sources: ['manual:test'],
      lastVerifiedAt: '2026-12-25',
      hasManualOverride: true,
    },
    ...overrides,
  };
}

const races: Race[] = [
  makeRace({
    id: 'hk-marathon-2027',
    name: {
      en: 'Standard Chartered Hong Kong Marathon 2027',
      'zh-HK': '渣打香港馬拉松 2027',
    },
    discipline: 'road',
    region: 'hk',
    startDate: '2027-01-17',
    series: ['hk-m-mark', 'hkaaa'],
    venue: {
      en: 'Nathan Road, Tsim Sha Tsui',
      'zh-HK': '尖沙咀彌敦道',
    },
    registration: {
      status: 'closed',
      ballotOpensAt: '2026-09-11',
      ballotClosesAt: '2026-09-20',
    },
  }),
  makeRace({
    id: 'hk-trail-2027',
    name: {
      en: 'TransLantau by UTMB 2027',
      'zh-HK': '大嶼山越野賽 by UTMB 2027',
    },
    discipline: 'trail',
    region: 'hk',
    startDate: '2027-11-12',
    endDate: '2027-11-14',
    series: ['utmb-world-series'],
    city: { en: 'Hong Kong', 'zh-HK': '香港' },
    venue: { en: 'Mui Wo, Lantau Island', 'zh-HK': '大嶼山梅窩' },
    registration: { status: 'upcoming' },
    categories: [
      {
        name: { en: 'TransLantau100', 'zh-HK': '大嶼山100' },
        distanceKm: 104,
        elevationGainM: 4500,
      },
    ],
  }),
  makeRace({
    id: 'tokyo-marathon-2027',
    name: { en: 'Tokyo Marathon 2027', 'zh-HK': '東京馬拉松 2027' },
    discipline: 'road',
    region: 'global',
    countryCode: 'JP',
    city: { en: 'Tokyo', 'zh-HK': '東京' },
    startDate: '2027-03-07',
    series: ['wmm'],
    venue: { en: 'Tokyo Metropolitan Government Building' },
    registration: { status: 'ballot' },
  }),
  makeRace({
    id: 'utmb-mont-blanc-2027',
    name: { en: 'UTMB Mont-Blanc 2027', 'zh-HK': 'UTMB 勃朗峰越野賽 2027' },
    discipline: 'trail',
    region: 'global',
    countryCode: 'FR',
    city: { en: 'Chamonix', 'zh-HK': '霞慕尼' },
    startDate: '2027-08-20',
    series: ['utmb-world-series'],
    venue: { en: 'Chamonix Mont-Blanc' },
    registration: { status: 'open' },
    categories: [
      {
        name: { en: 'UTMB', 'zh-HK': 'UTMB' },
        distanceKm: 171,
        elevationGainM: 10000,
      },
    ],
  }),
  makeRace({
    id: 'hk-past-2026',
    name: { en: 'Hong Kong Harbour Race 2026', 'zh-HK': '香港維港賽 2026' },
    discipline: 'road',
    region: 'hk',
    startDate: '2026-11-01',
    endDate: '2026-11-02',
    series: [],
    registration: { status: 'closed' },
  }),
];

const TODAY = '2026-12-25';

function state(overrides: Partial<DirectoryFilterState> = {}): DirectoryFilterState {
  return { ...DEFAULT_FILTER_STATE, ...overrides };
}

test('default state hides past races and preserves canonical order', () => {
  const result = filterRaces(races, DEFAULT_FILTER_STATE, TODAY);
  assert.deepEqual(
    result.map((race) => race.id),
    ['hk-marathon-2027', 'hk-trail-2027', 'tokyo-marathon-2027', 'utmb-mont-blanc-2027'],
  );
});

test('filters by discipline and region', () => {
  assert.deepEqual(
    filterRaces(races, state({ discipline: 'trail', region: 'hk' }), TODAY).map(
      (race) => race.id,
    ),
    ['hk-trail-2027'],
  );
  assert.deepEqual(
    filterRaces(races, state({ discipline: 'road' }), TODAY).map((race) => race.id),
    ['hk-marathon-2027', 'tokyo-marathon-2027'],
  );
  assert.deepEqual(
    filterRaces(races, state({ region: 'global' }), TODAY).map((race) => race.id),
    ['tokyo-marathon-2027', 'utmb-mont-blanc-2027'],
  );
  assert.deepEqual(filterRaces(races, state({ discipline: 'hyrox' }), TODAY), []);
});

test('filters by start month', () => {
  assert.deepEqual(
    filterRaces(races, state({ month: '2027-11' }), TODAY).map((race) => race.id),
    ['hk-trail-2027'],
  );
  assert.deepEqual(filterRaces(races, state({ month: '2026-11' }), TODAY), []);
  assert.deepEqual(
    filterRaces(races, state({ month: '2026-11', past: true }), TODAY).map(
      (race) => race.id,
    ),
    ['hk-past-2026'],
  );
});

test('filters by registration status', () => {
  assert.deepEqual(
    filterRaces(races, state({ status: 'ballot' }), TODAY).map((race) => race.id),
    ['tokyo-marathon-2027'],
  );
  assert.deepEqual(
    filterRaces(races, state({ status: 'open' }), TODAY).map((race) => race.id),
    ['utmb-mont-blanc-2027'],
  );
  assert.deepEqual(
    filterRaces(races, state({ status: 'upcoming' }), TODAY).map((race) => race.id),
    ['hk-trail-2027'],
  );
  assert.deepEqual(filterRaces(races, state({ status: 'sold_out' }), TODAY), []);
});

test('past toggle includes finished races and uses endDate as the last active day', () => {
  assert.equal(filterRaces(races, state({ past: true }), TODAY).length, races.length);

  const stillRunning = filterRaces(races, state(), '2027-11-14');
  assert.ok(stillRunning.some((race) => race.id === 'hk-trail-2027'));

  const finished = filterRaces(races, state(), '2027-11-15');
  assert.ok(!finished.some((race) => race.id === 'hk-trail-2027'));

  const finishedWithPast = filterRaces(races, state({ past: true }), '2027-11-15');
  assert.ok(finishedWithPast.some((race) => race.id === 'hk-trail-2027'));
  assert.equal(finishedWithPast.length, races.length);
});

test('search matches both languages, venue, city, and series regardless of UI language', () => {
  assert.deepEqual(
    filterRaces(races, state({ q: '渣打' }), TODAY).map((race) => race.id),
    ['hk-marathon-2027'],
  );
  assert.deepEqual(
    filterRaces(races, state({ q: '香港' }), TODAY).map((race) => race.id),
    ['hk-marathon-2027', 'hk-trail-2027'],
  );
  assert.deepEqual(
    filterRaces(races, state({ q: '  tOkYo  ' }), TODAY).map((race) => race.id),
    ['tokyo-marathon-2027'],
  );
  assert.deepEqual(
    filterRaces(races, state({ q: 'chamonix' }), TODAY).map((race) => race.id),
    ['utmb-mont-blanc-2027'],
  );
  assert.deepEqual(
    filterRaces(races, state({ q: '梅窩' }), TODAY).map((race) => race.id),
    ['hk-trail-2027'],
  );
  assert.deepEqual(
    filterRaces(races, state({ q: 'wmm' }), TODAY).map((race) => race.id),
    ['tokyo-marathon-2027'],
  );
  assert.deepEqual(filterRaces(races, state({ q: 'no-such-race' }), TODAY), []);
});

test('search finds canonical Hong Kong and global races across languages', () => {
  const canonical = JSON.parse(
    readFileSync(
      fileURLToPath(new URL('../../../data/canonical/races.json', import.meta.url)),
      'utf8',
    ),
  ) as Race[];

  const hkResults = filterRaces(canonical, state({ q: '香港' }), TODAY);
  assert.ok(hkResults.some((race) => race.id === 'hk-marathon-2027'));

  const tokyoResults = filterRaces(canonical, state({ q: 'Tokyo' }), TODAY);
  assert.deepEqual(
    tokyoResults.map((race) => race.id),
    ['tokyo-marathon-2027'],
  );
});

test('URL query serialization omits defaults and round-trips full state', () => {
  assert.equal(toFilterParams(DEFAULT_FILTER_STATE).toString(), '');

  const full = state({
    discipline: 'trail',
    region: 'hk',
    month: '2027-11',
    status: 'upcoming',
    q: '渣馬',
    past: true,
  });
  const query = toFilterParams(full).toString();
  assert.equal(
    query,
    'discipline=trail&region=hk&month=2027-11&status=upcoming&q=%E6%B8%A3%E9%A6%AC&past=1',
  );
  assert.deepEqual(parseFilterParams(query), full);
  assert.deepEqual(parseFilterParams(`?${query}`), full);
  assert.deepEqual(parseFilterParams(new URLSearchParams(query)), full);

  assert.equal(
    toFilterParams(state({ q: '   ' })).toString(),
    '',
    'whitespace-only search is a default value',
  );
});

test('parseFilterParams normalizes invalid and unknown params', () => {
  const parsed = parseFilterParams(
    '?discipline=swim&region=mars&month=2027-13&status=pending&past=yes&q=%20%20tokyo%20%20&utm_source=test',
  );
  assert.deepEqual(parsed, state({ q: 'tokyo' }));

  assert.deepEqual(parseFilterParams(''), DEFAULT_FILTER_STATE);
  assert.deepEqual(parseFilterParams('?past=true'), state({ past: true }));
  assert.deepEqual(parseFilterParams('?q=%20%20'), DEFAULT_FILTER_STATE);
});

test('hasActiveFilters detects any non-default value', () => {
  assert.equal(hasActiveFilters(DEFAULT_FILTER_STATE), false);
  assert.equal(hasActiveFilters(state({ q: '   ' })), false);
  assert.equal(hasActiveFilters(state({ discipline: 'road' })), true);
  assert.equal(hasActiveFilters(state({ region: 'global' })), true);
  assert.equal(hasActiveFilters(state({ month: '2027-01' })), true);
  assert.equal(hasActiveFilters(state({ status: 'open' })), true);
  assert.equal(hasActiveFilters(state({ q: 'tokyo' })), true);
  assert.equal(hasActiveFilters(state({ past: true })), true);
});

test('localizeText falls back to English when zh-HK is absent', () => {
  assert.equal(localizeText({ en: 'Test Race' }, 'zh-HK'), 'Test Race');
  assert.equal(
    localizeText({ en: 'Test Race', 'zh-HK': '測試賽事' }, 'zh-HK'),
    '測試賽事',
  );
  assert.equal(
    localizeText({ en: 'Test Race', 'zh-HK': '測試賽事' }, 'en'),
    'Test Race',
  );
});

test('getAvailableMonths returns sorted unique YYYY-MM values', () => {
  assert.deepEqual(getAvailableMonths(races), [
    '2026-11',
    '2027-01',
    '2027-03',
    '2027-08',
    '2027-11',
  ]);
});
