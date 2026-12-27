import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { SourceParseError } from '../../src/connectors/errors';
import {
  fetchHkaaaRaces,
  HKAAA_EN_URL,
  HKAAA_TC_URL,
  parseHkaaaContestPages,
} from '../../src/connectors/hkaaa';
import {
  ComplianceBlockedError,
  PoliteClient,
} from '../../src/http/polite-client';
import { sourceRaceRecordSchema, type SourceRaceRecord } from '../../src/schema';

const enFixture = readFileSync(
  fileURLToPath(new URL('../fixtures/hkaaa-contestlist-en.html', import.meta.url)),
  'utf8',
);
const tcFixture = readFileSync(
  fileURLToPath(new URL('../fixtures/hkaaa-contestlist-tc.html', import.meta.url)),
  'utf8',
);

const fixedNow = () => new Date('2026-12-25T08:00:00.000Z');

function createHkaaaClient(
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

function fixtureHandler(url: URL): { status: number; body: string } {
  if (url.toString() === HKAAA_EN_URL) {
    return { status: 200, body: enFixture };
  }
  if (url.toString() === HKAAA_TC_URL) {
    return { status: 200, body: tcFixture };
  }
  throw new Error(`Unexpected HKAAA request in unit test: ${url.toString()}`);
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

describe('fetchHkaaaRaces', () => {
  it('parses bilingual Next.js Flight contest pages into schema-valid HK records', async () => {
    const { client, requests, sleeps } = createHkaaaClient(fixtureHandler);

    const records = await fetchHkaaaRaces({ client, now: fixedNow });

    expect(requests).toEqual([HKAAA_EN_URL, HKAAA_TC_URL]);
    expect(sleeps).toEqual([2000]);
    expect(records).toHaveLength(6);

    for (const record of records) {
      expect(sourceRaceRecordSchema.parse(record)).toEqual(record);
      expect(record.region).toBe('hk');
      expect(record.countryCode).toBe('HK');
      expect(record.city).toEqual({ en: 'Hong Kong', 'zh-HK': '香港' });
      expect(record.series).toEqual(['hkaaa']);
      expect(record.registration).toEqual({ status: 'unknown' });
      expect(record.provenance).toEqual({
        sources: ['hkaaa'],
        lastVerifiedAt: '2026-12-25',
        hasManualOverride: false,
      });
      expect(record.name['zh-HK']?.length).toBeGreaterThan(0);
      expect(record.endDate).toBeUndefined();
    }

    const halfMarathon = findByEnglishName(
      records,
      'ASICS Hong Kong Half-Marathon Championships 2026',
    );
    expect(halfMarathon).toMatchObject({
      id: 'asics-hong-kong-half-marathon-championships-2026',
      name: {
        en: 'ASICS Hong Kong Half-Marathon Championships 2026',
        'zh-HK': 'ASICS 香港半馬拉松錦標賽 2026',
      },
      discipline: 'road',
      startDate: '2026-12-13',
      categories: [{ name: { en: 'Half-Marathon' }, distanceKm: 21.1 }],
      officialUrl: 'https://hkaaa.com/en/contest/ahm26',
    });

    const trail = findByEnglishName(records, 'Hong Kong Trail Championships 2027');
    expect(trail).toMatchObject({
      id: 'hong-kong-trail-championships-2027',
      name: {
        en: 'Hong Kong Trail Championships 2027',
        'zh-HK': '香港山路錦標賽 2027',
      },
      discipline: 'trail',
      startDate: '2027-01-17',
      categories: [],
      officialUrl: HKAAA_EN_URL,
    });

    const crossCountry = findByEnglishName(
      records,
      'Hong Kong Cross Country Championships 2027',
    );
    expect(crossCountry).toMatchObject({
      name: { 'zh-HK': '香港越野跑錦標賽 2027' },
      discipline: 'trail',
      startDate: '2027-02-07',
      categories: [],
    });

    const marathon = findByEnglishName(records, 'Hong Kong Marathon Championships 2027');
    expect(marathon).toMatchObject({
      name: { 'zh-HK': '香港馬拉松錦標賽 2027' },
      discipline: 'road',
      startDate: '2027-02-14',
      categories: [{ name: { en: 'Marathon' }, distanceKm: 42.195 }],
      officialUrl: 'https://hkaaa.com/en/contest/mar27',
    });

    const tenK = findByEnglishName(records, 'Hong Kong 10K Road Race 2027');
    expect(tenK).toMatchObject({
      name: { 'zh-HK': '香港十公里路跑賽 2027' },
      discipline: 'road',
      startDate: '2027-03-14',
      categories: [{ name: { en: '10K' }, distanceKm: 10 }],
    });

    const communityRun = findByEnglishName(
      records,
      'Hong Kong Community Fun Run 2027',
    );
    expect(communityRun).toMatchObject({
      id: 'hong-kong-community-fun-run-2027',
      name: {
        en: 'Hong Kong Community Fun Run 2027',
        'zh-HK': '香港社區歡樂跑 2027',
      },
      discipline: 'road',
      startDate: '2027-04-04',
      categories: [],
      officialUrl: HKAAA_EN_URL,
    });

    const names = records.map((record) => record.name.en);
    expect(names).not.toContain('Hong Kong Track & Field Championships 2027');
    expect(names).not.toContain('Hong Kong Race Walking Championships 2027');
    expect(names).not.toContain('ASICS Hong Kong Half-Marathon Championships 2014');
    expect(records.map((record) => record.startDate)).toEqual([
      '2026-12-13',
      '2027-01-17',
      '2027-02-07',
      '2027-02-14',
      '2027-03-14',
      '2027-04-04',
    ]);
  });

  it('honors configurable minDate options when filtering historical archive rows', () => {
    const included = parseHkaaaContestPages(enFixture, tcFixture, '2026-12-25', {
      minDate: '2014-01-01',
    });
    expect(included).toHaveLength(7);
    const oldRecord = findByEnglishName(
      included,
      'ASICS Hong Kong Half-Marathon Championships 2014',
    );
    expect(oldRecord).toMatchObject({
      id: 'asics-hong-kong-half-marathon-championships-2014',
      name: { 'zh-HK': 'ASICS 香港半馬拉松錦標賽 2014' },
      discipline: 'road',
      startDate: '2014-12-14',
      series: ['hkaaa'],
    });

    const excluded = parseHkaaaContestPages(enFixture, tcFixture, '2026-12-25', {
      minDate: '2027-01-01',
    });
    expect(excluded).toHaveLength(5);
    expect(excluded.map((record) => record.name.en)).not.toContain(
      'ASICS Hong Kong Half-Marathon Championships 2026',
    );
  });

  it('supports plain unescaped JSON payloads if the Next.js markup changes', () => {
    const enContest = {
      id: '2001',
      code: 'PLN27',
      name: 'Plain JSON Road Race 2027',
      type: 1,
      type_name: 'Road Races',
      type_color: '#00a453',
      categy: 1,
      categy_name: 'Local Competition',
      categy_color: '',
      registration_date_from: '2027-06-06',
      registration_date_to: '2027-06-06',
      short_url: '',
    };
    const tcContest = {
      ...enContest,
      name: '純文字路跑賽 2027',
      type_name: '道路長跑賽',
    };
    const enHtml = `<html><body><script id="__NEXT_DATA__" type="application/json">${JSON.stringify({ contests: [enContest] })}</script></body></html>`;
    const tcHtml = `<html><body><script id="__NEXT_DATA__" type="application/json">${JSON.stringify({ contests: [tcContest] })}</script></body></html>`;

    const records = parseHkaaaContestPages(enHtml, tcHtml, '2026-12-25');

    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({
      id: 'plain-json-road-race-2027',
      name: { en: 'Plain JSON Road Race 2027', 'zh-HK': '純文字路跑賽 2027' },
      discipline: 'road',
      startDate: '2027-06-06',
      officialUrl: HKAAA_EN_URL,
    });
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
      const { client, requests, sleeps } = createHkaaaClient(() => response);

      const error = await fetchHkaaaRaces({ client, now: fixedNow }).catch(
        (caught: unknown) => caught,
      );

      expect(error).toBeInstanceOf(ComplianceBlockedError);
      expect((error as ComplianceBlockedError).status).toBe(expectedStatus);
      expect((error as ComplianceBlockedError).reason).toBe(expectedReason);
      expect(requests).toHaveLength(1);
      expect(sleeps).toEqual([]);
    },
  );

  it('fails closed with SourceParseError when page structure is broken', async () => {
    const brokenHtml = '<html><body><main><h1>Maintenance</h1></main></body></html>';

    for (const responses of [
      { en: brokenHtml, tc: brokenHtml },
      { en: enFixture, tc: brokenHtml },
    ]) {
      const { client } = createHkaaaClient((url) => ({
        status: 200,
        body: url.toString() === HKAAA_EN_URL ? responses.en : responses.tc,
      }));

      const error = await fetchHkaaaRaces({ client, now: fixedNow }).catch(
        (caught: unknown) => caught,
      );

      expect(error).toBeInstanceOf(SourceParseError);
      expect((error as SourceParseError).sourceId).toBe('hkaaa');
    }
  });
});
