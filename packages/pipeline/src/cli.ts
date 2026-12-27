import { access, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  CONNECTORS,
  SOURCE_IDS,
  type Connector,
  type SourceId,
} from './connectors';
import { evaluateSnapshotUpdate } from './guard';
import { PoliteClient } from './http/polite-client';
import {
  CANONICAL_RELATIVE_PATH,
  SOURCES_RELATIVE_DIR,
  loadManualRecords,
  loadSourceRecords,
  readCanonicalRaces,
  serializeCanonicalRaces,
  writeCanonicalRaces,
} from './io';
import { mergeRaces } from './merge';
import {
  canonicalRacesSchema,
  sourceRaceRecordSchema,
  type SourceRaceRecord,
} from './schema';

interface HelpOptions {
  help: true;
}

interface MergeOptions {
  help: false;
  command: 'merge';
  check: boolean;
  root: string;
}

type FetchSource = SourceId | 'all';

interface FetchOptions {
  help: false;
  command: 'fetch';
  source: FetchSource;
  outDir: string;
  root: string;
  allowDrop: boolean;
}

type CliOptions = HelpOptions | MergeOptions | FetchOptions;

export interface CliDependencies {
  connectors?: Partial<Record<SourceId, Connector>>;
  createClient?: () => PoliteClient;
  now?: () => Date;
  log?: (message: string) => void;
  warn?: (message: string) => void;
}

const sourceChoices = [...SOURCE_IDS, 'all'];
const sourceChoicesUsage = sourceChoices.join('|');
const sourceChoicesError = `${SOURCE_IDS.join(', ')}, or all`;

const usageText = [
  'Usage: tsx packages/pipeline/src/cli.ts merge [--check] [--root <dir>]',
  `       tsx packages/pipeline/src/cli.ts fetch [--source <${sourceChoicesUsage}>] [--out-dir <dir>] [--root <dir>] [--allow-drop]`,
].join('\n');

function parseSource(value: string): FetchSource {
  if (value === 'all' || (SOURCE_IDS as readonly string[]).includes(value)) {
    return value as FetchSource;
  }
  throw new Error(
    `Unsupported source "${value}". Expected ${sourceChoicesError}.`,
  );
}

function parseArgs(args: readonly string[], defaultRoot: string): CliOptions {
  let command: 'merge' | 'fetch' | undefined;
  let check = false;
  let root = process.env.MYNEXTRACE_ROOT ?? defaultRoot;
  let source: FetchSource = 'all';
  let outDir: string | undefined;
  let allowDrop = false;

  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index]!;
    if (arg === 'merge' || arg === 'fetch') {
      if (command !== undefined) {
        throw new Error(`Unexpected command "${arg}". ${usageText}`);
      }
      command = arg;
    } else if (arg === '--check') {
      check = true;
    } else if (arg === '--allow-drop') {
      allowDrop = true;
    } else if (arg === '--root') {
      const value = args[index + 1];
      if (value === undefined) {
        throw new Error('--root requires a directory path');
      }
      index += 1;
      root = value;
    } else if (arg.startsWith('--root=')) {
      const value = arg.slice('--root='.length);
      if (value.length === 0) {
        throw new Error('--root requires a directory path');
      }
      root = value;
    } else if (arg === '--source') {
      const value = args[index + 1];
      if (value === undefined) {
        throw new Error(`--source requires ${sourceChoicesError}`);
      }
      index += 1;
      source = parseSource(value);
    } else if (arg.startsWith('--source=')) {
      const value = arg.slice('--source='.length);
      if (value.length === 0) {
        throw new Error(`--source requires ${sourceChoicesError}`);
      }
      source = parseSource(value);
    } else if (arg === '--out-dir') {
      const value = args[index + 1];
      if (value === undefined) {
        throw new Error('--out-dir requires a directory path');
      }
      index += 1;
      outDir = value;
    } else if (arg.startsWith('--out-dir=')) {
      const value = arg.slice('--out-dir='.length);
      if (value.length === 0) {
        throw new Error('--out-dir requires a directory path');
      }
      outDir = value;
    } else if (arg === '-h' || arg === '--help') {
      return { help: true };
    } else {
      throw new Error(`Unknown argument "${arg}". ${usageText}`);
    }
  }

  if (command === undefined) {
    throw new Error(`Missing command. ${usageText}`);
  }

  const resolvedRoot = resolve(root);
  if (command === 'merge') {
    if (allowDrop) {
      throw new Error('--allow-drop is only supported for the fetch command');
    }
    return { help: false, command: 'merge', check, root: resolvedRoot };
  }

  if (check) {
    throw new Error('--check is only supported for the merge command');
  }
  return {
    help: false,
    command: 'fetch',
    source,
    root: resolvedRoot,
    outDir:
      outDir !== undefined
        ? resolve(outDir)
        : resolve(resolvedRoot, SOURCES_RELATIVE_DIR),
    allowDrop,
  };
}

