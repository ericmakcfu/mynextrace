import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import {
  DEFAULT_RTS_MAX_EVENTS,
  RACERESULTS_ORIGIN,
  RTS_DISCOVERY_URL,
  RTS_SOURCE_ID,
  fetchRtsRaceresultsRaces,
  normalizeRaceresultsEventUrl,
  parseRaceresultsEventHtml,
  parseRtsDiscoveryHtml,
  rtsRaceresultsConnector,
} from '../../src/connectors/rts-raceresults';
import { SourceParseError } from '../../src/connectors/errors';
import {
  ComplianceBlockedError,
  PoliteClient,
} from '../../src/http/polite-client';
import {
  sourceRaceRecordSchema,
  type SourceRaceRecord,
} from '../../src/schema';

function fixture(name: string): string {
  return readFileSync(
    fileURLToPath(new URL(`../fixtures/${name}`, import.meta.url)),
    'utf8',
  );
}

const DISCOVERY_FIXTURE = fixture('rts-discovery.html');

const EVENT_FIXTURES: Readonly<Record<string, string>> = {
  'https://www.raceresults.com.hk/event/501': fixture(
    'rts-event-501-eastern-district.html',
  ),
  'https://www.raceresults.com.hk/event/502': fixture(
    'rts-event-502-cold-half.html',
  ),
  'https://www.raceresults.com.hk/event/495': fixture(
    'rts-event-495-four-trails-mini.html',
  ),
  'https://www.raceresults.com.hk/event/500': fixture(
    'rts-event-500-peak-runner.html',
  ),
  'https://www.raceresults.com.hk/event/490': fixture(
    'rts-event-490-victoria-162.html',
  ),
  'https://www.raceresults.com.hk/event/503': fixture(
    'rts-event-503-to-yung-shan.html',
  ),
  'https://www.raceresults.com.hk/event/480': fixture(
    'rts-event-480-past.html',
  ),
};

const EXPECTED_DISCOVERED_URLS = [
  'https://www.raceresults.com.hk/event/501',
  'https://www.raceresults.com.hk/event/502',
  'https://www.raceresults.com.hk/event/495',
  'https://www.raceresults.com.hk/event/500',
  'https://www.raceresults.com.hk/event/490',
  'https://www.raceresults.com.hk/event/503',
  'https://www.raceresults.com.hk/event/480',
];

const VERIFIED_AT = '2026-12-27';
const fixedNow = () => new Date('2026-12-27T08:00:00.000Z');

type HandlerResult =
  | { status: number; body: string; headers?: Record<string, string> }
  | Error;

