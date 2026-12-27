import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import {
  AVOHK_RACES_URL,
  AVOHK_SERIES,
  AVOHK_SOURCE_ID,
  DEFAULT_AVOHK_MAX_POSTS,
  avohkConnector,
  fetchAvohkRaces,
  normalizeAvohkPostUrl,
  parseAvohkCategoryHtml,
  parseAvohkPostHtml,
} from '../../src/connectors/avohk';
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

const CATEGORY_FIXTURE = fixture('avohk-category.html');
const MIXED_CATEGORY_FIXTURE = fixture('avohk-category-mixed.html');
const CHINA_COAST_FIXTURE = fixture('avohk-post-china-coast-2027.html');
const RESERVOIR_FIXTURE = fixture('avohk-post-reservoir-series-2026.html');
const MALCOLM_FIXTURE = fixture('avohk-post-malcolm-phillips-2026.html');
const CLOSED_FIXTURE = fixture('avohk-post-status-closed.html');
const SOLD_OUT_FIXTURE = fixture('avohk-post-status-sold-out.html');
const UPCOMING_FIXTURE = fixture('avohk-post-status-upcoming.html');
const UNDATED_FIXTURE = fixture('avohk-post-undated.html');

const CHINA_COAST_URL =
  'https://avohk.org/index.php/2026/11/15/china-coast-marathon-2027-and-half-marathon-online-entry-live/';
const RESERVOIR_URL =
  'https://avohk.org/index.php/2026/09/13/2026-avohk-reservoir-series/';
const MALCOLM_URL =
  'https://avohk.org/index.php/2026/05/09/2026-malcolm-phillips-5km-age-graded-race/';
const CHINA_COAST_REGISTRATION_URL =
  'https://in.njuko.com/china-coast-marathon-andhalf-marathon-2027-1790859464018?currentPage=select-competition';
const RESERVOIR_REGISTRATION_URL =
  'https://in.njuko.com/avohk-reservoir-series-20261783926756080?currentPage=select-competition';

const fixedNow = () => new Date('2026-12-27T08:00:00.000Z');

type HandlerResult =
  | { status: number; body: string; headers?: Record<string, string> }
  | Error;

