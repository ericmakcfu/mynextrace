import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { fetchHkmpRaces, parseHkmpScheduleHtml } from '../../src/connectors/hkmarathonpro';
import { SourceParseError } from '../../src/connectors/errors';
import {
  ComplianceBlockedError,
  PoliteClient,
} from '../../src/http/polite-client';
import { sourceRaceRecordSchema, type SourceRaceRecord } from '../../src/schema';

const fixtureBytes = readFileSync(
  fileURLToPath(new URL('../fixtures/hkmarathonpro.html', import.meta.url)),
);

const fixedNow = () => new Date('2026-12-25T08:00:00.000Z');

interface MockResult {
  status: number;
  body: string | Uint8Array;
  headers?: Record<string, string>;
}

function createHkmpClient(
  handler: (url: URL, attemptIndex: number) => MockResult | Error,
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
        typeof input === 'string'
          ? input
          : input instanceof URL
            ? input.toString()
            : input.url;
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

describe('fetchHkmpRaces', () => {
  it('parses the recorded Big5 HKMP schedule into upcoming bilingual road races', async () => {
    const { client, requests } = createHkmpClient(() => ({
      status: 200,
      body: new Uint8Array(fixtureBytes),
      headers: { 'content-type': 'text/html; charset=big5' },
    }));

    const records = await fetchHkmpRaces({ client, now: fixedNow });

    expect(requests).toEqual(['https://www.hkmarathonpro.com/']);
    expect(records).toHaveLength(2);

    for (const record of records) {
      expect(sourceRaceRecordSchema.parse(record)).toEqual(record);
      expect(record.discipline).toBe('road');
      expect(record.region).toBe('hk');
      expect(record.countryCode).toBe('HK');
      expect(record.city).toEqual({ en: 'Hong Kong', 'zh-HK': '香港' });
      expect(record.series).toEqual(['hkmp']);
      expect(record.registration).toEqual({ status: 'unknown' });
      expect(record.provenance).toEqual({
        sources: ['hkmarathonpro'],
        lastVerifiedAt: '2026-12-25',
        hasManualOverride: false,
      });
    }

    const shekMun = findByEnglishName(records, '17th PEGASUS Shek Mun 10K Race');
    expect(shekMun).toEqual({
      id: '17th-pegasus-shek-mun-10k-race-2026',
      name: {
        en: '17th PEGASUS Shek Mun 10K Race',
        'zh-HK': '第十七屆 PEGASUS 石門10公里賽',
      },
      discipline: 'road',
      region: 'hk',
      countryCode: 'HK',
      city: { en: 'Hong Kong', 'zh-HK': '香港' },
      startDate: '2026-12-06',
      series: ['hkmp'],
      categories: [
        {
          name: { en: '10K', 'zh-HK': '10公里' },
          distanceKm: 10,
        },
      ],
      registration: { status: 'unknown' },
      officialUrl: 'https://www.hkmarathonpro.com/',
      provenance: {
        sources: ['hkmarathonpro'],
        lastVerifiedAt: '2026-12-25',
        hasManualOverride: false,
      },
    });

    const shatin = findByEnglishName(
      records,
      'The 21.5th RMAC Shatin 10K Classic Riverside Race 2027',
    );
    expect(shatin).toMatchObject({
      id: 'the-21-5th-rmac-shatin-10k-classic-riverside-race-2027',
      name: {
        en: 'The 21.5th RMAC Shatin 10K Classic Riverside Race 2027',
        'zh-HK': 'RMAC 「沙田10K」河畔賽 2027 (第21.5屆)',
      },
      startDate: '2027-03-07',
      categories: [
        {
          name: { en: '10K' },
          distanceKm: 10,
        },
      ],
      officialUrl: 'https://go.fitz.hk/ST10K2027',
    });

    const englishNames = records.map((record) => record.name.en);
    expect(englishNames).not.toContain('The 23rd PEGASUS Tsuen Wan 10K —Super Summer Challenge Race');
    expect(englishNames).not.toContain('RMAC Gold Coast 15K 2026');
    expect(records.every((record) => record.officialUrl.startsWith('https://'))).toBe(true);
  });

  it('filters past races using the default 30-day grace window and explicit minDate', async () => {
    const { client } = createHkmpClient(() => ({
      status: 200,
      body: new Uint8Array(fixtureBytes),
      headers: { 'content-type': 'text/html; charset=big5' },
    }));

    const withinGrace = await fetchHkmpRaces({
      client,
      now: () => new Date('2026-11-07T08:00:00.000Z'),
    });
    expect(withinGrace.map((record) => record.startDate)).toEqual([
      '2026-11-08',
      '2026-12-06',
      '2027-03-07',
    ]);
    const goldCoast = findByEnglishName(withinGrace, 'RMAC Gold Coast 15K 2026');
    expect(goldCoast.categories).toEqual([
      {
        name: { en: '15K', 'zh-HK': '15公里' },
        distanceKm: 15,
      },
    ]);
    expect(goldCoast.officialUrl).toBe('https://www.hkmarathonpro.com/');

    const decoded = new TextDecoder('big5').decode(fixtureBytes);
    const afterJanuary = parseHkmpScheduleHtml(decoded, '2026-12-25', {
      minDate: '2027-01-01',
    });
    expect(afterJanuary.map((record) => record.startDate)).toEqual(['2027-03-07']);

    const allPast = parseHkmpScheduleHtml(decoded, '2026-12-25', {
      minDate: '2028-01-01',
    });
    expect(allPast).toEqual([]);
  });

  it('falls back cleanly for single-language names and infers half/20K/30K categories', () => {
    const html = `<!DOCTYPE html><html><body><table>
      <tr>
        <td><span class="dddddw">30-09-2027</span></td>
        <td><span class="Black_CHI_Race">香港半馬挑戰賽</span></td>
        <td><a href="https://example.org/race-details">比賽詳情 / Race Details</a></td>
      </tr>
      <tr>
        <td><span class="dddddw">15-10-2027</span></td>
        <td><span class="Black_ENG_Name">HK 20K &amp; 30K Night Run</span></td>
        <td>
          <a href="https://werun.hk/game/NIGHT/report">得獎名單 / Winner list</a>
          <a href="https://www.hkmarathonpro.com/Images/Receipt/night.pdf">收據 / Receipt</a>
        </td>
      </tr>
    </table></body></html>`;

    const records = parseHkmpScheduleHtml(html, '2026-12-25');

    expect(records).toHaveLength(2);
    for (const record of records) {
      expect(sourceRaceRecordSchema.parse(record)).toEqual(record);
    }

    const chineseOnly = findByEnglishName(records, '香港半馬挑戰賽');
    expect(chineseOnly.name).toEqual({
      en: '香港半馬挑戰賽',
      'zh-HK': '香港半馬挑戰賽',
    });
    expect(chineseOnly.categories).toEqual([
      {
        name: { en: 'Half Marathon', 'zh-HK': '半馬' },
        distanceKm: 21.0975,
      },
    ]);
    expect(chineseOnly.officialUrl).toBe('https://example.org/race-details');

    const englishOnly = findByEnglishName(records, 'HK 20K & 30K Night Run');
    expect(englishOnly.name).toEqual({ en: 'HK 20K & 30K Night Run' });
    expect(englishOnly.categories).toEqual([
      { name: { en: '20K' }, distanceKm: 20 },
      { name: { en: '30K' }, distanceKm: 30 },
    ]);
    expect(englishOnly.officialUrl).toBe('https://www.hkmarathonpro.com/');
  });

  it('falls back to the homepage when only PDF and percent-encoded Race Result links exist', () => {
    const html = `<!DOCTYPE html><html><body><table>
      <tr>
        <td><span class="dddddw">18-04-2027</span></td>
        <td><span class="Black_ENG_Name">HK PDF Only Road Race 2027</span></td>
        <td>
          <a href="Entry Form/2027/HK PDF Only_entry form.pdf">比賽詳情 / Race Details</a>
          <a href="Race%20Result/2027/HK%20PDF%20Only_summary.html">官方網站 / Official Website</a>
        </td>
      </tr>
    </table></body></html>`;

    const records = parseHkmpScheduleHtml(html, '2026-12-25');

    expect(records).toHaveLength(1);
    expect(records[0]!.name).toEqual({ en: 'HK PDF Only Road Race 2027' });
    expect(records[0]!.officialUrl).toBe('https://www.hkmarathonpro.com/');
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
      const { client, requests, sleeps } = createHkmpClient(() => response);

      const error = await fetchHkmpRaces({ client, now: fixedNow }).catch(
        (caught: unknown) => caught,
      );

      expect(error).toBeInstanceOf(ComplianceBlockedError);
      expect((error as ComplianceBlockedError).status).toBe(expectedStatus);
      expect((error as ComplianceBlockedError).reason).toBe(expectedReason);
      expect(requests).toHaveLength(1);
      expect(sleeps).toEqual([]);
    },
  );

  it('throws typed SourceParseError when no schedule dates exist in the HTML', () => {
    const error = (() => {
      try {
        parseHkmpScheduleHtml(
          '<html><body><main><h1>No upcoming races</h1></main></body></html>',
          '2026-12-25',
        );
        return undefined;
      } catch (caught: unknown) {
        return caught;
      }
    })();

    expect(error).toBeInstanceOf(SourceParseError);
    expect((error as SourceParseError).sourceId).toBe('hkmarathonpro');
  });
});
