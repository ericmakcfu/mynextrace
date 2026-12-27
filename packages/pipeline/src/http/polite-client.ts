import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

import { Agent, fetch as undiciFetch } from 'undici';

export const DEFAULT_USER_AGENT =
  'mynextrace-bot/0.1 (+https://github.com/ericmakcfu/mynextrace)';
export const DEFAULT_MIN_DELAY_MS = 2000;
export const HYROX_MIN_DELAY_MS = 3000;
export const DUV_MIN_DELAY_MS = 20_000;
export const DEFAULT_MAX_RETRIES = 3;
export const DEFAULT_CONNECT_TIMEOUT_MS = 30_000;
export const DEFAULT_HEADERS_TIMEOUT_MS = 30_000;
export const DEFAULT_BODY_TIMEOUT_MS = 60_000;
export const DEFAULT_REQUEST_TIMEOUT_MS = 60_000;
export const DEFAULT_RETRY_BASE_DELAY_MS = 2_000;
export const DEFAULT_CACHE_TTL_MS = 24 * 60 * 60 * 1000;

export const DEFAULT_HOST_DELAYS_MS: Readonly<Record<string, number>> = {
  'hyrox.com': HYROX_MIN_DELAY_MS,
  'statistik.d-u-v.org': DUV_MIN_DELAY_MS,
};

export type ComplianceBlockedReason = 'http_403' | 'http_429' | 'waf_challenge';

export interface ComplianceBlockedErrorOptions {
  url: string;
  hostname: string;
  status: number;
  reason: ComplianceBlockedReason;
  signature?: string;
  message?: string;
}

/**
 * Raised whenever a source responds with HTTP 403/429 or a WAF/Cloudflare
 * challenge. Callers must fail closed, preserve the previous snapshot, and
 * never attempt to bypass the protection.
 */
export class ComplianceBlockedError extends Error {
  readonly url: string;
  readonly hostname: string;
  readonly status: number;
  readonly reason: ComplianceBlockedReason;
  readonly signature?: string;

  constructor(options: ComplianceBlockedErrorOptions) {
    const signatureDetail =
      options.signature !== undefined ? ` (matched "${options.signature}")` : '';
    super(
      options.message ??
        `Compliance guard blocked ${options.url}: HTTP ${options.status} ${options.reason}${signatureDetail}`,
    );
    this.name = 'ComplianceBlockedError';
    this.url = options.url;
    this.hostname = options.hostname;
    this.status = options.status;
    this.reason = options.reason;
    this.signature = options.signature;
  }
}

export class PoliteHttpError extends Error {
  readonly url: string;
  readonly status: number;
  readonly statusText: string;
  readonly body: string;

  constructor(url: string, status: number, statusText = '', body = '') {
    super(
      `Request to ${url} failed with HTTP ${status}${statusText.length > 0 ? ` ${statusText}` : ''}`,
    );
    this.name = 'PoliteHttpError';
    this.url = url;
    this.status = status;
    this.statusText = statusText;
    this.body = body;
  }
}

export interface PoliteCacheOptions {
  /** Directory for cached raw responses. Defaults to `.cache/raw`. */
  directory?: string;
  /** Cache entry lifetime in milliseconds. Defaults to 24 hours. */
  ttlMs?: number;
}

export interface PoliteClientOptions {
  userAgent?: string;
  minDelayMs?: number;
  hostDelaysMs?: Record<string, number>;
  fetch?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
  maxRetries?: number;
  connectTimeoutMs?: number;
  headersTimeoutMs?: number;
  bodyTimeoutMs?: number;
  timeoutMs?: number;
  retryBaseDelayMs?: number;
  cache?: boolean | PoliteCacheOptions;
}

export interface PoliteRequestInit {
  headers?: ConstructorParameters<typeof Headers>[0];
  signal?: AbortSignal;
  /** Optional per-request override for the overall attempt timeout. */
  timeoutMs?: number;
  /**
   * Optional TextDecoder label (e.g. "big5") used to decode the response
   * bytes when the source does not serve UTF-8. Omit to keep response.text().
   */
  encoding?: string;
}

export interface PoliteResponse {
  url: string;
  status: number;
  headers: Headers;
  body: string;
  fromCache: boolean;
}

interface CacheEntry {
  url: string;
  status: number;
  headers: Record<string, string>;
  body: string;
  fetchedAt: number;
}

interface WafSignature {
  label: string;
}

