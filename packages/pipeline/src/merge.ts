import { z } from 'zod';

import {
  manualOverrideEntrySchema,
  manualRaceEntrySchema,
  raceSchema,
  sourceRaceRecordSchema,
  type Category,
  type Discipline,
  type LocalizedText,
  type Race,
  type Region,
  type RegistrationWindow,
} from './schema';

export class RaceValidationError extends Error {
  readonly issues: readonly string[];

  constructor(message: string, issues: readonly string[] = []) {
    super(message);
    this.name = 'RaceValidationError';
    this.issues = issues;
  }
}

type ParsedSource = z.infer<typeof sourceRaceRecordSchema>;
type ParsedManual = z.infer<typeof manualOverrideEntrySchema>;
type PartialLocalized = Partial<LocalizedText>;
type PartialRegistration = Partial<RegistrationWindow>;

interface RaceGroup {
  sources: ParsedSource[];
  manuals: ParsedManual[];
}

interface Accumulator {
  name?: PartialLocalized;
  discipline?: Discipline;
  region?: Region;
  countryCode?: string;
  city?: PartialLocalized;
  venue?: PartialLocalized;
  startDate?: string;
  endDate?: string;
  series?: string[];
  categories?: Category[];
  registration?: PartialRegistration;
  officialUrl?: string;
  sources: Set<string>;
  lastVerifiedAt?: string;
  hasManualOverride: boolean;
  suppressed: boolean;
}