function createRtsClient(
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
  if (url.toString() === RTS_DISCOVERY_URL) {
    return {
      status: 200,
      body: DISCOVERY_FIXTURE,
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

function parseFixture(name: string, eventUrl: string) {
  return parseRaceresultsEventHtml(fixture(name), eventUrl, VERIFIED_AT);
}

function expectOnlyAllowedRtsPaths(requests: readonly string[]): void {
  for (const request of requests) {
    const url = new URL(request);
    expect(url.protocol).toBe('https:');
    if (request === RTS_DISCOVERY_URL) {
      continue;
    }
    expect(url.origin).toBe(RACERESULTS_ORIGIN);
    expect(/^\/event\/[0-9]+$/.test(url.pathname)).toBe(true);
    expect(url.search).toBe('');
    expect(url.hash).toBe('');
    expect(url.pathname).not.toContain('/registration');
    expect(url.pathname.startsWith('/api/')).toBe(false);
    expect(url.pathname.startsWith('/results')).toBe(false);
    expect(url.pathname.startsWith('/profile')).toBe(false);
    expect(url.pathname.startsWith('/event/') && url.pathname.endsWith('/registration')).toBe(false);
  }
}

interface MinimalEventOptions {
  title?: string;
  dateCell?: string | null;
  venueCell?: string | null;
  roadCell?: string | null;
  cta?: string;
  body?: string;
}

function minimalEventHtml(options: MinimalEventOptions = {}): string {
  const title = options.title ?? 'Sample Race 2027';
  const dateCell =
    options.dateCell === undefined ? '10 January 2027' : options.dateCell;
  const cells: string[] = [];
  if (dateCell !== null) {
    cells.push(
      `<div class="col-sm-3"><table><tr><td class="eventpage-header-icon"><i class="fa fa-2x fa-calendar"></i></td><td class="eventpage-header-icontext">${dateCell}</td></tr></table></div>`,
    );
  }
  if (options.venueCell !== undefined && options.venueCell !== null) {
    cells.push(
      `<div class="col-sm-3"><table><tr><td class="eventpage-header-icon"><i class="fa fa-2x fa-map-marker"></i></td><td class="eventpage-header-icontext">${options.venueCell}</td></tr></table></div>`,
    );
  }
  if (options.roadCell !== undefined && options.roadCell !== null) {
    cells.push(
      `<div class="col-sm-3"><table><tr><td class="eventpage-header-icon"><i class="fa fa-2x fa-road"></i></td><td class="eventpage-header-icontext">${options.roadCell}</td></tr></table></div>`,
    );
  }
  const cta = options.cta ?? '';
  return `<!DOCTYPE html><html><head><meta charset="utf-8" /><title>Race Timing Solutions - ${title}</title></head><body><div id="mainBody"><section class="page-filter-bar"><div class="container"><div class="row">${cells.join('')}<div class="col-sm-3 col-6 text-end">${cta}</div></div></div></section>${options.body ?? ''}</div></body></html>`;
}

const EVENT_URL_123 = 'https://www.raceresults.com.hk/event/123';

describe('rtsRaceresultsConnector', () => {
  it('exposes the connector identity and fetch function', () => {
    expect(rtsRaceresultsConnector.id).toBe('rts-raceresults');
    expect(rtsRaceresultsConnector.displayName).toBe(
      'Race Timing Solutions / RaceResults HK',
    );
    expect(rtsRaceresultsConnector.fetchRaces).toBe(fetchRtsRaceresultsRaces);
    expect(RTS_SOURCE_ID).toBe('rts-raceresults');
    expect(RTS_DISCOVERY_URL).toBe('https://www.racetimingsolutions.com/');
    expect(RACERESULTS_ORIGIN).toBe('https://www.raceresults.com.hk');
    expect(DEFAULT_RTS_MAX_EVENTS).toBe(40);
  });
});

describe('normalizeRaceresultsEventUrl', () => {
  it('accepts only canonical public event overview URLs', () => {
    expect(
      normalizeRaceresultsEventUrl('https://raceresults.com.hk/event/501'),
    ).toBe('https://www.raceresults.com.hk/event/501');
    expect(
      normalizeRaceresultsEventUrl(
        'https://www.raceresults.com.hk/event/490',
      ),
    ).toBe('https://www.raceresults.com.hk/event/490');
    expect(
      normalizeRaceresultsEventUrl(
        'https://www.raceresults.com.hk/event/490/',
      ),
    ).toBe('https://www.raceresults.com.hk/event/490');
    expect(
      normalizeRaceresultsEventUrl('https://www.raceresults.com.hk/event/490'),
    ).toBe('https://www.raceresults.com.hk/event/490');
    expect(
      normalizeRaceresultsEventUrl('/event/501', RACERESULTS_ORIGIN),
    ).toBe('https://www.raceresults.com.hk/event/501');
  });

  it('rejects disallowed paths, hosts, query strings, fragments, credentials, and ports', () => {
    const rejected = [
      '',
      '   ',
      '/event/501',
      'http://www.raceresults.com.hk/event/501',
      'https://www.raceresults.com.hk/event/501/registration',
      'https://www.raceresults.com.hk/event/501/registration?invitation=',
      'https://www.raceresults.com.hk/event/490/registration?invitation=',
      'https://www.raceresults.com.hk/api/events',
      'https://www.raceresults.com.hk/results/certificate/1',
      'https://www.raceresults.com.hk/profile/me',
      'https://www.raceresults.com.hk/event/501?invitation=',
      'https://www.raceresults.com.hk/event/501#top',
      'https://user:pass@www.raceresults.com.hk/event/501',
      'https://www.raceresults.com.hk:443/event/501',
      'https://www.raceresults.com.hk/event/501/subpath',
      'https://www.raceresults.com.hk/event/abc',
      'https://raceresults.com.hk.evil.example/event/501',
      'https://evil.example/event/501',
      'https://results.racetimingsolutions.com/Results.aspx?CId=16387',
      'https://www.raceresults.com.hk/event/%35%30%31',
    ];
    for (const raw of rejected) {
      expect(normalizeRaceresultsEventUrl(raw), raw).toBeUndefined();
    }
    expect(
      normalizeRaceresultsEventUrl('/event/501', 'https://www.racetimingsolutions.com/'),
    ).toBeUndefined();
  });
});

describe('parseRtsDiscoveryHtml', () => {
  it('extracts canonical, deduplicated public event URLs in discovery order', () => {
    expect(parseRtsDiscoveryHtml(DISCOVERY_FIXTURE)).toEqual(
      EXPECTED_DISCOVERED_URLS,
    );
  });

  it('ignores disallowed links and deduplicates mixed www / bare-host URLs', () => {
    const html = `<!DOCTYPE html><html><body>
      <a href="https://raceresults.com.hk/event/10">Event 10</a>
      <a href="https://www.raceresults.com.hk/event/10">Duplicate</a>
      <a href="https://www.raceresults.com.hk/event/2/registration">Registration</a>
      <a href="https://www.raceresults.com.hk/api/events">API</a>
      <a href="https://www.raceresults.com.hk/event/3">Event 3</a>
      <a href="https://results.racetimingsolutions.com/Results.aspx">Results</a>
      <a href="http://www.raceresults.com.hk/event/4">Insecure</a>
    </body></html>`;
    expect(parseRtsDiscoveryHtml(html)).toEqual([
      'https://www.raceresults.com.hk/event/10',
      'https://www.raceresults.com.hk/event/3',
    ]);
  });

  it('throws SourceParseError on empty or malformed discovery markup', () => {
    for (const html of [
      '',
      '<html><body><main><h1>No upcoming events</h1></main></body></html>',
      '<html><body><a href="https://www.raceresults.com.hk/api/events">API</a><a href="https://www.raceresults.com.hk/event/501/registration">Registration</a><a href="https://evil.example/event/1">Evil</a></body></html>',
    ]) {
      const error = (() => {
        try {
          parseRtsDiscoveryHtml(html);
          return undefined;
        } catch (caught) {
          return caught;
        }
      })();
      expect(error).toBeInstanceOf(SourceParseError);
      expect((error as SourceParseError).sourceId).toBe('rts-raceresults');
    }
  });
});

describe('parseRaceresultsEventHtml', () => {
  it('parses open bilingual trail races with official websites and sorted categories', () => {
    const victoria = parseFixture(
      'rts-event-490-victoria-162.html',
      'https://www.raceresults.com.hk/event/490',
    );
    expect(victoria).not.toBeNull();
    expect(victoria).toMatchObject({
      id: '2027-victoria-162-2027',
      name: { en: '2027 Victoria 162' },
      discipline: 'trail',
      region: 'hk',
      countryCode: 'HK',
      city: { en: 'Hong Kong', 'zh-HK': '香港' },
      startDate: '2027-03-12',
      endDate: '2027-03-14',
      series: [],
      categories: [
        { name: { en: '25K' }, distanceKm: 25 },
        { name: { en: '51K' }, distanceKm: 51 },
        { name: { en: '57K' }, distanceKm: 57 },
        { name: { en: '81K' }, distanceKm: 81 },
        { name: { en: '163K' }, distanceKm: 163 },
        { name: { en: '164K' }, distanceKm: 164 },
      ],
      registration: {
        status: 'open',
        closesAt: '2027-02-13',
        url: 'https://www.raceresults.com.hk/event/490',
      },
      officialUrl: 'https://www.victoria162.hk/races',
      provenance: {
        sources: ['rts-raceresults'],
        lastVerifiedAt: '2026-12-27',
        hasManualOverride: false,
      },
    });
    expect(victoria?.name).toEqual({ en: '2027 Victoria 162' });
    expect(victoria?.venue).toBeUndefined();

    const fourTrails = parseFixture(
      'rts-event-495-four-trails-mini.html',
      'https://www.raceresults.com.hk/event/495',
    );
    expect(fourTrails).not.toBeNull();
    expect(fourTrails).toMatchObject({
      name: {
        en: 'FOUR Trails MINI 2027',
        'zh-HK': '迷你四徑 2027',
      },
      discipline: 'trail',
      startDate: '2027-01-31',
      endDate: '2027-04-25',
      categories: [],
      registration: {
        status: 'open',
        closesAt: '2027-04-18',
        url: 'https://www.raceresults.com.hk/event/495',
      },
      officialUrl: 'https://www.fourtrailsmini.com/en/home/',
    });
    expect(fourTrails?.venue).toBeUndefined();

    const toYungShan = parseFixture(
      'rts-event-503-to-yung-shan.html',
      'https://www.raceresults.com.hk/event/503',
    );
    expect(toYungShan).not.toBeNull();
    expect(toYungShan).toMatchObject({
      name: {
        en: '跑.決戰東洋山 2027',
        'zh-HK': '跑.決戰東洋山 2027',
      },
      discipline: 'trail',
      venue: { en: '東洋山', 'zh-HK': '東洋山' },
      startDate: '2027-02-21',
      categories: [
        { name: { en: '16K' }, distanceKm: 16 },
        { name: { en: '32K' }, distanceKm: 32 },
      ],
      registration: {
        status: 'open',
        closesAt: '2027-02-10',
        url: 'https://www.raceresults.com.hk/event/503',
      },
      officialUrl: 'https://starunhk.com/event-tysc-2027/',
    });
    expect(toYungShan?.endDate).toBeUndefined();
  });

  it('parses mixed EN + zh-HK titles and bilingual venues', () => {
    const peakRunner = parseFixture(
      'rts-event-500-peak-runner.html',
      'https://www.raceresults.com.hk/event/500',
    );
    expect(peakRunner).not.toBeNull();
    expect(peakRunner).toMatchObject({
      name: {
        en: 'Lions Clubs Peak Runner Emperio Shum Wan Shan 2027',
        'zh-HK': '獅子會高峰對決帝鋒沈雲山 2027',
      },
      discipline: 'trail',
      venue: { en: '觀塘', 'zh-HK': '觀塘' },
      startDate: '2027-01-30',
      categories: [{ name: { en: '2.6K' }, distanceKm: 2.6 }],
      registration: {
        status: 'open',
        closesAt: '2027-01-21',
        url: 'https://www.raceresults.com.hk/event/500',
      },
      officialUrl: 'https://www.thepeakrunner.com/',
    });
  });

  it('handles closing dates, organizer URLs, and partial category sold-out on an open event', () => {
    const eastern = parseFixture(
      'rts-event-501-eastern-district.html',
      'https://www.raceresults.com.hk/event/501',
    );
    expect(eastern).not.toBeNull();
    expect(eastern).toMatchObject({
      name: {
        en: '2026-27東區文化節：森活在東區-港島東郊野漫遊',
        'zh-HK': '2026-27東區文化節：森活在東區-港島東郊野漫遊',
      },
      discipline: 'trail',
      venue: { en: '港島東', 'zh-HK': '港島東' },
      startDate: '2027-01-10',
      categories: [
        { name: { en: '3K' }, distanceKm: 3 },
        { name: { en: '5K' }, distanceKm: 5 },
      ],
      registration: {
        status: 'open',
        closesAt: '2027-01-04',
        url: 'https://www.raceresults.com.hk/event/501',
      },
      officialUrl: 'https://www.easterncf.com/tc/event/2027/10012027',
    });
    expect(eastern?.endDate).toBeUndefined();
  });

  it('parses closed, sold-out, and upcoming states when no active CTA exists', () => {
    const closed = parseFixture(
      'rts-event-closed.html',
      'https://www.raceresults.com.hk/event/510',
    );
    expect(closed).toMatchObject({
      name: { en: 'Autumn Road Classic 2027' },
      discipline: 'road',
      venue: { en: 'Victoria Park' },
      startDate: '2027-10-10',
      categories: [
        { name: { en: '3K' }, distanceKm: 3 },
        { name: { en: '10K' }, distanceKm: 10 },
      ],
      registration: { status: 'closed', closesAt: '2027-09-20' },
      officialUrl: 'https://www.autumnroad.example.hk/race',
    });
    expect(closed?.registration.url).toBeUndefined();

    const soldOut = parseFixture(
      'rts-event-sold-out.html',
      'https://www.raceresults.com.hk/event/511',
    );
    expect(soldOut).toMatchObject({
      name: { en: 'Winter Trail Challenge 2027' },
      discipline: 'trail',
      venue: { en: 'Tai Mo Shan', 'zh-HK': '大帽山' },
      startDate: '2027-01-10',
      categories: [
        { name: { en: '10K' }, distanceKm: 10 },
        { name: { en: '21K' }, distanceKm: 21 },
      ],
      registration: { status: 'sold_out' },
      officialUrl: 'https://www.raceresults.com.hk/event/511',
    });
    expect(soldOut?.registration.url).toBeUndefined();

    const upcoming = parseFixture(
      'rts-event-upcoming.html',
      'https://www.raceresults.com.hk/event/512',
    );
    expect(upcoming).toMatchObject({
      name: { en: 'Spring Rivers Half Marathon 2027' },
      discipline: 'road',
      venue: { en: 'Sha Tin' },
      startDate: '2027-03-14',
      categories: [{ name: { en: '21.1K' }, distanceKm: 21.1 }],
      registration: { status: 'upcoming' },
      officialUrl: 'https://springrivers.example.hk',
    });
    expect(upcoming?.registration.url).toBeUndefined();
  });

  it('detects explicit status keywords and ignores non-status uses of "Full"', () => {
    const soldOutVariants: ReadonlyArray<{ body: string; expected: 'sold_out' }> = [
      { body: '<p>Sold out</p>', expected: 'sold_out' },
      { body: '<div class="status">Full</div>', expected: 'sold_out' },
      { body: '<span>額滿</span>', expected: 'sold_out' },
      { body: '<span>已滿額</span>', expected: 'sold_out' },
    ];
    for (const testCase of soldOutVariants) {
      const record = parseRaceresultsEventHtml(
        minimalEventHtml({ body: testCase.body }),
        EVENT_URL_123,
        VERIFIED_AT,
      );
      expect(record?.registration, testCase.body).toEqual({
        status: testCase.expected,
      });
    }

    const closedVariants: ReadonlyArray<string> = [
      '<p>Registration Closed</p>',
      '<p>Entries Closed</p>',
      '<p>已截止</p>',
      '<p>報名截止</p>',
    ];
    for (const body of closedVariants) {
      const record = parseRaceresultsEventHtml(
        minimalEventHtml({ body }),
        EVENT_URL_123,
        VERIFIED_AT,
      );
      expect(record?.registration, body).toEqual({ status: 'closed' });
    }

    const upcomingVariants: ReadonlyArray<string> = [
      '<p>Coming Soon</p>',
      '<p>Opening Soon</p>',
      '<p>即將開放</p>',
    ];
    for (const body of upcomingVariants) {
      const record = parseRaceresultsEventHtml(
        minimalEventHtml({ body }),
        EVENT_URL_123,
        VERIFIED_AT,
      );
      expect(record?.registration, body).toEqual({ status: 'upcoming' });
    }

    const unknown = parseRaceresultsEventHtml(
      minimalEventHtml({
        title: 'Full Marathon Road Race 2027',
        body: '<p>Full Marathon 全馬</p>',
      }),
      EVENT_URL_123,
      VERIFIED_AT,
    );
    expect(unknown?.registration).toEqual({ status: 'unknown' });
  });

  it('treats disabled or sold-out registration anchors as inactive CTAs', () => {
    const soldOutLink = parseRaceresultsEventHtml(
      minimalEventHtml({
        cta: '<a href="/event/123/registration?invitation=" class="btn btn-success">Sold out</a>',
        body: '<p>Sold out</p>',
      }),
      EVENT_URL_123,
      VERIFIED_AT,
    );
    expect(soldOutLink?.registration).toEqual({ status: 'sold_out' });

    const disabledLink = parseRaceresultsEventHtml(
      minimalEventHtml({
        cta: '<a href="/event/123/registration?invitation=" class="btn btn-success disabled" aria-disabled="true">Register Now</a>',
      }),
      EVENT_URL_123,
      VERIFIED_AT,
    );
    expect(disabledLink?.registration).toEqual({ status: 'unknown' });
  });

  it('parses explicit closing dates and marks expired registrations closed without an active CTA', () => {
    const expired = parseRaceresultsEventHtml(
      minimalEventHtml({
        title: 'Expired Registration Race 2027',
        dateCell: '14 March 2027',
        body: '<p>Registration closes 2026-12-01</p>',
      }),
      EVENT_URL_123,
      VERIFIED_AT,
    );
    expect(expired?.registration).toEqual({
      status: 'closed',
      closesAt: '2026-12-01',
    });

    const upcomingClose = parseRaceresultsEventHtml(
      minimalEventHtml({
        title: 'Future Deadline Race 2027',
        dateCell: '14 March 2027',
        body: '<p>Registration deadline: January 15, 2027</p>',
      }),
      EVENT_URL_123,
      VERIFIED_AT,
    );
    expect(upcomingClose?.registration).toEqual({
      status: 'unknown',
      closesAt: '2027-01-15',
    });

    const chineseDeadline = parseRaceresultsEventHtml(
      minimalEventHtml({
        title: 'Chinese Deadline Race 2027',
        dateCell: '14 March 2027',
        body: '<p>截止報名日期：2027年1月4日</p>',
      }),
      EVENT_URL_123,
      VERIFIED_AT,
    );
    expect(chineseDeadline?.registration).toEqual({
      status: 'unknown',
      closesAt: '2027-01-04',
    });

    const activeCtaDespiteExpiredDate = parseRaceresultsEventHtml(
      minimalEventHtml({
        title: 'Active CTA Race 2027',
        dateCell: '14 March 2027',
        cta: '<a href="/event/123/registration?invitation=" class="btn btn-success">Register Now</a>',
        body: '<p>Registration closes 2026-12-01</p>',
      }),
      EVENT_URL_123,
      VERIFIED_AT,
    );
    expect(activeCtaDespiteExpiredDate?.registration).toEqual({
      status: 'open',
      closesAt: '2026-12-01',
      url: EVENT_URL_123,
    });
  });

  it('extracts organizer official URLs and falls back to the overview URL', () => {
    const placeholders: ReadonlyArray<{ html: string; expected: string }> = [
      {
        html: minimalEventHtml({
          body: '<a href="https://organizer.example.hk/race" target="_blank">OFFICIAL WEBSITE</a>',
        }),
        expected: 'https://organizer.example.hk/race',
      },
      {
        html: minimalEventHtml({
          body: '<a href="https://organizer.example.hk/event" target="_blank">EVENT WEBSITE</a>',
        }),
        expected: 'https://organizer.example.hk/event',
      },
      {
        html: minimalEventHtml({
          body: '<p><strong>活動官網：</strong><a href="https://organizer.example.hk/tc">https://organizer.example.hk/tc</a></p>',
        }),
        expected: 'https://organizer.example.hk/tc',
      },
      {
        html: minimalEventHtml({
          body: '<a href="https://www.facebook.com/organizer" target="_blank">OFFICIAL WEBSITE</a>',
        }),
        expected: EVENT_URL_123,
      },
      {
        html: minimalEventHtml({
          body: '<a href="https://www.raceresults.com.hk/event/123" target="_blank">OFFICIAL WEBSITE</a>',
        }),
        expected: EVENT_URL_123,
      },
      {
        html: minimalEventHtml({
          body: '<a href="https://results.racetimingsolutions.com/Results.aspx" target="_blank">OFFICIAL WEBSITE</a>',
        }),
        expected: EVENT_URL_123,
      },
      {
        html: minimalEventHtml({
          body: '<a href="http://organizer.example.hk/insecure" target="_blank">OFFICIAL WEBSITE</a>',
        }),
        expected: EVENT_URL_123,
      },
      {
        html: minimalEventHtml({
          body: '<a href="https://www.facebook.com/organizer" target="_blank">OFFICIAL WEBSITE</a><a href="https://organizer.example.hk/real" target="_blank">EVENT WEBSITE</a>',
        }),
        expected: 'https://organizer.example.hk/real',
      },
    ];
    for (const testCase of placeholders) {
      const record = parseRaceresultsEventHtml(
        testCase.html,
        EVENT_URL_123,
        VERIFIED_AT,
      );
      expect(record?.officialUrl).toBe(testCase.expected);
    }
  });

  it('excludes non-running events while keeping running events that mention water stations or waterproof gear', () => {
    const coldHalf = parseFixture(
      'rts-event-502-cold-half.html',
      'https://www.raceresults.com.hk/event/502',
    );
    expect(coldHalf).toBeNull();

    const nonRunningCases: ReadonlyArray<{ title: string; body: string }> = [
      { title: 'Harbour Triathlon 2027', body: '' },
      { title: 'Beach Aquathlon 2027', body: '' },
      { title: 'Duathlon Cup 2027', body: '' },
      { title: 'Open Water Swim 2027', body: '' },
      { title: 'Marathon Swim 2027', body: '' },
      { title: 'Cycling Classic 2027', body: '' },
      { title: 'Kayak Race 2027', body: '' },
      { title: 'Dragon Boat Races 2027', body: '' },
      { title: 'Stand-Up Paddle Race 2027', body: '' },
      { title: 'SUP Challenge 2027', body: '' },
      { title: '海港游泳賽 2027', body: '' },
      { title: '三項鐵人賽 2027', body: '' },
      {
        title: 'Weekend Sports Festival 2027',
        body: '<p>Includes a 5km road race and a 1km open water swim.</p>',
      },
    ];
    for (const testCase of nonRunningCases) {
      const record = parseRaceresultsEventHtml(
        minimalEventHtml({
          title: testCase.title,
          body: testCase.body,
        }),
        EVENT_URL_123,
        VERIFIED_AT,
      );
      expect(record, testCase.title).toBeNull();
    }

    const roadWithWaterStation = parseRaceresultsEventHtml(
      minimalEventHtml({
        title: 'City Waterfront Road Race 2027',
        body: '<p>Water station every 2.5km. Bring a waterproof jacket. Flat road course.</p>',
      }),
      EVENT_URL_123,
      VERIFIED_AT,
    );
    expect(roadWithWaterStation).not.toBeNull();
    expect(roadWithWaterStation?.discipline).toBe('road');

    const trailWithWaterStation = parseRaceresultsEventHtml(
      minimalEventHtml({
        title: 'Mountain Trail Race 2027',
        body: '<p>Water station at the peak; waterproof layer required.</p>',
      }),
      EVENT_URL_123,
      VERIFIED_AT,
    );
    expect(trailWithWaterStation).not.toBeNull();
    expect(trailWithWaterStation?.discipline).toBe('trail');
  });

  it('parses single dates and date ranges across supported formats', () => {
    const cases: ReadonlyArray<{
      dateCell: string;
      expectedStart: string;
      expectedEnd?: string;
    }> = [
      {
        dateCell: 'Sunday <br /> 10 January 2027',
        expectedStart: '2027-01-10',
      },
      {
        dateCell: 'January 10, 2027',
        expectedStart: '2027-01-10',
      },
      {
        dateCell: '2027-01-10',
        expectedStart: '2027-01-10',
      },
      {
        dateCell: '2027年1月10日',
        expectedStart: '2027-01-10',
      },
      {
        dateCell: '12 March 2027 -<br /> 14 March 2027',
        expectedStart: '2027-03-12',
        expectedEnd: '2027-03-14',
      },
      {
        dateCell: '31 January 2027 - 25 April 2027',
        expectedStart: '2027-01-31',
        expectedEnd: '2027-04-25',
      },
      {
        dateCell: '12–14 March 2027',
        expectedStart: '2027-03-12',
        expectedEnd: '2027-03-14',
      },
    ];
    for (const testCase of cases) {
      const record = parseRaceresultsEventHtml(
        minimalEventHtml({
          title: 'Date Format Race 2027',
          dateCell: testCase.dateCell,
        }),
        EVENT_URL_123,
        VERIFIED_AT,
      );
      expect(record, testCase.dateCell).not.toBeNull();
      expect(record?.startDate, testCase.dateCell).toBe(testCase.expectedStart);
      expect(record?.endDate, testCase.dateCell).toBe(testCase.expectedEnd);
    }

    const undatedCases = [
      minimalEventHtml({ dateCell: null }),
      minimalEventHtml({ dateCell: 'Date to be confirmed' }),
    ];
    for (const html of undatedCases) {
      expect(parseRaceresultsEventHtml(html, EVENT_URL_123, VERIFIED_AT)).toBeNull();
    }
  });

  it('skips past events outside the grace window using the end date when present', () => {
    const past = parseFixture(
      'rts-event-480-past.html',
      'https://www.raceresults.com.hk/event/480',
    );
    expect(past).toBeNull();

    const boundaryBefore = parseRaceresultsEventHtml(
      minimalEventHtml({
        title: 'Grace Before Race 2027',
        dateCell: '26 November 2026',
      }),
      EVENT_URL_123,
      VERIFIED_AT,
    );
    expect(boundaryBefore).toBeNull();

    const boundaryInside = parseRaceresultsEventHtml(
      minimalEventHtml({
        title: 'Grace Inside Race 2027',
        dateCell: '27 November 2026',
      }),
      EVENT_URL_123,
      VERIFIED_AT,
    );
    expect(boundaryInside).not.toBeNull();

    const rangeEndingInsideGrace = parseRaceresultsEventHtml(
      minimalEventHtml({
        title: 'Grace Range Race 2027',
        dateCell: '20 November 2026 - 10 December 2026',
      }),
      EVENT_URL_123,
      VERIFIED_AT,
    );
    expect(rangeEndingInsideGrace).toMatchObject({
      startDate: '2026-11-20',
      endDate: '2026-12-10',
    });
  });

  it('splits pure English, pure zh-HK, and mixed titles and strips generic venues', () => {
    const english = parseRaceresultsEventHtml(
      minimalEventHtml({ title: 'Harbour 10K 2027' }),
      EVENT_URL_123,
      VERIFIED_AT,
    );
    expect(english?.name).toEqual({ en: 'Harbour 10K 2027' });

    const chinese = parseRaceresultsEventHtml(
      minimalEventHtml({ title: '香港越野賽 2027' }),
      EVENT_URL_123,
      VERIFIED_AT,
    );
    expect(chinese?.name).toEqual({
      en: '香港越野賽 2027',
      'zh-HK': '香港越野賽 2027',
    });

    const mixed = parseRaceresultsEventHtml(
      minimalEventHtml({ title: 'FOUR Trails MINI 迷你四徑 2027' }),
      EVENT_URL_123,
      VERIFIED_AT,
    );
    expect(mixed?.name).toEqual({
      en: 'FOUR Trails MINI 2027',
      'zh-HK': '迷你四徑 2027',
    });

    const genericVenues = parseRaceresultsEventHtml(
      minimalEventHtml({
        title: 'Generic Venue Race 2027',
        venueCell: 'Hong Kong',
      }),
      EVENT_URL_123,
      VERIFIED_AT,
    );
    expect(genericVenues?.venue).toBeUndefined();

    const genericChineseVenue = parseRaceresultsEventHtml(
      minimalEventHtml({
        title: 'Generic Chinese Venue Race 2027',
        venueCell: '香港 <br /> Hong Kong',
      }),
      EVENT_URL_123,
      VERIFIED_AT,
    );
    expect(genericChineseVenue?.venue).toBeUndefined();

    const mixedVenue = parseRaceresultsEventHtml(
      minimalEventHtml({
        title: 'Mixed Venue Race 2027',
        venueCell: 'Tai Mo Shan Rotary Park 大帽山扶輪公園 <br /> Hong Kong',
      }),
      EVENT_URL_123,
      VERIFIED_AT,
    );
    expect(mixedVenue?.venue).toEqual({
      en: 'Tai Mo Shan Rotary Park',
      'zh-HK': '大帽山扶輪公園',
    });
    expect(mixedVenue?.city).toEqual({ en: 'Hong Kong', 'zh-HK': '香港' });
    expect(mixedVenue?.region).toBe('hk');
    expect(mixedVenue?.countryCode).toBe('HK');
  });

  it('strips the title prefix and falls back to the panel heading when needed', () => {
    const fallbackHtml = `<!DOCTYPE html><html><head><meta charset="utf-8" /></head><body>
      <section class="page-filter-bar"><div class="container"><div class="row">
        <div class="col-sm-3"><table><tr><td class="eventpage-header-icon"><i class="fa fa-2x fa-calendar"></i></td><td class="eventpage-header-icontext">10 January 2027</td></tr></table></div>
        <div class="col-sm-3"><table><tr><td class="eventpage-header-icon"><i class="fa fa-2x fa-road"></i></td><td class="eventpage-header-icontext">10 km</td></tr></table></div>
      </div></div></section>
      <div class="panel-heading">Fallback Panel Race 2027</div>
    </body></html>`;
    const record = parseRaceresultsEventHtml(
      fallbackHtml,
      EVENT_URL_123,
      VERIFIED_AT,
    );
    expect(record?.name).toEqual({ en: 'Fallback Panel Race 2027' });
    expect(record?.categories).toEqual([
      { name: { en: '10K' }, distanceKm: 10 },
    ]);
  });

  it('parses numeric km categories sorted ascending and treats Multiple distances as empty', () => {
    const record = parseRaceresultsEventHtml(
      minimalEventHtml({
        title: 'Decimal Distance Race 2027',
        roadCell: '16.5 km, 5 km, 11.4 km, 5 km, 400 metres',
      }),
      EVENT_URL_123,
      VERIFIED_AT,
    );
    expect(record?.categories).toEqual([
      { name: { en: '5K' }, distanceKm: 5 },
      { name: { en: '11.4K' }, distanceKm: 11.4 },
      { name: { en: '16.5K' }, distanceKm: 16.5 },
    ]);

    const multiple = parseFixture(
      'rts-event-495-four-trails-mini.html',
      'https://www.raceresults.com.hk/event/495',
    );
    expect(multiple?.categories).toEqual([]);
  });

  it('infers trail discipline from audited cues and defaults to road', () => {
    const trailCues = [
      'Trail',
      'Mountain',
      'Peak',
      'Hills',
      'Lantau',
      'Tai Mo Shan',
      'Four Trails',
      'Country Park',
      'Ultra',
      '郊野',
      '越野',
      '山',
      '徑',
      '四徑',
    ];
    for (const [index, cue] of trailCues.entries()) {
      const record = parseRaceresultsEventHtml(
        minimalEventHtml({
          title: `Cue Case ${index} 2027`,
          body: `<p>${cue}</p>`,
        }),
        `https://www.raceresults.com.hk/event/${200 + index}`,
        VERIFIED_AT,
      );
      expect(record?.discipline, cue).toBe('trail');
    }

    const road = parseRaceresultsEventHtml(
      minimalEventHtml({
        title: 'City 10K Road Race 2027',
        body: '<p>Flat road race through the city streets.</p>',
      }),
      EVENT_URL_123,
      VERIFIED_AT,
    );
    expect(road?.discipline).toBe('road');
  });

  it('disambiguates duplicate ids with makeUniqueId and validates records with the schema', () => {
    const html = fixture('rts-event-490-victoria-162.html');
    const usedIds = new Set<string>();
    const first = parseRaceresultsEventHtml(
      html,
      'https://www.raceresults.com.hk/event/490',
      VERIFIED_AT,
      { usedIds },
    );
    const second = parseRaceresultsEventHtml(
      html,
      'https://www.raceresults.com.hk/event/491',
      VERIFIED_AT,
      { usedIds },
    );
    expect(first?.id).toBe('2027-victoria-162-2027');
    expect(second?.id).toBe('2027-victoria-162-2027-2');
    expect(sourceRaceRecordSchema.parse(first)).toEqual(first);
    expect(sourceRaceRecordSchema.parse(second)).toEqual(second);
  });

  it('throws SourceParseError for invalid event URLs or missing titles', () => {
    const invalidUrlError = (() => {
      try {
        parseRaceresultsEventHtml(
          minimalEventHtml(),
          'https://www.raceresults.com.hk/event/123/registration',
          VERIFIED_AT,
        );
        return undefined;
      } catch (caught) {
        return caught;
      }
    })();
    expect(invalidUrlError).toBeInstanceOf(SourceParseError);
    expect((invalidUrlError as SourceParseError).sourceId).toBe('rts-raceresults');

    const missingTitleError = (() => {
      try {
        parseRaceresultsEventHtml(
          '<html><head><title>Race Timing Solutions</title></head><body><p>No title</p></body></html>',
          EVENT_URL_123,
          VERIFIED_AT,
        );
        return undefined;
      } catch (caught) {
        return caught;
      }
    })();
    expect(missingTitleError).toBeInstanceOf(SourceParseError);
  });
});

describe('fetchRtsRaceresultsRaces', () => {
  it('fetches sequentially from the discovery page and returns sorted schema-valid records', async () => {
    const { client, requests, sleeps } = createRtsClient(fixtureHandler);

    const records = await fetchRtsRaceresultsRaces({
      client,
      now: fixedNow,
    });

    expect(requests).toEqual([
      RTS_DISCOVERY_URL,
      ...EXPECTED_DISCOVERED_URLS,
    ]);
    expectOnlyAllowedRtsPaths(requests);
    expect(sleeps).toEqual(
      Array.from({ length: EXPECTED_DISCOVERED_URLS.length - 1 }, () => 2000),
    );
    expect(records).toHaveLength(5);
    for (const record of records) {
      expect(sourceRaceRecordSchema.parse(record)).toEqual(record);
      expect(record.region).toBe('hk');
      expect(record.countryCode).toBe('HK');
      expect(record.city).toEqual({ en: 'Hong Kong', 'zh-HK': '香港' });
      expect(record.series).toEqual([]);
      expect(record.provenance).toEqual({
        sources: ['rts-raceresults'],
        lastVerifiedAt: '2026-12-27',
        hasManualOverride: false,
      });
    }

    expect(records.map((record) => record.startDate)).toEqual([
      '2027-01-10',
      '2027-01-30',
      '2027-01-31',
      '2027-02-21',
      '2027-03-12',
    ]);
    expect(records.map((record) => record.id)).toEqual([
      '2026-27-2027',
      'lions-clubs-peak-runner-emperio-shum-wan-shan-2027',
      'four-trails-mini-2027',
      'rts-raceresults-503',
      '2027-victoria-162-2027',
    ]);
    expect(records.map((record) => record.name.en)).not.toContain('The Cold Half 2027');
    expect(records.map((record) => record.name.en)).not.toContain(
      'Past Harbour 10K 2026',
    );
  });

  it('bounds sequential event fetches with maxEvents', async () => {
    const { client, requests } = createRtsClient(fixtureHandler);

    const records = await fetchRtsRaceresultsRaces(
      { client, now: fixedNow },
      { maxEvents: 2 },
    );

    expect(requests).toEqual([
      RTS_DISCOVERY_URL,
      'https://www.raceresults.com.hk/event/501',
      'https://www.raceresults.com.hk/event/502',
    ]);
    expect(records).toHaveLength(1);
    expect(records[0]?.name.en).toBe(
      '2026-27東區文化節：森活在東區-港島東郊野漫遊',
    );
  });

  it('sorts records by startDate then id when dates tie', async () => {
    const eventUrls = [
      'https://www.raceresults.com.hk/event/701',
      'https://www.raceresults.com.hk/event/702',
    ];
    const discoveryHtml = `<html><body><a href="${eventUrls[0]}">Zeta</a><a href="${eventUrls[1]}">Alpha</a></body></html>`;
    const zetaHtml = minimalEventHtml({
      title: 'Zeta Road Race 2027',
      dateCell: '10 January 2027',
    });
    const alphaHtml = minimalEventHtml({
      title: 'Alpha Road Race 2027',
      dateCell: '10 January 2027',
    });
    const { client, requests } = createRtsClient((url) => {
      if (url.toString() === RTS_DISCOVERY_URL) {
        return { status: 200, body: discoveryHtml };
      }
      if (url.toString() === eventUrls[0]) {
        return { status: 200, body: zetaHtml };
      }
      if (url.toString() === eventUrls[1]) {
        return { status: 200, body: alphaHtml };
      }
      return { status: 404, body: 'Not found' };
    });

    const records = await fetchRtsRaceresultsRaces({ client, now: fixedNow });

    expect(requests).toEqual([RTS_DISCOVERY_URL, ...eventUrls]);
    expect(records.map((record) => record.id)).toEqual([
      'alpha-road-race-2027',
      'zeta-road-race-2027',
    ]);
  });

  it('skips individual event page failures with a warning while continuing', async () => {
    const warnings: string[] = [];
    const failingUrl = 'https://www.raceresults.com.hk/event/500';
    const { client, requests } = createRtsClient((url) =>
      url.toString() === failingUrl
        ? { status: 404, body: 'Not found' }
        : fixtureHandler(url),
    );

    const records = await fetchRtsRaceresultsRaces(
      { client, now: fixedNow },
      { warn: (message) => warnings.push(message) },
    );

    expect(requests).toContain(failingUrl);
    expect(records).toHaveLength(4);
    expect(records.map((record) => record.name.en)).not.toContain(
      'Lions Clubs Peak Runner Emperio Shum Wan Shan 2027',
    );
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain(failingUrl);
  });

  it('never fetches disallowed paths even when they appear in discovery markup', async () => {
    const maliciousDiscovery = `<!DOCTYPE html><html><body>
      <a href="https://www.raceresults.com.hk/event/501/registration?invitation=">Registration</a>
      <a href="https://www.raceresults.com.hk/api/events">API</a>
      <a href="https://www.raceresults.com.hk/results/certificate/1">Result</a>
      <a href="https://www.raceresults.com.hk/profile/me">Profile</a>
      <a href="https://results.racetimingsolutions.com/Results.aspx">Results</a>
      <a href="https://www.raceresults.com.hk/event/495">FOUR Trails MINI</a>
    </body></html>`;
    const { client, requests } = createRtsClient((url) => {
      if (url.toString() === RTS_DISCOVERY_URL) {
        return { status: 200, body: maliciousDiscovery };
      }
      if (url.toString() === 'https://www.raceresults.com.hk/event/495') {
        return {
          status: 200,
          body: EVENT_FIXTURES['https://www.raceresults.com.hk/event/495']!,
        };
      }
      throw new Error(`Unexpected fetch: ${url.toString()}`);
    });

    const records = await fetchRtsRaceresultsRaces({ client, now: fixedNow });

    expect(requests).toEqual([
      RTS_DISCOVERY_URL,
      'https://www.raceresults.com.hk/event/495',
    ]);
    expectOnlyAllowedRtsPaths(requests);
    expect(records).toHaveLength(1);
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
    'fails closed with ComplianceBlockedError on discovery $label without retrying',
    async ({ response, expectedStatus, expectedReason }) => {
      const { client, requests, sleeps } = createRtsClient(() => response);

      const error = await fetchRtsRaceresultsRaces({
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

  it('propagates ComplianceBlockedError immediately from an event overview page', async () => {
    const blockedUrl = 'https://www.raceresults.com.hk/event/501';
    const { client, requests, sleeps } = createRtsClient((url) => {
      if (url.toString() === blockedUrl) {
        return { status: 403, body: 'Forbidden' };
      }
      return fixtureHandler(url);
    });

    const error = await fetchRtsRaceresultsRaces({
      client,
      now: fixedNow,
    }).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(ComplianceBlockedError);
    expect((error as ComplianceBlockedError).reason).toBe('http_403');
    expect(requests).toEqual([RTS_DISCOVERY_URL, blockedUrl]);
    expect(sleeps).toEqual([]);
  });

  it('throws SourceParseError on malformed discovery markup from the fetch', async () => {
    const { client, requests } = createRtsClient(() => ({
      status: 200,
      body: '<html><body><main><h1>No upcoming races</h1></main></body></html>',
    }));

    const error = await fetchRtsRaceresultsRaces({
      client,
      now: fixedNow,
    }).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(SourceParseError);
    expect((error as SourceParseError).sourceId).toBe('rts-raceresults');
    expect(requests).toEqual([RTS_DISCOVERY_URL]);
  });

  it('validates maxEvents and minDate options', async () => {
    const { client } = createRtsClient(fixtureHandler);
    await expect(
      fetchRtsRaceresultsRaces({ client, now: fixedNow }, { maxEvents: 0 }),
    ).rejects.toThrow(/maxEvents/);
    await expect(
      fetchRtsRaceresultsRaces(
        { client, now: fixedNow },
        { minDate: 'not-a-date' },
      ),
    ).rejects.toThrow(/minDate/);
  });

  it('respects an explicit minDate option', async () => {
    const { client } = createRtsClient(fixtureHandler);
    const records = await fetchRtsRaceresultsRaces(
      { client, now: fixedNow },
      { minDate: '2027-02-01' },
    );
    expect(records.map((record) => record.id)).toEqual([
      'four-trails-mini-2027',
      'rts-raceresults-503',
      '2027-victoria-162-2027',
    ]);
  });

  it('returns records that satisfy the shared schema type', async () => {
    const { client } = createRtsClient(fixtureHandler);
    const records: SourceRaceRecord[] = await fetchRtsRaceresultsRaces({
      client,
      now: fixedNow,
    });
    expect(records.length).toBeGreaterThan(0);
  });
});
