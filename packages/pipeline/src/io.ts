import type { Dirent } from 'node:fs';
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, relative, resolve, sep } from 'node:path';

import { parse as parseYaml } from 'yaml';

import type { Race } from './schema';

export const CANONICAL_RELATIVE_PATH = 'data/canonical/races.json';
export const SOURCES_RELATIVE_DIR = 'data/sources';
export const MANUAL_RELATIVE_DIR = 'data/manual';

function compareStrings(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Source snapshots in `data/sources/*.json` may be either a top-level array of
 * Source Layer records or an object with a `races` array.
 */
export async function loadSourceRecords(root: string): Promise<unknown[]> {
  const directory = resolve(root, SOURCES_RELATIVE_DIR);
  let entries: string[];
  try {
    entries = await readdir(directory);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return [];
    }
    throw error;
  }

  const files = entries
    .filter((name) => name.endsWith('.json'))
    .sort(compareStrings);
  const records: unknown[] = [];

  for (const file of files) {
    const relativePath = `${SOURCES_RELATIVE_DIR}/${file}`;
    const content = await readFile(join(directory, file), 'utf8');
    let parsed: unknown;
    try {
      parsed = JSON.parse(content);
    } catch (error) {
      throw new Error(
        `Failed to parse ${relativePath}: ${error instanceof Error ? error.message : String(error)}`,
        { cause: error },
      );
    }

    if (Array.isArray(parsed)) {
      records.push(...parsed);
    } else if (isRecord(parsed) && Array.isArray(parsed.races)) {
      records.push(...parsed.races);
    } else {
      throw new Error(
        `Invalid source snapshot ${relativePath}: expected an array of races or an object with a "races" array`,
      );
    }
  }

  return records;
}

async function collectYamlFiles(directory: string): Promise<string[]> {
  let entries: Dirent[];
  try {
    entries = await readdir(directory, { withFileTypes: true });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return [];
    }
    throw error;
  }

  entries.sort((a, b) => compareStrings(a.name, b.name));
  const files: string[] = [];
  for (const entry of entries) {
    const fullPath = join(directory, entry.name);
    if (entry.isDirectory()) {
      files.push(...(await collectYamlFiles(fullPath)));
    } else if (
      entry.isFile() &&
      (entry.name.endsWith('.yaml') || entry.name.endsWith('.yml'))
    ) {
      files.push(fullPath);
    }
  }
  return files;
}

/**
 * Manual Layer YAML files under `data/manual` (recursively) may be either a
 * YAML list of records or an object with a `races` list. Empty/comment-only
 * files are ignored.
 */
export async function loadManualRecords(root: string): Promise<unknown[]> {
  const directory = resolve(root, MANUAL_RELATIVE_DIR);
  const files = await collectYamlFiles(directory);
  const records: unknown[] = [];

  for (const file of files) {
    const relativePath = relative(root, file).split(sep).join('/');
    const content = await readFile(file, 'utf8');
    let parsed: unknown;
    try {
      parsed = parseYaml(content);
    } catch (error) {
      throw new Error(
        `Failed to parse ${relativePath}: ${error instanceof Error ? error.message : String(error)}`,
        { cause: error },
      );
    }

    if (parsed === null || parsed === undefined) {
      continue;
    }
    if (Array.isArray(parsed)) {
      records.push(...parsed);
    } else if (isRecord(parsed) && Array.isArray(parsed.races)) {
      records.push(...parsed.races);
    } else {
      throw new Error(
        `Invalid manual data file ${relativePath}: expected a YAML list of races or an object with a "races" list`,
      );
    }
  }

  return records;
}

export function serializeCanonicalRaces(races: readonly Race[]): string {
  return `${JSON.stringify(races, null, 2)}\n`;
}

export async function readCanonicalRaces(root: string): Promise<string | null> {
  try {
    return await readFile(resolve(root, CANONICAL_RELATIVE_PATH), 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return null;
    }
    throw error;
  }
}

export async function writeCanonicalRaces(
  root: string,
  races: readonly Race[],
): Promise<void> {
  const path = resolve(root, CANONICAL_RELATIVE_PATH);
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, serializeCanonicalRaces(races), 'utf8');
}
