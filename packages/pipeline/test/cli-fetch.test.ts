import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { formatErrorDetail, runCli } from '../src/cli';
import type { Connector, SourceId } from '../src/connectors/types';
import { ComplianceBlockedError, PoliteClient } from '../src/http/polite-client';
import {
  sourceRaceRecordSchema,
  type SourceRaceRecord,
} from '../src/schema';

function sourceRace(overrides: Partial<SourceRaceRecord> = {}): SourceRaceRecord {
  return {
    id: 'utmb-test-race-2027',
    name: { en: 'UTMB Test Race 2027' },
    discipline: 'trail',
    region: 'global',
    countryCode: 'FR',
    city: { en: 'Chamonix' },
    venue: { en: 'Chamonix' },
    startDate: '2027-08-27',
    series: ['utmb-world-series'],
    categories: [{ name: { en: '100K' }, distanceKm: 100, elevationGainM: 5000 }],
    registration: { status: 'open' },
    officialUrl: 'https://utmb.world/',
    provenance: {
      sources: ['utmb'],
      lastVerifiedAt: '2026-12-25',
      hasManualOverride: false,
    },
    ...overrides,
  };
}

function numberedRaces(count: number): SourceRaceRecord[] {
  return Array.from({ length: count }, (_, index) =>
    sourceRace({
      id: `race-${String(index + 1)}`,
      name: { en: `UTMB Race ${String(index + 1)}` },
    }),
  );
}

function fakeConnector(
  id: Connector['id'],
  fetchRaces: Connector['fetchRaces'],
): Connector {
  return { id, displayName: `Fake ${id}`, fetchRaces };
}

const ALL_SOURCE_IDS: readonly SourceId[] = [
  'utmb',
  'hk-m-mark',
  'hyrox',
  'hkaaa',
  'duv-hk',
  'bibly-hk',
  'hkmarathonpro',
  'action-asia',
  'rts-raceresults',
  'avohk',
];

function offlineClientFactory(): () => PoliteClient {
  return () =>
    new PoliteClient({
      fetch: async () => {
        throw new Error('Unexpected live network request in CLI unit test');
      },
    });
}

