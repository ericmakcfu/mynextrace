import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import {
  fetchDuvHkRaces,
  parseDuvHkCalendarHtml,
} from '../../src/connectors/duv-hk';
import { SourceParseError } from '../../src/connectors/errors';
import {
  ComplianceBlockedError,
  PoliteClient,
} from '../../src/http/polite-client';
import { sourceRaceRecordSchema, type SourceRaceRecord } from '../../src/schema';

const fixture = readFileSync(
  fileURLToPath(new URL('../fixtures/duv-hk.html', import.meta.url)),
  'utf8',
);

const fixedNow = () => new Date('2026-12-25T08:00:00.000Z');

function createDuvClient(
  handler: (
    url: URL,
    attemptIndex: number,
  ) => { status: number; body: string; headers?: Record<string, string> } | Error,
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
      const rawUrl =
        typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      const url = new URL(rawUrl);
      requests.push(url.toString());
      const result = handler(url, requests.length - 1);
      if (result instanceof Error) {
        throw result;
      }
      return new Response(result.body, {
        status: result.status,
        headers: result.headers,
      });
    },
  });

  return { client, requests, sleeps };
}

function findByEnglishName(
  records: readonly SourceRaceRecord[],
  name: string,
): SourceRaceRecord {
  const record = records.find((candidate) => candidate.name.en === name);
  if (record === undefined) {
    throw new Error(`Missing record named "${name}"`);
  }
  return record;
}

describe('parseDuvHkCalendarHtml', () => {
  it('parses German dates, km/mile/hour distances, venues, and eventdetail URLs', () => {
    const records = parseDuvHkCalendarHtml(fixture, '2026-12-25');

    expect(records).toHaveLength(9);

    for (const record of records) {
      expect(sourceRaceRecordSchema.parse(record)).toEqual(record);
      expect(record.region).toBe('hk');
      expect(record.countryCode).toBe('HK');
      expect(record.city).toEqual({ en: 'Hong Kong', 'zh-HK': '香港' });
      expect(record.series).toEqual(['duv']);
      expect(record.registration).toEqual({ status: 'unknown' });
      expect(record.provenance).toEqual({
        sources: ['duv-hk'],
        lastVerifiedAt: '2026-12-25',
        hasManualOverride: false,
      });
      expect(record.officialUrl).toMatch(
        /^https:\/\/statistik\.d-u-v\.org\/eventdetail\.php\?event=\d+$/,
      );
    }

    const translantau = findByEnglishName(records, '14th TransLantau 100 by UTMB');
    expect(translantau).toMatchObject({
      id: '14th-translantau-100-by-utmb-2027',
      discipline: 'trail',
      startDate: '2027-11-13',
      endDate: '2027-11-15',
      venue: { en: 'Mui Wo, Lantau' },
      categories: [{ name: { en: '80km' }, distanceKm: 80 }],
      officialUrl: 'https://statistik.d-u-v.org/eventdetail.php?event=134315',
    });

    const hk100 = findByEnglishName(records, 'Hong Kong 100 Ultra Trail Race');
    expect(hk100).toMatchObject({
      id: 'hong-kong-100-ultra-trail-race-2027',
      discipline: 'trail',
      startDate: '2027-03-21',
      venue: { en: 'Pak Tam Chung, Sai Kung' },
      categories: [{ name: { en: '100km' }, distanceKm: 100 }],
      officialUrl: 'https://statistik.d-u-v.org/eventdetail.php?event=140001',
    });
    expect(hk100.endDate).toBeUndefined();

    const taiMoShan = findByEnglishName(records, 'Tai Mo Shan 50');
    expect(taiMoShan).toMatchObject({
      startDate: '2027-03-20',
      endDate: '2027-03-21',
      venue: { en: 'Tai Mo Shan' },
      categories: [{ name: { en: '50km' }, distanceKm: 50 }],
    });

    const hundredMiles = findByEnglishName(records, 'Hong Kong Ultra 100 Miles');
    expect(hundredMiles).toMatchObject({
      startDate: '2027-04-10',
      endDate: '2027-04-12',
      venue: { en: 'Tai O, Lantau' },
      categories: [{ name: { en: '100mi' }, distanceKm: 160.93 }],
    });

    const twentyFourHour = findByEnglishName(records, 'Hong Kong 24 Hour Ultra');
    expect(twentyFourHour).toMatchObject({
      startDate: '2027-05-01',
      endDate: '2027-05-02',
      venue: { en: 'Tai Mo Shan' },
      categories: [{ name: { en: '24h' } }],
    });
    expect(twentyFourHour.categories[0]!.distanceKm).toBeUndefined();

    const crossMonth = findByEnglishName(records, 'Lantau Trail Challenge');
    expect(crossMonth).toMatchObject({
      startDate: '2027-04-30',
      endDate: '2027-05-02',
      venue: { en: 'Ngong Ping, Lantau' },
      categories: [{ name: { en: '50km' }, distanceKm: 50 }],
    });

    const crossYear = findByEnglishName(records, 'Hong Kong New Year Ultra');
    expect(crossYear).toMatchObject({
      startDate: '2027-12-30',
      endDate: '2028-01-02',
      categories: [{ name: { en: '100km' }, distanceKm: 100 }],
    });
    expect(crossYear.venue).toBeUndefined();

    const fullDateRange = findByEnglishName(records, 'Hong Kong Summer Night 50');
    expect(fullDateRange).toMatchObject({
      startDate: '2027-06-05',
      endDate: '2027-06-06',
      venue: { en: 'Tai Mei Tuk' },
    });

    const trackRace = findByEnglishName(records, 'Hong Kong 24 Hour Track Race');
    expect(trackRace).toMatchObject({
      discipline: 'road',
      startDate: '2027-07-17',
      endDate: '2027-07-18',
      venue: { en: 'Hong Kong Sports Institute, Shatin' },
      categories: [{ name: { en: '24h' } }],
    });
    expect(trackRace.categories[0]!.distanceKm).toBeUndefined();

    expect(records.map((record) => record.startDate)).toEqual([
      '2027-03-20',
      '2027-03-21',
      '2027-04-10',
      '2027-04-30',
      '2027-05-01',
      '2027-06-05',
      '2027-07-17',
      '2027-11-13',
      '2027-12-30',
    ]);
    expect(records.map((record) => record.id)).toEqual([
      'tai-mo-shan-50-2027',
      'hong-kong-100-ultra-trail-race-2027',
      'hong-kong-ultra-100-miles-2027',
      'lantau-trail-challenge-2027',
      'hong-kong-24-hour-ultra-2027',
      'hong-kong-summer-night-50-2027',
      'hong-kong-24-hour-track-race-2027',
      '14th-translantau-100-by-utmb-2027',
      'hong-kong-new-year-ultra-2027',
    ]);
  });

  it('throws SourceParseError when the calendar table is missing or corrupted', () => {
    const missingTable = parseDuvHkCalendarHtmlSafe(
      '<html><body><h1>Service unavailable</h1></body></html>',
    );
    expect(missingTable).toBeInstanceOf(SourceParseError);
    expect((missingTable as SourceParseError).sourceId).toBe('duv-hk');

    const badDate = parseDuvHkCalendarHtmlSafe(
      `<html><body><table><tr>
        <td>not-a-date</td>
        <td><a href='eventdetail.php?event=1'>Broken Event</a></td>
        <td>50km</td>
        <td>Hong Kong (HKG)</td>
      </tr></table></body></html>`,
    );
    expect(badDate).toBeInstanceOf(SourceParseError);
    expect((badDate as SourceParseError).sourceId).toBe('duv-hk');
  });
});

