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

import { runCli } from '../src/cli';
import type { Connector } from '../src/connectors/types';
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

  it('supports --source all and writes one validated snapshot per connector', async () => {
    const root = mkdtempSync(join(tmpdir(), 'mynextrace-fetch-all-'));
    try {
      const outDir = join(root, 'sources');
      const code = await runCli(
        ['fetch', '--source', 'all', '--out-dir', outDir],
        {
          connectors: {
            utmb: fakeConnector('utmb', async () => [sourceRace()]),
            'hk-m-mark': fakeConnector('hk-m-mark', async () => [
              sourceRace({
                id: 'hk-road-2027',
                name: { en: 'HK Road 2027', 'zh-HK': '香港路跑 2027' },
                discipline: 'road',
                region: 'hk',
                countryCode: 'HK',
                city: { en: 'Hong Kong', 'zh-HK': '香港' },
                series: ['hk-m-mark'],
                provenance: {
                  sources: ['hk-m-mark'],
                  lastVerifiedAt: '2026-12-25',
                  hasManualOverride: false,
                },
              }),
            ]),
            hyrox: fakeConnector('hyrox', async () => [
              sourceRace({
                id: 'hyrox-hk-2027',
                name: { en: 'HYROX Hong Kong 2027' },
                discipline: 'hyrox',
                region: 'hk',
                countryCode: 'HK',
                city: { en: 'Hong Kong' },
                series: ['hyrox'],
                provenance: {
                  sources: ['hyrox'],
                  lastVerifiedAt: '2026-12-25',
                  hasManualOverride: false,
                },
              }),
            ]),
          },
          createClient: offlineClientFactory(),
          log: () => undefined,
          warn: () => undefined,
        },
      );

      expect(code).toBe(0);
      for (const sourceId of ['utmb', 'hk-m-mark', 'hyrox']) {
        const path = join(outDir, `${sourceId}.json`);
        expect(existsSync(path)).toBe(true);
        const parsed: unknown = JSON.parse(readFileSync(path, 'utf8'));
        expect(() => sourceRaceRecordSchema.array().parse(parsed)).not.toThrow();
      }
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
