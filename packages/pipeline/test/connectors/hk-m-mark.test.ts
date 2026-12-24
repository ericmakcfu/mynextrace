import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { fetchHkMMarkRaces } from '../../src/connectors/hk-m-mark';
import { SourceParseError } from '../../src/connectors/errors';
import { PoliteClient } from '../../src/http/polite-client';
import { sourceRaceRecordSchema, type SourceRaceRecord } from '../../src/schema';

const fixture = readFileSync(
  fileURLToPath(new URL('../fixtures/hk-m-mark.csv', import.meta.url)),
  'utf8',
);

const fixedNow = () => new Date('2026-12-25T08:00:00.000Z');

function createMmarkClient(responseBody: string | (() => { status: number; body: string })) {
  const requests: string[] = [];
  const client = new PoliteClient({
    fetch: async (input) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      requests.push(url);
      const result = typeof responseBody === 'function' ? responseBody() : { status: 200, body: responseBody };
      return new Response(result.body, { status: result.status });
    },
  });
  return { client, requests };
}

function findByEnglishName(records: readonly SourceRaceRecord[], name: string): SourceRaceRecord {
  const record = records.find((candidate) => candidate.name.en === name);
  if (record === undefined) {
    throw new Error(`Missing record named "${name}"`);
  }
  return record;
}

