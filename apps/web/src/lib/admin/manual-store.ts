import {
  manualOverrideEntrySchema,
  manualRaceEntrySchema,
  type LocalizedText,
  type ManualOverrideEntry,
  type ManualRaceEntry,
  type ManualRecord,
  type Race,
  type RegistrationWindow,
} from '@mynextrace/pipeline/schema';
import { parse as parseYaml, stringify as stringifyYaml } from 'yaml';

import { computeLineDiff } from './diff.ts';
import type {
  AdminRaceRecord,
  FileDiff,
  ManualFileSnapshot,
  RaceLayer,
  RepoSnapshot,
  StagedBatch,
  StagedOperation,
} from './types.ts';

export const OVERRIDES_PATH = 'data/manual/overrides.yaml';
export const DEFAULT_HK_MANUAL_PATH = 'data/manual/hk/local-races.yaml';
export const DEFAULT_WMM_MANUAL_PATH = 'data/manual/global/wmm.yaml';
export const DEFAULT_WA_MANUAL_PATH = 'data/manual/global/world-athletics.yaml';
export const DEFAULT_GLOBAL_MANUAL_PATH = 'data/manual/global/global-races.yaml';

const MANUAL_YAML_PATH_PATTERN =
  /^data\/manual\/(?!.*\.\.)[^/]+(?:\/[^/]+)*\.ya?ml$/;

/**
 * Ensures a path targets a manual-layer YAML file under `data/manual/` and
 * cannot escape that boundary through absolute paths or `..` segments.
 */
export function assertValidManualPath(path: string): void {
  if (
    typeof path !== 'string' ||
    !MANUAL_YAML_PATH_PATTERN.test(path) ||
    path.split('/').includes('..')
  ) {
    throw new Error(
      `Invalid manual YAML path "${String(path)}": expected a relative path under data/manual/ ending in .yaml or .yml without ".." segments`,
    );
  }
}

function assertValidManualTargetFile(path: string): void {
  assertValidManualPath(path);
  if (path === OVERRIDES_PATH) {
    throw new Error(
      `Invalid target manual file "${path}": overrides.yaml is reserved for field-level overrides`,
    );
  }
}

type PartialLocalizedValue = NonNullable<ManualOverrideEntry['name']>;
type PartialRegistrationValue = NonNullable<ManualOverrideEntry['registration']>;

