import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  CANONICAL_RELATIVE_PATH,
  loadManualRecords,
  loadSourceRecords,
  readCanonicalRaces,
  serializeCanonicalRaces,
  writeCanonicalRaces,
} from './io';
import { mergeRaces } from './merge';
import { canonicalRacesSchema } from './schema';

interface HelpOptions {
  help: true;
}

interface MergeOptions {
  help: false;
  check: boolean;
  root: string;
}

type CliOptions = HelpOptions | MergeOptions;

const usageText =
  'Usage: tsx packages/pipeline/src/cli.ts merge [--check] [--root <dir>]';

function parseArgs(args: readonly string[], defaultRoot: string): CliOptions {
  let command: string | undefined;
  let check = false;
  let root = process.env.MYNEXTRACE_ROOT ?? defaultRoot;

  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index]!;
    if (arg === 'merge') {
      if (command !== undefined) {
        throw new Error(`Unexpected command "${arg}". ${usageText}`);
      }
      command = arg;
    } else if (arg === '--check') {
      check = true;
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
    } else if (arg === '-h' || arg === '--help') {
      return { help: true };
    } else {
      throw new Error(`Unknown argument "${arg}". ${usageText}`);
    }
  }

  if (command === undefined) {
    throw new Error(`Missing command. ${usageText}`);
  }

  return { help: false, check, root: resolve(root) };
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

export async function runCli(args: readonly string[]): Promise<number> {
  const defaultRoot = fileURLToPath(new URL('../../../', import.meta.url));
  const options = parseArgs(args, defaultRoot);

  if (options.help) {
    console.log(usageText);
    return 0;
  }

  const sourceRecords = await loadSourceRecords(options.root);
  const manualRecords = await loadManualRecords(options.root);
  const races = mergeRaces(sourceRecords, manualRecords);

  if (!options.check) {
    await writeCanonicalRaces(options.root, races);
    console.log(`Merged ${races.length} races into ${CANONICAL_RELATIVE_PATH}.`);
    return 0;
  }

  const actual = await readCanonicalRaces(options.root);
  if (actual === null) {
    console.error(
      `Canonical dataset is missing at ${CANONICAL_RELATIVE_PATH}. Run \`pnpm pipeline:merge\` to generate it.`,
    );
    return 1;
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(actual);
  } catch (error) {
    console.error(
      `Canonical dataset at ${CANONICAL_RELATIVE_PATH} is invalid JSON: ${error instanceof Error ? error.message : String(error)}`,
    );
    return 1;
  }

  const validation = canonicalRacesSchema.safeParse(parsed);
  if (!validation.success) {
    console.error(
      `Canonical dataset at ${CANONICAL_RELATIVE_PATH} failed schema validation: ${formatZodIssues(validation.error)}`,
    );
    return 1;
  }

  const expected = serializeCanonicalRaces(races);
  if (actual !== expected) {
    console.error(
      `Canonical dataset at ${CANONICAL_RELATIVE_PATH} is out of date. Run \`pnpm pipeline:merge\` to regenerate it.`,
    );
    return 1;
  }

  console.log(`Canonical dataset is up to date (${races.length} races).`);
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
      console.error(error instanceof Error ? error.message : String(error));
      process.exitCode = 1;
    });
}
