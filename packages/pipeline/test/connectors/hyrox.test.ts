import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import {
  extractHyroxRegistration,
  fetchHyroxRaces,
  HYROX_DEFAULT_CATEGORIES,
} from '../../src/connectors/hyrox';
import { SourceParseError } from '../../src/connectors/errors';
import {
  ComplianceBlockedError,
  PoliteClient,
} from '../../src/http/polite-client';
import { sourceRaceRecordSchema, type SourceRaceRecord } from '../../src/schema';

const fixture = readFileSync(
  fileURLToPath(new URL('../fixtures/hyrox-find-my-race.html', import.meta.url)),
  'utf8',
);

const fixedNow = () => new Date('2026-12-25T08:00:00.000Z');

function createHyroxClient(
  handler: (url: URL, attemptIndex: number) => { status: number; body: string; headers?: Record<string, string> } | Error,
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
      return new Response(result.body, {
        status: result.status,
        headers: result.headers,
      });
    },
  });

  return { client, requests, sleeps };
}

function findByEnglishName(records: readonly SourceRaceRecord[], name: string): SourceRaceRecord {
  const record = records.find((candidate) => candidate.name.en === name);
  if (record === undefined) {
    throw new Error(`Missing record named "${name}"`);
  }
  return record;
}

describe('fetchHyroxRaces', () => {
  it('parses recorded HYROX HTML into schema-valid HK and global race records', async () => {
    const { client, requests } = createHyroxClient(() => ({
      status: 200,
      body: fixture,
      headers: { 'content-type': 'text/html; charset=UTF-8' },
    }));

    const records = await fetchHyroxRaces({ client, now: fixedNow });

    expect(requests).toEqual(['https://hyrox.com/find-my-race/']);
    expect(records).toHaveLength(3);

    for (const record of records) {
      expect(sourceRaceRecordSchema.parse(record)).toEqual(record);
      expect(record.discipline).toBe('hyrox');
      expect(record.series).toEqual(['hyrox']);
      expect(record.categories).toEqual(HYROX_DEFAULT_CATEGORIES);
      expect(['open', 'upcoming']).toContain(record.registration.status);
      expect(record.registration.url).toBe(record.officialUrl);
      expect(record.provenance).toEqual({
        sources: ['hyrox'],
        lastVerifiedAt: '2026-12-25',
        hasManualOverride: false,
      });
    }

    const hongKong = findByEnglishName(records, 'AIA HYROX Hong Kong');
    expect(hongKong).toMatchObject({
      id: 'aia-hyrox-hong-kong-2027',
      discipline: 'hyrox',
      region: 'hk',
      countryCode: 'HK',
      city: { en: 'Hong Kong' },
      startDate: '2027-01-07',
      endDate: '2027-01-10',
      series: ['hyrox'],
      registration: {
        status: 'open',
        url: 'https://hyrox.com/event/hyrox-hong-kong/',
      },
      officialUrl: 'https://hyrox.com/event/hyrox-hong-kong/',
    });

    const noida = findByEnglishName(records, 'Muscleblaze Hyrox Noida');
    expect(noida).toMatchObject({
      id: 'muscleblaze-hyrox-noida-2027',
      region: 'global',
      countryCode: 'IN',
      city: { en: 'Noida' },
      startDate: '2027-01-16',
      endDate: '2027-01-17',
      registration: {
        status: 'open',
        url: 'https://hyrox.com/event/hyrox-noida/',
      },
      officialUrl: 'https://hyrox.com/event/hyrox-noida/',
    });

    const lyon = findByEnglishName(records, 'HYROX Youngstars Lyon');
    expect(lyon).toMatchObject({
      region: 'global',
      countryCode: 'FR',
      city: { en: 'Lyon' },
      startDate: '2027-05-16',
      registration: {
        status: 'upcoming',
        url: 'https://hyrox.com/event/hyrox-youngstars-lyon-2/',
      },
      officialUrl: 'https://hyrox.com/event/hyrox-youngstars-lyon-2/',
    });
    expect(lyon.endDate).toBeUndefined();
  });

  it('enforces at least a 3s per-host delay between sequential HYROX requests', async () => {
    const { client, sleeps } = createHyroxClient(() => ({
      status: 200,
      body: fixture,
    }));

    await fetchHyroxRaces({ client, now: fixedNow });
    await fetchHyroxRaces({ client, now: fixedNow });

    expect(sleeps).toEqual([3000]);
  });

  it.each([
    {
      label: 'HTTP 403',
      response: { status: 403, body: 'Forbidden' },
      expectedStatus: 403,
      expectedReason: 'http_403',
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
      label: 'HTTP 429',
      response: { status: 429, body: 'Too Many Requests' },
      expectedStatus: 429,
      expectedReason: 'http_429',
    },
  ])(
    'fails closed with ComplianceBlockedError on $label without retrying',
    async ({ response, expectedStatus, expectedReason }) => {
      const { client, requests, sleeps } = createHyroxClient(() => response);

      const error = await fetchHyroxRaces({ client, now: fixedNow }).catch(
        (caught: unknown) => caught,
      );

      expect(error).toBeInstanceOf(ComplianceBlockedError);
      expect((error as ComplianceBlockedError).status).toBe(expectedStatus);
      expect((error as ComplianceBlockedError).reason).toBe(expectedReason);
      expect(requests).toHaveLength(1);
      expect(sleeps).toEqual([]);
    },
  );

  it('throws typed SourceParseError on empty unexpected markup', async () => {
    const { client } = createHyroxClient(() => ({
      status: 200,
      body: '<html><body><main><h1>No upcoming races</h1></main></body></html>',
    }));

    const error = await fetchHyroxRaces({ client, now: fixedNow }).catch(
      (caught: unknown) => caught,
    );

    expect(error).toBeInstanceOf(SourceParseError);
    expect((error as SourceParseError).sourceId).toBe('hyrox');
  });

  it('throws typed SourceParseError when event markup loses required fields', async () => {
    const { client } = createHyroxClient(() => ({
      status: 200,
      body: `<!DOCTYPE html><html><body><div class="w-grid-list">
        <article class="w-grid-item event type-event" data-id="1">
          <div class="w-grid-item-h">
            <h2 class="w-post-elm post_title"><a href="https://hyrox.com/event/hyrox-nowhere/">HYROX Nowhere</a></h2>
          </div>
        </article>
      </div></body></html>`,
    }));

    const error = await fetchHyroxRaces({ client, now: fixedNow }).catch(
      (caught: unknown) => caught,
    );

    expect(error).toBeInstanceOf(SourceParseError);
    expect((error as SourceParseError).sourceId).toBe('hyrox');
  });
});

