import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { fetchUtmbRaces } from '../../src/connectors/utmb';
import {
  ComplianceBlockedError,
  PoliteClient,
} from '../../src/http/polite-client';
import { sourceRaceRecordSchema, type SourceRaceRecord } from '../../src/schema';

const page1 = readFileSync(
  fileURLToPath(new URL('../fixtures/utmb-search-page-1.json', import.meta.url)),
  'utf8',
);
const page2 = readFileSync(
  fileURLToPath(new URL('../fixtures/utmb-search-page-2.json', import.meta.url)),
  'utf8',
);

const fixedNow = () => new Date('2026-12-25T08:00:00.000Z');

function createUtmbClient(
  handler: (url: URL, attemptIndex: number) => string | { status: number; body: string } | Error,
) {
  let currentTime = 0;
  const sleeps: number[] = [];
  const requests: string[] = [];

  const client = new PoliteClient({
    now: () => currentTime,
    sleep: async (ms) => {
      sleeps.push(ms);
      currentTime += ms;
    },
    fetch: async (input) => {
      const rawUrl = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      const url = new URL(rawUrl);
      requests.push(url.toString());
      const result = handler(url, requests.length - 1);
      if (result instanceof Error) {
        throw result;
      }
      if (typeof result === 'string') {
        return new Response(result, { status: 200 });
      }
      return new Response(result.body, { status: result.status });
    },
  });

  return { client, requests, sleeps };
}

function standardHandler(url: URL): string {
  if (url.origin !== 'https://api.utmb.world' || url.pathname !== '/search/races') {
    throw new Error(`Unexpected request in UTMB unit test: ${url.toString()}`);
  }
  if (url.searchParams.get('offset') === '0') {
    return page1;
  }
  if (url.searchParams.get('offset') === '3') {
    return page2;
  }
  throw new Error(`Unexpected UTMB offset: ${url.searchParams.get('offset')}`);
}

function findByEnglishName(records: readonly SourceRaceRecord[], name: string): SourceRaceRecord {
  const record = records.find((candidate) => candidate.name.en === name);
  if (record === undefined) {
    throw new Error(`Missing record named "${name}"`);
  }
  return record;
}

