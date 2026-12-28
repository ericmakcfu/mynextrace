import type {
  ManualOverrideEntry,
  ManualRaceEntry,
} from '@mynextrace/pipeline/schema';

import type { StagedBatch, StagedOperation } from './types.ts';

function cloneJson<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function dedupeNumbers(values: readonly number[]): number[] {
  const seen = new Set<number>();
  const result: number[] = [];
  for (const value of values) {
    if (!seen.has(value)) {
      seen.add(value);
      result.push(value);
    }
  }
  return result;
}

function normalizeOperation(op: StagedOperation): StagedOperation {
  const clone = cloneJson(op);
  clone.linkedIssues = dedupeNumbers(clone.linkedIssues);
  return clone;
}

function withLinkedIssues(
  op: StagedOperation,
  linkedIssues: number[],
): StagedOperation {
  return { ...cloneJson(op), linkedIssues } as StagedOperation;
}

function mergeLinkedIssues(
  left: readonly number[],
  right: readonly number[],
): number[] {
  return dedupeNumbers([...left, ...right]);
}

function hasMeaningfulOverrideFields(override: ManualOverrideEntry): boolean {
  return Object.keys(override).some(
    (key) => key !== 'id' && key !== 'provenance',
  );
}

function removeSuppressed(
  entry: ManualRaceEntry | ManualOverrideEntry,
): void {
  delete (entry as { suppressed?: boolean }).suppressed;
}

function coalesceOperation(
  existing: StagedOperation,
  incoming: StagedOperation,
): StagedOperation | null {
  const linkedIssues = mergeLinkedIssues(
    existing.linkedIssues,
    incoming.linkedIssues,
  );

  switch (existing.type) {
    case 'add': {
      switch (incoming.type) {
        case 'add':
          return { ...incoming, linkedIssues };
        case 'edit-manual':
          return {
            type: 'add',
            id: existing.id,
            targetFile: incoming.targetFile || existing.targetFile,
            entry: cloneJson(incoming.entry),
            linkedIssues,
          };
        case 'delete-manual':
          return null;
        case 'suppress': {
          const entry = cloneJson(existing.entry);
          entry.suppressed = true;
          return { ...existing, entry, linkedIssues };
        }
        case 'unsuppress': {
          if (existing.entry.suppressed === true) {
            const entry = cloneJson(existing.entry);
            removeSuppressed(entry);
            return { ...existing, entry, linkedIssues };
          }
          return { ...existing, linkedIssues };
        }
        default:
          return withLinkedIssues(incoming, linkedIssues);
      }
    }
    case 'edit-manual': {
      switch (incoming.type) {
        case 'edit-manual':
          return {
            type: 'edit-manual',
            id: existing.id,
            targetFile: incoming.targetFile || existing.targetFile,
            entry: cloneJson(incoming.entry),
            linkedIssues,
          };
        case 'delete-manual':
          return {
            type: 'delete-manual',
            id: existing.id,
            targetFile: incoming.targetFile || existing.targetFile,
            linkedIssues,
          };
        case 'add':
          return {
            type: 'edit-manual',
            id: existing.id,
            targetFile: incoming.targetFile,
            entry: cloneJson(incoming.entry),
            linkedIssues,
          };
        default:
          return withLinkedIssues(incoming, linkedIssues);
      }
    }
    case 'edit-override': {
      switch (incoming.type) {
        case 'edit-override':
          return {
            type: 'edit-override',
            id: existing.id,
            override: cloneJson(incoming.override),
            linkedIssues,
          };
        case 'suppress': {
          const override = cloneJson(existing.override);
          override.suppressed = true;
          return {
            type: 'edit-override',
            id: existing.id,
            override,
            linkedIssues,
          };
        }
        case 'unsuppress': {
          const override = cloneJson(existing.override);
          if (override.suppressed === true) {
            removeSuppressed(override);
          }
          if (hasMeaningfulOverrideFields(override)) {
            return {
              type: 'edit-override',
              id: existing.id,
              override,
              linkedIssues,
            };
          }
          return { type: 'unsuppress', id: existing.id, linkedIssues };
        }
        case 'add':
        case 'delete-manual':
          return withLinkedIssues(incoming, linkedIssues);
        default:
          return withLinkedIssues(incoming, linkedIssues);
      }
    }
    case 'delete-manual': {
      switch (incoming.type) {
        case 'add':
          return {
            type: 'edit-manual',
            id: existing.id,
            targetFile: incoming.targetFile,
            entry: cloneJson(incoming.entry),
            linkedIssues,
          };
        case 'delete-manual':
          return { ...existing, linkedIssues };
        default:
          return withLinkedIssues(incoming, linkedIssues);
      }
    }
    case 'suppress': {
      switch (incoming.type) {
        case 'suppress':
          return { type: 'suppress', id: existing.id, linkedIssues };
        case 'unsuppress':
          return null;
        case 'edit-override': {
          const override = cloneJson(incoming.override);
          override.suppressed = true;
          return {
            type: 'edit-override',
            id: existing.id,
            override,
            linkedIssues,
          };
        }
        default:
          return withLinkedIssues(incoming, linkedIssues);
      }
    }
    case 'unsuppress': {
      switch (incoming.type) {
        case 'unsuppress':
          return { ...existing, linkedIssues };
        case 'suppress':
          return null;
        default:
          return withLinkedIssues(incoming, linkedIssues);
      }
    }
  }
}