describe('extractHyroxRegistration', () => {
  const officialUrl = 'https://hyrox.com/event/hyrox-test/';
  const card = (body: string): string =>
    `<div class="w-grid-item-h"><h2 class="w-post-elm post_title"><a href="${officialUrl}">HYROX Test</a></h2>${body}</div>`;

  it.each([
    {
      label: 'Buy Tickets CTA',
      body: `<a class="w-btn" href="${officialUrl}"><span class="w-btn-label">Buy Tickets</span></a>`,
      expected: { status: 'open', url: officialUrl },
    },
    {
      label: 'Register Now CTA',
      body: `<a class="w-btn" href="${officialUrl}">Register now</a>`,
      expected: { status: 'open', url: officialUrl },
    },
    {
      label: 'Find out more CTA',
      body: `<a class="w-btn" href="${officialUrl}"><span class="w-btn-label">Find out more</span></a>`,
      expected: { status: 'upcoming', url: officialUrl },
    },
    {
      label: 'coming soon badge',
      body: '<span class="badge">Coming soon</span>',
      expected: { status: 'upcoming', url: officialUrl },
    },
    {
      label: 'sold out CTA',
      body: `<a class="w-btn" href="${officialUrl}">Sold Out</a>`,
      expected: { status: 'sold_out', url: officialUrl },
    },
    {
      label: 'waitlist badge',
      body: '<span class="badge">Waitlist</span>',
      expected: { status: 'sold_out', url: officialUrl },
    },
    {
      label: 'registration closed card',
      body: '<span class="badge">Registration closed</span>',
      expected: { status: 'closed' },
    },
    {
      label: 'no registration cue',
      body: '<span class="badge">7. Jan. 2027</span>',
      expected: { status: 'unknown' },
    },
  ])('resolves $label', ({ body, expected }) => {
    expect(extractHyroxRegistration(card(body), officialUrl)).toEqual(expected);
  });

  it.each([
    {
      label: 'Open Division body copy',
      body: '<p>Open Division</p>',
    },
    {
      label: 'HYROX Open body copy',
      body: '<p>HYROX Open</p>',
    },
    {
      label: 'Closed course body copy',
      body: '<p>Closed course</p>',
    },
    {
      label: 'Closed venue body copy',
      body: '<p>Closed venue</p>',
    },
  ])(
    'resolves $label with an active Buy Tickets CTA to open',
    ({ body }) => {
      const html = card(
        `${body}<a class="w-btn" href="${officialUrl}"><span class="w-btn-label">Buy Tickets</span></a>`,
      );
      expect(extractHyroxRegistration(html, officialUrl)).toEqual({
        status: 'open',
        url: officialUrl,
      });
    },
  );

  it.each([
    {
      label: 'qualified Registration Closed body copy',
      body: '<p>Registration Closed</p>',
    },
    {
      label: 'qualified Registration Closed body copy with an active CTA',
      body:
        `<p>Registration Closed</p>` +
        `<a class="w-btn" href="${officialUrl}">Buy Tickets</a>`,
    },
    {
      label: 'CTA labeled Closed',
      body: `<a class="w-btn" href="${officialUrl}">Closed</a>`,
    },
    {
      label: 'badge labeled Closed',
      body: '<span class="badge">Closed</span>',
    },
  ])('resolves $label to closed', ({ body }) => {
    expect(extractHyroxRegistration(card(body), officialUrl)).toEqual({
      status: 'closed',
    });
  });

  it('ignores bare closed words in body copy without an explicit closed cue', () => {
    expect(
      extractHyroxRegistration(card('<p>Closed course and closed venue</p>'), officialUrl),
    ).toEqual({ status: 'unknown' });
  });

  it('ignores status words inside the title heading link', () => {
    const articleHtml =
      '<h2><a href="https://hyrox.com/event/hyrox-test/">Sold Out HYROX Test</a></h2>' +
      `<a class="w-btn" href="${officialUrl}">Find out more</a>`;
    expect(extractHyroxRegistration(articleHtml, officialUrl)).toEqual({
      status: 'upcoming',
      url: officialUrl,
    });
  });
});
