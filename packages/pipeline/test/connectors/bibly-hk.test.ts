import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import {
  BIBLY_HK_SOURCE_ID,
  BIBLY_HK_URL,
  biblyHkConnector,
  extractOfficialWebsiteUrl,
  fetchBiblyHkRaces,
  parseBiblyEventPageHtml,
  parseBiblyHkListingHtml,
} from '../../src/connectors/bibly-hk';
import { SourceParseError } from '../../src/connectors/errors';
import {
  ComplianceBlockedError,
  PoliteClient,
} from '../../src/http/polite-client';
import { sourceRaceRecordSchema, type SourceRaceRecord } from '../../src/schema';

function fixture(name: string): string {
  return readFileSync(
    fileURLToPath(new URL(`../fixtures/${name}`, import.meta.url)),
    'utf8',
  );
}

const LIST_FIXTURE = fixture('bibly-hk-list.html');

const EVENT_FIXTURES: Readonly<Record<string, string>> = {
  'https://bibly.run/events/king-of-the-hills-lantau-2027': fixture(
    'bibly-hk-event-king-of-the-hills-lantau-2027.html',
  ),
  'https://bibly.run/events/gammon-china-coast-marathon-2026': fixture(
    'bibly-hk-event-gammon-china-coast-marathon-2026.html',
  ),
  'https://bibly.run/events/tai-po-half-marathon-2026': fixture(
    'bibly-hk-event-tai-po-half-marathon-2026.html',
  ),
  'https://bibly.run/events/2027-lantau-50': fixture(
    'bibly-hk-event-2027-lantau-50.html',
  ),
  'https://bibly.run/events/hyrox-hong-kong-2027': fixture(
    'bibly-hk-event-hyrox-hong-kong-2027.html',
  ),
  'https://bibly.run/events/harbour-half-marathon-2027': fixture(
    'bibly-hk-event-harbour-half-marathon-2027.html',
  ),
  'https://bibly.run/events/green-power-hike-2027': fixture(
    'bibly-hk-event-green-power-hike-2027.html',
  ),
  'https://bibly.run/events/cancelled-hong-kong-trail-2027': fixture(
    'bibly-hk-event-cancelled-hong-kong-trail-2027.html',
  ),
  'https://bibly.run/events/past-hong-kong-10k-2024': fixture(
    'bibly-hk-event-past-hong-kong-10k-2024.html',
  ),
};

const EXPECTED_DISCOVERED_URLS = [
  'https://bibly.run/events/king-of-the-hills-lantau-2027',
  'https://bibly.run/events/gammon-china-coast-marathon-2026',
  'https://bibly.run/events/tai-po-half-marathon-2026',
  'https://bibly.run/events/2027-lantau-50',
  'https://bibly.run/events/hyrox-hong-kong-2027',
  'https://bibly.run/events/harbour-half-marathon-2027',
  'https://bibly.run/events/cancelled-hong-kong-trail-2027',
  'https://bibly.run/events/past-hong-kong-10k-2024',
  'https://bibly.run/events/green-power-hike-2027',
];

const fixedNow = () => new Date('2026-12-27T08:00:00.000Z');

type HandlerResult =
  | { status: number; body: string; headers?: Record<string, string> }
  | Error;