function createAvohkClient(
  handler: (url: URL, attemptIndex: number) => HandlerResult,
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

const POST_FIXTURES: Readonly<Record<string, string>> = {
  [CHINA_COAST_URL]: CHINA_COAST_FIXTURE,
  [RESERVOIR_URL]: RESERVOIR_FIXTURE,
  [MALCOLM_URL]: MALCOLM_FIXTURE,
};

function fixtureHandler(url: URL): HandlerResult {
  if (url.toString() === AVOHK_RACES_URL) {
    return {
      status: 200,
      body: CATEGORY_FIXTURE,
      headers: { 'content-type': 'text/html; charset=utf-8' },
    };
  }
  const body = POST_FIXTURES[url.toString()];
  if (body !== undefined) {
    return {
      status: 200,
      body,
      headers: { 'content-type': 'text/html; charset=utf-8' },
    };
  }
  return { status: 404, body: 'Not found' };
}

function postPage(
  title: string,
  bodyHtml: string,
  options: {
    containerClass?: 'entry-content' | 'cm-entry-summary';
    publishDate?: string;
  } = {},
): string {
  const containerClass = options.containerClass ?? 'cm-entry-summary';
  const publishDate = options.publishDate ?? '2026-12-01T09:00:00+08:00';
  return `<!DOCTYPE html>
<html lang="en-US">
<head><meta charset="UTF-8"><title>${title} &#8211; AVOHK</title></head>
<body>
<div id="cm-primary" class="cm-primary">
  <article class="post hentry category-avohk-races">
    <header class="cm-entry-header"><h1 class="cm-entry-title">${title}</h1></header>
    <div class="cm-below-entry-meta"><span class="cm-post-date"><time class="entry-date published updated" datetime="${publishDate}">December 1, 2026</time></span></div>
    <div class="${containerClass}">${bodyHtml}</div>
  </article>
</div>
</body>
</html>`;
}

function listingPage(entries: ReadonlyArray<{ url: string; title: string }>): string {
  const headings = entries
    .map(
      (entry) =>
        `<h2 class="cm-entry-title"><a href="${entry.url}">${entry.title}</a></h2>`,
    )
    .join('\n');
  return `<!DOCTYPE html><html><body><main>${headings}</main></body></html>`;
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

describe('avohkConnector constants and identity', () => {
  it('exposes the audited source constants and connector identity', () => {
    expect(AVOHK_SOURCE_ID).toBe('avohk');
    expect(AVOHK_RACES_URL).toBe(
      'https://avohk.org/index.php/category/avohk-races/',
    );
    expect(AVOHK_SERIES).toBe('avohk');
    expect(DEFAULT_AVOHK_MAX_POSTS).toBe(10);
    expect(avohkConnector.id).toBe('avohk');
    expect(avohkConnector.displayName).toBe('AVOHK');
    expect(avohkConnector.fetchRaces).toBe(fetchAvohkRaces);
  });
});

describe('normalizeAvohkPostUrl', () => {
  it('accepts AVOHK post URLs on avohk.org and www.avohk.org and canonicalizes the host', () => {
    expect(normalizeAvohkPostUrl(CHINA_COAST_URL)).toBe(CHINA_COAST_URL);
    expect(
      normalizeAvohkPostUrl(
        'https://www.avohk.org/index.php/2026/11/15/china-coast-marathon-2027-and-half-marathon-online-entry-live/',
      ),
    ).toBe(CHINA_COAST_URL);
  });

  it('rejects PDFs, uploads, external hosts, insecure URLs, login, and wp-admin paths', () => {
    for (const raw of [
      '',
      '/index.php/2026/11/15/relative-post/',
      'http://avohk.org/index.php/2026/11/15/post/',
      'https://evil.example/index.php/2026/11/15/post/',
      'https://avohk.org.evil.example/index.php/2026/11/15/post/',
      'https://user:pass@avohk.org/index.php/2026/11/15/post/',
      'https://avohk.org/wp-content/uploads/2026/10/entry-form.pdf',
      'https://avohk.org/wp-content/uploads/2026/10/photo.jpg',
      'https://avohk.org/index.php/2026/11/15/entry-form.pdf',
      'https://avohk.org/wp-admin/admin-ajax.php',
      'https://avohk.org/wp-login.php',
      'https://avohk.org/index.php/login/',
      'https://avohk.org/index.php/category/avohk-races/',
    ]) {
      expect(normalizeAvohkPostUrl(raw), raw).toBeUndefined();
    }
  });
});

describe('parseAvohkCategoryHtml', () => {
  it('extracts active race announcement links from recorded ColorMag article markup and skips result/photo recap posts', () => {
    const entries = parseAvohkCategoryHtml(CATEGORY_FIXTURE);

    expect(entries).toEqual([
      {
        url: CHINA_COAST_URL,
        title: 'China Coast Marathon 2027 AND Half Marathon – ONLINE ENTRY LIVE',
      },
      {
        url: RESERVOIR_URL,
        title:
          '2026 AVOHK’s 3 Race Reservoir Series – Online Entry is Live: 5 Year Masters Age Groups – Entry List Available',
      },
      {
        url: MALCOLM_URL,
        title: '2026 Malcolm Phillips 5km Age Graded Race',
      },
    ]);
  });

  it('skips result/photo/gallery/race-report/agm/committee/swimming/overseas posts and keeps main-heading race links', () => {
    const entries = parseAvohkCategoryHtml(MIXED_CATEGORY_FIXTURE);

    expect(entries).toEqual([
      {
        url: 'https://avohk.org/index.php/2027/01/10/spring-10k-2027-entry-now-open/',
        title: 'Spring 10K 2027 – Entry is Now Open',
      },
      {
        url: 'https://avohk.org/index.php/2027/02/01/autumn-half-marathon-2027-sign-up-now/',
        title: 'Autumn Half Marathon 2027 – Sign Up Now',
      },
    ]);
  });

  it('throws SourceParseError on empty or malformed category markup with no recognizable post links', () => {
    for (const html of [
      '',
      '<html><body><main><h1>Maintenance</h1></main></body></html>',
      '<html><body><main><h2><a href="https://avohk.org/wp-content/uploads/2026/10/form.pdf">Form</a></h2></main></body></html>',
      '<html><body><main><h2><a href="https://evil.example/post/">External</a></h2></main></body></html>',
    ]) {
      const error = (() => {
        try {
          parseAvohkCategoryHtml(html);
          return undefined;
        } catch (caught) {
          return caught;
        }
      })();
      expect(error).toBeInstanceOf(SourceParseError);
      expect((error as SourceParseError).sourceId).toBe('avohk');
    }
  });
});

describe('parseAvohkPostHtml', () => {
  it('parses the recorded China Coast Marathon 2027 post into a schema-valid HK road race using the body race date, not the publish date', () => {
    const record = parseAvohkPostHtml(
      CHINA_COAST_FIXTURE,
      CHINA_COAST_URL,
      '2026-12-27',
    );

    expect(record).not.toBeNull();
    expect(sourceRaceRecordSchema.parse(record)).toEqual(record);
    expect(record).toMatchObject({
      id: 'china-coast-marathon-2027-and-half-marathon-2027',
      name: { en: 'China Coast Marathon 2027 AND Half Marathon' },
      discipline: 'road',
      region: 'hk',
      countryCode: 'HK',
      city: { en: 'Hong Kong', 'zh-HK': '香港' },
      venue: { en: 'Sai Kung Country Park' },
      startDate: '2027-02-21',
      series: ['avohk'],
      categories: [
        { name: { en: 'Half Marathon' }, distanceKm: 21.0975 },
        { name: { en: 'Marathon' }, distanceKm: 42.195 },
      ],
      registration: {
        status: 'open',
        url: CHINA_COAST_REGISTRATION_URL,
      },
      officialUrl: CHINA_COAST_URL,
      provenance: {
        sources: ['avohk'],
        lastVerifiedAt: '2026-12-27',
        hasManualOverride: false,
      },
    });
    expect(record?.endDate).toBeUndefined();
  });

  it('parses the recorded Reservoir Series announcement as a trail series with sorted distances, venue, cleaned title, and the real registration link', () => {
    const record = parseAvohkPostHtml(
      RESERVOIR_FIXTURE,
      RESERVOIR_URL,
      '2026-09-13',
    );

    expect(record).not.toBeNull();
    expect(sourceRaceRecordSchema.parse(record)).toEqual(record);
    expect(record).toMatchObject({
      name: { en: '2026 AVOHK’s 3 Race Reservoir Series' },
      discipline: 'trail',
      venue: { en: 'Aberdeen Reservoir' },
      startDate: '2026-09-26',
      series: ['avohk'],
      categories: [
        { name: { en: '7K' }, distanceKm: 7 },
        { name: { en: '11K' }, distanceKm: 11 },
        { name: { en: '12K' }, distanceKm: 12 },
      ],
      registration: {
        status: 'open',
        url: RESERVOIR_REGISTRATION_URL,
      },
      officialUrl: RESERVOIR_URL,
      provenance: {
        sources: ['avohk'],
        lastVerifiedAt: '2026-09-13',
        hasManualOverride: false,
      },
    });
    expect(record?.endDate).toBeUndefined();
  });

  it('maps closed, sold-out, and upcoming registration status fixtures accurately', () => {
    const closed = parseAvohkPostHtml(
      CLOSED_FIXTURE,
      'https://avohk.org/index.php/2026/12/01/china-coast-marathon-2028/',
      '2026-12-27',
    );
    expect(closed).toMatchObject({
      name: { en: 'China Coast Marathon 2028' },
      startDate: '2028-01-16',
      discipline: 'road',
      venue: { en: 'Sai Kung Country Park' },
      categories: [
        { name: { en: 'Half Marathon' }, distanceKm: 21.0975 },
        { name: { en: 'Marathon' }, distanceKm: 42.195 },
      ],
      registration: { status: 'closed' },
    });
    expect(closed?.registration.url).toBeUndefined();

    const soldOut = parseAvohkPostHtml(
      SOLD_OUT_FIXTURE,
      'https://avohk.org/index.php/2026/12/01/avohk-reservoir-series-2027/',
      '2026-12-27',
    );
    expect(soldOut).toMatchObject({
      name: { en: 'AVOHK Reservoir Series 2027' },
      startDate: '2027-03-14',
      discipline: 'trail',
      venue: { en: 'Aberdeen Reservoir' },
      categories: [{ name: { en: '12K' }, distanceKm: 12 }],
      registration: { status: 'sold_out' },
    });
    expect(soldOut?.registration.url).toBeUndefined();

    const upcoming = parseAvohkPostHtml(
      UPCOMING_FIXTURE,
      'https://avohk.org/index.php/2026/12/01/avohk-5k-series-2027/',
      '2026-12-27',
    );
    expect(upcoming).toMatchObject({
      name: { en: 'AVOHK 5K Series 2027' },
      startDate: '2027-05-15',
      discipline: 'road',
      venue: { en: 'Bowen Road' },
      categories: [{ name: { en: '5K' }, distanceKm: 5 }],
      registration: { status: 'upcoming' },
    });
    expect(upcoming?.registration.url).toBeUndefined();
  });

  it('cleans status announcement title suffixes before building the race name', () => {
    const cases: ReadonlyArray<{
      title: string;
      expectedName: string;
      expectedStatus: 'open' | 'unknown';
    }> = [
      {
        title: 'China Coast Marathon 2027 AND Half Marathon – ONLINE ENTRY LIVE',
        expectedName: 'China Coast Marathon 2027 AND Half Marathon',
        expectedStatus: 'open',
      },
      {
        title: 'AVOHK 5K Series 2027 - Online Entry is Live',
        expectedName: 'AVOHK 5K Series 2027',
        expectedStatus: 'open',
      },
      {
        title: 'AVOHK 5K Series 2027 – Entry is Now Open',
        expectedName: 'AVOHK 5K Series 2027',
        expectedStatus: 'open',
      },
      {
        title: 'AVOHK 5K Series 2027 – Sign Up Now',
        expectedName: 'AVOHK 5K Series 2027',
        expectedStatus: 'open',
      },
      {
        title:
          '2027 AVOHK’s 3 Race Reservoir Series – Online Entry is Live: 5 Year Masters Age Groups – Entry List Available',
        expectedName: '2027 AVOHK’s 3 Race Reservoir Series',
        expectedStatus: 'open',
      },
      {
        title: 'AVOHK 5K Series 2027 – Entry List Available',
        expectedName: 'AVOHK 5K Series 2027',
        expectedStatus: 'unknown',
      },
    ];

    cases.forEach((testCase, index) => {
      const postUrl = `https://avohk.org/index.php/2026/12/01/title-case-${index}/`;
      const html = postPage(
        testCase.title,
        '<p>The race will be held on Sunday 7th March 2027 at Bowen Road.</p>',
      );
      const record = parseAvohkPostHtml(html, postUrl, '2026-12-27', {
        minDate: '2026-12-01',
      });
      expect(record, testCase.title).not.toBeNull();
      expect(record?.name.en, testCase.title).toBe(testCase.expectedName);
      expect(record?.registration.status, testCase.title).toBe(
        testCase.expectedStatus,
      );
      if (testCase.expectedStatus === 'open') {
        expect(record?.registration.url, testCase.title).toBe(postUrl);
      }
    });
  });

  it('supports day-first, month-first, ISO, and multi-day range race dates in post bodies', () => {
    const cases: ReadonlyArray<{
      bodyText: string;
      startDate: string;
      endDate?: string;
    }> = [
      {
        bodyText: 'The race will be held on Sunday 21st Feb 2027.',
        startDate: '2027-02-21',
      },
      {
        bodyText: 'The race will be held on 21 February 2027.',
        startDate: '2027-02-21',
      },
      {
        bodyText: 'Join us on Feb 21, 2027 at Bowen Road.',
        startDate: '2027-02-21',
      },
      {
        bodyText: 'Race date: 2027-02-21. Start at 0800.',
        startDate: '2027-02-21',
      },
      {
        bodyText: 'The festival runs 20-21 February 2027.',
        startDate: '2027-02-20',
        endDate: '2027-02-21',
      },
      {
        bodyText: 'The trail weekend runs Feb 27 - Mar 1, 2027.',
        startDate: '2027-02-27',
        endDate: '2027-03-01',
      },
    ];

    cases.forEach((testCase, index) => {
      const postUrl = `https://avohk.org/index.php/2026/12/01/date-case-${index}/`;
      const html = postPage(
        `Date Case ${index} 2027`,
        `<p>${testCase.bodyText}</p>`,
        { containerClass: index % 2 === 0 ? 'entry-content' : 'cm-entry-summary' },
      );
      const record = parseAvohkPostHtml(html, postUrl, '2026-12-27');
      expect(record, testCase.bodyText).not.toBeNull();
      expect(record?.startDate, testCase.bodyText).toBe(testCase.startDate);
      expect(record?.endDate, testCase.bodyText).toBe(testCase.endDate);
    });
  });

  it('filters past races outside the 30-day grace window, keeping the boundary and multi-day ranges that end inside it', () => {
    const pastUrl = 'https://avohk.org/index.php/2026/11/01/past-race-2026/';
    const pastHtml = postPage(
      'Past Race 2026',
      '<p>The race was held on Thursday 26th November 2026.</p>',
    );
    expect(parseAvohkPostHtml(pastHtml, pastUrl, '2026-12-27')).toBeNull();

    const boundaryUrl = 'https://avohk.org/index.php/2026/11/01/boundary-race-2026/';
    const boundaryHtml = postPage(
      'Boundary Race 2026',
      '<p>The race was held on Friday 27th November 2026.</p>',
    );
    const boundary = parseAvohkPostHtml(boundaryHtml, boundaryUrl, '2026-12-27');
    expect(boundary?.startDate).toBe('2026-11-27');

    const rangeUrl = 'https://avohk.org/index.php/2026/11/01/grace-range-2026/';
    const rangeHtml = postPage(
      'Grace Range 2026',
      '<p>The two-day event runs 26-28 November 2026.</p>',
    );
    const range = parseAvohkPostHtml(rangeHtml, rangeUrl, '2026-12-27');
    expect(range).toMatchObject({
      startDate: '2026-11-26',
      endDate: '2026-11-28',
    });

    expect(
      parseAvohkPostHtml(MALCOLM_FIXTURE, MALCOLM_URL, '2026-12-27'),
    ).toBeNull();
  });

  it('ignores the WordPress publish date and returns null for undated or excluded posts', () => {
    expect(
      parseAvohkPostHtml(
        UNDATED_FIXTURE,
        'https://avohk.org/index.php/2026/12/04/avohk-5k-series-2027/',
        '2026-12-27',
      ),
    ).toBeNull();

    for (const [title, postUrl] of [
      [
        'Asia Masters Marathon Huangshan, China',
        'https://avohk.org/index.php/2026/10/25/asia-masters-marathon-huangshan-china/',
      ],
      [
        'AVOHK Swimming Gala 2027',
        'https://avohk.org/index.php/2026/10/24/avohk-swimming-gala-2027/',
      ],
      [
        '2026 AVOHK Reservoir Series – Race 3 – Results & Pictures',
        'https://avohk.org/index.php/2026/11/14/2026-avohk-reservoir-series-race-3-results/',
      ],
    ] as const) {
      const html = postPage(
        title,
        '<p>The event will be held on Sunday 21st Feb 2027.</p>',
      );
      expect(parseAvohkPostHtml(html, postUrl, '2026-12-28')).toBeNull();
    }
  });

  it('detects an active external registration link as open and ignores non-registration CTAs', () => {
    const registerUrl = 'https://register.example.com/spring-10k-2027?ref=avohk';
    const openHtml = postPage(
      'Spring 10K 2027',
      `<p>Join us on Sunday 21st Feb 2027 at Bowen Road.</p><p><a href="${registerUrl}">Register</a></p>`,
    );
    const openRecord = parseAvohkPostHtml(
      openHtml,
      'https://avohk.org/index.php/2026/12/01/spring-10k-2027/',
      '2026-12-27',
    );
    expect(openRecord).toMatchObject({
      name: { en: 'Spring 10K 2027' },
      discipline: 'road',
      venue: { en: 'Bowen Road' },
      categories: [{ name: { en: '10K' }, distanceKm: 10 }],
      registration: { status: 'open', url: registerUrl },
    });

    const unknownHtml = postPage(
      'Spring 10K 2027',
      '<p>Join us on Sunday 21st Feb 2027 at Bowen Road.</p><p><a href="https://avohk.org/wp-content/uploads/2026/12/info.pdf">Click here</a></p>',
    );
    const unknownRecord = parseAvohkPostHtml(
      unknownHtml,
      'https://avohk.org/index.php/2026/12/01/spring-10k-info/',
      '2026-12-27',
    );
    expect(unknownRecord).toMatchObject({
      registration: { status: 'unknown' },
    });
    expect(unknownRecord?.registration.url).toBeUndefined();
  });
});

describe('fetchAvohkRaces', () => {
  it('fetches the category listing then bounded candidate posts sequentially and emits schema-valid records', async () => {
    const { client, requests, sleeps } = createAvohkClient(fixtureHandler);

    const records = await fetchAvohkRaces({ client, now: fixedNow });

    expect(requests).toEqual([
      AVOHK_RACES_URL,
      CHINA_COAST_URL,
      RESERVOIR_URL,
      MALCOLM_URL,
    ]);
    expect(sleeps).toEqual([2000, 2000, 2000]);
    expect(records).toHaveLength(1);

    const record = records[0]!;
    expect(sourceRaceRecordSchema.parse(record)).toEqual(record);
    expect(record).toMatchObject({
      id: 'china-coast-marathon-2027-and-half-marathon-2027',
      name: { en: 'China Coast Marathon 2027 AND Half Marathon' },
      discipline: 'road',
      region: 'hk',
      countryCode: 'HK',
      city: { en: 'Hong Kong', 'zh-HK': '香港' },
      venue: { en: 'Sai Kung Country Park' },
      startDate: '2027-02-21',
      series: ['avohk'],
      categories: [
        { name: { en: 'Half Marathon' }, distanceKm: 21.0975 },
        { name: { en: 'Marathon' }, distanceKm: 42.195 },
      ],
      registration: {
        status: 'open',
        url: CHINA_COAST_REGISTRATION_URL,
      },
      officialUrl: CHINA_COAST_URL,
      provenance: {
        sources: ['avohk'],
        lastVerifiedAt: '2026-12-27',
        hasManualOverride: false,
      },
    });
  });

  it('bounds post detail fetches with maxPosts', async () => {
    const { client, requests } = createAvohkClient(fixtureHandler);

    const records = await fetchAvohkRaces(
      { client, now: fixedNow },
      { maxPosts: 1 },
    );

    expect(requests).toEqual([AVOHK_RACES_URL, CHINA_COAST_URL]);
    expect(records).toHaveLength(1);
    expect(records[0]?.name.en).toBe(
      'China Coast Marathon 2027 AND Half Marathon',
    );
  });

  it('disambiguates duplicate ids and sorts deterministically by startDate then id', async () => {
    const listing = listingPage([
      {
        url: 'https://avohk.org/index.php/2026/12/01/marathon-day-2027/',
        title: 'Marathon Day 2027',
      },
      {
        url: 'https://avohk.org/index.php/2026/12/02/marathon-day-2027-copy/',
        title: 'Marathon Day 2027',
      },
      {
        url: 'https://avohk.org/index.php/2026/12/03/early-10k-2027/',
        title: 'Early 10K 2027',
      },
    ]);
    const posts: Readonly<Record<string, string>> = {
      'https://avohk.org/index.php/2026/12/01/marathon-day-2027/': postPage(
        'Marathon Day 2027',
        '<p>The race will be held on Sunday 21st Feb 2027.</p>',
      ),
      'https://avohk.org/index.php/2026/12/02/marathon-day-2027-copy/': postPage(
        'Marathon Day 2027',
        '<p>The race will be held on Sunday 21st Feb 2027.</p>',
      ),
      'https://avohk.org/index.php/2026/12/03/early-10k-2027/': postPage(
        'Early 10K 2027',
        '<p>The race will be held on Sunday 10th Jan 2027.</p>',
      ),
    };
    const { client, requests } = createAvohkClient((url) => {
      if (url.toString() === AVOHK_RACES_URL) {
        return { status: 200, body: listing };
      }
      const body = posts[url.toString()];
      return body === undefined
        ? { status: 404, body: 'Not found' }
        : { status: 200, body };
    });

    const records = await fetchAvohkRaces({ client, now: fixedNow });

    expect(requests).toEqual([
      AVOHK_RACES_URL,
      'https://avohk.org/index.php/2026/12/01/marathon-day-2027/',
      'https://avohk.org/index.php/2026/12/02/marathon-day-2027-copy/',
      'https://avohk.org/index.php/2026/12/03/early-10k-2027/',
    ]);
    expect(records.map((record) => record.id)).toEqual([
      'early-10k-2027',
      'marathon-day-2027',
      'marathon-day-2027-2',
    ]);
    expect(records.map((record) => record.startDate)).toEqual([
      '2027-01-10',
      '2027-02-21',
      '2027-02-21',
    ]);
  });

  it('skips individual non-compliance post failures with a warning while continuing', async () => {
    const failUrl = 'https://avohk.org/index.php/2026/12/01/fail-race-2027/';
    const okUrl = 'https://avohk.org/index.php/2026/12/01/ok-race-2027/';
    const listing = listingPage([
      { url: failUrl, title: 'Fail Race 2027' },
      { url: okUrl, title: 'OK Race 2027' },
    ]);
    const { client, requests } = createAvohkClient((url) => {
      if (url.toString() === AVOHK_RACES_URL) {
        return { status: 200, body: listing };
      }
      if (url.toString() === failUrl) {
        return { status: 404, body: 'Not found' };
      }
      if (url.toString() === okUrl) {
        return {
          status: 200,
          body: postPage(
            'OK Race 2027',
            '<p>The race will be held on Sunday 21st Feb 2027.</p>',
          ),
        };
      }
      return { status: 404, body: 'Not found' };
    });
    const warnings: string[] = [];

    const records = await fetchAvohkRaces(
      { client, now: fixedNow },
      { warn: (message) => warnings.push(message) },
    );

    expect(requests).toEqual([AVOHK_RACES_URL, failUrl, okUrl]);
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain(failUrl);
    expect(records).toHaveLength(1);
    expect(records[0]?.name.en).toBe('OK Race 2027');
    expect(records[0]?.startDate).toBe('2027-02-21');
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
    'fails closed with ComplianceBlockedError on listing $label without retrying',
    async ({ response, expectedStatus, expectedReason }) => {
      const { client, requests, sleeps } = createAvohkClient(() => response);

      const error = await fetchAvohkRaces({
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

  it('propagates ComplianceBlockedError immediately from a post page', async () => {
    const { client, requests, sleeps } = createAvohkClient((url) => {
      if (url.toString() === CHINA_COAST_URL) {
        return { status: 403, body: 'Forbidden' };
      }
      return fixtureHandler(url);
    });

    const error = await fetchAvohkRaces({ client, now: fixedNow }).catch(
      (caught: unknown) => caught,
    );

    expect(error).toBeInstanceOf(ComplianceBlockedError);
    expect((error as ComplianceBlockedError).reason).toBe('http_403');
    expect(requests).toEqual([AVOHK_RACES_URL, CHINA_COAST_URL]);
    expect(sleeps).toEqual([2000]);
  });

  it('throws SourceParseError on malformed category listing markup', async () => {
    const { client, requests } = createAvohkClient(() => ({
      status: 200,
      body: '<html><body><main><h1>No upcoming races</h1></main></body></html>',
    }));

    const error = await fetchAvohkRaces({ client, now: fixedNow }).catch(
      (caught: unknown) => caught,
    );

    expect(error).toBeInstanceOf(SourceParseError);
    expect((error as SourceParseError).sourceId).toBe('avohk');
    expect(requests).toEqual([AVOHK_RACES_URL]);
  });

  it('keeps only the upcoming China Coast record from a multi-post fetch', async () => {
    const listing = listingPage([
      { url: CHINA_COAST_URL, title: 'China Coast Marathon 2027 AND Half Marathon – ONLINE ENTRY LIVE' },
      { url: RESERVOIR_URL, title: '2026 AVOHK’s 3 Race Reservoir Series – Online Entry is Live' },
      { url: MALCOLM_URL, title: '2026 Malcolm Phillips 5km Age Graded Race' },
    ]);
    const { client } = createAvohkClient((url) => {
      if (url.toString() === AVOHK_RACES_URL) {
        return { status: 200, body: listing };
      }
      return fixtureHandler(url);
    });

    const records = await fetchAvohkRaces({ client, now: fixedNow });

    expect(records).toHaveLength(1);
    expect(
      findByEnglishName(records, 'China Coast Marathon 2027 AND Half Marathon')
        .startDate,
    ).toBe('2027-02-21');
  });
});
