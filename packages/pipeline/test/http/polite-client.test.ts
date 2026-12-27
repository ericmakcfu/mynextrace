import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import {
  ComplianceBlockedError,
  DEFAULT_BODY_TIMEOUT_MS,
  DEFAULT_CONNECT_TIMEOUT_MS,
  DEFAULT_HEADERS_TIMEOUT_MS,
  DEFAULT_MAX_RETRIES,
  DEFAULT_MIN_DELAY_MS,
  DEFAULT_REQUEST_TIMEOUT_MS,
  DEFAULT_RETRY_BASE_DELAY_MS,
  DEFAULT_USER_AGENT,
  DUV_MIN_DELAY_MS,
  PoliteClient,
  PoliteHttpError,
} from '../../src/http/polite-client';

interface MockResponse {
  status?: number;
  body?: string | Uint8Array;
  headers?: Record<string, string>;
}

type Handler = (url: string, attemptIndex: number) => MockResponse | Error;

function createHarness(handler: Handler, overrides: Partial<ConstructorParameters<typeof PoliteClient>[0]> = {}) {
  let currentTime = 0;
  const sleeps: number[] = [];
  const requests: Array<{ url: string; headers: Record<string, string> }> = [];

  const fetchMock: typeof fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const headers = new Headers(init?.headers);
    requests.push({ url, headers: Object.fromEntries(headers.entries()) });
    const result = handler(url, requests.length - 1);
    if (result instanceof Error) {
      throw result;
    }
    return new Response(result.body ?? '', {
      status: result.status ?? 200,
      headers: result.headers,
    });
  };

  const client = new PoliteClient({
    fetch: fetchMock,
    now: () => currentTime,
    sleep: async (ms) => {
      sleeps.push(ms);
      currentTime += ms;
    },
    ...overrides,
  });

  return {
    client,
    requests,
    sleeps,
    advance: (ms: number) => {
      currentTime += ms;
    },
  };
}

