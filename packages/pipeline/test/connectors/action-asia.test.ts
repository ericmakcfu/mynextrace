import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import {
  ACTION_ASIA_POSTS_URL,
  extractActionAsiaRegistration,
  fetchActionAsiaRaces,
  parseActionAsiaPosts,
} from '../../src/connectors/action-asia';
import { SourceParseError } from '../../src/connectors/errors';
import {
  ComplianceBlockedError,
  PoliteClient,
} from '../../src/http/polite-client';
import { sourceRaceRecordSchema, type SourceRaceRecord } from '../../src/schema';

const fixture = readFileSync(
  fileURLToPath(new URL('../fixtures/action-asia-posts.json', import.meta.url)),
  'utf8',
);

const fixedNow = () => new Date('2026-12-25T08:00:00.000Z');

interface MockResult {
  status: number;
  body: string;
  headers?: Record<string, string>;
}

function createActionAsiaClient(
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

describe('fetchActionAsiaRaces', () => {
  it('requests the trimmed WordPress payload without the unused excerpt field', () => {
    expect(ACTION_ASIA_POSTS_URL).toBe(
      'https://actionasiaevents.com/wp-json/wp/v2/posts?per_page=50&_fields=id,link,slug,title,content',
    );
  });

  it('parses recorded WordPress posts into dated upcoming Hong Kong trail races only', async () => {
    const { client, requests } = createActionAsiaClient(() => ({
      status: 200,
      body: fixture,
      headers: { 'content-type': 'application/json; charset=UTF-8' },
    }));

    const records = await fetchActionAsiaRaces({ client, now: fixedNow });

    expect(requests).toEqual([ACTION_ASIA_POSTS_URL]);
    expect(records).toHaveLength(4);

    for (const record of records) {
      expect(sourceRaceRecordSchema.parse(record)).toEqual(record);
      expect(record.discipline).toBe('trail');
      expect(record.region).toBe('hk');
      expect(record.countryCode).toBe('HK');
      expect(record.city).toEqual({ en: 'Hong Kong', 'zh-HK': '香港' });
      expect(record.series).toEqual(['action-asia']);
      expect(record.registration).toEqual({ status: 'unknown' });
      expect(record.provenance).toEqual({
        sources: ['action-asia'],
        lastVerifiedAt: '2026-12-25',
        hasManualOverride: false,
      });
      expect(record.officialUrl.startsWith('https://actionasiaevents.com/')).toBe(true);
    }

    const saiKung = findByEnglishName(records, 'Sai Kung 50');
    expect(saiKung).toEqual({
      id: 'sai-kung-50-2026',
      name: { en: 'Sai Kung 50' },
      discipline: 'trail',
      region: 'hk',
      countryCode: 'HK',
      city: { en: 'Hong Kong', 'zh-HK': '香港' },
      startDate: '2026-12-06',
      series: ['action-asia'],
      categories: [
        { name: { en: '12K', 'zh-HK': '12公里' }, distanceKm: 12 },
        { name: { en: '22K', 'zh-HK': '22公里' }, distanceKm: 22 },
        { name: { en: '36K', 'zh-HK': '36公里' }, distanceKm: 36 },
        { name: { en: '54K', 'zh-HK': '54公里' }, distanceKm: 54 },
      ],
      registration: { status: 'unknown' },
      officialUrl: 'https://actionasiaevents.com/2026-sai-kung-50/',
      provenance: {
        sources: ['action-asia'],
        lastVerifiedAt: '2026-12-25',
        hasManualOverride: false,
      },
    });

    const lantau = findByEnglishName(records, 'Lantau 50 – Hong Kong');
    expect(lantau).toMatchObject({
      id: 'lantau-50-hong-kong-2027',
      startDate: '2027-01-09',
      categories: [
        { name: { en: '16K', 'zh-HK': '16公里' }, distanceKm: 16 },
        { name: { en: '27K', 'zh-HK': '27公里' }, distanceKm: 27 },
        { name: { en: '54K', 'zh-HK': '54公里' }, distanceKm: 54 },
      ],
      officialUrl: 'https://actionasiaevents.com/2027-lantau-50-hong-kong/',
    });
    expect(lantau.endDate).toBeUndefined();

    const hk50West = findByEnglishName(records, 'HK50 WEST – Hong Kong');
    expect(hk50West).toMatchObject({
      id: 'hk50-west-hong-kong-2027',
      startDate: '2027-02-20',
      officialUrl: 'https://actionasiaevents.com/2027-hk50-west-hong-kong/',
    });

    const taiLam = findByEnglishName(records, 'Healthy Hike & Run Tai Lam');
    expect(taiLam).toMatchObject({
      id: 'healthy-hike-and-run-tai-lam-2027',
      startDate: '2027-03-14',
      categories: [
        { name: { en: '5K', 'zh-HK': '5公里' }, distanceKm: 5 },
        { name: { en: '13K', 'zh-HK': '13公里' }, distanceKm: 13 },
        { name: { en: '19K', 'zh-HK': '19公里' }, distanceKm: 19 },
      ],
      officialUrl:
        'https://actionasiaevents.com/2027-healthy-hike-run-tai-lam/',
    });

    const names = records.map((record) => record.name.en);
    expect(names).not.toContain('Hysan Island Hike & Run');
    expect(names).not.toContain('Action Asia X-Trail Taiwan');
    expect(names).not.toContain('Nepal Action Asia 3 Day Ultra Marathon Stage Race');
    expect(names).not.toContain('Mongolia Action Asia 3 Day Ultra Marathon');
    expect(names).not.toContain('Kazakhstan Action Asia 3 Day Ultra Marathon Stage Race');
    expect(names).not.toContain('Yunnan Action Asia 3 Day Ultra Marathon Stage Race');
    expect(names).not.toContain('Sample');
    expect(names).not.toContain('Lantau 50 2026 – Race Recap');
  });

  it('parses structured date variants in title/content and infers trail vs road discipline', () => {
    const makePost = (slug: string, title: string, content: string) => ({
      id: 1,
      link: `https://actionasiaevents.com/${slug}/`,
      slug,
      title: { rendered: title },
      content: { rendered: content },
      excerpt: { rendered: '' },
    });
    const posts = [
      makePost(
        '2027-hong-kong-autumn-ultra',
        'Hong Kong Autumn Ultra 2027',
        '<p>Date: 14-15 Nov 2027 Start Location: Hong Kong Distance: 50km &amp; 25km Category: Hiking &amp; trail running</p>',
      ),
      makePost(
        '2027-hong-kong-valentine-run',
        'Hong Kong Valentine Run 2027',
        '<p>Date: 14 February 2027 Start Location: Hong Kong Distance: 10km Category: Road running</p>',
      ),
      makePost(
        '2027-lantau-feb-race',
        'Lantau February Race 2027',
        '<p>Date: Feb 14, 2027 Start Location: Lantau, Hong Kong Distance: 20km</p>',
      ),
      makePost(
        '2027-hk-sprint',
        'Hong Kong Sprint 2027',
        '<p>Date: 2027-02-14 Start Location: Hong Kong Distance: 5km</p>',
      ),
      makePost(
        '2027-lantau-trail-range',
        'Lantau Trail 2027 — 26–28 Nov 2027',
        '<p>Start Location: Lantau, Hong Kong Distance: 50km</p>',
      ),
      makePost(
        '2027-hong-kong-multi-day',
        'Hong Kong Multi Day 2027',
        '<p>Date: Nov 26, 2027 to Nov 28, 2027 Start Location: Hong Kong Distance: 100 km &amp; 60 km over 3 days (100 = 40 + 40 + 20)</p>',
      ),
    ];

    const records = parseActionAsiaPosts(posts, '2026-12-25');

    expect(records.map((record) => record.startDate)).toEqual([
      '2027-02-14',
      '2027-02-14',
      '2027-02-14',
      '2027-11-14',
      '2027-11-26',
      '2027-11-26',
    ]);
    for (const record of records) {
      expect(sourceRaceRecordSchema.parse(record)).toEqual(record);
    }

    const autumn = findByEnglishName(records, 'Hong Kong Autumn Ultra 2027');
    expect(autumn).toMatchObject({
      startDate: '2027-11-14',
      endDate: '2027-11-15',
      discipline: 'trail',
      categories: [
        { name: { en: '25K' }, distanceKm: 25 },
        { name: { en: '50K' }, distanceKm: 50 },
      ],
    });

    const valentine = findByEnglishName(records, 'Hong Kong Valentine Run 2027');
    expect(valentine).toMatchObject({
      startDate: '2027-02-14',
      discipline: 'road',
      categories: [{ name: { en: '10K' }, distanceKm: 10 }],
    });
    expect(valentine.endDate).toBeUndefined();

    const february = findByEnglishName(records, 'Lantau February Race 2027');
    expect(february.startDate).toBe('2027-02-14');
    expect(february.endDate).toBeUndefined();

    const sprint = findByEnglishName(records, 'Hong Kong Sprint 2027');
    expect(sprint.startDate).toBe('2027-02-14');

    const titleRange = findByEnglishName(records, 'Lantau Trail 2027 — 26–28 Nov 2027');
    expect(titleRange).toMatchObject({
      startDate: '2027-11-26',
      endDate: '2027-11-28',
    });

    const multiDay = findByEnglishName(records, 'Hong Kong Multi Day 2027');
    expect(multiDay).toMatchObject({
      startDate: '2027-11-26',
      endDate: '2027-11-28',
      categories: [
        { name: { en: '60K' }, distanceKm: 60 },
        { name: { en: '100K' }, distanceKm: 100 },
      ],
    });
  });

  it('skips explicit Date: TBA posts instead of falling back to title or prose dates', () => {
    const posts = [
      {
        id: 1,
        link: 'https://actionasiaevents.com/2027-hong-kong-tba-race/',
        slug: '2027-hong-kong-tba-race',
        title: { rendered: 'Hong Kong TBA Race 14 February 2027' },
        content: {
          rendered:
            '<p>Date: TBA Start Location: Hong Kong Distance: 10km</p><p>About This Event We hope to run on 14 February 2027.</p>',
        },
        excerpt: { rendered: '' },
      },
    ];

    expect(parseActionAsiaPosts(posts, '2026-12-25')).toEqual([]);
  });

  it('restricts undated fallback parsing to the event header and rejects multi-digit day noise', () => {
    const makePost = (slug: string, title: string, content: string) => ({
      id: 1,
      link: `https://actionasiaevents.com/${slug}/`,
      slug,
      title: { rendered: title },
      content: { rendered: content },
      excerpt: { rendered: '' },
    });
    const posts = [
      makePost(
        'hong-kong-trail-news-2027',
        'Hong Kong Trail News 2027',
        '<p>Start Location: Hong Kong. Welcome to our 2027 season preview.</p><p>About This Event We look back at the race on 14 February 2027.</p><p>More Events Lantau 50 - 20 March 2027</p>',
      ),
      makePost(
        'hong-kong-code-race',
        'Hong Kong Code Race 2027',
        '<p>Event code 123 February 2027. Start Location: Hong Kong.</p>',
      ),
      makePost(
        '2027-hong-kong-header-date',
        'Hong Kong Header Date Race 2027',
        '<p>Join us on 14 February 2027. Start Location: Hong Kong Distance: 10km</p><p>About This Event A Hong Kong road race.</p>',
      ),
    ];

    const records = parseActionAsiaPosts(posts, '2026-12-25');

    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({
      id: 'hong-kong-header-date-race-2027',
      name: { en: 'Hong Kong Header Date Race 2027' },
      startDate: '2027-02-14',
    });
  });

  it('does not pollute registration status or URL with about-event or more-events markup', () => {
    const makePost = (slug: string, title: string, content: string) => ({
      id: 1,
      link: `https://actionasiaevents.com/${slug}/`,
      slug,
      title: { rendered: title },
      content: { rendered: content },
      excerpt: { rendered: '' },
    });
    const posts = [
      makePost(
        '2027-hong-kong-recap-polluted',
        'Hong Kong Recap Polluted 2027',
        '<div class="event-meta"><p>Date: 14 March 2027 Start Location: Hong Kong Distance: 10km</p></div>' +
          '<div class="about-event"><p>2025 race sold out</p></div>' +
          '<div class="more-events"><a href="https://endurancecui.active.com/event-reg/select-race?e=123">Register now</a></div>',
      ),
      makePost(
        '2027-hong-kong-active-entry',
        'Hong Kong Active Entry 2027',
        '<div class="event-meta"><p>Date: 14 March 2027 Start Location: Hong Kong Distance: 10km ' +
          '<a href="https://endurancecui.active.com/event-reg/select-race?e=456">Register now</a></p></div>' +
          '<div class="about-event"><p>2025 race sold out and registration closed</p></div>',
      ),
    ];

    const records = parseActionAsiaPosts(posts, '2026-12-25');

    expect(records).toHaveLength(2);
    expect(
      findByEnglishName(records, 'Hong Kong Recap Polluted 2027').registration,
    ).toEqual({ status: 'unknown' });
    expect(
      findByEnglishName(records, 'Hong Kong Active Entry 2027').registration,
    ).toEqual({
      status: 'open',
      url: 'https://endurancecui.active.com/event-reg/select-race?e=456',
    });
  });

  it('applies the default 30-day grace window and explicit minDate option', async () => {
    const { client } = createActionAsiaClient(() => ({
      status: 200,
      body: fixture,
      headers: { 'content-type': 'application/json; charset=UTF-8' },
    }));

    const withinGrace = await fetchActionAsiaRaces({
      client,
      now: () => new Date('2026-11-30T08:00:00.000Z'),
    });
    expect(withinGrace.map((record) => record.name.en)).toContain(
      'Hysan Island Hike & Run',
    );
    expect(withinGrace).toHaveLength(5);

    const payload: unknown = JSON.parse(fixture);
    const afterJanuary = parseActionAsiaPosts(payload, '2026-12-25', {
      minDate: '2027-01-01',
    });
    expect(afterJanuary.map((record) => record.startDate)).toEqual([
      '2027-01-09',
      '2027-02-20',
      '2027-03-14',
    ]);

    const allPast = parseActionAsiaPosts(payload, '2026-12-25', {
      minDate: '2028-01-01',
    });
    expect(allPast).toEqual([]);
  });

  it('enforces at least a 2s per-host delay between sequential Action Asia requests', async () => {
    const { client, requests, sleeps } = createActionAsiaClient(() => ({
      status: 200,
      body: fixture,
      headers: { 'content-type': 'application/json; charset=UTF-8' },
    }));

    await fetchActionAsiaRaces({ client, now: fixedNow });
    await fetchActionAsiaRaces({ client, now: fixedNow });

    expect(requests).toEqual([ACTION_ASIA_POSTS_URL, ACTION_ASIA_POSTS_URL]);
    expect(sleeps).toEqual([2000]);
  });

  it('throws typed SourceParseError when the WordPress API returns non-array JSON', async () => {
    const directError = (() => {
      try {
        parseActionAsiaPosts({ message: 'not an array' }, '2026-12-25');
        return undefined;
      } catch (caught: unknown) {
        return caught;
      }
    })();
    expect(directError).toBeInstanceOf(SourceParseError);
    expect((directError as SourceParseError).sourceId).toBe('action-asia');

    const { client, requests } = createActionAsiaClient(() => ({
      status: 200,
      body: JSON.stringify({ code: 'rest_no_route', message: 'No route' }),
      headers: { 'content-type': 'application/json' },
    }));
    const fetchError = await fetchActionAsiaRaces({ client, now: fixedNow }).catch(
      (caught: unknown) => caught,
    );
    expect(fetchError).toBeInstanceOf(SourceParseError);
    expect(requests).toEqual([ACTION_ASIA_POSTS_URL]);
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
      const { client, requests, sleeps } = createActionAsiaClient(() => response);

      const error = await fetchActionAsiaRaces({ client, now: fixedNow }).catch(
        (caught: unknown) => caught,
      );

      expect(error).toBeInstanceOf(ComplianceBlockedError);
      expect((error as ComplianceBlockedError).status).toBe(expectedStatus);
      expect((error as ComplianceBlockedError).reason).toBe(expectedReason);
      expect(requests).toHaveLength(1);
      expect(sleeps).toEqual([]);
    },
  );
});

describe('extractActionAsiaRegistration', () => {
  it('returns open with the external registration URL even when boilerplate says entry starts soon', () => {
    const rawContentHtml = `
      <div class="event-meta">
        <p>Date: 20 Feb 2027 Entry starts soon</p>
        <a href="https://endurancecui.active.com/event-reg/select-race?e=97251110">Register now</a>
      </div>
      <p>About This Event Early bird in effect. Entry starts soon.</p>`;
    expect(
      extractActionAsiaRegistration(
        rawContentHtml,
        'Date: 20 Feb 2027 Entry starts soon Register now',
      ),
    ).toEqual({
      status: 'open',
      url: 'https://endurancecui.active.com/event-reg/select-race?e=97251110',
    });
  });

  it('accepts a known registration platform host even when the anchor text is generic', () => {
    const rawContentHtml =
      '<p><a href="https://www.eventbrite.hk/e/hk-trail-2027">Tickets here</a></p>';
    expect(extractActionAsiaRegistration(rawContentHtml, 'Date: 14 Mar 2027')).toEqual({
      status: 'open',
      url: 'https://www.eventbrite.hk/e/hk-trail-2027',
    });
  });

  it('gives explicit sold-out and closed cues priority over an active registration link', () => {
    const link =
      '<a href="https://endurancecui.active.com/event-reg/select-race?e=1">Register now</a>';
    expect(
      extractActionAsiaRegistration(
        `<p>${link}</p>`,
        'Date: 9 Jan 2027 Quota Full',
      ),
    ).toEqual({ status: 'sold_out' });
    expect(
      extractActionAsiaRegistration(
        `<p>${link}</p>`,
        'Date: 9 Jan 2027 報名已截止',
      ),
    ).toEqual({ status: 'closed' });
    expect(
      extractActionAsiaRegistration('<p>Entry Closed</p>', 'Date: 9 Jan 2027'),
    ).toEqual({ status: 'closed' });
    expect(
      extractActionAsiaRegistration('<p>Sold out</p>', 'Date: 9 Jan 2027'),
    ).toEqual({ status: 'sold_out' });
  });

  it('returns upcoming without an active CTA link and unknown with no cues', () => {
    expect(
      extractActionAsiaRegistration(
        '<p>About This Event Details coming soon.</p>',
        'Date: 14 Mar 2027 Entry starts soon',
      ),
    ).toEqual({ status: 'upcoming' });
    expect(
      extractActionAsiaRegistration(
        '<p>About This Event Details.</p>',
        'Date: 14 Mar 2027 Start Location: Hong Kong',
      ),
    ).toEqual({ status: 'unknown' });
  });

  it('ignores status cues inside historical race recap sections', () => {
    const rawContentHtml =
      '<div class="event-meta"><p>Date: 14 March 2027</p></div>' +
      '<div class="about-event"><p>In 2024 this race sold out and registration closed early.</p></div>';
    expect(
      extractActionAsiaRegistration(rawContentHtml, 'Date: 14 Mar 2027'),
    ).toEqual({ status: 'unknown' });
  });

  it('ignores registration anchors inside about-event, more-events, and share-this sections', () => {
    const rawContentHtml =
      '<div class="event-meta"><p>Date: 14 March 2027</p></div>' +
      '<div class="about-event"><p>In 2024 this race sold out and registration closed.</p></div>' +
      '<div class="more-events"><a href="https://endurancecui.active.com/event-reg/select-race?e=999">Register now</a></div>' +
      '<div class="share-this"><a href="https://www.eventbrite.hk/e/other-race">Register now</a></div>';
    expect(
      extractActionAsiaRegistration(rawContentHtml, 'Date: 14 Mar 2027'),
    ).toEqual({ status: 'unknown' });
  });

  it('does not use header text past literal section markers', () => {
    const rawContentHtml =
      '<div class="event-meta"><p>Date: 14 March 2027</p></div>';
    expect(
      extractActionAsiaRegistration(
        rawContentHtml,
        'Date: 14 Mar 2027 More Events Previous race sold out',
      ),
    ).toEqual({ status: 'unknown' });
  });

  it('matches Eventbrite hosts only on proper domain labels', () => {
    expect(
      extractActionAsiaRegistration(
        '<a href="https://www.eventbrite.co.uk/e/hk-race-2027">Tickets</a>',
        'Date: 14 Mar 2027',
      ),
    ).toEqual({
      status: 'open',
      url: 'https://www.eventbrite.co.uk/e/hk-race-2027',
    });
    for (const href of [
      'https://myeventbrite.com/event/hk-race-2027',
      'https://eventbrite.com.evil.example/event/hk-race-2027',
    ]) {
      expect(
        extractActionAsiaRegistration(
          `<a href="${href}">Tickets</a>`,
          'Date: 14 Mar 2027',
        ),
        href,
      ).toEqual({ status: 'unknown' });
    }
  });

  it('rejects past-results links on timing hosts as registration URLs', () => {
    for (const href of [
      'https://results.raceresults.com.hk/2025/hk50',
      'https://raceresults.com.hk/results/2025/hk50',
      'https://raceresults.com.hk/leaderboard/2025',
      'https://racetimingsolutions.com/livecoverage/2025',
      'https://results.racetimingsolutions.com/2025',
    ]) {
      expect(
        extractActionAsiaRegistration(
          `<a href="${href}">Register now</a>`,
          'Date: 14 Mar 2027',
        ),
        href,
      ).toEqual({ status: 'unknown' });
    }
    expect(
      extractActionAsiaRegistration(
        '<a href="https://raceresults.com.hk/event/2027-hk50">Register now</a>',
        'Date: 14 Mar 2027',
      ),
    ).toEqual({
      status: 'open',
      url: 'https://raceresults.com.hk/event/2027-hk50',
    });
  });

  it('rejects malformed or unsafe registration anchors', () => {
    for (const href of [
      'http://endurancecui.active.com/event-reg/select-race?e=1',
      'mailto:entry@actionasiaevents.com',
      'javascript:alert(1)',
      '#register',
    ]) {
      const rawContentHtml = `<a href="${href}">Register now</a>`;
      expect(
        extractActionAsiaRegistration(rawContentHtml, 'Date: 14 Mar 2027'),
      ).toEqual({ status: 'unknown' });
    }
  });
});