function compareStrings(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function cloneJson<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function formatZodIssues(error: {
  issues: ReadonlyArray<{ path: ReadonlyArray<PropertyKey>; message: string }>;
}): string {
  return error.issues
    .map((issue) => {
      const path =
        issue.path.length > 0
          ? issue.path.map((part) => String(part)).join('.')
          : '(root)';
      return `${path}: ${issue.message}`;
    })
    .join('; ');
}

function formatTodayIsoDate(now: Date = new Date()): string {
  const year = String(now.getFullYear()).padStart(4, '0');
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function deepEqual(left: unknown, right: unknown): boolean {
  if (left === right) {
    return true;
  }
  if (Array.isArray(left) && Array.isArray(right)) {
    if (left.length !== right.length) {
      return false;
    }
    return left.every((value, index) => deepEqual(value, right[index]));
  }
  if (isRecord(left) && isRecord(right)) {
    const leftKeys = Object.keys(left);
    const rightKeys = Object.keys(right);
    if (leftKeys.length !== rightKeys.length) {
      return false;
    }
    return leftKeys.every(
      (key) =>
        Object.prototype.hasOwnProperty.call(right, key) &&
        deepEqual(left[key], right[key]),
    );
  }
  return false;
}

export function resolveDefaultManualFile(
  entry: Pick<ManualRaceEntry, 'region' | 'series'>,
): string {
  if (entry.region === 'hk') {
    return DEFAULT_HK_MANUAL_PATH;
  }
  if (entry.series.includes('wmm')) {
    return DEFAULT_WMM_MANUAL_PATH;
  }
  if (entry.series.includes('world-athletics-label')) {
    return DEFAULT_WA_MANUAL_PATH;
  }
  return DEFAULT_GLOBAL_MANUAL_PATH;
}

function extractHeaderComment(rawText: string): string {
  const normalized = rawText.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const headerLines: string[] = [];
  for (const line of normalized.split('\n')) {
    if (!line.startsWith('#')) {
      break;
    }
    headerLines.push(line.replace(/[ \t]+$/g, ''));
  }
  return headerLines.join('\n');
}

export function parseManualYamlFile(
  path: string,
  rawText: string,
): ManualFileSnapshot {
  const headerComment = extractHeaderComment(rawText);
  let parsed: unknown;
  try {
    parsed = parseYaml(rawText);
  } catch (error) {
    throw new Error(
      `Failed to parse ${path}: ${error instanceof Error ? error.message : String(error)}`,
      { cause: error },
    );
  }

  let records: ManualRecord[];
  if (parsed === null || parsed === undefined) {
    records = [];
  } else if (Array.isArray(parsed)) {
    records = parsed as ManualRecord[];
  } else if (isRecord(parsed) && Array.isArray(parsed.races)) {
    records = parsed.races as ManualRecord[];
  } else {
    throw new Error(
      `Invalid manual data file ${path}: expected a YAML list of races or an object with a "races" list`,
    );
  }

  return {
    path,
    rawText,
    headerComment,
    records,
  };
}

export function serializeManualYamlFile(
  records: readonly ManualRecord[],
  headerComment?: string,
): string {
  const serializedBody =
    records.length === 0
      ? '[]'
      : stringifyYaml(records, { indent: 2, lineWidth: 0 }).replace(/\n+$/g, '');
  const yamlBody = `${serializedBody}\n`;
  const header = (headerComment ?? '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/\n+$/g, '');
  if (header.trim().length === 0) {
    return yamlBody;
  }
  return `${header}\n\n${yamlBody}`;
}

function mergeLocalizedPatch(
  base: LocalizedText,
  patch: PartialLocalizedValue,
): LocalizedText {
  const en = patch.en ?? base.en;
  const zhHK = patch['zh-HK'] ?? base['zh-HK'];
  return {
    en,
    ...(zhHK !== undefined ? { 'zh-HK': zhHK } : {}),
  };
}

function mergeRegistrationPatch(
  base: RegistrationWindow,
  patch: PartialRegistrationValue,
): RegistrationWindow {
  return {
    status: patch.status ?? base.status,
    ...(patch.opensAt ?? base.opensAt) !== undefined
      ? { opensAt: patch.opensAt ?? base.opensAt }
      : {},
    ...(patch.closesAt ?? base.closesAt) !== undefined
      ? { closesAt: patch.closesAt ?? base.closesAt }
      : {},
    ...(patch.ballotOpensAt ?? base.ballotOpensAt) !== undefined
      ? { ballotOpensAt: patch.ballotOpensAt ?? base.ballotOpensAt }
      : {},
    ...(patch.ballotClosesAt ?? base.ballotClosesAt) !== undefined
      ? { ballotClosesAt: patch.ballotClosesAt ?? base.ballotClosesAt }
      : {},
    ...(patch.url ?? base.url) !== undefined
      ? { url: patch.url ?? base.url }
      : {},
  };
}

function manualEntryToRace(entry: ManualRaceEntry): Race {
  return {
    id: entry.id,
    name: cloneJson(entry.name),
    discipline: entry.discipline,
    region: entry.region,
    countryCode: entry.countryCode,
    city: cloneJson(entry.city),
    ...(entry.venue !== undefined ? { venue: cloneJson(entry.venue) } : {}),
    startDate: entry.startDate,
    ...(entry.endDate !== undefined ? { endDate: entry.endDate } : {}),
    series: [...entry.series],
    categories: cloneJson(entry.categories),
    registration: cloneJson(entry.registration),
    officialUrl: entry.officialUrl,
    provenance: {
      sources: [...entry.provenance.sources],
      lastVerifiedAt: entry.provenance.lastVerifiedAt,
      hasManualOverride: entry.provenance.hasManualOverride ?? true,
    },
  };
}

function applyOverrideToRace(
  base: Race,
  override: ManualOverrideEntry,
): Race {
  const merged = cloneJson(base);
  if (override.name !== undefined) {
    merged.name = mergeLocalizedPatch(merged.name, override.name);
  }
  if (override.discipline !== undefined) {
    merged.discipline = override.discipline;
  }
  if (override.region !== undefined) {
    merged.region = override.region;
  }
  if (override.countryCode !== undefined) {
    merged.countryCode = override.countryCode;
  }
  if (override.city !== undefined) {
    merged.city = mergeLocalizedPatch(merged.city, override.city);
  }
  if (override.venue !== undefined) {
    if (merged.venue !== undefined) {
      merged.venue = mergeLocalizedPatch(merged.venue, override.venue);
    } else if (override.venue.en !== undefined) {
      merged.venue = {
        en: override.venue.en,
        ...(override.venue['zh-HK'] !== undefined
          ? { 'zh-HK': override.venue['zh-HK'] }
          : {}),
      };
    }
  }
  if (override.startDate !== undefined) {
    merged.startDate = override.startDate;
    if (
      override.endDate === undefined &&
      merged.endDate !== undefined &&
      merged.endDate < override.startDate
    ) {
      delete merged.endDate;
    }
  }
  if (override.endDate !== undefined) {
    merged.endDate = override.endDate;
  }
  if (override.series !== undefined) {
    merged.series = [...override.series];
  }
  if (override.categories !== undefined) {
    merged.categories = cloneJson(override.categories);
  }
  if (override.registration !== undefined) {
    merged.registration = mergeRegistrationPatch(
      merged.registration,
      override.registration,
    );
  }
  if (override.officialUrl !== undefined) {
    merged.officialUrl = override.officialUrl;
  }
  const sourceSet = new Set([
    ...merged.provenance.sources,
    ...(override.provenance?.sources ?? []),
  ]);
  const lastVerifiedAt =
    override.provenance?.lastVerifiedAt !== undefined &&
    override.provenance.lastVerifiedAt > merged.provenance.lastVerifiedAt
      ? override.provenance.lastVerifiedAt
      : merged.provenance.lastVerifiedAt;
  merged.provenance = {
    sources: [...sourceSet].sort(compareStrings),
    lastVerifiedAt,
    hasManualOverride: true,
  };
  return merged;
}

function isManualRaceEntryRecord(value: unknown): value is ManualRaceEntry {
  return manualRaceEntrySchema.safeParse(value).success;
}

function hasMeaningfulOverrideFields(override: ManualOverrideEntry): boolean {
  return Object.keys(override).some(
    (key) => key !== 'id' && key !== 'provenance',
  );
}

function stripSuppressionFromOverride(
  override: ManualOverrideEntry,
): ManualOverrideEntry | null {
  const clone = cloneJson(override);
  delete clone.suppressed;
  return hasMeaningfulOverrideFields(clone) ? clone : null;
}

export function buildAdminRaceList(
  snapshot: RepoSnapshot,
  batch?: StagedBatch,
): AdminRaceRecord[] {
  const canonicalById = new Map<string, Race>();
  for (const race of snapshot.canonicalRaces) {
    canonicalById.set(race.id, cloneJson(race));
  }

  const manualById = new Map<
    string,
    { entry: ManualRaceEntry; path: string }
  >();
  const overrideById = new Map<string, ManualOverrideEntry>();

  const manualPaths = Object.keys(snapshot.manualFiles).sort(compareStrings);
  for (const path of manualPaths) {
    const file = snapshot.manualFiles[path];
    if (file === undefined) {
      continue;
    }
    for (const record of file.records) {
      if (path === OVERRIDES_PATH) {
        const parsed = manualOverrideEntrySchema.safeParse(record);
        if (parsed.success) {
          overrideById.set(parsed.data.id, cloneJson(parsed.data));
        }
        continue;
      }
      if (isManualRaceEntryRecord(record)) {
        manualById.set(record.id, {
          entry: cloneJson(record),
          path,
        });
        continue;
      }
      const parsedOverride = manualOverrideEntrySchema.safeParse(record);
      if (parsedOverride.success) {
        overrideById.set(parsedOverride.data.id, cloneJson(parsedOverride.data));
      }
    }
  }

  const deletedManualIds = new Set<string>();
  if (batch !== undefined) {
    for (const operation of batch.operations) {
      applyPreviewOperation(
        operation,
        manualById,
        overrideById,
        deletedManualIds,
      );
    }
  }

  const allIds = new Set<string>();
  for (const id of canonicalById.keys()) {
    allIds.add(id);
  }
  for (const id of manualById.keys()) {
    allIds.add(id);
  }
  for (const id of overrideById.keys()) {
    allIds.add(id);
  }

  const records: AdminRaceRecord[] = [];
  for (const id of allIds) {
    if (deletedManualIds.has(id)) {
      continue;
    }
    const canonicalRace = canonicalById.get(id);
    const manualRef = manualById.get(id);
    const manualEntry = manualRef?.entry;
    const overrideEntry = overrideById.get(id);
    const suppressed =
      overrideEntry?.suppressed !== undefined
        ? overrideEntry.suppressed === true
        : manualEntry?.suppressed === true;

    let race: Race | undefined;
    if (manualEntry !== undefined) {
      race = manualEntryToRace(manualEntry);
    } else if (canonicalRace !== undefined) {
      race = cloneJson(canonicalRace);
    }
    if (race !== undefined && overrideEntry !== undefined) {
      race = applyOverrideToRace(race, overrideEntry);
    }

    let layer: RaceLayer;
    if (suppressed) {
      layer = 'suppressed';
    } else if (overrideEntry !== undefined) {
      layer = 'overridden';
    } else if (manualEntry !== undefined) {
      layer = 'manual';
    } else {
      layer = 'automated';
    }

    records.push({
      id,
      ...(race !== undefined ? { race } : {}),
      layer,
      ...(manualRef !== undefined
        ? { manualFilePath: manualRef.path }
        : {}),
      hasOverride: overrideEntry !== undefined,
      suppressed,
      ...(overrideEntry !== undefined
        ? { overrideEntry: cloneJson(overrideEntry) }
        : {}),
      ...(canonicalRace !== undefined
        ? { canonicalRace: cloneJson(canonicalRace) }
        : {}),
      ...(manualEntry !== undefined
        ? { manualEntry: cloneJson(manualEntry) }
        : {}),
    });
  }

  records.sort(
    (a, b) =>
      compareStrings(
        a.race?.startDate ?? '9999-12-31',
        b.race?.startDate ?? '9999-12-31',
      ) || compareStrings(a.id, b.id),
  );
  return records;
}

function applyPreviewOperation(
  operation: StagedOperation,
  manualById: Map<string, { entry: ManualRaceEntry; path: string }>,
  overrideById: Map<string, ManualOverrideEntry>,
  deletedManualIds: Set<string>,
): void {
  switch (operation.type) {
    case 'add':
      deletedManualIds.delete(operation.id);
      manualById.set(operation.id, {
        entry: cloneJson(operation.entry),
        path: operation.targetFile,
      });
      return;
    case 'edit-manual': {
      deletedManualIds.delete(operation.id);
      const existing = manualById.get(operation.id);
      manualById.set(operation.id, {
        entry: cloneJson(operation.entry),
        path: operation.targetFile || existing?.path || DEFAULT_GLOBAL_MANUAL_PATH,
      });
      return;
    }
    case 'edit-override':
      overrideById.set(operation.id, cloneJson(operation.override));
      return;
    case 'delete-manual':
      manualById.delete(operation.id);
      overrideById.delete(operation.id);
      deletedManualIds.add(operation.id);
      return;
    case 'suppress': {
      const existing = overrideById.get(operation.id);
      overrideById.set(operation.id, {
        ...(existing !== undefined ? cloneJson(existing) : {}),
        id: operation.id,
        suppressed: true,
      });
      return;
    }
    case 'unsuppress': {
      const existing = overrideById.get(operation.id);
      if (existing !== undefined && existing.suppressed === true) {
        const stripped = stripSuppressionFromOverride(existing);
        if (stripped === null) {
          overrideById.delete(operation.id);
        } else {
          overrideById.set(operation.id, stripped);
        }
      }
      const manualRef = manualById.get(operation.id);
      if (manualRef !== undefined && manualRef.entry.suppressed === true) {
        const entry = cloneJson(manualRef.entry);
        delete entry.suppressed;
        manualById.set(operation.id, { entry, path: manualRef.path });
      }
      return;
    }
  }
}

function diffLocalized(
  base: LocalizedText | undefined,
  edited: LocalizedText | undefined,
): PartialLocalizedValue | undefined {
  if (edited === undefined) {
    return undefined;
  }
  const diff: PartialLocalizedValue = {};
  if (base === undefined) {
    diff.en = edited.en;
    if (edited['zh-HK'] !== undefined) {
      diff['zh-HK'] = edited['zh-HK'];
    }
  } else {
    if (edited.en !== base.en) {
      diff.en = edited.en;
    }
    if (
      edited['zh-HK'] !== undefined &&
      edited['zh-HK'] !== base['zh-HK']
    ) {
      diff['zh-HK'] = edited['zh-HK'];
    }
  }
  return Object.keys(diff).length > 0 ? diff : undefined;
}

function diffRegistration(
  base: RegistrationWindow,
  edited: RegistrationWindow,
): PartialRegistrationValue | undefined {
  const diff: PartialRegistrationValue = {};
  const keys = [
    'status',
    'opensAt',
    'closesAt',
    'ballotOpensAt',
    'ballotClosesAt',
    'url',
  ] as const;
  for (const key of keys) {
    const editedValue = edited[key];
    if (editedValue !== undefined && editedValue !== base[key]) {
      (diff as Record<string, unknown>)[key] = editedValue;
    }
  }
  return Object.keys(diff).length > 0 ? diff : undefined;
}

export function computeMinimalOverride(
  canonical: Race,
  edited: ManualRaceEntry,
  existingOverride?: ManualOverrideEntry,
  verifiedDate?: string,
): ManualOverrideEntry {
  if (edited.id !== canonical.id) {
    throw new Error(
      `Cannot compute override for "${canonical.id}": edited race id "${edited.id}" does not match`,
    );
  }

  const computed: Record<string, unknown> = {};
  const nameDiff = diffLocalized(canonical.name, edited.name);
  if (nameDiff !== undefined) {
    computed.name = nameDiff;
  }
  const cityDiff = diffLocalized(canonical.city, edited.city);
  if (cityDiff !== undefined) {
    computed.city = cityDiff;
  }
  const venueDiff = diffLocalized(canonical.venue, edited.venue);
  if (venueDiff !== undefined) {
    computed.venue = venueDiff;
  }
  if (edited.discipline !== canonical.discipline) {
    computed.discipline = edited.discipline;
  }
  if (edited.region !== canonical.region) {
    computed.region = edited.region;
  }
  if (edited.countryCode !== canonical.countryCode) {
    computed.countryCode = edited.countryCode;
  }
  if (edited.startDate !== canonical.startDate) {
    computed.startDate = edited.startDate;
  }
  if (
    edited.endDate !== undefined &&
    edited.endDate !== canonical.endDate
  ) {
    computed.endDate = edited.endDate;
  }
  if (!deepEqual(edited.series, canonical.series)) {
    computed.series = [...edited.series];
  }
  if (!deepEqual(edited.categories, canonical.categories)) {
    computed.categories = cloneJson(edited.categories);
  }
  const registrationDiff = diffRegistration(
    canonical.registration,
    edited.registration,
  );
  if (registrationDiff !== undefined) {
    computed.registration = registrationDiff;
  }
  if (edited.officialUrl !== canonical.officialUrl) {
    computed.officialUrl = edited.officialUrl;
  }
  if (edited.aliases !== undefined) {
    computed.aliases = [...edited.aliases];
  }
  if (edited.suppressed === true) {
    computed.suppressed = true;
  } else if (
    edited.suppressed === false &&
    existingOverride?.suppressed === true
  ) {
    computed.suppressed = false;
  }

  const result: Record<string, unknown> = { id: canonical.id };
  for (const [key, value] of Object.entries(computed)) {
    result[key] = value;
  }
  if (computed.aliases === undefined && existingOverride?.aliases !== undefined) {
    result.aliases = [...existingOverride.aliases];
  }
  if (
    computed.suppressed === undefined &&
    existingOverride?.suppressed !== undefined
  ) {
    result.suppressed = existingOverride.suppressed;
  }
  const existingSources = existingOverride?.provenance?.sources;
  result.provenance = {
    ...(existingSources !== undefined ? { sources: [...existingSources] } : {}),
    lastVerifiedAt: verifiedDate ?? formatTodayIsoDate(),
  };

  const parsed = manualOverrideEntrySchema.safeParse(result);
  if (!parsed.success) {
    throw new Error(
      `Invalid manual override for "${canonical.id}": ${formatZodIssues(parsed.error)}`,
    );
  }
  return parsed.data;
}

interface WorkingFile {
  path: string;
  existed: boolean;
  rawText: string;
  headerComment: string;
  records: ManualRecord[];
  originalRecordsJson: string;
}

function parseManualEntryOrThrow(
  entry: unknown,
  id: string,
): ManualRaceEntry {
  const parsed = manualRaceEntrySchema.safeParse(entry);
  if (!parsed.success) {
    throw new Error(
      `Invalid manual race entry for "${id}": ${formatZodIssues(parsed.error)}`,
    );
  }
  return parsed.data;
}

function parseOverrideOrThrow(
  override: unknown,
  id: string,
): ManualOverrideEntry {
  const parsed = manualOverrideEntrySchema.safeParse(override);
  if (!parsed.success) {
    throw new Error(
      `Invalid manual override entry for "${id}": ${formatZodIssues(parsed.error)}`,
    );
  }
  return parsed.data;
}

export function applyBatchToFiles(
  snapshot: RepoSnapshot,
  batch: StagedBatch,
): FileDiff[] {
  const files = new Map<string, WorkingFile>();
  for (const path of Object.keys(snapshot.manualFiles).sort(compareStrings)) {
    const source = snapshot.manualFiles[path];
    if (source === undefined) {
      continue;
    }
    const records = cloneJson(source.records);
    files.set(path, {
      path,
      existed: true,
      rawText: source.rawText,
      headerComment: source.headerComment,
      records,
      originalRecordsJson: JSON.stringify(records),
    });
  }

  const getFile = (path: string): WorkingFile => {
    let file = files.get(path);
    if (file === undefined) {
      file = {
        path,
        existed: false,
        rawText: '',
        headerComment: '',
        records: [],
        originalRecordsJson: '[]',
      };
      files.set(path, file);
    }
    return file;
  };

  const isDuplicateExistingId = (id: string): boolean => {
    if (snapshot.canonicalRaces.some((race) => race.id === id)) {
      return true;
    }
    for (const file of files.values()) {
      if (file.records.some((record) => record.id === id)) {
        return true;
      }
    }
    return false;
  };

  for (const operation of batch.operations) {
    switch (operation.type) {
      case 'add': {
        assertValidManualTargetFile(operation.targetFile);
        const entry = parseManualEntryOrThrow(operation.entry, operation.id);
        if (entry.id !== operation.id) {
          throw new Error(
            `Staged add id "${operation.id}" does not match entry id "${entry.id}"`,
          );
        }
        if (isDuplicateExistingId(operation.id)) {
          throw new Error(
            `Duplicate race id "${operation.id}": a race with this id already exists`,
          );
        }
        const target = getFile(operation.targetFile);
        target.records.push(cloneJson(entry));
        break;
      }
      case 'edit-manual': {
        assertValidManualTargetFile(operation.targetFile);
        const entry = parseManualEntryOrThrow(operation.entry, operation.id);
        if (entry.id !== operation.id) {
          throw new Error(
            `Staged edit-manual id "${operation.id}" does not match entry id "${entry.id}"`,
          );
        }
        let foundFile: WorkingFile | undefined;
        let foundIndex = -1;
        if (operation.targetFile !== OVERRIDES_PATH) {
          const preferred = files.get(operation.targetFile);
          if (preferred !== undefined) {
            const index = preferred.records.findIndex(
              (record) => record.id === operation.id,
            );
            if (index !== -1) {
              foundFile = preferred;
              foundIndex = index;
            }
          }
        }
        if (foundFile === undefined) {
          for (const path of [...files.keys()].sort(compareStrings)) {
            if (path === OVERRIDES_PATH) {
              continue;
            }
            const file = files.get(path)!;
            const index = file.records.findIndex(
              (record) => record.id === operation.id,
            );
            if (index !== -1) {
              foundFile = file;
              foundIndex = index;
              break;
            }
          }
        }
        if (foundFile === undefined) {
          throw new Error(
            `Cannot edit manual race "${operation.id}": no existing manual entry found`,
          );
        }
        if (foundFile.path === operation.targetFile) {
          foundFile.records[foundIndex] = cloneJson(entry);
        } else {
          foundFile.records.splice(foundIndex, 1);
          const target = getFile(operation.targetFile);
          const existingIndex = target.records.findIndex(
            (record) => record.id === operation.id,
          );
          if (existingIndex !== -1) {
            target.records[existingIndex] = cloneJson(entry);
          } else {
            target.records.push(cloneJson(entry));
          }
        }
        break;
      }
      case 'edit-override': {
        const override = parseOverrideOrThrow(
          operation.override,
          operation.id,
        );
        if (override.id !== operation.id) {
          throw new Error(
            `Staged edit-override id "${operation.id}" does not match override id "${override.id}"`,
          );
        }
        const file = getFile(OVERRIDES_PATH);
        const index = file.records.findIndex(
          (record) => record.id === operation.id,
        );
        if (index !== -1) {
          file.records[index] = cloneJson(override);
        } else {
          file.records.push(cloneJson(override));
        }
        break;
      }
      case 'delete-manual': {
        assertValidManualTargetFile(operation.targetFile);
        let removed = false;
        for (const path of [...files.keys()].sort(compareStrings)) {
          if (path === OVERRIDES_PATH) {
            continue;
          }
          const file = files.get(path)!;
          const remaining = file.records.filter(
            (record) => record.id !== operation.id,
          );
          if (remaining.length !== file.records.length) {
            file.records = remaining;
            removed = true;
          }
        }
        if (!removed) {
          throw new Error(
            `Cannot delete manual race "${operation.id}": no existing manual entry found`,
          );
        }
        const overridesFile = files.get(OVERRIDES_PATH);
        if (overridesFile !== undefined) {
          overridesFile.records = overridesFile.records.filter(
            (record) => record.id !== operation.id,
          );
        }
        break;
      }
      case 'suppress': {
        const file = getFile(OVERRIDES_PATH);
        const index = file.records.findIndex(
          (record) => record.id === operation.id,
        );
        if (index !== -1) {
          const existing = cloneJson(
            file.records[index],
          ) as unknown as ManualOverrideEntry;
          if (existing.suppressed === true) {
            break;
          }
          const next = parseOverrideOrThrow(
            { ...existing, suppressed: true },
            operation.id,
          );
          file.records[index] = next;
        } else {
          const next = parseOverrideOrThrow(
            { id: operation.id, suppressed: true },
            operation.id,
          );
          file.records.push(next);
        }
        break;
      }
      case 'unsuppress': {
        const overridesFile = files.get(OVERRIDES_PATH);
        if (overridesFile !== undefined) {
          const index = overridesFile.records.findIndex(
            (record) => record.id === operation.id,
          );
          if (index !== -1) {
            const existing = cloneJson(
              overridesFile.records[index],
            ) as unknown as ManualOverrideEntry;
            if (existing.suppressed === true) {
              delete existing.suppressed;
              if (hasMeaningfulOverrideFields(existing)) {
                overridesFile.records[index] = parseOverrideOrThrow(
                  existing,
                  operation.id,
                );
              } else {
                overridesFile.records.splice(index, 1);
              }
            }
          }
        }
        for (const [path, file] of files) {
          if (path === OVERRIDES_PATH) {
            continue;
          }
          const index = file.records.findIndex(
            (record) =>
              record.id === operation.id &&
              isManualRaceEntryRecord(record) &&
              record.suppressed === true,
          );
          if (index !== -1) {
            const entry = parseManualEntryOrThrow(
              file.records[index],
              operation.id,
            );
            delete entry.suppressed;
            file.records[index] = parseManualEntryOrThrow(
              entry,
              operation.id,
            );
          }
        }
        break;
      }
    }
  }

  const diffs: FileDiff[] = [];
  for (const path of [...files.keys()].sort(compareStrings)) {
    const working = files.get(path)!;
    if (JSON.stringify(working.records) === working.originalRecordsJson) {
      continue;
    }
    const before = working.existed ? working.rawText : '';
    const after = serializeManualYamlFile(
      working.records,
      working.headerComment,
    );
    if (after === before) {
      continue;
    }
    diffs.push({
      path,
      status: working.existed ? 'modified' : 'added',
      before,
      after,
      lines: computeLineDiff(before, after),
    });
  }
  return diffs;
}