function formatZodIssues(error: {
  issues: ReadonlyArray<{ path: PropertyKey[]; message: string }>;
}): string {
  return error.issues
    .map((issue) => {
      const path = issue.path.length > 0 ? issue.path.join('.') : '(root)';
      return `${path}: ${issue.message}`;
    })
    .join('; ');
}

const MAX_ERROR_CAUSE_DEPTH = 3;

interface ErrorLikeRecord {
  message?: unknown;
  name?: unknown;
  code?: unknown;
  cause?: unknown;
}

function formatErrorCauseSegment(cause: unknown): string | undefined {
  if (cause === undefined || cause === null) {
    return undefined;
  }
  if (typeof cause === 'string') {
    const trimmed = cause.trim();
    return trimmed.length > 0 ? trimmed : undefined;
  }
  if (typeof cause !== 'object') {
    return String(cause);
  }
  const record = cause as ErrorLikeRecord;
  const code =
    typeof record.code === 'string' && record.code.trim().length > 0
      ? record.code.trim()
      : undefined;
  const message =
    typeof record.message === 'string' && record.message.trim().length > 0
      ? record.message.trim()
      : undefined;
  if (code !== undefined && message !== undefined) {
    return `${code}: ${message}`;
  }
  return code ?? message;
}

export function formatErrorDetail(error: unknown): string {
  if (typeof error !== 'object' || error === null) {
    return String(error);
  }
  const record = error as ErrorLikeRecord;
  const message =
    typeof record.message === 'string' && record.message.trim().length > 0
      ? record.message.trim()
      : typeof record.name === 'string' && record.name.trim().length > 0
        ? record.name.trim()
        : undefined;
  if (message === undefined) {
    return String(error);
  }

  const segments: string[] = [message];
  const seen = new Set<string>([message]);
  let cause = record.cause;
  let depth = 0;
  while (cause !== undefined && cause !== null && depth < MAX_ERROR_CAUSE_DEPTH) {
    const segment = formatErrorCauseSegment(cause);
    if (
      segment !== undefined &&
      !seen.has(segment) &&
      !segments.some((existing) => existing.includes(segment))
    ) {
      seen.add(segment);
      segments.push(segment);
    }
    cause = typeof cause === 'object' ? (cause as ErrorLikeRecord).cause : undefined;
    depth += 1;
  }
  if (segments.length === 1) {
    return segments[0]!;
  }
  return `${segments[0]!} (${segments.slice(1).join(' -> ')})`;
}

function compareRaceRecords(a: SourceRaceRecord, b: SourceRaceRecord): number {
  if (a.startDate !== b.startDate) {
    return a.startDate < b.startDate ? -1 : 1;
  }
  if (a.id !== b.id) {
    return a.id < b.id ? -1 : 1;
  }
  return 0;
}

async function fileExists(path: string): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

async function writeSnapshot(
  path: string,
  records: readonly SourceRaceRecord[],
): Promise<void> {
  const directory = dirname(path);
  await mkdir(directory, { recursive: true });
  const content = `${JSON.stringify(records, null, 2)}\n`;
  const temporaryPath = `${path}.${process.pid}.tmp`;
  try {
    await writeFile(temporaryPath, content, 'utf8');
    await rename(temporaryPath, path);
  } catch (error) {
    await rm(temporaryPath, { force: true }).catch(() => undefined);
    throw error;
  }
}

async function readExistingSnapshot(
  path: string,
): Promise<SourceRaceRecord[]> {
  let content: string;
  try {
    content = await readFile(path, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return [];
    }
    throw error;
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(content);
  } catch (error) {
    throw new Error(
      `Failed to parse existing snapshot at ${path}: ${error instanceof Error ? error.message : String(error)}`,
      { cause: error },
    );
  }

  let records: unknown;
  if (Array.isArray(parsed)) {
    records = parsed;
  } else if (typeof parsed === 'object' && parsed !== null) {
    records = (parsed as { races?: unknown }).races;
  }
  if (!Array.isArray(records)) {
    throw new Error(
      `Invalid existing snapshot at ${path}: expected an array of races or an object with a "races" array`,
    );
  }

  return sourceRaceRecordSchema.array().parse(records);
}