describe('PoliteClient', () => {
  it('sends the transparent User-Agent header on requests', async () => {
    const harness = createHarness(() => ({ body: 'ok' }));

    const response = await harness.client.get('https://api.utmb.world/search/races');

    expect(DEFAULT_USER_AGENT).toBe(
      'mynextrace-bot/0.1 (+https://github.com/ericmakcfu/mynextrace)',
    );
    expect(response.status).toBe(200);
    expect(response.body).toBe('ok');
    expect(response.fromCache).toBe(false);
    expect(harness.requests).toHaveLength(1);
    expect(harness.requests[0]!.headers['user-agent']).toBe(DEFAULT_USER_AGENT);
  });

  it('decodes responses using an explicit character encoding such as big5', async () => {
    const big5Bytes = Buffer.from('rbu05LCoqdSqUbHAvHOqwA==', 'base64');
    const harness = createHarness(() => ({
      body: new Uint8Array(big5Bytes),
      headers: { 'content-type': 'text/html; charset=big5' },
    }));

    const response = await harness.client.get('https://www.hkmarathonpro.com/', {
      encoding: 'big5',
    });

    expect(response.status).toBe(200);
    expect(response.body).toBe('香港馬拉松推廣社');
  });

  it('fails fast on an invalid encoding label without issuing requests or retries', async () => {
    const harness = createHarness(() => ({ body: 'ok' }));

    await expect(
      harness.client.get('https://www.hkmarathonpro.com/', {
        encoding: 'not-a-real-encoding',
      }),
    ).rejects.toThrow(RangeError);

    expect(harness.requests).toHaveLength(0);
    expect(harness.sleeps).toEqual([]);
  });

  it('enforces a minimum 2s per-host delay and 3s for hyrox.com', async () => {
    const harness = createHarness(() => ({ body: 'ok' }));

    await harness.client.get('https://api.utmb.world/page-1');
    await harness.client.get('https://api.utmb.world/page-2');
    await harness.client.get('https://api.utmb.world/page-3');
    await harness.client.get('https://example.org/other-host');
    await harness.client.get('https://hyrox.com/find-my-race/');
    await harness.client.get('https://hyrox.com/find-my-race/?page=2');

    expect(DEFAULT_MIN_DELAY_MS).toBe(2000);
    expect(harness.sleeps).toEqual([2000, 2000, 3000]);
  });

  it('enforces a minimum 20s per-host delay for statistik.d-u-v.org', async () => {
    const harness = createHarness(() => ({ body: 'ok' }));

    await harness.client.get(
      'https://statistik.d-u-v.org/calendar.php?country=HKG&year=2027',
    );
    await harness.client.get(
      'https://statistik.d-u-v.org/calendar.php?country=HKG&year=2028',
    );

    expect(DUV_MIN_DELAY_MS).toBe(20000);
    expect(harness.sleeps).toEqual([20000]);
  });

  it('does not allow configured host delays to lower compliance floors', async () => {
    const harness = createHarness(() => ({ body: 'ok' }), {
      hostDelaysMs: { 'statistik.d-u-v.org': 10, 'hyrox.com': 10 },
    });

    await harness.client.get('https://statistik.d-u-v.org/calendar.php?year=2027');
    await harness.client.get('https://statistik.d-u-v.org/calendar.php?year=2028');
    await harness.client.get('https://hyrox.com/find-my-race/');
    await harness.client.get('https://hyrox.com/find-my-race/?page=2');

    expect(harness.sleeps).toEqual([20000, 3000]);
  });

  it('ignores a NaN configured host delay so it cannot poison the statistik.d-u-v.org 20s floor', async () => {
    const harness = createHarness(() => ({ body: 'ok' }), {
      hostDelaysMs: { 'statistik.d-u-v.org': Number.NaN },
    });

    await harness.client.get('https://statistik.d-u-v.org/calendar.php?year=2027');
    await harness.client.get('https://statistik.d-u-v.org/calendar.php?year=2028');

    expect(harness.sleeps).toEqual([20000]);
  });

  it('honors a configured higher minimum delay', async () => {
    const harness = createHarness(() => ({ body: 'ok' }), { minDelayMs: 4500 });

    await harness.client.get('https://example.org/a');
    await harness.client.get('https://example.org/b');

    expect(harness.sleeps).toEqual([4500]);
  });

  const blockedCases: Array<{
    label: string;
    response: MockResponse;
    expectedStatus: number;
    expectedReason: string;
  }> = [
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
      label: 'HTTP 200 Cloudflare interstitial',
      response: {
        status: 200,
        body: '<html><head><title>Just a moment...</title></head><body>challenge-platform</body></html>',
        headers: { 'content-type': 'text/html' },
      },
      expectedStatus: 200,
      expectedReason: 'waf_challenge',
    },
    {
      label: 'HTTP 503 Attention Required',
      response: {
        status: 503,
        body: '<html><title>Attention Required! | Cloudflare</title></html>',
      },
      expectedStatus: 503,
      expectedReason: 'waf_challenge',
    },
    {
      label: 'HTTP 503 cf-mitigated header',
      response: {
        status: 503,
        body: 'blocked',
        headers: { 'cf-mitigated': 'challenge' },
      },
      expectedStatus: 503,
      expectedReason: 'waf_challenge',
    },
    {
      label: 'HTTP 503 CAPTCHA challenge',
      response: {
        status: 503,
        body: '<form><div class="h-captcha" data-sitekey="x"></div></form>',
      },
      expectedStatus: 503,
      expectedReason: 'waf_challenge',
    },
  ];

  it('allows normal HTTP 200 pages that merely embed a CAPTCHA widget', async () => {
    const harness = createHarness(() => ({
      status: 200,
      body: '<html><body><section>Race details</section><footer><div class="g-recaptcha" data-sitekey="newsletter"></div></footer></body></html>',
    }));

    const response = await harness.client.get('https://hyrox.com/contact/');

    expect(response.status).toBe(200);
    expect(response.body).toContain('g-recaptcha');
    expect(harness.requests).toHaveLength(1);
  });

  it.each(blockedCases)(
    'fails closed with ComplianceBlockedError without retrying on $label',
    async ({ response, expectedStatus, expectedReason }) => {
      const harness = createHarness(() => response);

      const error = await harness.client
        .get('https://api.utmb.world/search/races')
        .catch((caught: unknown) => caught);

      expect(error).toBeInstanceOf(ComplianceBlockedError);
      const blocked = error as ComplianceBlockedError;
      expect(blocked.name).toBe('ComplianceBlockedError');
      expect(blocked.status).toBe(expectedStatus);
      expect(blocked.reason).toBe(expectedReason);
      expect(blocked.url).toBe('https://api.utmb.world/search/races');
      expect(blocked.hostname).toBe('api.utmb.world');
      expect(harness.requests).toHaveLength(1);
      expect(harness.sleeps).toEqual([]);
    },
  );

  it('exposes hardened timeout defaults and retry limits', () => {
    expect(DEFAULT_CONNECT_TIMEOUT_MS).toBe(30_000);
    expect(DEFAULT_HEADERS_TIMEOUT_MS).toBe(30_000);
    expect(DEFAULT_BODY_TIMEOUT_MS).toBe(60_000);
    expect(DEFAULT_REQUEST_TIMEOUT_MS).toBe(60_000);
    expect(DEFAULT_RETRY_BASE_DELAY_MS).toBe(2_000);
    expect(DEFAULT_MAX_RETRIES).toBe(3);
  });

  it('retries transient 5xx and network errors with exponential backoff', async () => {
    const harness = createHarness((_url, attempt) => {
      if (attempt === 0) {
        return new TypeError('network down');
      }
      if (attempt === 1) {
        return { status: 503, body: 'Service Unavailable' };
      }
      return { status: 200, body: 'recovered' };
    });

    const response = await harness.client.get('https://api.utmb.world/search/races');

    expect(response.body).toBe('recovered');
    expect(harness.requests).toHaveLength(3);
    expect(harness.sleeps).toEqual([2000, 4000]);
  });

  it('backs off 2000, 4000, 8000 ms on repeated transient network errors with maxRetries 3', async () => {
    const harness = createHarness(() => new TypeError('network down'), {
      maxRetries: 3,
    });

    const error = await harness.client
      .get('https://api.utmb.world/search/races')
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(TypeError);
    expect((error as TypeError).message).toBe('network down');
    expect(harness.requests).toHaveLength(4);
    expect(harness.sleeps).toEqual([2000, 4000, 8000]);
  });

  it('throws PoliteHttpError after exhausting bounded retries on 5xx with exponential backoff', async () => {
    const harness = createHarness(() => ({ status: 500, body: 'oops' }));

    const error = await harness.client
      .get('https://api.utmb.world/search/races')
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(PoliteHttpError);
    expect((error as PoliteHttpError).status).toBe(500);
    expect(harness.requests).toHaveLength(4);
    expect(harness.sleeps).toEqual([2000, 4000, 8000]);
  });

  it('honors a configured retryBaseDelayMs for exponential backoff', async () => {
    const harness = createHarness(() => ({ status: 502, body: 'gateway' }), {
      maxRetries: 2,
      retryBaseDelayMs: 250,
    });

    await harness.client
      .get('https://api.utmb.world/search/races')
      .catch((caught: unknown) => caught);

    expect(harness.requests).toHaveLength(3);
    // Backoff sleeps first, then waitForHost tops up the 2s per-host floor.
    expect(harness.sleeps).toEqual([250, 1750, 500, 1500]);
  });

  it('aborts a hanging fetch via AbortSignal when timeoutMs elapses', async () => {
    let observedSignal: AbortSignal | undefined;
    let attempts = 0;
    const hangingFetch: typeof fetch = (_input, init) => {
      attempts += 1;
      observedSignal = init?.signal ?? undefined;
      return new Promise<Response>((_resolve, reject) => {
        const signal = init?.signal ?? undefined;
        if (signal === undefined) {
          reject(new Error('Expected PoliteClient to pass an AbortSignal'));
          return;
        }
        if (signal.aborted) {
          reject(signal.reason);
          return;
        }
        signal.addEventListener('abort', () => reject(signal.reason), {
          once: true,
        });
      });
    };
    const harness = createHarness(() => ({ body: 'never' }), {
      fetch: hangingFetch,
      timeoutMs: 25,
      maxRetries: 0,
    });

    const error = await harness.client
      .get('https://api.utmb.world/search/races')
      .catch((caught: unknown) => caught);

    expect(observedSignal).toBeInstanceOf(AbortSignal);
    expect(observedSignal?.aborted).toBe(true);
    expect(error).toBeInstanceOf(Error);
    expect((error as Error).name).toBe('TimeoutError');
    expect(attempts).toBe(1);
  });

  it('supports a per-request timeoutMs override that aborts a hanging fetch', async () => {
    const hangingFetch: typeof fetch = (_input, init) => {
      return new Promise<Response>((_resolve, reject) => {
        const signal = init?.signal ?? undefined;
        if (signal === undefined) {
          reject(new Error('Expected PoliteClient to pass an AbortSignal'));
          return;
        }
        if (signal.aborted) {
          reject(signal.reason);
          return;
        }
        signal.addEventListener('abort', () => reject(signal.reason), {
          once: true,
        });
      });
    };
    const client = new PoliteClient({
      fetch: hangingFetch,
      timeoutMs: 60_000,
      maxRetries: 0,
      sleep: async () => undefined,
    });

    const error = await client
      .get('https://api.utmb.world/search/races', { timeoutMs: 25 })
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(Error);
    expect((error as Error).name).toBe('TimeoutError');
  });

  it('caches successful responses with a TTL when caching is enabled', async () => {
    const cacheDirectory = mkdtempSync(join(tmpdir(), 'mynextrace-cache-'));
    try {
      const harness = createHarness(() => ({ body: 'cached-body' }), {
        cache: { directory: cacheDirectory, ttlMs: 1000 },
      });

      const first = await harness.client.get('https://api.utmb.world/search/races');
      expect(first.fromCache).toBe(false);
      expect(harness.requests).toHaveLength(1);

      const second = await harness.client.get('https://api.utmb.world/search/races');
      expect(second.fromCache).toBe(true);
      expect(second.body).toBe('cached-body');
      expect(harness.requests).toHaveLength(1);
      expect(harness.sleeps).toEqual([]);

      harness.advance(1001);
      const third = await harness.client.get('https://api.utmb.world/search/races');
      expect(third.fromCache).toBe(false);
      expect(harness.requests).toHaveLength(2);
    } finally {
      rmSync(cacheDirectory, { recursive: true, force: true });
    }
  });
});