describe('fetch CLI', () => {
  it('writes deterministic Zod-validated snapshots to --out-dir', async () => {
    const root = mkdtempSync(join(tmpdir(), 'mynextrace-fetch-'));
    try {
      const outDir = join(root, 'sources');
      const later = sourceRace({
        id: 'later-race-2027',
        name: { en: 'Later Race 2027' },
        startDate: '2027-09-10',
      });
      const earlier = sourceRace({
        id: 'earlier-race-2027',
        name: { en: 'Earlier Race 2027' },
        startDate: '2027-01-15',
      });
      const logs: string[] = [];

      const code = await runCli(
        ['fetch', '--source', 'utmb', '--out-dir', outDir],
        {
          connectors: {
            utmb: fakeConnector('utmb', async () => [later, earlier]),
          },
          createClient: offlineClientFactory(),
          now: () => new Date('2026-12-25T08:00:00.000Z'),
          log: (message) => logs.push(message),
          warn: () => undefined,
        },
      );

      expect(code).toBe(0);
      const snapshotPath = join(outDir, 'utmb.json');
      expect(existsSync(snapshotPath)).toBe(true);
      const content = readFileSync(snapshotPath, 'utf8');
      const parsed: unknown = JSON.parse(content);
      const validated = sourceRaceRecordSchema.array().parse(parsed);
      expect(validated.map((record) => record.id)).toEqual([
        'earlier-race-2027',
        'later-race-2027',
      ]);
      expect(content).toBe(`${JSON.stringify(validated, null, 2)}\n`);
      expect(existsSync(join(outDir, 'hk-m-mark.json'))).toBe(false);
      expect(existsSync(join(outDir, 'hyrox.json'))).toBe(false);
      expect(logs.join('\n')).toMatch(/utmb/i);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('supports --source all and writes one validated snapshot per registered connector', async () => {
    const root = mkdtempSync(join(tmpdir(), 'mynextrace-fetch-all-'));
    try {
      const outDir = join(root, 'sources');
      const connectors = Object.fromEntries(
        ALL_SOURCE_IDS.map((sourceId) => [
          sourceId,
          fakeConnector(sourceId, async () => [
            sourceRace({
              id: `${sourceId}-race-2027`,
              name: { en: `${sourceId} Race 2027` },
              startDate: '2027-06-01',
              provenance: {
                sources: [sourceId],
                lastVerifiedAt: '2026-12-25',
                hasManualOverride: false,
              },
            }),
          ]),
        ]),
      ) as Partial<Record<SourceId, Connector>>;
      const code = await runCli(
        ['fetch', '--source', 'all', '--out-dir', outDir],
        {
          connectors,
          createClient: offlineClientFactory(),
          log: () => undefined,
          warn: () => undefined,
        },
      );

      expect(code).toBe(0);
      for (const sourceId of ALL_SOURCE_IDS) {
        const path = join(outDir, `${sourceId}.json`);
        expect(existsSync(path)).toBe(true);
        const parsed: unknown = JSON.parse(readFileSync(path, 'utf8'));
        expect(() => sourceRaceRecordSchema.array().parse(parsed)).not.toThrow();
      }
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('derives valid --source values, usage, and errors dynamically from SOURCE_IDS', async () => {
    const logs: string[] = [];
    const helpCode = await runCli(['--help'], {
      log: (message) => logs.push(message),
      warn: () => undefined,
    });
    expect(helpCode).toBe(0);
    const usage = logs.join('\n');
    expect(usage).toContain(ALL_SOURCE_IDS.join('|'));
    expect(usage).toContain('|all>');

    const missingValue = await runCli(['fetch', '--source'], {
      createClient: offlineClientFactory(),
      log: () => undefined,
      warn: () => undefined,
    }).catch((caught: unknown) => caught);
    expect(String(missingValue)).toMatch(/--source requires/);
    for (const sourceId of ALL_SOURCE_IDS) {
      expect(String(missingValue)).toContain(sourceId);
    }

    const unsupported = await runCli(
      ['fetch', '--source', 'not-a-source'],
      {
        createClient: offlineClientFactory(),
        log: () => undefined,
        warn: () => undefined,
      },
    ).catch((caught: unknown) => caught);
    expect(String(unsupported)).toMatch(/Unsupported source "not-a-source"/);
    for (const sourceId of ALL_SOURCE_IDS) {
      expect(String(unsupported)).toContain(sourceId);
    }
  });

  it.each(ALL_SOURCE_IDS)('accepts --source %s', async (sourceId) => {
    const root = mkdtempSync(join(tmpdir(), `mynextrace-fetch-${sourceId}-`));
    try {
      const outDir = join(root, 'sources');
      const code = await runCli(
        ['fetch', '--source', sourceId, '--out-dir', outDir],
        {
          connectors: {
            [sourceId]: fakeConnector(sourceId, async () => [
              sourceRace({
                id: `${sourceId}-race-2027`,
                name: { en: `${sourceId} Race 2027` },
                provenance: {
                  sources: [sourceId],
                  lastVerifiedAt: '2026-12-25',
                  hasManualOverride: false,
                },
              }),
            ]),
          } as Partial<Record<SourceId, Connector>>,
          createClient: offlineClientFactory(),
          log: () => undefined,
          warn: () => undefined,
        },
      );

      expect(code).toBe(0);
      expect(existsSync(join(outDir, `${sourceId}.json`))).toBe(true);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('preserves an existing snapshot and warns when a connector fails or returns invalid data', async () => {
    const root = mkdtempSync(join(tmpdir(), 'mynextrace-fetch-fail-'));
    try {
      const outDir = join(root, 'sources');
      mkdirSync(outDir, { recursive: true });
      const utmbPath = join(outDir, 'utmb.json');
      const existingContent = JSON.stringify([{ id: 'preserved-old-snapshot' }]);
      writeFileSync(utmbPath, existingContent, 'utf8');
      const warnings: string[] = [];

      const blockedCode = await runCli(
        ['fetch', '--source', 'utmb', '--out-dir', outDir],
        {
          connectors: {
            utmb: fakeConnector('utmb', async () => {
              throw new ComplianceBlockedError({
                url: 'https://api.utmb.world/search/races',
                hostname: 'api.utmb.world',
                status: 403,
                reason: 'http_403',
              });
            }),
          },
          createClient: offlineClientFactory(),
          log: () => undefined,
          warn: (message) => warnings.push(message),
        },
      );

      expect(blockedCode).toBe(1);
      expect(readFileSync(utmbPath, 'utf8')).toBe(existingContent);
      expect(warnings.join('\n')).toMatch(/warning/i);
      expect(warnings.join('\n')).toMatch(/utmb/i);
      expect(warnings.join('\n')).toMatch(/preserv/i);

      warnings.length = 0;
      const invalidCode = await runCli(
        ['fetch', '--source', 'utmb', '--out-dir', outDir],
        {
          connectors: {
            utmb: fakeConnector(
              'utmb',
              async () => [{ id: 'not-a-valid-record' }] as unknown as SourceRaceRecord[],
            ),
          },
          createClient: offlineClientFactory(),
          log: () => undefined,
          warn: (message) => warnings.push(message),
        },
      );

      expect(invalidCode).toBe(1);
      expect(readFileSync(utmbPath, 'utf8')).toBe(existingContent);
      expect(warnings.join('\n')).toMatch(/warning/i);
      expect(warnings.join('\n')).toMatch(/preserv/i);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('logs error.cause details such as undici connect timeouts in warnings', async () => {
    const root = mkdtempSync(join(tmpdir(), 'mynextrace-fetch-cause-'));
    try {
      const outDir = join(root, 'sources');
      const warnings: string[] = [];
      let closed = false;
      const connectTimeout = Object.assign(new Error('Connect Timeout Error'), {
        code: 'UND_ERR_CONNECT_TIMEOUT',
      });
      const fetchFailed = Object.assign(new TypeError('fetch failed'), {
        cause: connectTimeout,
      });

      const code = await runCli(
        ['fetch', '--source', 'action-asia', '--out-dir', outDir],
        {
          createClient: () => {
            const client = new PoliteClient({
              fetch: async () => {
                throw fetchFailed;
              },
              maxRetries: 0,
              sleep: async () => undefined,
            });
            client.close = async () => {
              closed = true;
            };
            return client;
          },
          log: () => undefined,
          warn: (message) => warnings.push(message),
        },
      );

      expect(code).toBe(1);
      expect(closed).toBe(true);
      const output = warnings.join('\n');
      expect(output).toMatch(/fetch failed/);
      expect(output).toContain('UND_ERR_CONNECT_TIMEOUT');
      expect(output).toContain('Connect Timeout Error');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('formats chained error causes without duplicate messages and within depth bounds', () => {
    const connectTimeout = Object.assign(
      new Error('Connect Timeout Error'),
      { code: 'UND_ERR_CONNECT_TIMEOUT' },
    );
    const fetchFailed = Object.assign(new TypeError('fetch failed'), {
      cause: connectTimeout,
    });
    expect(formatErrorDetail(fetchFailed)).toBe(
      'fetch failed (UND_ERR_CONNECT_TIMEOUT: Connect Timeout Error)',
    );

    const duplicate = Object.assign(new Error('fetch failed'), {
      cause: new Error('fetch failed'),
    });
    expect(formatErrorDetail(duplicate)).toBe('fetch failed');

    const depthFour = new Error('level 1', {
      cause: new Error('level 2', {
        cause: new Error('level 3', {
          cause: new Error('level 4', {
            cause: new Error('level 5'),
          }),
        }),
      }),
    });
    const formatted = formatErrorDetail(depthFour);
    expect(formatted).toContain('level 1');
    expect(formatted).toContain('level 2');
    expect(formatted).toContain('level 3');
    expect(formatted).toContain('level 4');
    expect(formatted).not.toContain('level 5');
    expect(formatErrorDetail('plain failure')).toBe('plain failure');
  });

  it('fails closed and preserves an existing snapshot when a connector returns 0 races', async () => {
    const root = mkdtempSync(join(tmpdir(), 'mynextrace-fetch-empty-'));
    try {
      const outDir = join(root, 'sources');
      mkdirSync(outDir, { recursive: true });
      const utmbPath = join(outDir, 'utmb.json');
      const existingContent = `${JSON.stringify(numberedRaces(4), null, 2)}\n`;
      writeFileSync(utmbPath, existingContent, 'utf8');
      const warnings: string[] = [];

      const code = await runCli(
        ['fetch', '--source', 'utmb', '--out-dir', outDir],
        {
          connectors: {
            utmb: fakeConnector('utmb', async () => []),
          },
          createClient: offlineClientFactory(),
          log: () => undefined,
          warn: (message) => warnings.push(message),
        },
      );

      expect(code).toBe(1);
      expect(readFileSync(utmbPath, 'utf8')).toBe(existingContent);
      expect(warnings.join('\n')).toMatch(/warning/i);
      expect(warnings.join('\n')).toMatch(/utmb/i);
      expect(warnings.join('\n')).toMatch(/empty_snapshot/);
      expect(warnings.join('\n')).toMatch(/preserv/i);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('fails closed and preserves an existing snapshot on a >50% catastrophic drop', async () => {
    const root = mkdtempSync(join(tmpdir(), 'mynextrace-fetch-drop-'));
    try {
      const outDir = join(root, 'sources');
      mkdirSync(outDir, { recursive: true });
      const utmbPath = join(outDir, 'utmb.json');
      const existingContent = `${JSON.stringify(numberedRaces(10), null, 2)}\n`;
      writeFileSync(utmbPath, existingContent, 'utf8');
      const warnings: string[] = [];

      const code = await runCli(
        ['fetch', '--source', 'utmb', '--out-dir', outDir],
        {
          connectors: {
            utmb: fakeConnector('utmb', async () => numberedRaces(4)),
          },
          createClient: offlineClientFactory(),
          log: () => undefined,
          warn: (message) => warnings.push(message),
        },
      );

      expect(code).toBe(1);
      expect(readFileSync(utmbPath, 'utf8')).toBe(existingContent);
      expect(warnings.join('\n')).toMatch(/warning/i);
      expect(warnings.join('\n')).toMatch(/catastrophic_drop/);
      expect(warnings.join('\n')).toMatch(/preserv/i);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('does not write an empty initial snapshot', async () => {
    const root = mkdtempSync(join(tmpdir(), 'mynextrace-fetch-initial-empty-'));
    try {
      const outDir = join(root, 'sources');
      const warnings: string[] = [];

      const code = await runCli(
        ['fetch', '--source', 'hyrox', '--out-dir', outDir],
        {
          connectors: {
            hyrox: fakeConnector('hyrox', async () => []),
          },
          createClient: offlineClientFactory(),
          log: () => undefined,
          warn: (message) => warnings.push(message),
        },
      );

      expect(code).toBe(1);
      expect(existsSync(join(outDir, 'hyrox.json'))).toBe(false);
      expect(warnings.join('\n')).toMatch(/warning/i);
      expect(warnings.join('\n')).toMatch(/empty_initial_snapshot/);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('allows overwriting a rejected snapshot only when --allow-drop is passed', async () => {
    const root = mkdtempSync(join(tmpdir(), 'mynextrace-fetch-allow-drop-'));
    try {
      const outDir = join(root, 'sources');
      mkdirSync(outDir, { recursive: true });
      const utmbPath = join(outDir, 'utmb.json');
      const existingContent = `${JSON.stringify(numberedRaces(4), null, 2)}\n`;
      writeFileSync(utmbPath, existingContent, 'utf8');
      const warnings: string[] = [];

      const code = await runCli(
        ['fetch', '--source', 'utmb', '--out-dir', outDir, '--allow-drop'],
        {
          connectors: {
            utmb: fakeConnector('utmb', async () => numberedRaces(1)),
          },
          createClient: offlineClientFactory(),
          log: () => undefined,
          warn: (message) => warnings.push(message),
        },
      );

      expect(code).toBe(0);
      expect(readFileSync(utmbPath, 'utf8')).not.toBe(existingContent);
      const parsed: unknown = JSON.parse(readFileSync(utmbPath, 'utf8'));
      expect(sourceRaceRecordSchema.array().parse(parsed)).toHaveLength(1);
      expect(warnings.join('\n')).toMatch(/allow-drop/i);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