function createBiblyClient(
  handler: (url: URL, attemptIndex: number) => HandlerResult,
  options: { maxRetries?: number } = {},
) {
  let currentTime = 0;
  const sleeps: number[] = [];
  const requests: string[] = [];

  const client = new PoliteClient({
    ...(options.maxRetries !== undefined ? { maxRetries: options.maxRetries } : {}),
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

function fixtureHandler(url: URL): HandlerResult {
  if (url.toString() === BIBLY_HK_URL) {
    return {
      status: 200,
      body: LIST_FIXTURE,
      headers: { 'content-type': 'text/html; charset=utf-8' },
    };
  }
  const body = EVENT_FIXTURES[url.toString()];
  if (body !== undefined) {
    return {
      status: 200,
      body,
      headers: { 'content-type': 'text/html; charset=utf-8' },
    };
  }
  return { status: 404, body: 'Not found' };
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

function sportsEventHtml(
  event: Record<string, unknown>,
  bodyHtml = '',
): string {
  const payload = {
    '@context': 'https://schema.org',
    '@type': 'SportsEvent',
    ...event,
  };
  return `<!DOCTYPE html><html><head><script type="application/ld+json">${JSON.stringify(
    payload,
  )}</script></head><body>${bodyHtml}</body></html>`;
}

function venueRecord(eventName: string): Record<string, unknown> {
  return {
    name: eventName,
    description: '10 Jan 2027 · 梅窩, HK. 14k. Race details and entry information on Bibly.',
    startDate: '2027-01-10',
    endDate: '2027-01-10',
    eventStatus: 'https://schema.org/EventScheduled',
    location: {
      '@type': 'Place',
      name: '梅窩, HK',
      address: {
        '@type': 'PostalAddress',
        addressLocality: '梅窩, HK',
        addressCountry: 'Hong Kong',
      },
    },
    url: 'https://bibly.run/events/venue-check-2027',
  };
}

function expectOnlyAllowedBiblyPaths(requests: readonly string[]): void {
  for (const request of requests) {
    const url = new URL(request);
    expect(url.protocol).toBe('https:');
    expect(url.origin).toBe('https://bibly.run');
    const allowed =
      url.pathname === '/races/country/hong-kong' ||
      /^\/events\/[^/]+$/.test(url.pathname);
    expect(allowed).toBe(true);
    expect(url.pathname.startsWith('/api/')).toBe(false);
    expect(url.pathname === '/account').toBe(false);
    expect(url.pathname.startsWith('/auth')).toBe(false);
    expect(url.pathname.startsWith('/organiser')).toBe(false);
    expect(url.pathname.startsWith('/receipt')).toBe(false);
  }
}

describe('biblyHkConnector', () => {
  it('exposes the connector identity and fetch function', () => {
    expect(biblyHkConnector.id).toBe('bibly-hk');
    expect(biblyHkConnector.displayName).toBe('Bibly Hong Kong');
    expect(biblyHkConnector.fetchRaces).toBe(fetchBiblyHkRaces);
    expect(BIBLY_HK_SOURCE_ID).toBe('bibly-hk');
  });
});

describe('parseBiblyHkListingHtml', () => {
  it('discovers public HK events from ItemList JSON-LD plus anchor fallback, rejecting invalid origins and disallowed paths', () => {
    expect(parseBiblyHkListingHtml(LIST_FIXTURE)).toEqual(
      EXPECTED_DISCOVERED_URLS,
    );
  });

  it('falls back to /events/<slug> anchors when no ItemList JSON-LD is present', () => {
    const html = `<!DOCTYPE html><html><body>
      <a href="/events/autumn-trail-2027">Autumn Trail 2027</a>
      <a href="https://bibly.run/events/winter-10k-2027">Winter 10K 2027</a>
      <a href="/events/autumn-trail-2027">Duplicate</a>
      <a href="/account">Account</a>
      <a href="/api/events">API</a>
      <a href="https://evil.example/events/off-origin-2027">External</a>
      <a href="http://bibly.run/events/insecure-2027">Insecure</a>
    </body></html>`;
    expect(parseBiblyHkListingHtml(html)).toEqual([
      'https://bibly.run/events/autumn-trail-2027',
      'https://bibly.run/events/winter-10k-2027',
    ]);
  });

  it('throws SourceParseError on empty or broken listing markup', () => {
    for (const html of [
      '',
      '<html><body><main><h1>No races</h1></main></body></html>',
      '<html><head><script type="application/ld+json">{not valid json</script></head><body></body></html>',
      `<html><head><script type="application/ld+json">${JSON.stringify({
        '@context': 'https://schema.org',
        '@type': 'ItemList',
        itemListElement: [
          { '@type': 'ListItem', url: 'https://evil.example/events/fake-2027' },
          { '@type': 'ListItem', url: 'https://bibly.run/api/races' },
        ],
      })}</script></head><body></body></html>`,
    ]) {
      const error = (() => {
        try {
          parseBiblyHkListingHtml(html);
          return undefined;
        } catch (caught) {
          return caught;
        }
      })();
      expect(error).toBeInstanceOf(SourceParseError);
      expect((error as SourceParseError).sourceId).toBe('bibly-hk');
    }
  });
});

describe('fetchBiblyHkRaces', () => {
  it('parses recorded Bibly HK listing and event fixtures into schema-valid records', async () => {
    const { client, requests, sleeps } = createBiblyClient(fixtureHandler);

    const records = await fetchBiblyHkRaces({ client, now: fixedNow });

    expect(requests).toEqual([BIBLY_HK_URL, ...EXPECTED_DISCOVERED_URLS]);
    expectOnlyAllowedBiblyPaths(requests);
    expect(sleeps).toEqual(EXPECTED_DISCOVERED_URLS.map(() => 2000));
    expect(records).toHaveLength(7);

    for (const record of records) {
      expect(sourceRaceRecordSchema.parse(record)).toEqual(record);
      expect(record.region).toBe('hk');
      expect(record.countryCode).toBe('HK');
      expect(record.city).toEqual({ en: 'Hong Kong', 'zh-HK': '香港' });
      expect(record.series).toEqual([]);
      expect(record.provenance).toEqual({
        sources: ['bibly-hk'],
        lastVerifiedAt: '2026-12-27',
        hasManualOverride: false,
      });
    }

    expect(records.map((record) => record.id)).toEqual([
      'gammon-china-coast-marathon-2026',
      'tai-po-half-marathon-2026',
      '2027-lantau-50-2027',
      'king-of-the-hills-lantau-2027',
      'hyrox-hong-kong-2027',
      'green-power-hike-2027',
      'harbour-half-marathon-2027',
    ]);
    expect(records.map((record) => record.startDate)).toEqual([
      '2026-12-27',
      '2026-12-27',
      '2027-01-09',
      '2027-01-10',
      '2027-01-16',
      '2027-01-30',
      '2027-03-14',
    ]);

    const kingOfTheHills = findByEnglishName(
      records,
      'King of the Hills 山野之王 - Lantau',
    );
    expect(kingOfTheHills).toMatchObject({
      id: 'king-of-the-hills-lantau-2027',
      name: {
        en: 'King of the Hills 山野之王 - Lantau',
        'zh-HK': '山野之王',
      },
      discipline: 'trail',
      startDate: '2027-01-10',
      venue: { en: '梅窩, HK' },
      categories: [
        { name: { en: '14K' }, distanceKm: 14 },
        { name: { en: '35K' }, distanceKm: 35 },
      ],
      registration: { status: 'unknown' },
      officialUrl: 'https://bibly.run/events/king-of-the-hills-lantau-2027',
    });
    expect(kingOfTheHills.endDate).toBeUndefined();

    const gammon = findByEnglishName(records, 'Gammon China Coast Marathon 2026');
    expect(gammon).toMatchObject({
      id: 'gammon-china-coast-marathon-2026',
      discipline: 'road',
      startDate: '2026-12-27',
      categories: [],
      registration: { status: 'unknown' },
      officialUrl: 'https://bibly.run/events/gammon-china-coast-marathon-2026',
    });
    expect(gammon.name).toEqual({ en: 'Gammon China Coast Marathon 2026' });
    expect(gammon.venue).toBeUndefined();
    expect(gammon.endDate).toBeUndefined();

    const taiPo = findByEnglishName(records, 'Tai Po Half Marathon');
    expect(taiPo).toMatchObject({
      discipline: 'road',
      venue: { en: 'New Territories' },
      categories: [
        { name: { en: '1K' }, distanceKm: 1 },
        { name: { en: '3K' }, distanceKm: 3 },
        { name: { en: '10K' }, distanceKm: 10 },
        { name: { en: '21.1K' }, distanceKm: 21.1 },
      ],
    });
    expect(taiPo.endDate).toBeUndefined();

    const lantau50 = findByEnglishName(records, '2027 Lantau 50');
    expect(lantau50).toMatchObject({
      discipline: 'trail',
      venue: { en: 'Lantau, Hong Kong' },
      categories: [{ name: { en: '50K' }, distanceKm: 50 }],
    });
    expect(lantau50.name).toEqual({ en: '2027 Lantau 50' });
    expect(lantau50.endDate).toBeUndefined();

    const hyrox = findByEnglishName(records, 'HYROX Hong Kong 2027');
    expect(hyrox).toMatchObject({
      discipline: 'hyrox',
      startDate: '2027-01-16',
      endDate: '2027-01-17',
      venue: { en: 'AsiaWorld-Expo, HK' },
      categories: [],
      registration: {
        status: 'open',
        url: 'https://bibly.run/events/hyrox-hong-kong-2027',
      },
      officialUrl: 'https://bibly.run/events/hyrox-hong-kong-2027',
    });

    const greenPowerHike = findByEnglishName(records, 'Green Power Hike');
    expect(greenPowerHike).toMatchObject({
      discipline: 'trail',
      venue: { en: '港島徑, HK' },
      categories: [{ name: { en: '50K' }, distanceKm: 50 }],
      officialUrl: 'https://hike.greenpower.org.hk/eng/event-details',
    });

    const harbourHalf = findByEnglishName(records, 'Harbour Half Marathon 2027');
    expect(harbourHalf).toMatchObject({
      discipline: 'road',
      venue: { en: 'Central, Hong Kong' },
      categories: [
        { name: { en: 'Half Marathon' }, distanceKm: 21.0975 },
        { name: { en: '10K' }, distanceKm: 10 },
      ],
      registration: { status: 'unknown' },
    });
    expect(harbourHalf.endDate).toBeUndefined();

    const names = records.map((record) => record.name.en);
    expect(names).not.toContain('Hong Kong Trail Championship 2027');
    expect(names).not.toContain('Hong Kong 10K Road Race 2024');
  });

  it('infers road, trail, and hyrox disciplines from title and description keywords', () => {
    const cases: ReadonlyArray<{
      name: string;
      description: string;
      expected: 'road' | 'trail' | 'hyrox';
    }> = [
      {
        name: 'City 10K Road Race 2027',
        description: '10 Jan 2027 · Hong Kong. 10km. Race details and entry information on Bibly.',
        expected: 'road',
      },
      {
        name: 'Tai Mo Shan Trail 2027',
        description: '10 Jan 2027 · Hong Kong. 20k. Race details and entry information on Bibly.',
        expected: 'trail',
      },
      {
        name: 'New Year Mountain Race 2027',
        description: '10 Jan 2027 · Hong Kong. Race details and entry information on Bibly.',
        expected: 'trail',
      },
      {
        name: 'King of the Hills 2027',
        description: '10 Jan 2027 · Hong Kong. Race details and entry information on Bibly.',
        expected: 'trail',
      },
      {
        name: 'Green Power Hike 2027',
        description: '10 Jan 2027 · Hong Kong. Race details and entry information on Bibly.',
        expected: 'trail',
      },
      {
        name: 'Hong Kong Ultra 2027',
        description: '10 Jan 2027 · Hong Kong. Race details and entry information on Bibly.',
        expected: 'trail',
      },
      {
        name: 'Lantau Peak 2027',
        description: '10 Jan 2027 · Hong Kong. Race details and entry information on Bibly.',
        expected: 'trail',
      },
      {
        name: '2027 Lantau 50',
        description: '10 Jan 2027 · Hong Kong. Race details and entry information on Bibly.',
        expected: 'trail',
      },
      {
        name: 'Hong Kong 100 (HK100)',
        description: '10 Jan 2027 · Hong Kong. Race details and entry information on Bibly.',
        expected: 'trail',
      },
      {
        name: 'HK50 Race 2027',
        description: '10 Jan 2027 · Hong Kong. Race details and entry information on Bibly.',
        expected: 'trail',
      },
      {
        name: 'MacLehose Classic 2027',
        description: '10 Jan 2027 · Hong Kong. Race details and entry information on Bibly.',
        expected: 'trail',
      },
      {
        name: '山野之王 2027',
        description: '10 Jan 2027 · 香港. Race details and entry information on Bibly.',
        expected: 'trail',
      },
      {
        name: '香港越野賽 2027',
        description: '10 Jan 2027 · 香港. Race details and entry information on Bibly.',
        expected: 'trail',
      },
      {
        name: '行山節 2027',
        description: '10 Jan 2027 · 香港. Race details and entry information on Bibly.',
        expected: 'trail',
      },
      {
        name: 'Autumn Classic 2027',
        description: '10 Jan 2027 · Hong Kong. Trail 20k. Race details and entry information on Bibly.',
        expected: 'trail',
      },
      {
        name: 'AIA HYROX Hong Kong 2027',
        description: '10 Jan 2027 · Hong Kong. Race details and entry information on Bibly.',
        expected: 'hyrox',
      },
    ];

    cases.forEach((testCase, index) => {
      const html = sportsEventHtml({
        name: testCase.name,
        description: testCase.description,
        startDate: '2027-01-10',
        endDate: '2027-01-10',
        eventStatus: 'https://schema.org/EventScheduled',
        location: {
          '@type': 'Place',
          name: '香港',
          address: {
            '@type': 'PostalAddress',
            addressLocality: '香港',
            addressCountry: 'Hong Kong',
          },
        },
        url: `https://bibly.run/events/discipline-case-${index}-2027`,
      });
      const record = parseBiblyEventPageHtml(html, {
        verifiedAt: '2026-12-27',
      });
      expect(record, `case ${testCase.name}`).not.toBeNull();
      expect(record?.discipline, `case ${testCase.name}`).toBe(
        testCase.expected,
      );
    });
  });

  it('extracts structured distance categories from descriptions without copying editorial prose', () => {
    const cases: ReadonlyArray<{
      description: string;
      categories: ReadonlyArray<{ label: string; distanceKm: number }>;
    }> = [
      {
        description:
          '10 Jan 2027 · 梅窩, HK. 14k, 35k. Race details and entry information on Bibly.',
        categories: [
          { label: '14K', distanceKm: 14 },
          { label: '35K', distanceKm: 35 },
        ],
      },
      {
        description:
          '10 Jan 2027 · Lantau, Hong Kong. 50km. Race details and entry information on Bibly.',
        categories: [{ label: '50K', distanceKm: 50 }],
      },
      {
        description:
          '10 Jan 2027 · Hong Kong. Half Marathon, 10km. Race details and entry information on Bibly.',
        categories: [
          { label: 'Half Marathon', distanceKm: 21.0975 },
          { label: '10K', distanceKm: 10 },
        ],
      },
      {
        description:
          '10 Jan 2027 · Hong Kong. 21.1K, 42.195 km. Race details and entry information on Bibly.',
        categories: [
          { label: '21.1K', distanceKm: 21.1 },
          { label: '42.195K', distanceKm: 42.195 },
        ],
      },
      {
        description:
          '10 Jan 2027 · Hong Kong. A scenic harbour route with 10km option. Race details and entry information on Bibly.',
        categories: [{ label: '10K', distanceKm: 10 }],
      },
      {
        description: '14k, 35k',
        categories: [
          { label: '14K', distanceKm: 14 },
          { label: '35K', distanceKm: 35 },
        ],
      },
      {
        description:
          '10 Jan 2027 · Hong Kong. Half-Marathon, 10km. Race details and entry information on Bibly.',
        categories: [
          { label: 'Half Marathon', distanceKm: 21.0975 },
          { label: '10K', distanceKm: 10 },
        ],
      },
    ];

    cases.forEach((testCase, index) => {
      const html = sportsEventHtml({
        name: `Distance Case ${index} 2027`,
        description: testCase.description,
        startDate: '2027-01-10',
        location: {
          '@type': 'Place',
          name: 'Hong Kong',
          address: {
            '@type': 'PostalAddress',
            addressLocality: 'Hong Kong',
            addressCountry: 'Hong Kong',
          },
        },
        url: `https://bibly.run/events/distance-case-${index}-2027`,
      });
      const record = parseBiblyEventPageHtml(html, {
        verifiedAt: '2026-12-27',
      });
      expect(record).not.toBeNull();
      expect(record?.categories).toEqual(
        testCase.categories.map((category) => ({
          name: { en: category.label },
          distanceKm: category.distanceKm,
        })),
      );
      expect(JSON.stringify(record?.categories)).not.toContain('scenic');
    });
  });

  it('prefers structured page Distances metadata over description distances', () => {
    const html = sportsEventHtml(
      {
        name: 'Metadata Distances Race 2027',
        description:
          '10 Jan 2027 · Hong Kong. 10k. Race details and entry information on Bibly.',
        startDate: '2027-01-10',
        eventStatus: 'https://schema.org/EventScheduled',
        location: {
          '@type': 'Place',
          name: 'Hong Kong',
          address: {
            '@type': 'PostalAddress',
            addressLocality: 'Hong Kong',
            addressCountry: 'Hong Kong',
          },
        },
        url: 'https://bibly.run/events/metadata-distances-2027',
      },
      `<section>
        <h2>Distances</h2>
        <div class="space-y-3">
          <div><h3>Marathon</h3><span class="text-sm text-muted-foreground">42.195 km</span></div>
          <div><h3>Half</h3><span class="text-sm text-muted-foreground">21.0975 km</span></div>
        </div>
      </section>`,
    );

    const record = parseBiblyEventPageHtml(html, {
      verifiedAt: '2026-12-27',
    });

    expect(record?.categories).toEqual([
      { name: { en: 'Marathon' }, distanceKm: 42.195 },
      { name: { en: 'Half' }, distanceKm: 21.0975 },
    ]);
  });

  it('throws SourceParseError when an event page loses its SportsEvent JSON-LD or required fields', () => {
    for (const html of [
      '<html><body><main><h1>Race page</h1></main></body></html>',
      sportsEventHtml({
        name: 'Broken Date Race 2027',
        startDate: 'not-a-date',
        location: { '@type': 'Place', name: 'Hong Kong' },
        url: 'https://bibly.run/events/broken-date-race-2027',
      }),
    ]) {
      const error = (() => {
        try {
          parseBiblyEventPageHtml(html, { verifiedAt: '2026-12-27' });
          return undefined;
        } catch (caught) {
          return caught;
        }
      })();
      expect(error).toBeInstanceOf(SourceParseError);
      expect((error as SourceParseError).sourceId).toBe('bibly-hk');
    }
  });

  it('skips cancelled and past events and enforces the minDate grace window', () => {
    const cancelled = parseBiblyEventPageHtml(
      EVENT_FIXTURES['https://bibly.run/events/cancelled-hong-kong-trail-2027']!,
      { verifiedAt: '2026-12-27' },
    );
    expect(cancelled).toBeNull();

    const past = parseBiblyEventPageHtml(
      EVENT_FIXTURES['https://bibly.run/events/past-hong-kong-10k-2024']!,
      { verifiedAt: '2026-12-27' },
    );
    expect(past).toBeNull();

    const makeHtml = (startDate: string): string =>
      sportsEventHtml({
        name: `Grace Window Race ${startDate}`,
        description: `${startDate} · Hong Kong. 10k. Race details and entry information on Bibly.`,
        startDate,
        eventStatus: 'https://schema.org/EventScheduled',
        location: {
          '@type': 'Place',
          name: 'Hong Kong',
          address: {
            '@type': 'PostalAddress',
            addressLocality: 'Hong Kong',
            addressCountry: 'Hong Kong',
          },
        },
        url: `https://bibly.run/events/grace-window-${startDate}`,
      });

    expect(
      parseBiblyEventPageHtml(makeHtml('2026-11-27'), {
        verifiedAt: '2026-12-27',
      }),
    ).not.toBeNull();
    expect(
      parseBiblyEventPageHtml(makeHtml('2026-11-26'), {
        verifiedAt: '2026-12-27',
      }),
    ).toBeNull();
  });

  it('bounds event detail fetches with maxEvents', async () => {
    const { client, requests } = createBiblyClient(fixtureHandler);

    const records = await fetchBiblyHkRaces(
      { client, now: fixedNow },
      { maxEvents: 2 },
    );

    expect(requests).toEqual([
      BIBLY_HK_URL,
      'https://bibly.run/events/king-of-the-hills-lantau-2027',
      'https://bibly.run/events/gammon-china-coast-marathon-2026',
    ]);
    expect(records).toHaveLength(2);
  });

  it('enriches or emits embedded SportsEvent JSON-LD from the listing without refetching the event page', async () => {
    const embeddedUrl = 'https://bibly.run/events/embedded-road-race-2027';
    const listingHtml = `<!DOCTYPE html><html><head>
      <script type="application/ld+json">${JSON.stringify({
        '@context': 'https://schema.org',
        '@type': 'ItemList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, url: embeddedUrl },
        ],
      })}</script>
      <script type="application/ld+json">${JSON.stringify({
        '@context': 'https://schema.org',
        '@type': 'SportsEvent',
        name: 'Embedded Road Race 2027',
        description:
          '10 Jan 2027 · Hong Kong. 10km. Race details and entry information on Bibly.',
        startDate: '2027-01-10',
        endDate: '2027-01-10',
        eventStatus: 'https://schema.org/EventScheduled',
        location: {
          '@type': 'Place',
          name: 'Hong Kong',
          address: {
            '@type': 'PostalAddress',
            addressLocality: 'Hong Kong',
            addressCountry: 'Hong Kong',
          },
        },
        url: embeddedUrl,
      })}</script>
    </head><body></body></html>`;
    const { client, requests } = createBiblyClient((url) => {
      if (url.toString() === BIBLY_HK_URL) {
        return { status: 200, body: listingHtml };
      }
      throw new Error(`Unexpected event detail fetch: ${url.toString()}`);
    });

    const records = await fetchBiblyHkRaces({ client, now: fixedNow });

    expect(requests).toEqual([BIBLY_HK_URL]);
    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({
      id: 'embedded-road-race-2027',
      name: { en: 'Embedded Road Race 2027' },
      discipline: 'road',
      startDate: '2027-01-10',
      categories: [{ name: { en: '10K' }, distanceKm: 10 }],
      officialUrl: embeddedUrl,
    });
  });

  it('skips individual event page failures with a warning while continuing', async () => {
    const warnings: string[] = [];
    const failingUrl = 'https://bibly.run/events/tai-po-half-marathon-2026';
    const { client, requests } = createBiblyClient((url) =>
      url.toString() === failingUrl
        ? { status: 404, body: 'Not found' }
        : fixtureHandler(url),
    );

    const records = await fetchBiblyHkRaces(
      { client, now: fixedNow },
      { warn: (message) => warnings.push(message) },
    );

    expect(requests).toContain(failingUrl);
    expect(records.map((record) => record.name.en)).not.toContain(
      'Tai Po Half Marathon',
    );
    expect(records).toHaveLength(6);
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain(failingUrl);
  });

  it('never fetches disallowed paths even when they appear in listing markup', async () => {
    const maliciousListing = `<!DOCTYPE html><html><head>
      <script type="application/ld+json">${JSON.stringify({
        '@context': 'https://schema.org',
        '@type': 'ItemList',
        itemListElement: [
          { '@type': 'ListItem', url: 'https://bibly.run/api/races' },
          { '@type': 'ListItem', url: 'https://bibly.run/account' },
          { '@type': 'ListItem', url: 'https://bibly.run/auth/login' },
          { '@type': 'ListItem', url: 'https://bibly.run/organiser/events' },
          { '@type': 'ListItem', url: 'https://bibly.run/events/harbour-half-marathon-2027' },
        ],
      })}</script>
    </head><body>
      <a href="/api/races">API</a>
      <a href="/account">Account</a>
      <a href="/receipt/123">Receipt</a>
    </body></html>`;
    const disallowedPrefixes = [
      '/api/',
      '/account',
      '/auth',
      '/organiser',
      '/receipt',
    ];
    const { client, requests } = createBiblyClient((url) => {
      const path = url.pathname;
      if (
        disallowedPrefixes.some(
          (prefix) => path === prefix || path.startsWith(prefix),
        )
      ) {
        throw new Error(`Disallowed path requested: ${url.toString()}`);
      }
      if (url.toString() === BIBLY_HK_URL) {
        return { status: 200, body: maliciousListing };
      }
      if (
        url.toString() ===
        'https://bibly.run/events/harbour-half-marathon-2027'
      ) {
        return {
          status: 200,
          body: EVENT_FIXTURES[
            'https://bibly.run/events/harbour-half-marathon-2027'
          ]!,
        };
      }
      return { status: 404, body: 'Not found' };
    });

    const records = await fetchBiblyHkRaces({ client, now: fixedNow });

    expect(requests).toEqual([
      BIBLY_HK_URL,
      'https://bibly.run/events/harbour-half-marathon-2027',
    ]);
    expectOnlyAllowedBiblyPaths(requests);
    expect(records).toHaveLength(1);
  });

  it('parses registration status only from structured offers.availability', () => {
    const cases: ReadonlyArray<{
      offers?: unknown;
      bodyHtml?: string;
      expected: 'open' | 'sold_out' | 'closed' | 'unknown';
    }> = [
      {
        offers: [{ '@type': 'Offer', availability: 'https://schema.org/InStock' }],
        expected: 'open',
      },
      {
        offers: { '@type': 'Offer', availability: 'https://schema.org/SoldOut' },
        expected: 'sold_out',
      },
      {
        offers: [{ '@type': 'Offer', availability: 'https://schema.org/OutOfStock' }],
        expected: 'closed',
      },
      {
        offers: [
          { '@type': 'Offer', availability: 'https://schema.org/PreOrder' },
        ],
        expected: 'unknown',
      },
      {
        bodyHtml: '<p>Registration Open — entries available now</p>',
        expected: 'unknown',
      },
    ];

    cases.forEach((testCase, index) => {
      const html = sportsEventHtml(
        {
          name: `Offer Case ${index} 2027`,
          description:
            '10 Jan 2027 · Hong Kong. 10k. Race details and entry information on Bibly.',
          startDate: '2027-01-10',
          eventStatus: 'https://schema.org/EventScheduled',
          location: {
            '@type': 'Place',
            name: 'Hong Kong',
            address: {
              '@type': 'PostalAddress',
              addressLocality: 'Hong Kong',
              addressCountry: 'Hong Kong',
            },
          },
          ...(testCase.offers !== undefined ? { offers: testCase.offers } : {}),
          url: `https://bibly.run/events/offer-case-${index}-2027`,
        },
        testCase.bodyHtml ?? '',
      );
      const record = parseBiblyEventPageHtml(html, {
        verifiedAt: '2026-12-27',
      });
      expect(record?.registration).toEqual(
        testCase.expected === 'unknown'
          ? { status: 'unknown' }
          : {
              status: testCase.expected,
              url: `https://bibly.run/events/offer-case-${index}-2027`,
            },
      );
    });
  });

  it('extracts registration opensAt and closesAt from offers validFrom/validThrough', () => {
    const html = sportsEventHtml({
      name: 'Offer Window Race 2027',
      description:
        '10 Jan 2027 · Hong Kong. 10k. Race details and entry information on Bibly.',
      startDate: '2027-01-10',
      eventStatus: 'https://schema.org/EventScheduled',
      location: {
        '@type': 'Place',
        name: 'Hong Kong',
        address: {
          '@type': 'PostalAddress',
          addressLocality: 'Hong Kong',
          addressCountry: 'Hong Kong',
        },
      },
      offers: [
        {
          '@type': 'Offer',
          availability: 'https://schema.org/InStock',
          validFrom: '2026-10-01T09:00:00+08:00',
          validThrough: '2027-01-05T23:59:59+08:00',
        },
      ],
      url: 'https://bibly.run/events/offer-window-race-2027',
    });

    const record = parseBiblyEventPageHtml(html, { verifiedAt: '2026-12-27' });

    expect(record?.registration).toEqual({
      status: 'open',
      url: 'https://bibly.run/events/offer-window-race-2027',
      opensAt: '2026-10-01T09:00:00+08:00',
      closesAt: '2027-01-05T23:59:59+08:00',
    });
  });

  it('ignores script and style blocks when extracting organizer URLs and handling status', () => {
    const html = sportsEventHtml(
      {
        name: 'Script Noise Race 2027',
        description:
          '10 Jan 2027 · Hong Kong. 10k. Race details and entry information on Bibly.',
        startDate: '2027-01-10',
        eventStatus: 'https://schema.org/EventScheduled',
        location: {
          '@type': 'Place',
          name: 'Hong Kong',
          address: {
            '@type': 'PostalAddress',
            addressLocality: 'Hong Kong',
            addressCountry: 'Hong Kong',
          },
        },
        offers: [
          {
            '@type': 'Offer',
            availability: 'https://schema.org/InStock',
          },
        ],
        url: 'https://bibly.run/events/script-noise-race-2027',
      },
      `<script>
         const banner = '<a href="https://evil.example.org/script-race">Visit race website</a>';
         const copy = 'This event is handled by the organiser, not on Bibly.';
       </script>
       <style>
         /* <dt>Website</dt><dd><a href="https://style.example.org/race">https://style.example.org/race</a></dd> */
       </style>`,
    );

    expect(extractOfficialWebsiteUrl(html)).toBeUndefined();
    const record = parseBiblyEventPageHtml(html, { verifiedAt: '2026-12-27' });
    expect(record?.officialUrl).toBe(
      'https://bibly.run/events/script-noise-race-2027',
    );
    expect(record?.registration).toEqual({
      status: 'open',
      url: 'https://bibly.run/events/script-noise-race-2027',
    });
  });

  it('preserves an offers.url registration link when supplied', () => {
    const html = sportsEventHtml({
      name: 'Offer URL Race 2027',
      description:
        '10 Jan 2027 · Hong Kong. 10k. Race details and entry information on Bibly.',
      startDate: '2027-01-10',
      eventStatus: 'https://schema.org/EventScheduled',
      location: {
        '@type': 'Place',
        name: 'Hong Kong',
        address: {
          '@type': 'PostalAddress',
          addressLocality: 'Hong Kong',
          addressCountry: 'Hong Kong',
        },
      },
      offers: [
        {
          '@type': 'Offer',
          availability: 'https://schema.org/InStock',
          url: 'https://register.example.org/hk-10k-2027',
        },
      ],
      url: 'https://bibly.run/events/offer-url-race-2027',
    });

    const record = parseBiblyEventPageHtml(html, { verifiedAt: '2026-12-27' });

    expect(record?.registration).toEqual({
      status: 'open',
      url: 'https://register.example.org/hk-10k-2027',
    });
  });

  it('extracts an organizer official website URL while keeping the Bibly event slug', () => {
    const html = sportsEventHtml(
      {
        name: 'Organizer Hosted Race 2027',
        description:
          '10 Jan 2027 · Hong Kong. 10k. Race details and entry information on Bibly.',
        startDate: '2027-01-10',
        eventStatus: 'https://schema.org/EventScheduled',
        location: {
          '@type': 'Place',
          name: 'Hong Kong',
          address: {
            '@type': 'PostalAddress',
            addressLocality: 'Hong Kong',
            addressCountry: 'Hong Kong',
          },
        },
        url: 'https://bibly.run/events/organizer-hosted-race-2027',
      },
      `<a href="https://hike.greenpower.org.hk/eng/event-details" target="_blank" rel="noopener noreferrer">Visit race website</a>`,
    );

    const record = parseBiblyEventPageHtml(html, { verifiedAt: '2026-12-27' });

    expect(record).toMatchObject({
      id: 'organizer-hosted-race-2027',
      officialUrl: 'https://hike.greenpower.org.hk/eng/event-details',
      registration: { status: 'unknown' },
    });
  });

  it('keeps organiser-handled Registration Coming Soon stubs as unknown while extracting the organizer URL', () => {
    const phrases = [
      'This event is handled by the organiser, not on Bibly.',
      'Online registration on Bibly will be enabled once the organiser joins.',
    ];
    phrases.forEach((phrase, index) => {
      const eventUrl = `https://bibly.run/events/organizer-stub-${index}-2027`;
      const html = sportsEventHtml(
        {
          name: `Organizer Stub ${index} 2027`,
          description:
            '10 Jan 2027 · Hong Kong. 10k. Race details and entry information on Bibly.',
          startDate: '2027-01-10',
          eventStatus: 'https://schema.org/EventScheduled',
          location: {
            '@type': 'Place',
            name: 'Hong Kong',
            address: {
              '@type': 'PostalAddress',
              addressLocality: 'Hong Kong',
              addressCountry: 'Hong Kong',
            },
          },
          url: eventUrl,
        },
        `<p>${phrase}</p>
         <span aria-disabled="true">Registration Coming Soon</span>
         <a href="https://www.hk-trail-club.org/race" target="_blank">Visit official race website</a>`,
      );

      const record = parseBiblyEventPageHtml(html, { verifiedAt: '2026-12-27' });

      expect(record?.registration).toEqual({ status: 'unknown' });
      expect(record?.officialUrl).toBe('https://www.hk-trail-club.org/race');
    });
  });

  it('splits bilingual names, omits generic venues, and ignores invalid end dates', () => {
    const mixed = parseBiblyEventPageHtml(
      sportsEventHtml(venueRecord('King of the Hills 山野之王 - Lantau')),
      { verifiedAt: '2026-12-27' },
    );
    expect(mixed?.name).toEqual({
      en: 'King of the Hills 山野之王 - Lantau',
      'zh-HK': '山野之王',
    });
    expect(mixed?.venue).toEqual({ en: '梅窩, HK' });
    expect(mixed?.endDate).toBeUndefined();

    const pureChinese = parseBiblyEventPageHtml(
      sportsEventHtml({
        name: '香港越野賽 2027',
        description: '10 Jan 2027 · 香港. 25k. Race details and entry information on Bibly.',
        startDate: '2027-01-10',
        eventStatus: 'https://schema.org/EventScheduled',
        location: {
          '@type': 'Place',
          name: '香港',
          address: {
            '@type': 'PostalAddress',
            addressLocality: '香港',
            addressCountry: 'Hong Kong',
          },
        },
        url: 'https://bibly.run/events/hong-kong-trail-2027',
      }),
      { verifiedAt: '2026-12-27' },
    );
    expect(pureChinese?.name.en).toBe('香港越野賽 2027');
    expect(pureChinese?.name['zh-HK']).toContain('香港越野賽');
    expect(pureChinese?.venue).toBeUndefined();

    const genericVenue = parseBiblyEventPageHtml(
      sportsEventHtml({
        name: 'Generic Venue 10K 2027',
        description: '10 Jan 2027 · Hong Kong. 10k. Race details and entry information on Bibly.',
        startDate: '2027-01-10',
        endDate: '2027-01-09',
        eventStatus: 'https://schema.org/EventScheduled',
        location: {
          '@type': 'Place',
          name: 'Hong Kong',
          address: {
            '@type': 'PostalAddress',
            addressLocality: 'Hong Kong',
            addressCountry: 'Hong Kong',
          },
        },
        url: 'https://bibly.run/events/generic-venue-10k-2027',
      }),
      { verifiedAt: '2026-12-27' },
    );
    expect(genericVenue?.venue).toBeUndefined();
    expect(genericVenue?.endDate).toBeUndefined();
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
    {
      label: 'HTTP 503 Cloudflare challenge',
      response: {
        status: 503,
        body: '<html><head><title>Attention Required! | Cloudflare</title></head><body>cf-chl</body></html>',
      },
      expectedStatus: 503,
      expectedReason: 'waf_challenge',
    },
  ])(
    'fails closed with ComplianceBlockedError on listing $label without retrying',
    async ({ response, expectedStatus, expectedReason }) => {
      const { client, requests, sleeps } = createBiblyClient(() => response);

      const error = await fetchBiblyHkRaces({
        client,
        now: fixedNow,
      }).catch((caught: unknown) => caught);

      expect(error).toBeInstanceOf(ComplianceBlockedError);
      expect((error as ComplianceBlockedError).status).toBe(expectedStatus);
      expect((error as ComplianceBlockedError).reason).toBe(expectedReason);
      expect(requests).toHaveLength(1);
      expect(sleeps).toEqual([]);
    },
  );

  it('propagates ComplianceBlockedError immediately from an event detail page', async () => {
    const blockedUrl = 'https://bibly.run/events/gammon-china-coast-marathon-2026';
    const { client, requests, sleeps } = createBiblyClient((url) => {
      if (url.toString() === blockedUrl) {
        return { status: 403, body: 'Forbidden' };
      }
      return fixtureHandler(url);
    });

    const error = await fetchBiblyHkRaces({ client, now: fixedNow }).catch(
      (caught: unknown) => caught,
    );

    expect(error).toBeInstanceOf(ComplianceBlockedError);
    expect((error as ComplianceBlockedError).reason).toBe('http_403');
    expect(requests).toEqual([
      BIBLY_HK_URL,
      'https://bibly.run/events/king-of-the-hills-lantau-2027',
      blockedUrl,
    ]);
    expect(sleeps).toEqual([2000, 2000]);
  });

  it('extracts only valid external organizer website URLs and rejects social/CDN links', () => {
    const validHtml = `
      <a href="https://hike.greenpower.org.hk/eng/event-details" target="_blank" rel="noopener noreferrer">
        Visit race website <svg aria-hidden="true"></svg>
      </a>`;
    expect(extractOfficialWebsiteUrl(validHtml)).toBe(
      'https://hike.greenpower.org.hk/eng/event-details',
    );

    expect(
      extractOfficialWebsiteUrl(
        '<a href="https://example.org/event">Visit official race website</a>',
      ),
    ).toBe('https://example.org/event');

    expect(
      extractOfficialWebsiteUrl(
        '<dt>Website</dt><dd><a href="https://example.org/race">https://example.org/race</a></dd>',
      ),
    ).toBe('https://example.org/race');

    const rejectedHrefs = [
      'https://bibly.run/events/example-2027',
      'https://www.facebook.com/example',
      'https://instagram.com/example',
      'https://www.linkedin.com/company/example',
      'https://twitter.com/example',
      'https://x.com/example',
      'https://wa.me/85212345678',
      'https://whatsapp.com/channel/example',
      'https://checkout.stripe.com/pay/example',
      'https://cdn.prod.website-files.com/example.jpg',
      'https://abc.supabase.co/storage/v1/object/public/example.pdf',
      'https://fonts.googleapis.com/css',
      'https://www.gstatic.com/example.png',
      'https://cdn.example.com/image.jpg',
      'https://cdn.example.com/document.pdf',
      'http://example.org/race',
      'mailto:info@example.org',
      'javascript:alert(1)',
      '/relative/path',
    ];
    for (const href of rejectedHrefs) {
      const html = `<a href="${href}">Visit race website</a>`;
      expect(extractOfficialWebsiteUrl(html), href).toBeUndefined();
    }
  });

  it('preserves Bibly fallback when no valid organizer website link is present', () => {
    const html = sportsEventHtml(
      {
        name: 'Fallback Website Race 2027',
        description:
          '10 Jan 2027 · Hong Kong. 10k. Race details and entry information on Bibly.',
        startDate: '2027-01-10',
        eventStatus: 'https://schema.org/EventScheduled',
        location: {
          '@type': 'Place',
          name: 'Hong Kong',
          address: {
            '@type': 'PostalAddress',
            addressLocality: 'Hong Kong',
            addressCountry: 'Hong Kong',
          },
        },
        url: 'https://bibly.run/events/fallback-website-race-2027',
      },
      '<a href="https://www.facebook.com/example" target="_blank">Visit race website</a><a href="https://cdn.example.com/poster.pdf">Visit official race website</a>',
    );

    const record = parseBiblyEventPageHtml(html, { verifiedAt: '2026-12-27' });

    expect(record?.officialUrl).toBe(
      'https://bibly.run/events/fallback-website-race-2027',
    );
  });

  it('throws SourceParseError on empty or broken listing markup from the fetch', async () => {
    const { client, requests } = createBiblyClient(() => ({
      status: 200,
      body: '<html><body><main><h1>No upcoming races</h1></main></body></html>',
    }));

    const error = await fetchBiblyHkRaces({ client, now: fixedNow }).catch(
      (caught: unknown) => caught,
    );

    expect(error).toBeInstanceOf(SourceParseError);
    expect((error as SourceParseError).sourceId).toBe('bibly-hk');
    expect(requests).toEqual([BIBLY_HK_URL]);
  });
});