function compareStrings(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function formatZodIssues(error: z.ZodError): string[] {
  return error.issues.map((issue) => {
    const path = issue.path.length > 0 ? issue.path.join('.') : '(root)';
    return `${path}: ${issue.message}`;
  });
}

function getRecordId(input: unknown): string | undefined {
  if (typeof input === 'object' && input !== null && 'id' in input) {
    const value = (input as { id?: unknown }).id;
    if (typeof value === 'string') {
      return value;
    }
  }
  return undefined;
}

function parseSourceRecord(input: unknown, index: number): ParsedSource {
  const parsed = sourceRaceRecordSchema.safeParse(input);
  if (!parsed.success) {
    const id = getRecordId(input);
    const details = formatZodIssues(parsed.error);
    throw new RaceValidationError(
      `Invalid source race record at index ${index}${id !== undefined ? ` (id: "${id}")` : ''}: ${details.join('; ')}`,
      details,
    );
  }
  return parsed.data;
}

function parseManualRecord(input: unknown, index: number): ParsedManual {
  const parsed = manualOverrideEntrySchema.safeParse(input);
  if (!parsed.success) {
    const id = getRecordId(input);
    const details = formatZodIssues(parsed.error);
    throw new RaceValidationError(
      `Invalid manual race record at index ${index}${id !== undefined ? ` (id: "${id}")` : ''}: ${details.join('; ')}`,
      details,
    );
  }
  return parsed.data;
}

function groupRecords(
  sources: readonly ParsedSource[],
  manuals: readonly ParsedManual[],
): RaceGroup[] {
  const nodeCount = sources.length + manuals.length;
  const parent = Array.from({ length: nodeCount }, (_, index) => index);

  const find = (node: number): number => {
    let current = node;
    while (parent[current] !== current) {
      parent[current] = parent[parent[current]]!;
      current = parent[current]!;
    }
    return current;
  };

  const union = (a: number, b: number): void => {
    const rootA = find(a);
    const rootB = find(b);
    if (rootA === rootB) {
      return;
    }
    if (rootA < rootB) {
      parent[rootB] = rootA;
    } else {
      parent[rootA] = rootB;
    }
  };

  const firstByKey = new Map<string, number>();
  const register = (node: number, keys: readonly string[]): void => {
    for (const key of keys) {
      const existing = firstByKey.get(key);
      if (existing === undefined) {
        firstByKey.set(key, node);
      } else {
        union(existing, node);
      }
    }
  };

  sources.forEach((record, index) => {
    register(index, [record.id, ...(record.aliases ?? [])]);
  });
  manuals.forEach((record, index) => {
    register(sources.length + index, [record.id, ...(record.aliases ?? [])]);
  });

  const groups = new Map<number, RaceGroup>();
  const ensureGroup = (root: number): RaceGroup => {
    let group = groups.get(root);
    if (group === undefined) {
      group = { sources: [], manuals: [] };
      groups.set(root, group);
    }
    return group;
  };

  sources.forEach((record, index) => {
    ensureGroup(find(index)).sources.push(record);
  });
  manuals.forEach((record, index) => {
    ensureGroup(find(sources.length + index)).manuals.push(record);
  });

  return [...groups.values()];
}

function mergeLocalized(
  base: PartialLocalized | undefined,
  patch: PartialLocalized,
): PartialLocalized {
  const en = patch.en ?? base?.en;
  const zhHK = patch['zh-HK'] ?? base?.['zh-HK'];
  return {
    ...(en !== undefined ? { en } : {}),
    ...(zhHK !== undefined ? { 'zh-HK': zhHK } : {}),
  };
}

function mergeRegistration(
  base: PartialRegistration | undefined,
  patch: PartialRegistration,
): PartialRegistration {
  const status = patch.status ?? base?.status;
  const opensAt = patch.opensAt ?? base?.opensAt;
  const closesAt = patch.closesAt ?? base?.closesAt;
  const ballotOpensAt = patch.ballotOpensAt ?? base?.ballotOpensAt;
  const ballotClosesAt = patch.ballotClosesAt ?? base?.ballotClosesAt;
  const url = patch.url ?? base?.url;
  return {
    ...(status !== undefined ? { status } : {}),
    ...(opensAt !== undefined ? { opensAt } : {}),
    ...(closesAt !== undefined ? { closesAt } : {}),
    ...(ballotOpensAt !== undefined ? { ballotOpensAt } : {}),
    ...(ballotClosesAt !== undefined ? { ballotClosesAt } : {}),
    ...(url !== undefined ? { url } : {}),
  };
}

function timestampToMs(value: string): number {
  return Date.parse(value.length === 10 ? `${value}T00:00:00.000Z` : value);
}

function pickLatestTimestamp(current: string | undefined, candidate: string): string {
  if (current === undefined) {
    return candidate;
  }
  const currentMs = timestampToMs(current);
  const candidateMs = timestampToMs(candidate);
  if (candidateMs > currentMs) {
    return candidate;
  }
  if (candidateMs < currentMs) {
    return current;
  }
  return candidate > current ? candidate : current;
}

function compareSourceRecords(a: ParsedSource, b: ParsedSource): number {
  return (
    timestampToMs(a.provenance.lastVerifiedAt) -
      timestampToMs(b.provenance.lastVerifiedAt) ||
    compareStrings(a.id, b.id) ||
    compareStrings(JSON.stringify(a), JSON.stringify(b))
  );
}

function orderManualRecords(records: readonly ParsedManual[]): ParsedManual[] {
  return records
    .map((record, index) => ({
      record,
      index,
      isFullEntry: manualRaceEntrySchema.safeParse(record).success,
    }))
    .sort((a, b) => {
      if (a.isFullEntry !== b.isFullEntry) {
        return a.isFullEntry ? -1 : 1;
      }
      return a.index - b.index;
    })
    .map((entry) => entry.record);
}

function applyPatch(
  accumulator: Accumulator,
  patch: ParsedSource | ParsedManual,
  fromManual: boolean,
): void {
  if (patch.name !== undefined) {
    accumulator.name = mergeLocalized(accumulator.name, patch.name);
  }
  if (patch.discipline !== undefined) {
    accumulator.discipline = patch.discipline;
  }
  if (patch.region !== undefined) {
    accumulator.region = patch.region;
  }
  if (patch.countryCode !== undefined) {
    accumulator.countryCode = patch.countryCode;
  }
  if (patch.city !== undefined) {
    accumulator.city = mergeLocalized(accumulator.city, patch.city);
  }
  if (patch.venue !== undefined) {
    accumulator.venue = mergeLocalized(accumulator.venue, patch.venue);
  }
  if (patch.startDate !== undefined) {
    accumulator.startDate = patch.startDate;
  }
  if (patch.endDate !== undefined) {
    accumulator.endDate = patch.endDate;
  }
  if (patch.series !== undefined) {
    if (fromManual) {
      accumulator.series = [...patch.series];
    } else {
      const mergedSeries = new Set(accumulator.series ?? []);
      for (const series of patch.series) {
        mergedSeries.add(series);
      }
      accumulator.series = [...mergedSeries].sort(compareStrings);
    }
  }
  if (patch.categories !== undefined) {
    accumulator.categories = patch.categories;
  }
  if (patch.registration !== undefined) {
    accumulator.registration = mergeRegistration(
      accumulator.registration,
      patch.registration,
    );
  }
  if (patch.officialUrl !== undefined) {
    accumulator.officialUrl = patch.officialUrl;
  }

  if (patch.provenance !== undefined) {
    if (patch.provenance.sources !== undefined) {
      for (const source of patch.provenance.sources) {
        accumulator.sources.add(source);
      }
    }
    if (patch.provenance.lastVerifiedAt !== undefined) {
      accumulator.lastVerifiedAt = pickLatestTimestamp(
        accumulator.lastVerifiedAt,
        patch.provenance.lastVerifiedAt,
      );
    }
  }

  if (fromManual) {
    accumulator.hasManualOverride = true;
    const manual = patch as ParsedManual;
    if (manual.suppressed !== undefined) {
      accumulator.suppressed = manual.suppressed;
    }
  }
}

function mergeGroup(group: RaceGroup): Race | null {
  const manualIds = [...new Set(group.manuals.map((record) => record.id))].sort(
    compareStrings,
  );
  const sourceIds = [...new Set(group.sources.map((record) => record.id))].sort(
    compareStrings,
  );
  const canonicalId = manualIds[0] ?? sourceIds[0];
  if (canonicalId === undefined) {
    return null;
  }

  const accumulator: Accumulator = {
    sources: new Set<string>(),
    hasManualOverride: false,
    suppressed: false,
  };

  const sortedSources = [...group.sources].sort(compareSourceRecords);
  for (const source of sortedSources) {
    applyPatch(accumulator, source, false);
  }
  for (const manual of orderManualRecords(group.manuals)) {
    applyPatch(accumulator, manual, true);
  }

  if (accumulator.suppressed) {
    return null;
  }

  const candidate = {
    id: canonicalId,
    name: accumulator.name,
    discipline: accumulator.discipline,
    region: accumulator.region,
    countryCode: accumulator.countryCode,
    city: accumulator.city,
    ...(accumulator.venue !== undefined ? { venue: accumulator.venue } : {}),
    startDate: accumulator.startDate,
    ...(accumulator.endDate !== undefined ? { endDate: accumulator.endDate } : {}),
    series: accumulator.series,
    categories: accumulator.categories,
    registration: accumulator.registration,
    officialUrl: accumulator.officialUrl,
    provenance: {
      sources: [...accumulator.sources].sort(compareStrings),
      lastVerifiedAt: accumulator.lastVerifiedAt,
      hasManualOverride: accumulator.hasManualOverride,
    },
  };

  const parsed = raceSchema.safeParse(candidate);
  if (!parsed.success) {
    const details = formatZodIssues(parsed.error);
    throw new RaceValidationError(
      `Invalid merged race "${canonicalId}": ${details.join('; ')}`,
      details,
    );
  }
  return parsed.data;
}

/**
 * Merges normalized Source Layer records with Manual Layer records.
 *
 * - Records are grouped by `id` or declared `aliases[]`.
 * - Source records are folded deterministically (oldest verification first),
 *   unioning `series` tags across sources.
 * - Manual records are applied last with strict precedence, deep-merging
 *   localized text and registration windows; full curated entries are applied
 *   before partial field-level overrides, preserving input order within each
 *   tier so later entries win deterministically.
 * - `suppressed: true` removes the resulting race from canonical output.
 * - Every resulting race is validated against the canonical `Race` schema.
 */
export function mergeRaces(
  sourceRecords: readonly unknown[],
  manualRecords: readonly unknown[],
): Race[] {
  const parsedSources = sourceRecords.map((record, index) =>
    parseSourceRecord(record, index),
  );
  const parsedManuals = manualRecords.map((record, index) =>
    parseManualRecord(record, index),
  );

  const races: Race[] = [];
  for (const group of groupRecords(parsedSources, parsedManuals)) {
    const race = mergeGroup(group);
    if (race !== null) {
      races.push(race);
    }
  }

  races.sort(
    (a, b) => compareStrings(a.startDate, b.startDate) || compareStrings(a.id, b.id),
  );
  return races;
}
