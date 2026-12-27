import { spawnSync } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { mergeRaces } from '../src/index';

function sourceRace(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: 'hk-marathon-2027',
    name: {
      en: 'Hong Kong Marathon 2027',
      'zh-HK': '香港馬拉松 2027',
    },
    discipline: 'road',
    region: 'hk',
    countryCode: 'HK',
    city: {
      en: 'Hong Kong',
      'zh-HK': '香港',
    },
    venue: {
      en: 'Victoria Park',
      'zh-HK': '維多利亞公園',
    },
    startDate: '2027-01-17',
    series: ['hk-m-mark'],
    categories: [
      {
        name: { en: 'Marathon', 'zh-HK': '全馬' },
        distanceKm: 42.195,
      },
    ],
    registration: {
      status: 'upcoming',
      opensAt: '2026-09-11',
      closesAt: '2026-09-20',
    },
    officialUrl: 'https://www.hkmarathon.com/',
    provenance: {
      sources: ['source-a'],
      lastVerifiedAt: '2026-12-01',
      hasManualOverride: false,
    },
    ...overrides,
  };
}

describe('mergeRaces', () => {
  it('applies manual field-level overrides with strict precedence over source data', () => {
    const source = sourceRace();
    const override = {
      id: 'hk-marathon-2027',
      name: { 'zh-HK': '渣打香港馬拉松 2027' },
      city: { en: 'Hong Kong SAR' },
      venue: { en: 'Victoria Park, Causeway Bay' },
      registration: {
        status: 'open',
        opensAt: '2026-12-15',
      },
      provenance: {
        lastVerifiedAt: '2026-12-25',
      },
    };

    const races = mergeRaces([source], [override]);

    expect(races).toHaveLength(1);
    const race = races[0]!;
    expect(race.name).toEqual({
      en: 'Hong Kong Marathon 2027',
      'zh-HK': '渣打香港馬拉松 2027',
    });
    expect(race.city).toEqual({
      en: 'Hong Kong SAR',
      'zh-HK': '香港',
    });
    expect(race.venue).toEqual({
      en: 'Victoria Park, Causeway Bay',
      'zh-HK': '維多利亞公園',
    });
    expect(race.registration).toEqual({
      status: 'open',
      opensAt: '2026-12-15',
      closesAt: '2026-09-20',
    });
    expect(race.provenance).toEqual({
      sources: ['source-a'],
      lastVerifiedAt: '2026-12-25',
      hasManualOverride: true,
    });
  });

  it('applies partial manual overrides after full curated manual entries sharing an id', () => {
    const curated = sourceRace({
      id: 'curated-manual-2027',
      provenance: {
        sources: ['manual:hk-local'],
        lastVerifiedAt: '2026-12-25',
      },
    });
    const override = {
      id: 'curated-manual-2027',
      city: { en: 'Hong Kong SAR' },
    };

    const curatedFirst = mergeRaces([], [curated, override]);
    expect(curatedFirst).toHaveLength(1);
    expect(curatedFirst[0]!.city).toEqual({
      en: 'Hong Kong SAR',
      'zh-HK': '香港',
    });

    const overrideFirst = mergeRaces([], [override, curated]);
    expect(overrideFirst).toHaveLength(1);
    expect(overrideFirst[0]!.city).toEqual({
      en: 'Hong Kong SAR',
      'zh-HK': '香港',
    });
  });

  it('adds full standalone manual races with hasManualOverride set', () => {
    const manualEntry = sourceRace({
      id: 'manual-race-2027',
      name: { en: 'Manual Race 2027', 'zh-HK': '手動賽事 2027' },
      provenance: {
        sources: ['manual:test'],
        lastVerifiedAt: '2026-12-25',
      },
    });

    const races = mergeRaces([], [manualEntry]);

    expect(races).toHaveLength(1);
    expect(races[0]!.id).toBe('manual-race-2027');
    expect(races[0]!.provenance).toEqual({
      sources: ['manual:test'],
      lastVerifiedAt: '2026-12-25',
      hasManualOverride: true,
    });
  });

  it('excludes races suppressed in the manual layer', () => {
    const kept = sourceRace({
      id: 'hk100-2027',
      startDate: '2027-01-21',
      officialUrl: 'https://hk100ultra.com/',
      provenance: {
        sources: ['source-b'],
        lastVerifiedAt: '2026-12-01',
        hasManualOverride: false,
      },
    });
    const suppressed = sourceRace({ id: 'ghost-race-2027' });

    const races = mergeRaces(
      [kept, suppressed],
      [{ id: 'ghost-race-2027', suppressed: true }],
    );

    expect(races.map((race) => race.id)).toEqual(['hk100-2027']);
  });

  it('deduplicates cross-source matches by id and aliases while merging provenance cleanly', () => {
    const first = sourceRace({
      id: 'utmb-hong-kong-100-2027',
      aliases: ['hk100-2027'],
      startDate: '2027-01-21',
      provenance: {
        sources: ['utmb', 'shared'],
        lastVerifiedAt: '2026-12-01',
        hasManualOverride: false,
      },
    });
    const second = sourceRace({
      id: 'hk100-2027',
      startDate: '2027-01-21',
      officialUrl: 'https://hk100ultra.com/',
      provenance: {
        sources: ['hk-m-mark', 'shared'],
        lastVerifiedAt: '2026-12-10',
        hasManualOverride: false,
      },
    });
    const thirdSameId = sourceRace({
      id: 'hk100-2027',
      startDate: '2027-01-21',
      officialUrl: 'https://hk100ultra.com/',
      name: { en: 'Hong Kong 100 Ultra 2027', 'zh-HK': '香港100 2027' },
      provenance: {
        sources: ['utmb'],
        lastVerifiedAt: '2026-12-05',
        hasManualOverride: false,
      },
    });

    const races = mergeRaces([first, second, thirdSameId], []);

    expect(races).toHaveLength(1);
    expect(races[0]!.id).toBe('hk100-2027');
    expect(races[0]!.provenance).toEqual({
      sources: ['hk-m-mark', 'shared', 'utmb'],
      lastVerifiedAt: '2026-12-10',
      hasManualOverride: false,
    });
  });

  it('unions cross-source series tags while manual series overrides replace them', () => {
    const first = sourceRace({
      id: 'series-race-2027',
      series: ['wmm'],
      provenance: {
        sources: ['utmb'],
        lastVerifiedAt: '2026-12-01',
        hasManualOverride: false,
      },
    });
    const second = sourceRace({
      id: 'series-race-2027',
      series: ['utmb-world-series', 'hk-m-mark'],
      provenance: {
        sources: ['hk-m-mark'],
        lastVerifiedAt: '2026-12-10',
        hasManualOverride: false,
      },
    });

    const sourceMerged = mergeRaces([first, second], []);
    expect(sourceMerged).toHaveLength(1);
    expect(sourceMerged[0]!.series).toEqual([
      'hk-m-mark',
      'utmb-world-series',
      'wmm',
    ]);

    const manualMerged = mergeRaces(
      [first, second],
      [{ id: 'series-race-2027', series: ['custom-series'] }],
    );
    expect(manualMerged).toHaveLength(1);
    expect(manualMerged[0]!.series).toEqual(['custom-series']);
  });

  it('matches a manual override to a source race by alias and keeps the manual id', () => {
    const source = sourceRace({
      id: 'utmb-hk-marathon-2027',
      provenance: {
        sources: ['utmb'],
        lastVerifiedAt: '2026-12-01',
        hasManualOverride: false,
      },
    });
    const override = {
      id: 'hk-marathon-2027',
      aliases: ['utmb-hk-marathon-2027'],
      name: { en: 'Standard Chartered Hong Kong Marathon 2027' },
    };

    const races = mergeRaces([source], [override]);

    expect(races).toHaveLength(1);
    expect(races[0]!.id).toBe('hk-marathon-2027');
    expect(races[0]!.name.en).toBe('Standard Chartered Hong Kong Marathon 2027');
    expect(races[0]!.provenance.hasManualOverride).toBe(true);
    expect(races[0]!.provenance.sources).toEqual(['utmb']);
  });

  it('fuzzy-merges UTMB and DUV Hong Kong trail records with a ±1 day date offset', () => {
    const utmb = sourceRace({
      id: 'translantau-100-by-utmb-2027',
      name: { en: 'TransLantau 100 by UTMB' },
      discipline: 'trail',
      region: 'hk',
      countryCode: 'HK',
      city: { en: 'Hong Kong', 'zh-HK': '香港' },
      venue: { en: 'Mui Wo, Lantau Island' },
      startDate: '2027-11-12',
      series: ['utmb-world-series'],
      categories: [
        {
          name: { en: 'TransLantau100' },
          distanceKm: 104,
          elevationGainM: 4500,
        },
      ],
      registration: { status: 'open' },
      officialUrl: 'https://translantau.utmb.world/',
      provenance: {
        sources: ['utmb'],
        lastVerifiedAt: '2026-12-24',
        hasManualOverride: false,
      },
    });
    const duv = sourceRace({
      id: '14th-translantau-100-by-utmb-2027',
      name: { en: '14th TransLantau 100 by UTMB' },
      discipline: 'trail',
      region: 'hk',
      countryCode: 'HK',
      city: { en: 'Hong Kong', 'zh-HK': '香港' },
      venue: { en: 'Mui Wo, Lantau' },
      startDate: '2027-11-13',
      series: ['duv'],
      categories: [],
      registration: { status: 'unknown' },
      officialUrl: 'https://statistik.d-u-v.org/eventdetail.php?event=134315',
      provenance: {
        sources: ['duv-hk'],
        lastVerifiedAt: '2026-12-25',
        hasManualOverride: false,
      },
    });

    const races = mergeRaces([utmb, duv], []);

    expect(races).toHaveLength(1);
    const race = races[0]!;
    expect(race.id).toBe('translantau-100-by-utmb-2027');
    expect(race.provenance).toEqual({
      sources: ['duv-hk', 'utmb'],
      lastVerifiedAt: '2026-12-25',
      hasManualOverride: false,
    });
    expect(race.series).toEqual(['duv', 'utmb-world-series']);
    expect(race.categories).toEqual([
      {
        name: { en: 'TransLantau100' },
        distanceKm: 104,
        elevationGainM: 4500,
      },
    ]);
    expect(race.registration.status).toBe('open');
  });

  it('fuzzy-merges hk-m-mark and hkaaa records while preserving the bilingual zh-HK name and both series', () => {
    const mMark = sourceRace({
      id: 'standard-chartered-hong-kong-marathon-2027',
      name: {
        en: 'Standard Chartered Hong Kong Marathon 2027',
        'zh-HK': '渣打香港馬拉松 2027',
      },
      discipline: 'road',
      startDate: '2027-01-17',
      series: ['hk-m-mark'],
      categories: [],
      registration: { status: 'unknown' },
      provenance: {
        sources: ['hk-m-mark'],
        lastVerifiedAt: '2026-12-24',
        hasManualOverride: false,
      },
    });
    const hkaaa = sourceRace({
      id: 'hkaaa-standard-chartered-hong-kong-marathon-2027',
      name: { en: 'Standard Chartered Hong Kong Marathon 2027' },
      discipline: 'road',
      startDate: '2027-01-17',
      series: ['hkaaa'],
      categories: [{ name: { en: 'Marathon' }, distanceKm: 42.195 }],
      registration: { status: 'unknown' },
      officialUrl: 'https://hkaaa.com/',
      provenance: {
        sources: ['hkaaa'],
        lastVerifiedAt: '2026-12-25',
        hasManualOverride: false,
      },
    });

    const races = mergeRaces([mMark, hkaaa], []);

    expect(races).toHaveLength(1);
    const race = races[0]!;
    expect(race.name).toEqual({
      en: 'Standard Chartered Hong Kong Marathon 2027',
      'zh-HK': '渣打香港馬拉松 2027',
    });
    expect(race.series).toEqual(['hk-m-mark', 'hkaaa']);
    expect(race.provenance.sources).toEqual(['hk-m-mark', 'hkaaa']);
    expect(race.categories).toEqual([
      { name: { en: 'Marathon' }, distanceKm: 42.195 },
    ]);
  });

  it('fuzzy-merges 8th MSIG HK50 West with HK50 WEST – Hong Kong and keeps organizer status, registration URL, and official URL', () => {
    const actionAsia = sourceRace({
      id: 'hk50-west-hong-kong',
      name: { en: 'HK50 WEST – Hong Kong' },
      discipline: 'trail',
      startDate: '2027-02-20',
      series: ['action-asia'],
      categories: [{ name: { en: '50K' }, distanceKm: 50 }],
      registration: {
        status: 'open',
        url: 'https://www.active.com/en/hong-kong/hk50-west-2027',
      },
      officialUrl: 'https://actionasiaevents.com/2027-hk50-west/',
      provenance: {
        sources: ['action-asia'],
        lastVerifiedAt: '2026-12-24',
        hasManualOverride: false,
      },
    });
    const duv = sourceRace({
      id: 'duv-hk-8th-msig-hk50-west-2027',
      name: { en: '8th MSIG HK50 West' },
      discipline: 'trail',
      startDate: '2027-02-20',
      series: ['duv'],
      categories: [],
      registration: { status: 'unknown' },
      officialUrl: 'https://statistik.d-u-v.org/eventdetail.php?event=134999',
      provenance: {
        sources: ['duv-hk'],
        lastVerifiedAt: '2026-12-25',
        hasManualOverride: false,
      },
    });

    const races = mergeRaces([actionAsia, duv], []);

    expect(races).toHaveLength(1);
    const race = races[0]!;
    expect(race.provenance.sources).toEqual(['action-asia', 'duv-hk']);
    expect(race.provenance.lastVerifiedAt).toBe('2026-12-25');
    expect(race.registration.status).toBe('open');
    expect(race.registration.url).toBe(
      'https://www.active.com/en/hong-kong/hk50-west-2027',
    );
    expect(race.officialUrl).toBe(
      'https://actionasiaevents.com/2027-hk50-west/',
    );
  });

  it('fuzzy-merges ALTRA King of the Hills with King of the Hills Lantau and preserves RTS open status, closesAt, and official URL', () => {
    const rts = sourceRace({
      id: 'altra-king-of-the-hills-2027',
      name: { en: 'ALTRA King of the Hills' },
      discipline: 'trail',
      startDate: '2027-03-14',
      series: [],
      categories: [{ name: { en: '50K' }, distanceKm: 50 }],
      registration: {
        status: 'open',
        closesAt: '2027-01-31',
        url: 'https://www.raceresults.com.hk/event/777/registration',
      },
      officialUrl: 'https://www.kingofthehills.hk/',
      provenance: {
        sources: ['rts-raceresults'],
        lastVerifiedAt: '2026-12-24',
        hasManualOverride: false,
      },
    });
    const bibly = sourceRace({
      id: 'king-of-the-hills-lantau-2027',
      name: { en: 'King of the Hills Lantau' },
      discipline: 'trail',
      startDate: '2027-03-14',
      series: [],
      categories: [],
      registration: { status: 'unknown' },
      officialUrl: 'https://bibly.run/events/king-of-the-hills-lantau-2027',
      provenance: {
        sources: ['bibly-hk'],
        lastVerifiedAt: '2026-12-25',
        hasManualOverride: false,
      },
    });

    const forward = mergeRaces([rts, bibly], []);
    const reversed = mergeRaces([bibly, rts], []);

    expect(forward).toHaveLength(1);
    expect(reversed).toEqual(forward);
    const race = forward[0]!;
    expect(race.provenance.sources).toEqual(['bibly-hk', 'rts-raceresults']);
    expect(race.registration.status).toBe('open');
    expect(race.registration.closesAt).toBe('2027-01-31');
    expect(race.registration.url).toBe(
      'https://www.raceresults.com.hk/event/777/registration',
    );
    expect(race.officialUrl).toBe('https://www.kingofthehills.hk/');
  });

  it('does not fuzzy-merge same-day Hong Kong 10K races with different title sponsors', () => {
    const salomon = sourceRace({
      id: 'salomon-hong-kong-10k-2027',
      name: { en: 'Salomon Hong Kong 10K 2027' },
      discipline: 'road',
      startDate: '2027-05-16',
      provenance: {
        sources: ['source-a'],
        lastVerifiedAt: '2026-12-25',
        hasManualOverride: false,
      },
    });
    const asics = sourceRace({
      id: 'asics-hong-kong-10k-2027',
      name: { en: 'ASICS Hong Kong 10K 2027' },
      discipline: 'road',
      startDate: '2027-05-16',
      provenance: {
        sources: ['source-b'],
        lastVerifiedAt: '2026-12-25',
        hasManualOverride: false,
      },
    });

    const races = mergeRaces([salomon, asics], []);

    expect(races.map((race) => race.id)).toEqual([
      'asics-hong-kong-10k-2027',
      'salomon-hong-kong-10k-2027',
    ]);
  });

  it('lets a manual override officialUrl unconditionally replace a non-aggregator automated URL', () => {
    const source = sourceRace({
      id: 'hk50-west-2027',
      name: { en: 'HK50 West 2027' },
      discipline: 'trail',
      startDate: '2027-02-20',
      officialUrl: 'https://actionasiaevents.com/2027-hk50-west/',
      provenance: {
        sources: ['action-asia'],
        lastVerifiedAt: '2026-12-25',
        hasManualOverride: false,
      },
    });
    const override = {
      id: 'hk50-west-2027',
      officialUrl: 'https://www.hk50west.example/',
    };

    const races = mergeRaces([source], [override]);

    expect(races).toHaveLength(1);
    expect(races[0]!.officialUrl).toBe('https://www.hk50west.example/');
    expect(races[0]!.provenance.hasManualOverride).toBe(true);
  });

  it('fuzzy-matches shortened English titles via token containment', () => {
    const fullName = sourceRace({
      id: 'standard-chartered-hong-kong-marathon-2027',
      name: { en: 'Standard Chartered Hong Kong Marathon 2027' },
      discipline: 'road',
      startDate: '2027-01-17',
      series: ['hk-m-mark'],
      provenance: {
        sources: ['hk-m-mark'],
        lastVerifiedAt: '2026-12-24',
        hasManualOverride: false,
      },
    });
    const shortName = sourceRace({
      id: 'hong-kong-marathon-2027',
      name: { en: 'Hong Kong Marathon 2027' },
      discipline: 'road',
      startDate: '2027-01-17',
      series: ['hkaaa'],
      provenance: {
        sources: ['hkaaa'],
        lastVerifiedAt: '2026-12-25',
        hasManualOverride: false,
      },
    });

    const races = mergeRaces([fullName, shortName], []);

    expect(races).toHaveLength(1);
    expect(races[0]!.series).toEqual(['hk-m-mark', 'hkaaa']);
    expect(races[0]!.provenance.sources).toEqual(['hk-m-mark', 'hkaaa']);
  });

  it('fuzzy-matches automated bibly-hk with a manual curated race and keeps manual id and precedence', () => {
    const automated = sourceRace({
      id: 'hong-kong-100-hk100-2027',
      name: { en: 'Hong Kong 100 (HK100)' },
      discipline: 'trail',
      startDate: '2027-01-21',
      series: [],
      categories: [{ name: { en: '100K' }, distanceKm: 100 }],
      registration: { status: 'open' },
      officialUrl: 'https://bibly.run/events/hong-kong-100-hk100-2027',
      provenance: {
        sources: ['bibly-hk'],
        lastVerifiedAt: '2026-12-25',
        hasManualOverride: false,
      },
    });
    const manual = sourceRace({
      id: 'hk100-2027',
      name: {
        en: 'Hong Kong 100 Ultra Marathon 2027',
        'zh-HK': '香港100越野賽 2027',
      },
      discipline: 'trail',
      startDate: '2027-01-21',
      endDate: '2027-01-24',
      series: [],
      categories: [
        {
          name: { en: 'Hong Kong 100', 'zh-HK': '香港100' },
          distanceKm: 100,
          elevationGainM: 5142,
        },
      ],
      registration: {
        status: 'closed',
        ballotOpensAt: '2026-07-30',
        ballotClosesAt: '2026-08-04',
      },
      officialUrl: 'https://hk100ultra.com/',
      provenance: {
        sources: ['manual:hk-local'],
        lastVerifiedAt: '2026-12-25',
        hasManualOverride: false,
      },
    });

    const races = mergeRaces([automated], [manual]);

    expect(races).toHaveLength(1);
    const race = races[0]!;
    expect(race.id).toBe('hk100-2027');
    expect(race.provenance).toEqual({
      sources: ['bibly-hk', 'manual:hk-local'],
      lastVerifiedAt: '2026-12-25',
      hasManualOverride: true,
    });
    expect(race.name).toEqual({
      en: 'Hong Kong 100 Ultra Marathon 2027',
      'zh-HK': '香港100越野賽 2027',
    });
    expect(race.startDate).toBe('2027-01-21');
    expect(race.endDate).toBe('2027-01-24');
    expect(race.registration.status).toBe('closed');
    expect(race.officialUrl).toBe('https://hk100ultra.com/');
  });

  it('does not fuzzy-merge distinct Hong Kong races on the same day in different districts', () => {
    const tsuenWan = sourceRace({
      id: 'tsuen-wan-10k-2027',
      name: { en: 'Tsuen Wan 10K 2027' },
      startDate: '2027-05-16',
      provenance: {
        sources: ['action-asia'],
        lastVerifiedAt: '2026-12-25',
        hasManualOverride: false,
      },
    });
    const shaTin = sourceRace({
      id: 'sha-tin-10k-2027',
      name: { en: 'Sha Tin 10K 2027' },
      startDate: '2027-05-16',
      provenance: {
        sources: ['hkmarathonpro'],
        lastVerifiedAt: '2026-12-25',
        hasManualOverride: false,
      },
    });
    const lantau = sourceRace({
      id: 'lantau-50-2027',
      name: { en: 'Lantau 50 2027' },
      discipline: 'trail',
      startDate: '2027-03-21',
      provenance: {
        sources: ['bibly-hk'],
        lastVerifiedAt: '2026-12-25',
        hasManualOverride: false,
      },
    });
    const saiKung = sourceRace({
      id: 'sai-kung-50-2027',
      name: { en: 'Sai Kung 50 2027' },
      discipline: 'trail',
      startDate: '2027-03-21',
      provenance: {
        sources: ['duv-hk'],
        lastVerifiedAt: '2026-12-25',
        hasManualOverride: false,
      },
    });

    expect(
      mergeRaces([tsuenWan, shaTin], []).map((race) => race.id),
    ).toEqual(['sha-tin-10k-2027', 'tsuen-wan-10k-2027']);
    expect(
      mergeRaces([lantau, saiKung], []).map((race) => race.id),
    ).toEqual(['lantau-50-2027', 'sai-kung-50-2027']);
  });

  it('does not fuzzy-merge same race names across different years', () => {
    const firstEdition = sourceRace({
      id: 'hong-kong-100-2026',
      name: { en: 'Hong Kong 100 2026' },
      discipline: 'trail',
      startDate: '2026-03-21',
      provenance: {
        sources: ['duv-hk'],
        lastVerifiedAt: '2026-12-25',
        hasManualOverride: false,
      },
    });
    const secondEdition = sourceRace({
      id: 'hong-kong-100-2027',
      name: { en: 'Hong Kong 100 2027' },
      discipline: 'trail',
      startDate: '2027-03-21',
      provenance: {
        sources: ['utmb'],
        lastVerifiedAt: '2026-12-25',
        hasManualOverride: false,
      },
    });

    expect(
      mergeRaces([firstEdition, secondEdition], []).map((race) => race.id),
    ).toEqual(['hong-kong-100-2026', 'hong-kong-100-2027']);
  });

  it('does not fuzzy-merge recent same-name editions even when dates are one day apart across a year boundary', () => {
    const firstEdition = sourceRace({
      id: 'hong-kong-100-2026',
      name: { en: 'Hong Kong 100 2026' },
      discipline: 'trail',
      startDate: '2026-12-31',
      provenance: {
        sources: ['duv-hk'],
        lastVerifiedAt: '2026-12-25',
        hasManualOverride: false,
      },
    });
    const secondEdition = sourceRace({
      id: 'hong-kong-100-2027',
      name: { en: 'Hong Kong 100 2027' },
      discipline: 'trail',
      startDate: '2027-01-01',
      provenance: {
        sources: ['utmb'],
        lastVerifiedAt: '2026-12-25',
        hasManualOverride: false,
      },
    });

    expect(
      mergeRaces([firstEdition, secondEdition], []).map((race) => race.id),
    ).toEqual(['hong-kong-100-2026', 'hong-kong-100-2027']);
  });

  it('clears a stale endDate when a later ±1-day fuzzy source moves startDate past it', () => {
    const earlier = sourceRace({
      id: 'translantau-100-2027',
      name: { en: 'TransLantau 100 by UTMB 2027' },
      discipline: 'trail',
      startDate: '2027-11-12',
      endDate: '2027-11-12',
      provenance: {
        sources: ['source-a'],
        lastVerifiedAt: '2026-12-20',
        hasManualOverride: false,
      },
    });
    const later = sourceRace({
      id: 'duv-translantau-100-2027',
      name: { en: 'TransLantau 100 by UTMB 2027' },
      discipline: 'trail',
      startDate: '2027-11-13',
      provenance: {
        sources: ['source-b'],
        lastVerifiedAt: '2026-12-25',
        hasManualOverride: false,
      },
    });

    const races = mergeRaces([earlier, later], []);

    expect(races).toHaveLength(1);
    expect(races[0]!.startDate).toBe('2027-11-13');
    expect(races[0]!.endDate).toBeUndefined();
  });

  it('clears a stale endDate when a later ±1-day fuzzy manual entry moves startDate past it', () => {
    const source = sourceRace({
      id: 'translantau-100-2027',
      name: { en: 'TransLantau 100 by UTMB 2027' },
      discipline: 'trail',
      startDate: '2027-11-12',
      endDate: '2027-11-12',
      provenance: {
        sources: ['source-a'],
        lastVerifiedAt: '2026-12-20',
        hasManualOverride: false,
      },
    });
    const manual = sourceRace({
      id: 'manual-translantau-100-2027',
      name: { en: 'TransLantau 100 by UTMB 2027' },
      discipline: 'trail',
      startDate: '2027-11-13',
      provenance: {
        sources: ['manual:test'],
        lastVerifiedAt: '2026-12-25',
        hasManualOverride: false,
      },
    });

    const races = mergeRaces([source], [manual]);

    expect(races).toHaveLength(1);
    expect(races[0]!.id).toBe('manual-translantau-100-2027');
    expect(races[0]!.startDate).toBe('2027-11-13');
    expect(races[0]!.endDate).toBeUndefined();
  });

  it.each([
    {
      label: 'generic Marathon vs 10K same day',
      first: 'Hong Kong Marathon 2027',
      second: 'Hong Kong 10K 2027',
    },
    {
      label: 'generic Marathon vs district 10K same day',
      first: 'Hong Kong Marathon 2027',
      second: 'Sha Tin Hong Kong 10K 2027',
    },
    {
      label: 'generic-location-only Night Run vs Charity Run same day',
      first: 'Hong Kong Night Run 2027',
      second: 'Hong Kong Charity Run 2027',
    },
  ])('does not fuzzy-merge $label', ({ first, second }) => {
    const raceA = sourceRace({
      id: 'race-a-2027',
      name: { en: first },
      startDate: '2027-05-16',
      provenance: {
        sources: ['source-a'],
        lastVerifiedAt: '2026-12-25',
        hasManualOverride: false,
      },
    });
    const raceB = sourceRace({
      id: 'race-b-2027',
      name: { en: second },
      startDate: '2027-05-16',
      provenance: {
        sources: ['source-b'],
        lastVerifiedAt: '2026-12-25',
        hasManualOverride: false,
      },
    });

    const races = mergeRaces([raceA, raceB], []);

    expect(races.map((race) => race.id)).toEqual([
      'race-a-2027',
      'race-b-2027',
    ]);
  });

  it('fuzzy-merges Standard Chartered Hong Kong Marathon with the shortened Hong Kong Marathon title', () => {
    const fullName = sourceRace({
      id: 'full-marathon-2027',
      name: { en: 'Standard Chartered Hong Kong Marathon 2027' },
      startDate: '2027-01-17',
      provenance: {
        sources: ['source-a'],
        lastVerifiedAt: '2026-12-24',
        hasManualOverride: false,
      },
    });
    const shortName = sourceRace({
      id: 'short-marathon-2027',
      name: { en: 'Hong Kong Marathon 2027' },
      startDate: '2027-01-17',
      provenance: {
        sources: ['source-b'],
        lastVerifiedAt: '2026-12-25',
        hasManualOverride: false,
      },
    });

    const races = mergeRaces([fullName, shortName], []);

    expect(races).toHaveLength(1);
    expect(races[0]!.provenance.sources).toEqual(['source-a', 'source-b']);
  });

  it('fuzzy-merges Hong Kong 100 Ultra Trail Race with Hong Kong 100 via a distinguishing core token', () => {
    const longName = sourceRace({
      id: 'hk100-long-2027',
      name: { en: 'Hong Kong 100 Ultra Trail Race' },
      discipline: 'trail',
      startDate: '2027-01-21',
      provenance: {
        sources: ['source-a'],
        lastVerifiedAt: '2026-12-24',
        hasManualOverride: false,
      },
    });
    const shortName = sourceRace({
      id: 'hk100-short-2027',
      name: { en: 'Hong Kong 100' },
      discipline: 'trail',
      startDate: '2027-01-21',
      provenance: {
        sources: ['source-b'],
        lastVerifiedAt: '2026-12-25',
        hasManualOverride: false,
      },
    });

    const races = mergeRaces([longName, shortName], []);

    expect(races).toHaveLength(1);
    expect(races[0]!.provenance.sources).toEqual(['source-a', 'source-b']);
  });

  it('does not fuzzy-merge two distinct manual races on the same day even with similar titles', () => {
    const manualA = sourceRace({
      id: 'manual-hk100-a-2027',
      name: { en: 'Hong Kong 100 Ultra Marathon 2027' },
      discipline: 'trail',
      startDate: '2027-01-21',
      provenance: {
        sources: ['manual:test-a'],
        lastVerifiedAt: '2026-12-25',
        hasManualOverride: false,
      },
    });
    const manualB = sourceRace({
      id: 'manual-hk100-b-2027',
      name: { en: 'Hong Kong 100 Trail Race 2027' },
      discipline: 'trail',
      startDate: '2027-01-21',
      provenance: {
        sources: ['manual:test-b'],
        lastVerifiedAt: '2026-12-25',
        hasManualOverride: false,
      },
    });

    const races = mergeRaces([], [manualA, manualB]);

    expect(races.map((race) => race.id)).toEqual([
      'manual-hk100-a-2027',
      'manual-hk100-b-2027',
    ]);
  });

  it('does not bridge two distinct manual races via a fuzzy-matching automated record in either input order', () => {
    const manualA = sourceRace({
      id: 'manual-hk100-a-2027',
      name: { en: 'Hong Kong 100 Ultra Marathon 2027' },
      discipline: 'trail',
      startDate: '2027-01-21',
      provenance: {
        sources: ['manual:test-a'],
        lastVerifiedAt: '2026-12-25',
        hasManualOverride: false,
      },
    });
    const manualB = sourceRace({
      id: 'manual-hk100-b-2027',
      name: { en: 'Hong Kong 100 Trail Race 2027' },
      discipline: 'trail',
      startDate: '2027-01-21',
      provenance: {
        sources: ['manual:test-b'],
        lastVerifiedAt: '2026-12-25',
        hasManualOverride: false,
      },
    });
    const bridging = sourceRace({
      id: 'auto-hk100-2027',
      name: { en: 'Hong Kong 100 Ultra Marathon 2027' },
      discipline: 'trail',
      startDate: '2027-01-21',
      provenance: {
        sources: ['source-a'],
        lastVerifiedAt: '2026-12-25',
        hasManualOverride: false,
      },
    });

    const forward = mergeRaces([bridging], [manualA, manualB]);
    const reversed = mergeRaces([bridging], [manualB, manualA]);

    expect(forward).toEqual(reversed);
    expect(forward.map((race) => race.id)).toEqual([
      'auto-hk100-2027',
      'manual-hk100-a-2027',
      'manual-hk100-b-2027',
    ]);
  });

  it('transitively fuzzy-dedups three automated sources deterministically in either input order', () => {
    const first = sourceRace({
      id: 'translantau-100-a-2027',
      name: { en: 'TransLantau 100 2027' },
      discipline: 'trail',
      startDate: '2027-11-12',
      provenance: {
        sources: ['source-a'],
        lastVerifiedAt: '2026-12-24',
        hasManualOverride: false,
      },
    });
    const second = sourceRace({
      id: 'translantau-100-b-2027',
      name: { en: 'TransLantau 100 by UTMB 2027' },
      discipline: 'trail',
      startDate: '2027-11-13',
      provenance: {
        sources: ['source-b'],
        lastVerifiedAt: '2026-12-25',
        hasManualOverride: false,
      },
    });
    const third = sourceRace({
      id: 'translantau-100-c-2027',
      name: { en: 'TransLantau 100 2027' },
      discipline: 'trail',
      startDate: '2027-11-14',
      provenance: {
        sources: ['source-c'],
        lastVerifiedAt: '2026-12-26',
        hasManualOverride: false,
      },
    });

    const forward = mergeRaces([first, second, third], []);
    const reversed = mergeRaces([third, second, first], []);

    expect(forward).toHaveLength(1);
    expect(reversed).toEqual(forward);
    expect(forward[0]!.id).toBe('translantau-100-a-2027');
    expect(forward[0]!.provenance.sources).toEqual([
      'source-a',
      'source-b',
      'source-c',
    ]);
  });

  it('sorts deterministically by startDate ascending then id ascending regardless of input order', () => {
    const mayB = sourceRace({ id: 'b-race-2027', startDate: '2027-05-01' });
    const mayA = sourceRace({ id: 'a-race-2027', startDate: '2027-05-01' });
    const january = sourceRace({ id: 'z-race-2027', startDate: '2027-01-17' });

    const expected = ['z-race-2027', 'a-race-2027', 'b-race-2027'];
    expect(mergeRaces([mayB, mayA, january], []).map((race) => race.id)).toEqual(
      expected,
    );
    expect(mergeRaces([january, mayA, mayB], []).map((race) => race.id)).toEqual(
      expected,
    );
  });

  it.each([
    {
      label: 'bad officialUrl',
      patch: { officialUrl: 'http://example.com/race' },
      pattern: /officialUrl.*https/i,
    },
    {
      label: 'invalid discipline',
      patch: { discipline: 'cycling' },
      pattern: /discipline/i,
    },
    {
      label: 'missing name.en',
      patch: { name: { 'zh-HK': '香港馬拉松 2027' } },
      pattern: /name\.en/i,
    },
    {
      label: 'bad startDate format',
      patch: { startDate: '2027/01/17' },
      pattern: /startDate.*YYYY-MM-DD/i,
    },
    {
      label: 'endDate before startDate',
      patch: { endDate: '2027-01-16' },
      pattern: /endDate.*startDate/i,
    },
  ])('fails loudly for $label', ({ patch, pattern }) => {
    expect(() => mergeRaces([sourceRace(patch)], [])).toThrow(pattern);
  });

  it('fails loudly when an unmatched manual entry is missing required race fields', () => {
    expect(() =>
      mergeRaces([], [{ id: 'incomplete-2027', name: { en: 'Incomplete Race' } }]),
    ).toThrow(/Invalid merged race "incomplete-2027"/);
  });
});