function parseDuvHkCalendarHtmlSafe(html: string): unknown {
  try {
    return parseDuvHkCalendarHtml(html, '2026-12-25');
  } catch (error) {
    return error;
  }
}

describe('fetchDuvHkRaces', () => {
  it('fetches only calendar.php listings for the current and next year and deduplicates events', async () => {
    const { client, requests } = createDuvClient((url) => {
      if (
        url.origin !== 'https://statistik.d-u-v.org' ||
        url.pathname !== '/calendar.php' ||
        url.searchParams.get('country') !== 'HKG'
      ) {
        throw new Error(`Unexpected DUV request in unit test: ${url.toString()}`);
      }
      return { status: 200, body: fixture };
    });

    const records = await fetchDuvHkRaces({ client, now: fixedNow });

    expect(requests).toEqual([
      'https://statistik.d-u-v.org/calendar.php?country=HKG&year=2026',
      'https://statistik.d-u-v.org/calendar.php?country=HKG&year=2027',
    ]);
    expect(
      requests.every(
        (url) =>
          url.startsWith('https://statistik.d-u-v.org/calendar.php?') &&
          !url.includes('resubmit_event.php') &&
          !url.includes('result') &&
          !url.includes('runner'),
      ),
    ).toBe(true);
    expect(records).toHaveLength(9);
    expect(new Set(records.map((record) => record.officialUrl)).size).toBe(9);
    expect(new Set(records.map((record) => record.id)).size).toBe(9);
  });

  it.each([
    {
      label: 'HTTP 403',
      response: { status: 403, body: 'Forbidden' },
      expectedStatus: 403,
      expectedReason: 'http_403',
    },
    {
      label: 'HTTP 429',
      response: { status: 429, body: 'Too Many Requests' },
      expectedStatus: 429,
      expectedReason: 'http_429',
    },
    {
      label: 'HTTP 200 Cloudflare challenge',
      response: {
        status: 200,
        body: '<html><head><title>Just a moment...</title></head><body>challenge-platform</body></html>',
      },
      expectedStatus: 200,
      expectedReason: 'waf_challenge',
    },
  ])(
    'fails closed with ComplianceBlockedError on $label without retrying',
    async ({ response, expectedStatus, expectedReason }) => {
      const { client, requests, sleeps } = createDuvClient(() => response);

      const error = await fetchDuvHkRaces({ client, now: fixedNow }).catch(
        (caught: unknown) => caught,
      );

      expect(error).toBeInstanceOf(ComplianceBlockedError);
      expect((error as ComplianceBlockedError).status).toBe(expectedStatus);
      expect((error as ComplianceBlockedError).reason).toBe(expectedReason);
      expect(requests).toHaveLength(1);
      expect(sleeps).toEqual([]);
    },
  );

  it('fails closed with SourceParseError when the calendar table is missing', async () => {
    const { client, requests } = createDuvClient(() => ({
      status: 200,
      body: '<html><body><main><h1>Calendar unavailable</h1></main></body></html>',
    }));

    const error = await fetchDuvHkRaces({ client, now: fixedNow }).catch(
      (caught: unknown) => caught,
    );

    expect(error).toBeInstanceOf(SourceParseError);
    expect((error as SourceParseError).sourceId).toBe('duv-hk');
    expect(requests).toHaveLength(1);
  });
});