export function createEmptyBatch(): StagedBatch {
  return { operations: [], linkedIssues: [] };
}

export function stageOperation(
  batch: StagedBatch,
  op: StagedOperation,
): StagedBatch {
  const normalized = normalizeOperation(op);
  const linkedIssues = dedupeNumbers(batch.linkedIssues);
  const operations = batch.operations.map(normalizeOperation);
  const existingIndex = operations.findIndex(
    (existing) => existing.id === normalized.id,
  );
  if (existingIndex === -1) {
    return {
      operations: [...operations, normalized],
      linkedIssues,
    };
  }

  const existing = operations[existingIndex]!;
  const coalesced = coalesceOperation(existing, normalized);
  const nextOperations = operations.filter(
    (_operation, index) => index !== existingIndex,
  );
  if (coalesced !== null) {
    nextOperations.splice(existingIndex, 0, coalesced);
  }
  return {
    operations: nextOperations,
    linkedIssues,
  };
}

export function removeStagedOperation(
  batch: StagedBatch,
  raceId: string,
): StagedBatch {
  return {
    operations: batch.operations
      .filter((operation) => operation.id !== raceId)
      .map(normalizeOperation),
    linkedIssues: dedupeNumbers(batch.linkedIssues),
  };
}

export function toggleBatchIssue(
  batch: StagedBatch,
  issueNumber: number,
): StagedBatch {
  const current = dedupeNumbers(batch.linkedIssues);
  const next = current.includes(issueNumber)
    ? current.filter((value) => value !== issueNumber)
    : [...current, issueNumber];
  return {
    operations: batch.operations.map(normalizeOperation),
    linkedIssues: dedupeNumbers(next),
  };
}

export function collectLinkedIssues(batch: StagedBatch): number[] {
  const issues = new Set<number>(batch.linkedIssues);
  for (const operation of batch.operations) {
    for (const issue of operation.linkedIssues) {
      issues.add(issue);
    }
  }
  return [...issues].sort((a, b) => a - b);
}

const ACTION_LABELS: Record<StagedOperation['type'], string> = {
  add: 'add',
  'edit-manual': 'update',
  'edit-override': 'update',
  'delete-manual': 'delete',
  suppress: 'suppress',
  unsuppress: 'unsuppress',
};

const SUMMARY_ORDER: ReadonlyArray<StagedOperation['type']> = [
  'add',
  'edit-manual',
  'edit-override',
  'delete-manual',
  'suppress',
  'unsuppress',
];

export interface CommitMessageParts {
  title: string;
  body: string;
  fullMessage: string;
}

export function buildDefaultCommitMessage(
  batch: StagedBatch,
): CommitMessageParts {
  if (batch.operations.length === 0) {
    const title = 'chore(data): no changes';
    return { title, body: '', fullMessage: title };
  }

  const actionCounts = new Map<string, number>();
  const bulletLines: string[] = [];
  for (const operation of batch.operations) {
    const action = ACTION_LABELS[operation.type];
    actionCounts.set(action, (actionCounts.get(action) ?? 0) + 1);
    bulletLines.push(`- ${action} ${operation.id}`);
  }

  const summaryActions = new Set<string>();
  const summaryParts: string[] = [];
  for (const type of SUMMARY_ORDER) {
    const action = ACTION_LABELS[type];
    if (summaryActions.has(action)) {
      continue;
    }
    summaryActions.add(action);
    const count = actionCounts.get(action) ?? 0;
    if (count > 0) {
      summaryParts.push(`${action} ${count} ${count === 1 ? 'race' : 'races'}`);
    }
  }

  const title = `chore(data): ${summaryParts.join(', ')}`;
  const linkedIssues = collectLinkedIssues(batch);
  const bodySections = [bulletLines.join('\n')];
  if (linkedIssues.length > 0) {
    bodySections.push(
      linkedIssues.map((issue) => `Closes #${issue}`).join(', '),
    );
  }
  const body = bodySections.join('\n\n');
  return { title, body, fullMessage: `${title}\n\n${body}` };
}