describe('fetchUtmbRaces', () => {
  it('normalizes paginated UTMB fixtures into schema-valid HK and global records', async () => {
    const { client, requests, sleeps } = createUtmbClient(standardHandler);

    const records = await fetchUtmbRaces({ client, now: fixedNow }, { pageSize: 3 });

    expect(records).toHaveLength(6);
    for (const record of records) {
      expect(sourceRaceRecordSchema.parse(record)).toEqual(record);
      expect(record.discipline).toBe('trail');
      expect(record.series).toEqual(['utmb-world-series']);
      expect(record.provenance).toEqual({
        sources: ['utmb'],
        lastVerifiedAt: '2026-12-25',
        hasManualOverride: false,
      });
    }

    const hongKong = findByEnglishName(records, 'TransLantau by UTMB - 100K');
    expect(hongKong).toMatchObject({
      id: 'translantau-by-utmb-100k-2027',
      discipline: 'trail',
      region: 'hk',
      countryCode: 'HK',
      city: { en: 'Lantau' },
      venue: { en: 'Mui Wo, Lantau' },
      startDate: '2027-03-13',
      series: ['utmb-world-series'],
      categories: [
        {
          name: { en: '100K' },
          distanceKm: 100,
          elevationGainM: 5000,
        },
      ],
      registration: { status: 'open' },
      officialUrl: 'https://translantau.utmb.world/races/100K',
    });

    const vietnam = findByEnglishName(
      records,
      'Vietnam Highlands Trail by UTMB - 100K LANGBIANG',
    );
    expect(vietnam.region).toBe('global');
    expect(vietnam.countryCode).toBe('VN');
    expect(vietnam.startDate).toBe('2027-01-09');
    expect(vietnam.registration.status).toBe('closed');
    expect(vietnam.categories[0]).toMatchObject({
      distanceKm: 101,
      elevationGainM: 5700,
    });

    const canyons = findByEnglishName(
      records,
      'The Canyons Endurance Runs by UTMB®  - 100M',
    );
    expect(canyons.region).toBe('global');
    expect(canyons.countryCode).toBe('US');
    expect(canyons.startDate).toBe('2027-04-23');
    expect(canyons.registration.status).toBe('open');
    expect(canyons.categories[0]).toMatchObject({
      distanceKm: 161,
      elevationGainM: 5550,
    });

    const trailAlsace = findByEnglishName(
      records,
      'Trail Alsace by UTMB - TRAIL DES ECUYERS Cadets',
    );
    expect(trailAlsace.countryCode).toBe('FR');
    expect(trailAlsace.registration.status).toBe('unknown');
    expect(trailAlsace.startDate).toBe('2027-05-15');
    expect(trailAlsace.city).toEqual({ en: 'Obernai' });
    expect(trailAlsace.venue).toBeUndefined();
    expect(trailAlsace.categories[0]).toMatchObject({
      distanceKm: 10.5,
      elevationGainM: 400,
    });

    expect(
      findByEnglishName(records, 'Arc Of Attrition by UTMB - Arc 100K').registration
        .status,
    ).toBe('sold_out');
    expect(
      findByEnglishName(records, 'Mountain Ultra Trail by UTMB® - MUT Baleka')
        .registration.status,
    ).toBe('upcoming');

    expect(requests).toHaveLength(2);
    expect(new URL(requests[0]!).searchParams.get('limit')).toBe('3');
    expect(new URL(requests[0]!).searchParams.get('offset')).toBe('0');
    expect(new URL(requests[1]!).searchParams.get('offset')).toBe('3');
    for (const request of requests) {
      expect(new URL(request).pathname).not.toContain('/runner/');
    }
    expect(sleeps).toEqual([2000]);
  });

  it('disambiguates duplicate slugs across paginated UTMB results', async () => {
    const duplicateRace = (id: number, slugSuffix: string) => ({
      id,
      startDate: '9th January 2027',
      startLocation: 'Obernai, France',
      raceStatus: { open: true, status: 'registration_open' },
      name: 'Duplicate Trail by UTMB - 100K',
      slug: `https://example.utmb.world/races/duplicate-${slugSuffix}`,
      raceLink: null,
      details: {
        summaryUp: null,
        summaryDown: null,
        statsUp: [
          { name: 'distance', value: 100, postfix: 'km' },
          { name: 'elevationGain', value: 5000, postfix: 'm' },
        ],
        statsDown: [],
      },
    });
    const pageOne = JSON.stringify({
      nbHits: 2,
      limit: 1,
      offset: 0,
      races: [duplicateRace(1, 'a')],
    });
    const pageTwo = JSON.stringify({
      nbHits: 2,
      limit: 1,
      offset: 1,
      races: [duplicateRace(2, 'b')],
    });
    const { client } = createUtmbClient((url) =>
      url.searchParams.get('offset') === '0' ? pageOne : pageTwo,
    );

    const records = await fetchUtmbRaces({ client, now: fixedNow }, { pageSize: 1 });

    expect(records.map((record) => record.id)).toEqual([
      'duplicate-trail-by-utmb-100k-2027',
      'duplicate-trail-by-utmb-100k-2027-2',
    ]);
    expect(records.map((record) => record.officialUrl)).toEqual([
      'https://example.utmb.world/races/duplicate-a',
      'https://example.utmb.world/races/duplicate-b',
    ]);
  });

  it('fails closed with ComplianceBlockedError on HTTP 403 without retrying', async () => {
    const { client, requests, sleeps } = createUtmbClient(() => ({
      status: 403,
      body: 'Forbidden',
    }));

    const error = await fetchUtmbRaces({ client, now: fixedNow }).catch(
      (caught: unknown) => caught,
    );

    expect(error).toBeInstanceOf(ComplianceBlockedError);
    expect((error as ComplianceBlockedError).status).toBe(403);
    expect(requests).toHaveLength(1);
    expect(sleeps).toEqual([]);
  });

  it('fails closed when a later page returns a Cloudflare challenge', async () => {
    const { client, requests, sleeps } = createUtmbClient((url) => {
      if (url.searchParams.get('offset') === '0') {
        return page1;
      }
      return {
        status: 503,
        body: '<html><title>Just a moment...</title></body></html>',
      };
    });

    const error = await fetchUtmbRaces({ client, now: fixedNow }, { pageSize: 3 }).catch(
      (caught: unknown) => caught,
    );

    expect(error).toBeInstanceOf(ComplianceBlockedError);
    expect((error as ComplianceBlockedError).reason).toBe('waf_challenge');
    expect(requests).toHaveLength(2);
    expect(sleeps).toEqual([2000]);
  });
});