async function runFetch(
  options: FetchOptions,
  dependencies: CliDependencies,
  log: (message: string) => void,
  warn: (message: string) => void,
): Promise<number> {
  const selectedSources: readonly SourceId[] =
    options.source === 'all' ? SOURCE_IDS : [options.source];
  const clientFactory =
    dependencies.createClient ?? (() => new PoliteClient());
  const client = clientFactory();
  let failures = 0;

  try {
    for (const sourceId of selectedSources) {
      const connector = dependencies.connectors?.[sourceId] ?? CONNECTORS[sourceId];
      const snapshotPath = join(options.outDir, `${sourceId}.json`);
      try {
        if (connector === undefined) {
          throw new Error(`Connector "${sourceId}" is not registered`);
        }
        const records = await connector.fetchRaces({
          client,
          ...(dependencies.now !== undefined ? { now: dependencies.now } : {}),
        });
        const validated = sourceRaceRecordSchema.array().parse(records);
        const sorted = [...validated].sort(compareRaceRecords);
        const previous = await readExistingSnapshot(snapshotPath);
        const decision = evaluateSnapshotUpdate(sourceId, previous, sorted);

        if (!decision.accepted && !options.allowDrop) {
          failures += 1;
          const countDetail = `${decision.previousCount} -> ${decision.nextCount} races`;
          const detail =
            decision.reason === 'catastrophic_drop'
              ? `reason: ${decision.reason}; ${countDetail} (minimum allowed: ${decision.minimumCount})`
              : `reason: ${decision.reason}; ${countDetail}`;
          if (previous.length > 0) {
            warn(
              `Warning: snapshot guard rejected update for "${sourceId}" (${detail}). ` +
                `Preserving existing snapshot at ${snapshotPath}. ` +
                'Pass --allow-drop only if this reduction is intentional.',
            );
          } else {
            warn(
              `Warning: snapshot guard rejected update for "${sourceId}" (${detail}). ` +
                `No snapshot written at ${snapshotPath}. ` +
                'Pass --allow-drop only if this reduction is intentional.',
            );
          }
          continue;
        }

        if (!decision.accepted) {
          warn(
            `Warning: snapshot guard rejected update for "${sourceId}" ` +
              `(reason: ${decision.reason}; ${decision.previousCount} -> ${decision.nextCount} races), ` +
              `but --allow-drop was set; overwriting ${snapshotPath}.`,
          );
        }

        await writeSnapshot(snapshotPath, sorted);
        log(`Fetched ${sorted.length} races from ${sourceId} -> ${snapshotPath}`);
      } catch (error) {
        failures += 1;
        const detail = formatErrorDetail(error);
        const exists = await fileExists(snapshotPath);
        if (exists) {
          warn(
            `Warning: connector "${sourceId}" failed: ${detail}. Preserving existing snapshot at ${snapshotPath}.`,
          );
        } else {
          warn(
            `Warning: connector "${sourceId}" failed: ${detail}. No snapshot written (no existing snapshot at ${snapshotPath}).`,
          );
        }
      }
    }

    return failures === 0 ? 0 : 1;
  } finally {
    await client.close?.();
  }
}

export async function runCli(
  args: readonly string[],
  dependencies: CliDependencies = {},
): Promise<number> {
  const defaultRoot = fileURLToPath(new URL('../../../', import.meta.url));
  const options = parseArgs(args, defaultRoot);
  const log = dependencies.log ?? ((message: string) => console.log(message));
  const warn = dependencies.warn ?? ((message: string) => console.error(message));

  if (options.help) {
    log(usageText);
    return 0;
  }

  if (options.command === 'fetch') {
    return runFetch(options, dependencies, log, warn);
  }

  const sourceRecords = await loadSourceRecords(options.root);
  const manualRecords = await loadManualRecords(options.root);
  const races = mergeRaces(sourceRecords, manualRecords);

  if (!options.check) {
    await writeCanonicalRaces(options.root, races);
    log(`Merged ${races.length} races into ${CANONICAL_RELATIVE_PATH}.`);
    return 0;
  }

  const actual = await readCanonicalRaces(options.root);
  if (actual === null) {
    warn(
      `Canonical dataset is missing at ${CANONICAL_RELATIVE_PATH}. Run \`pnpm pipeline:merge\` to generate it.`,
    );
    return 1;
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(actual);
  } catch (error) {
    warn(
      `Canonical dataset at ${CANONICAL_RELATIVE_PATH} is invalid JSON: ${error instanceof Error ? error.message : String(error)}`,
    );
    return 1;
  }

  const validation = canonicalRacesSchema.safeParse(parsed);
  if (!validation.success) {
    warn(
      `Canonical dataset at ${CANONICAL_RELATIVE_PATH} failed schema validation: ${formatZodIssues(validation.error)}`,
    );
    return 1;
  }

  const expected = serializeCanonicalRaces(races);
  if (actual !== expected) {
    warn(
      `Canonical dataset at ${CANONICAL_RELATIVE_PATH} is out of date. Run \`pnpm pipeline:merge\` to regenerate it.`,
    );
    return 1;
  }

  log(`Canonical dataset is up to date (${races.length} races).`);
  return 0;
}

const isMain =
  process.argv[1] !== undefined &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMain) {
  runCli(process.argv.slice(2))
    .then((code) => {
      process.exitCode = code;
    })
    .catch((error: unknown) => {
      console.error(formatErrorDetail(error));
      process.exitCode = 1;
    });
}