export function formatCommitMessageWithCloses(
  rawMessage: string,
  linkedIssues: readonly number[],
): string {
  const normalized = rawMessage
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/\s+$/g, '');
  const existingIssues = new Set<number>();
  for (const match of normalized.matchAll(
    /\b(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?)\s+#(\d+)\b/gi,
  )) {
    const parsed = Number(match[1]);
    if (Number.isInteger(parsed)) {
      existingIssues.add(parsed);
    }
  }
  const sortedLinked = [...new Set(linkedIssues)].sort((a, b) => a - b);
  const missing = sortedLinked.filter((issue) => !existingIssues.has(issue));
  if (missing.length === 0) {
    return normalized;
  }

  const tokens = missing.map((issue) => `Closes #${issue}`);
  if (normalized.length === 0) {
    return tokens.join(', ');
  }

  const lines = normalized.split('\n');
  let footerIndex = -1;
  for (let index = lines.length - 1; index >= 0; index -= 1) {
    const trimmed = lines[index]!.trim();
    if (trimmed.length === 0) {
      continue;
    }
    if (/^closes\s+#\d+(?:\s*,\s*closes\s+#\d+)*$/i.test(trimmed)) {
      footerIndex = index;
    }
    break;
  }
  if (footerIndex >= 0) {
    lines[footerIndex] = `${lines[footerIndex]!.trimEnd()}, ${tokens.join(', ')}`;
    return lines.join('\n');
  }
  return `${normalized}\n\n${tokens.join(', ')}`;
}

function isNumberArray(value: unknown): value is number[] {
  return (
    Array.isArray(value) &&
    value.every(
      (item) => typeof item === 'number' && Number.isInteger(item),
    )
  );
}

function isStagedBatch(value: unknown): value is StagedBatch {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }
  const candidate = value as {
    operations?: unknown;
    linkedIssues?: unknown;
  };
  if (
    !Array.isArray(candidate.operations) ||
    !isNumberArray(candidate.linkedIssues)
  ) {
    return false;
  }
  const validTypes = new Set([
    'add',
    'edit-manual',
    'edit-override',
    'delete-manual',
    'suppress',
    'unsuppress',
  ]);
  return candidate.operations.every((operation) => {
    if (!isRecord(operation)) {
      return false;
    }
    const op = operation as {
      type?: unknown;
      id?: unknown;
      linkedIssues?: unknown;
      targetFile?: unknown;
      entry?: unknown;
      override?: unknown;
    };
    if (
      typeof op.type !== 'string' ||
      !validTypes.has(op.type) ||
      typeof op.id !== 'string' ||
      !isNumberArray(op.linkedIssues)
    ) {
      return false;
    }
    switch (op.type) {
      case 'add':
      case 'edit-manual':
        return typeof op.targetFile === 'string' && isRecord(op.entry);
      case 'edit-override':
        return isRecord(op.override) && op.override.id === op.id;
      case 'delete-manual':
        return typeof op.targetFile === 'string';
      case 'suppress':
      case 'unsuppress':
        return true;
      default:
        return false;
    }
  });
}

/**
 * Persists a staged batch. Storage failures (e.g. `SecurityError` in private
 * browsing modes or `QuotaExceededError`) are ignored so callers never crash.
 */
export function saveBatchDraft(
  storage: Pick<Storage, 'setItem'>,
  key: string,
  batch: StagedBatch,
): void {
  try {
    storage.setItem(key, JSON.stringify(batch));
  } catch {
    // Browser storage may be unavailable or full; draft persistence is
    // best-effort and must not interrupt editing.
  }
}

export function loadBatchDraft(
  storage: Pick<Storage, 'getItem'>,
  key: string,
): StagedBatch | null {
  try {
    const raw = storage.getItem(key);
    if (raw === null) {
      return null;
    }
    const parsed: unknown = JSON.parse(raw);
    if (!isStagedBatch(parsed)) {
      return null;
    }
    return {
      operations: parsed.operations.map(normalizeOperation),
      linkedIssues: dedupeNumbers(parsed.linkedIssues),
    };
  } catch {
    return null;
  }
}

/**
 * Clears a stored draft. Storage failures are ignored for the same reason as
 * `saveBatchDraft`.
 */
export function clearBatchDraft(
  storage: Pick<Storage, 'removeItem'>,
  key: string,
): void {
  try {
    storage.removeItem(key);
  } catch {
    // Ignore unavailable storage.
  }
}