const pipelineRoot = fileURLToPath(new URL('..', import.meta.url));
const tsxBin = join(pipelineRoot, 'node_modules', '.bin', 'tsx');
const cliPath = join(pipelineRoot, 'src', 'cli.ts');

function runCli(args: string[]) {
  return spawnSync(tsxBin, [cliPath, ...args], {
    cwd: pipelineRoot,
    encoding: 'utf8',
  });
}

describe('merge CLI', () => {
  it('writes canonical output and merge --check exits 0 when fresh and non-zero when stale or missing', () => {
    const root = mkdtempSync(join(tmpdir(), 'mynextrace-cli-'));
    try {
      mkdirSync(join(root, 'data', 'sources'), { recursive: true });
      mkdirSync(join(root, 'data', 'manual'), { recursive: true });
      writeFileSync(
        join(root, 'data', 'sources', 'demo.json'),
        JSON.stringify(
          {
            races: [
              sourceRace({
                provenance: {
                  sources: ['demo'],
                  lastVerifiedAt: '2026-12-01',
                  hasManualOverride: false,
                },
              }),
            ],
          },
          null,
          2,
        ),
      );
      writeFileSync(
        join(root, 'data', 'manual', 'overrides.yaml'),
        '- id: hk-marathon-2027\n  name:\n    en: Overridden Marathon 2027\n',
      );

      const mergeResult = runCli(['merge', '--root', root]);
      expect(mergeResult.status, mergeResult.stderr).toBe(0);
      const canonicalPath = join(root, 'data', 'canonical', 'races.json');
      const canonical = JSON.parse(readFileSync(canonicalPath, 'utf8')) as Array<{
        name: { en: string };
        provenance: { hasManualOverride: boolean };
      }>;
      expect(canonical).toHaveLength(1);
      expect(canonical[0]!.name.en).toBe('Overridden Marathon 2027');
      expect(canonical[0]!.provenance.hasManualOverride).toBe(true);

      const fresh = runCli(['merge', '--check', '--root', root]);
      expect(fresh.status, fresh.stderr).toBe(0);

      const original = readFileSync(canonicalPath, 'utf8');
      writeFileSync(
        canonicalPath,
        original.replace('Overridden Marathon 2027', 'Stale Marathon 2027'),
      );
      const stale = runCli(['merge', '--check', '--root', root]);
      expect(stale.status).not.toBe(0);
      expect(stale.stderr).toMatch(/out of date/i);

      rmSync(canonicalPath);
      const missing = runCli(['merge', '--check', '--root', root]);
      expect(missing.status).not.toBe(0);
      expect(missing.stderr).toMatch(/missing/i);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