const WAF_BODY_SIGNATURES: ReadonlyArray<{
  label: string;
  pattern: RegExp;
}> = [
  { label: 'Just a moment...', pattern: /just a moment\.\.\./i },
  {
    label: 'Attention Required! | Cloudflare',
    pattern: /attention required!\s*\|\s*cloudflare/i,
  },
  { label: 'challenge-platform', pattern: /challenge-platform/i },
  { label: 'cf-chl', pattern: /\bcf-chl[-_]/i },
];

const CAPTCHA_BODY_SIGNATURE = {
  label: 'CAPTCHA',
  pattern: /captcha|cf-turnstile|g-recaptcha|h-captcha/i,
};

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolveSleep) => {
    setTimeout(resolveSleep, ms);
  });
}

function positiveTimeout(value: number | undefined, fallback: number): number {
  if (value === undefined) {
    return fallback;
  }
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

function combineAbortSignals(
  timeoutMs: number,
  callerSignal: AbortSignal | undefined,
): AbortSignal | undefined {
  const timeoutSignal =
    Number.isFinite(timeoutMs) && timeoutMs > 0
      ? AbortSignal.timeout(timeoutMs)
      : undefined;
  if (timeoutSignal !== undefined && callerSignal !== undefined) {
    return AbortSignal.any([callerSignal, timeoutSignal]);
  }
  return timeoutSignal ?? callerSignal;
}

function isCaptchaChallengeStatus(status: number): boolean {
  return status === 403 || status === 429 || status === 503;
}

function detectWafSignature(
  status: number,
  headers: Headers,
  body: string,
): WafSignature | undefined {
  const mitigated = headers.get('cf-mitigated');
  if (mitigated !== null && mitigated.trim().length > 0) {
    return { label: `cf-mitigated: ${mitigated.trim()}` };
  }
  for (const signature of WAF_BODY_SIGNATURES) {
    if (signature.pattern.test(body)) {
      return { label: signature.label };
    }
  }
  if (
    isCaptchaChallengeStatus(status) &&
    CAPTCHA_BODY_SIGNATURE.pattern.test(body)
  ) {
    return { label: CAPTCHA_BODY_SIGNATURE.label };
  }
  return undefined;
}

function isCacheEntry(value: unknown): value is CacheEntry {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const entry = value as Partial<CacheEntry>;
  return (
    typeof entry.url === 'string' &&
    typeof entry.status === 'number' &&
    typeof entry.body === 'string' &&
    typeof entry.fetchedAt === 'number' &&
    typeof entry.headers === 'object' &&
    entry.headers !== null
  );
}

function normalizeCacheOptions(
  cache: boolean | PoliteCacheOptions | undefined,
): { directory: string; ttlMs: number } | undefined {
  if (cache === undefined || cache === false) {
    return undefined;
  }
  const options = cache === true ? {} : cache;
  return {
    directory: resolve(options.directory ?? '.cache/raw'),
    ttlMs: options.ttlMs ?? DEFAULT_CACHE_TTL_MS,
  };
}

/**
 * Compliance-first HTTP client shared by all automated connectors.
 *
 * - Sends an identifiable User-Agent on every request.
 * - Enforces per-host minimum delays (>= 2s globally, >= 3s for hyrox.com,
 *   >= 20s for statistik.d-u-v.org).
 * - Retries bounded transient 5xx / network failures.
 * - Fails closed with ComplianceBlockedError on 403/429/WAF challenges.
 * - Optionally caches successful raw responses on disk with a TTL.
 */
export class PoliteClient {
  readonly userAgent: string;
  readonly minDelayMs: number;
  readonly maxRetries: number;
  readonly retryBaseDelayMs: number;
  readonly timeoutMs: number;

  private readonly hostDelaysMs: Record<string, number>;
  private readonly fetchImpl: typeof fetch;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly now: () => number;
  private readonly agent: Agent | undefined;
  private readonly cache: { directory: string; ttlMs: number } | undefined;
  private readonly lastRequestAt = new Map<string, number>();
  private readonly hostLocks = new Map<string, Promise<void>>();

  constructor(options: PoliteClientOptions = {}) {
    this.userAgent = options.userAgent ?? DEFAULT_USER_AGENT;
    this.minDelayMs = Math.max(DEFAULT_MIN_DELAY_MS, options.minDelayMs ?? DEFAULT_MIN_DELAY_MS);
    this.hostDelaysMs = {
      ...DEFAULT_HOST_DELAYS_MS,
      ...(options.hostDelaysMs ?? {}),
    };
    const connectTimeoutMs = positiveTimeout(
      options.connectTimeoutMs,
      DEFAULT_CONNECT_TIMEOUT_MS,
    );
    const headersTimeoutMs = positiveTimeout(
      options.headersTimeoutMs,
      DEFAULT_HEADERS_TIMEOUT_MS,
    );
    const bodyTimeoutMs = positiveTimeout(
      options.bodyTimeoutMs,
      DEFAULT_BODY_TIMEOUT_MS,
    );

    if (options.fetch !== undefined) {
      this.fetchImpl = options.fetch;
      this.agent = undefined;
    } else {
      const agent = new Agent({
        connectTimeout: connectTimeoutMs,
        headersTimeout: headersTimeoutMs,
        bodyTimeout: bodyTimeoutMs,
        keepAliveTimeout: 1_000,
        keepAliveMaxTimeout: 1_000,
      });
      this.agent = agent;
      this.fetchImpl = (input, init) =>
        undiciFetch(input as unknown as Parameters<typeof undiciFetch>[0], {
          ...(init ?? {}),
          dispatcher: agent,
        } as Parameters<typeof undiciFetch>[1]) as unknown as Promise<Response>;
    }

    this.sleep = options.sleep ?? defaultSleep;
    this.now = options.now ?? Date.now;
    this.maxRetries = Math.max(0, Math.floor(options.maxRetries ?? DEFAULT_MAX_RETRIES));
    const configuredRetryBaseDelay = options.retryBaseDelayMs ?? DEFAULT_RETRY_BASE_DELAY_MS;
    this.retryBaseDelayMs = Number.isFinite(configuredRetryBaseDelay)
      ? Math.max(0, configuredRetryBaseDelay)
      : DEFAULT_RETRY_BASE_DELAY_MS;
    this.timeoutMs = options.timeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS;
    this.cache = normalizeCacheOptions(options.cache);
  }

  async close(): Promise<void> {
    if (this.agent !== undefined) {
      await this.agent.close();
    }
  }

  async get(url: string, init: PoliteRequestInit = {}): Promise<PoliteResponse> {
    const parsedUrl = new URL(url);
    const hostname = parsedUrl.hostname.toLowerCase();
    const decoder =
      init.encoding !== undefined ? new TextDecoder(init.encoding) : undefined;
    const effectiveTimeoutMs = init.timeoutMs ?? this.timeoutMs;

    const cached = await this.readCache(url);
    if (cached !== null) {
      return cached;
    }

    const headers = new Headers(init.headers);
    headers.set('user-agent', this.userAgent);

    let lastError: unknown;
    for (let attempt = 0; attempt <= this.maxRetries; attempt += 1) {
      await this.waitForHost(hostname);
      const signal = combineAbortSignals(effectiveTimeoutMs, init.signal);

      let response: Response;
      let body: string;
      try {
        response = await this.fetchImpl(url, {
          method: 'GET',
          headers,
          ...(signal !== undefined ? { signal } : {}),
        });
        if (decoder !== undefined) {
          const buffer = await response.arrayBuffer();
          body = decoder.decode(buffer);
        } else {
          body = await response.text();
        }
      } catch (error) {
        if (error instanceof ComplianceBlockedError) {
          throw error;
        }
        lastError = error;
        if (attempt >= this.maxRetries || init.signal?.aborted === true) {
          throw error;
        }
        await this.backoff(attempt);
        continue;
      }

      this.assertNotBlocked(url, hostname, response, body);

      if (response.status >= 500) {
        lastError = new PoliteHttpError(
          url,
          response.status,
          response.statusText,
          body,
        );
        if (attempt >= this.maxRetries) {
          throw lastError;
        }
        await this.backoff(attempt);
        continue;
      }

      if (!response.ok) {
        throw new PoliteHttpError(url, response.status, response.statusText, body);
      }

      const result: PoliteResponse = {
        url,
        status: response.status,
        headers: new Headers(response.headers),
        body,
        fromCache: false,
      };
      await this.writeCache(result);
      return result;
    }

    throw lastError instanceof Error
      ? lastError
      : new Error(`Request to ${url} failed after ${this.maxRetries + 1} attempts`);
  }

  private async backoff(attempt: number): Promise<void> {
    const delay = this.retryBaseDelayMs * 2 ** attempt;
    if (Number.isFinite(delay) && delay > 0) {
      await this.sleep(delay);
    }
  }

  async getJson<T = unknown>(url: string, init: PoliteRequestInit = {}): Promise<T> {
    const response = await this.get(url, init);
    try {
      return JSON.parse(response.body) as T;
    } catch (error) {
      throw new Error(
        `Response from ${url} was not valid JSON: ${error instanceof Error ? error.message : String(error)}`,
        { cause: error },
      );
    }
  }

  private getHostDelay(hostname: string): number {
    let delay = this.minDelayMs;
    const matchesHost = (host: string): boolean => {
      const normalizedHost = host.toLowerCase();
      return hostname === normalizedHost || hostname.endsWith(`.${normalizedHost}`);
    };
    for (const [host, hostDelay] of Object.entries(this.hostDelaysMs)) {
      if (
        matchesHost(host) &&
        Number.isFinite(hostDelay) &&
        hostDelay >= 0
      ) {
        delay = Math.max(delay, hostDelay);
      }
    }
    // Compliance floors in DEFAULT_HOST_DELAYS_MS can never be lowered by options.
    for (const [host, floorDelay] of Object.entries(DEFAULT_HOST_DELAYS_MS)) {
      if (
        matchesHost(host) &&
        Number.isFinite(floorDelay) &&
        floorDelay >= 0
      ) {
        delay = Math.max(delay, floorDelay);
      }
    }
    return delay;
  }

  private async waitForHost(hostname: string): Promise<void> {
    const previous = this.hostLocks.get(hostname) ?? Promise.resolve();
    let release!: () => void;
    const currentLock = new Promise<void>((resolveLock) => {
      release = resolveLock;
    });
    this.hostLocks.set(
      hostname,
      previous.then(() => currentLock),
    );
    await previous;
    try {
      const delay = this.getHostDelay(hostname);
      const lastRequestAt = this.lastRequestAt.get(hostname);
      if (lastRequestAt !== undefined) {
        const elapsed = this.now() - lastRequestAt;
        if (elapsed < delay) {
          await this.sleep(delay - elapsed);
        }
      }
      this.lastRequestAt.set(hostname, this.now());
    } finally {
      release();
    }
  }

  private assertNotBlocked(
    url: string,
    hostname: string,
    response: Response,
    body: string,
  ): void {
    const signature = detectWafSignature(response.status, response.headers, body);
    let reason: ComplianceBlockedReason | undefined;
    if (response.status === 403) {
      reason = 'http_403';
    } else if (response.status === 429) {
      reason = 'http_429';
    } else if (signature !== undefined) {
      reason = 'waf_challenge';
    }
    if (reason === undefined) {
      return;
    }
    throw new ComplianceBlockedError({
      url,
      hostname,
      status: response.status,
      reason,
      ...(signature !== undefined ? { signature: signature.label } : {}),
    });
  }

  private cacheFilePath(url: string): string | undefined {
    if (this.cache === undefined) {
      return undefined;
    }
    const key = createHash('sha256').update(url).digest('hex');
    return resolve(this.cache.directory, `${key}.json`);
  }

  private async readCache(url: string): Promise<PoliteResponse | null> {
    if (this.cache === undefined) {
      return null;
    }
    const path = this.cacheFilePath(url);
    if (path === undefined) {
      return null;
    }
    try {
      const raw = await readFile(path, 'utf8');
      const parsed: unknown = JSON.parse(raw);
      if (!isCacheEntry(parsed) || parsed.url !== url) {
        return null;
      }
      if (this.now() - parsed.fetchedAt > this.cache.ttlMs) {
        return null;
      }
      return {
        url: parsed.url,
        status: parsed.status,
        headers: new Headers(parsed.headers),
        body: parsed.body,
        fromCache: true,
      };
    } catch {
      return null;
    }
  }

  private async writeCache(response: PoliteResponse): Promise<void> {
    if (this.cache === undefined) {
      return;
    }
    const path = this.cacheFilePath(response.url);
    if (path === undefined) {
      return;
    }
    const headers: Record<string, string> = {};
    response.headers.forEach((value, key) => {
      headers[key] = value;
    });
    const entry: CacheEntry = {
      url: response.url,
      status: response.status,
      headers,
      body: response.body,
      fetchedAt: this.now(),
    };
    try {
      await mkdir(this.cache.directory, { recursive: true });
      await writeFile(path, JSON.stringify(entry), 'utf8');
    } catch {
      // Caching is an optional courtesy; failures must not break fetching.
    }
  }
}