describe('fetchHkMMarkRaces', () => {
  it('parses BOM CSV with quoted commas, date ranges, and strict running/HYROX filtering', async () => {
    expect(fixture.startsWith('\uFEFF')).toBe(true);
    const { client, requests } = createMmarkClient(fixture);

    const records = await fetchHkMMarkRaces({ client, now: fixedNow });

    expect(requests).toEqual([
      'https://www.cstb.gov.hk/datagovhk/cstbdiv011/resource.csv',
    ]);
    expect(records).toHaveLength(6);

    for (const record of records) {
      expect(sourceRaceRecordSchema.parse(record)).toEqual(record);
      expect(record.region).toBe('hk');
      expect(record.countryCode).toBe('HK');
      expect(record.series).toEqual(['hk-m-mark']);
      expect(record.city).toEqual({ en: 'Hong Kong', 'zh-HK': '香港' });
      expect(record.categories).toEqual([]);
      expect(record.registration).toEqual({ status: 'unknown' });
      expect(record.provenance).toEqual({
        sources: ['hk-m-mark'],
        lastVerifiedAt: '2026-12-25',
        hasManualOverride: false,
      });
      expect(record.name.en.length).toBeGreaterThan(0);
      expect(record.name['zh-HK']?.length).toBeGreaterThan(0);
      expect(record.officialUrl.startsWith('https://')).toBe(true);
    }

    const marathon = findByEnglishName(records, 'Standard Chartered Hong Kong Marathon 2026');
    expect(marathon).toMatchObject({
      id: 'standard-chartered-hong-kong-marathon-2026',
      name: {
        en: 'Standard Chartered Hong Kong Marathon 2026',
        'zh-HK': '渣打香港馬拉松2026',
      },
      discipline: 'road',
      startDate: '2026-01-18',
      venue: {
        en: 'Covering public roads in HK Island, Kowloon and New Territories',
        'zh-HK': '覆蓋香港島、九龍和新界的公路',
      },
      officialUrl: 'https://www.hkmarathon.com',
    });
    expect(marathon.endDate).toBeUndefined();

    const hyrox = findByEnglishName(records, 'HYROX Hong Kong 2026');
    expect(hyrox).toMatchObject({
      discipline: 'hyrox',
      startDate: '2026-01-30',
      endDate: '2026-02-01',
      venue: {
        en: 'AsiaWorld-Expo, Chek Lap Kok',
        'zh-HK': '亞洲國際博覽館',
      },
      officialUrl: 'https://hyrox.com/event/hyrox-hong-kong/',
    });

    const trail100 = findByEnglishName(records, 'Hong Kong 100 Ultra Trail Race, 2026');
    expect(trail100).toMatchObject({
      id: 'hong-kong-100-ultra-trail-race-2026',
      name: {
        en: 'Hong Kong 100 Ultra Trail Race, 2026',
        'zh-HK': '香港100越野賽 2026',
      },
      discipline: 'trail',
      startDate: '2026-02-21',
      endDate: '2026-02-22',
      officialUrl: 'https://www.hk100ultra.com',
    });

    const trailChampionship = findByEnglishName(
      records,
      'Hong Kong Trail Championship, 2026',
    );
    expect(trailChampionship).toMatchObject({
      discipline: 'trail',
      startDate: '2026-09-24',
      endDate: '2026-10-06',
      officialUrl: 'https://trailchamp.example.org',
    });

    const halfMarathon = findByEnglishName(
      records,
      'Hong Kong Half Marathon, Road Race 2026',
    );
    expect(halfMarathon).toMatchObject({
      discipline: 'road',
      startDate: '2026-03-14',
      venue: { en: 'Central Waterfront, Hong Kong', 'zh-HK': '中環海濱' },
    });
    expect(halfMarathon.endDate).toBeUndefined();

    const tenK = findByEnglishName(records, 'Hong Kong 10K Road Race 2026');
    expect(tenK).toMatchObject({
      discipline: 'road',
      startDate: '2026-06-07',
      officialUrl: 'https://www.hk10k.example.hk',
    });

    const names = records.map((record) => record.name.en);
    expect(names).not.toContain('Bank of China Hong Kong Tennis Open 2026');
    expect(names).not.toContain('World Grand Prix 2026');
    expect(names).not.toContain('Longines Hong Kong International Horse Show 2026');
    expect(names).not.toContain('HSBC LIV Golf Hong Kong');
    expect(names).not.toContain('Hong Kong Open Badminton Championships 2026');
    expect(names).not.toContain('Hong Kong Esports Festival 2026');
  });

  it('rejects placeholder website values without a dot/TLD', async () => {
    const csv = [
      'date_en,date_tc,date_sc,event_name_en,event_name_tc,event_name_sc,venue_en,venue_tc,venue_sc,organizer_en,organizer_tc,organizer_sc,enquiry,website',
      '18/1/2026,18/1/2026,18/1/2026,Hong Kong TBC 10K Road Race 2026,香港待定十公里路跑賽 2026,香港待定十公里路跑赛 2026,Victoria Park,維多利亞公園,维多利亚公园,Organizer,主辦,主办,,TBC',
      '18/1/2026,18/1/2026,18/1/2026,Hong Kong NA 10K Road Race 2026,香港未有十公里路跑賽 2026,香港未有十公里路跑赛 2026,Victoria Park,維多利亞公園,维多利亚公园,Organizer,主辦,主办,,N/A',
      '18/1/2026,18/1/2026,18/1/2026,Hong Kong Dash 10K Road Race 2026,香港破折號十公里路跑賽 2026,香港破折号十公里路跑赛 2026,Victoria Park,維多利亞公園,维多利亚公园,Organizer,主辦,主办,,-',
      '18/1/2026,18/1/2026,18/1/2026,Hong Kong Real 10K Road Race 2026,香港真實十公里路跑賽 2026,香港真实十公里路跑赛 2026,Victoria Park,維多利亞公園,维多利亚公园,Organizer,主辦,主办,,https://real.example.hk',
    ].join('\n');
    const { client } = createMmarkClient(csv);

    const records = await fetchHkMMarkRaces({ client, now: fixedNow });

    expect(records).toHaveLength(1);
    expect(records[0]!.name.en).toBe('Hong Kong Real 10K Road Race 2026');
    expect(records[0]!.officialUrl).toBe('https://real.example.hk');
  });

  it('normalizes en-dash and em-dash range separators in dates', async () => {
    const csv = [
      'date_en,date_tc,date_sc,event_name_en,event_name_tc,event_name_sc,venue_en,venue_tc,venue_sc,organizer_en,organizer_tc,organizer_sc,enquiry,website',
      '30/1–1/2/2026,30/1–1/2/2026,30/1–1/2/2026,Hong Kong En Dash Trail 2026,香港長破折號越野賽 2026,香港长破折号越野赛 2026,Tai Mo Shan,大帽山,大帽山,Organizer,主辦,主办,,https://endash.example.hk',
      '24/9—6/10/2026,24/9—6/10/2026,24/9—6/10/2026,Hong Kong Em Dash Trail 2026,香港短破折號越野賽 2026,香港短破折号越野赛 2026,Tai Mo Shan,大帽山,大帽山,Organizer,主辦,主办,,https://emdash.example.hk',
    ].join('\n');
    const { client } = createMmarkClient(csv);

    const records = await fetchHkMMarkRaces({ client, now: fixedNow });

    expect(records).toHaveLength(2);
    const enDash = findByEnglishName(records, 'Hong Kong En Dash Trail 2026');
    expect(enDash.startDate).toBe('2026-01-30');
    expect(enDash.endDate).toBe('2026-02-01');
    const emDash = findByEnglishName(records, 'Hong Kong Em Dash Trail 2026');
    expect(emDash.startDate).toBe('2026-09-24');
    expect(emDash.endDate).toBe('2026-10-06');
  });

  it('fails closed with SourceParseError when required CSV columns are missing', async () => {
    const { client } = createMmarkClient('date_en,event_name_en\n18/1/2026,Some Race\n');

    const error = await fetchHkMMarkRaces({ client, now: fixedNow }).catch(
      (caught: unknown) => caught,
    );

    expect(error).toBeInstanceOf(SourceParseError);
    expect((error as SourceParseError).sourceId).toBe('hk-m-mark');
  });
});
