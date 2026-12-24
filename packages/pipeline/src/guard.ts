import type { SourceId } from './connectors';

export type SnapshotRejectionReason =
  | 'empty_snapshot'
  | 'empty_initial_snapshot'
  | 'catastrophic_drop';

export interface SnapshotGuardOptions {
  /**
   * Maximum fraction of the previous snapshot that may disappear in a single
   * update before the update is rejected. Defaults to 0.5 (a 50% drop).
   */
  readonly maxDropRatio?: number;
}

export interface SnapshotRecord {
  readonly id: string;
}

export interface SnapshotCounts {
  readonly previousCount: number;
  readonly nextCount: number;
  readonly addedCount: number;
  readonly removedCount: number;
}

export type SnapshotGuardResult =
  | ({
      readonly sourceId: SourceId;
      readonly accepted: true;
    } & SnapshotCounts)
  | ({
      readonly sourceId: SourceId;
      readonly accepted: false;
      readonly reason: SnapshotRejectionReason;
      readonly maxDropRatio: number;
      readonly minimumCount: number;
    } & SnapshotCounts);

export const DEFAULT_MAX_DROP_RATIO = 0.5;

function countTransitions<T extends SnapshotRecord>(
  previousRecords: readonly T[],
  nextRecords: readonly T[],
): Pick<SnapshotCounts, 'addedCount' | 'removedCount'> {
  const previousIds = new Set(previousRecords.map((record) => record.id));
  const nextIds = new Set(nextRecords.map((record) => record.id));

  let addedCount = 0;
  for (const id of nextIds) {
    if (!previousIds.has(id)) {
      addedCount += 1;
    }
  }

  let removedCount = 0;
  for (const id of previousIds) {
    if (!nextIds.has(id)) {
      removedCount += 1;
    }
  }

  return { addedCount, removedCount };
}

function resolveMaxDropRatio(options: SnapshotGuardOptions): number {
  const maxDropRatio = options.maxDropRatio ?? DEFAULT_MAX_DROP_RATIO;
  if (!Number.isFinite(maxDropRatio) || maxDropRatio < 0 || maxDropRatio > 1) {
    throw new RangeError(
      `maxDropRatio must be a finite number between 0 and 1 (received ${maxDropRatio}).`,
    );
  }
  return maxDropRatio;
}

/**
 * Pure safety guard that decides whether a newly fetched source snapshot may
 * replace the previous one. It fails closed on empty snapshots and on sudden
 * catastrophic drops so broken upstream responses cannot wipe valid data.
 */
export function evaluateSnapshotUpdate<T extends SnapshotRecord>(
  sourceId: SourceId,
  previousRecords: readonly T[],
  nextRecords: readonly T[],
  options: SnapshotGuardOptions = {},
): SnapshotGuardResult {
  const maxDropRatio = resolveMaxDropRatio(options);
  const previousCount = previousRecords.length;
  const nextCount = nextRecords.length;
  const { addedCount, removedCount } = countTransitions(
    previousRecords,
    nextRecords,
  );
  const minimumCount = Math.ceil(
    Number((previousCount * (1 - maxDropRatio)).toPrecision(12)),
  );

  const rejection = (
    reason: SnapshotRejectionReason,
  ): SnapshotGuardResult => ({
    sourceId,
    accepted: false,
    reason,
    previousCount,
    nextCount,
    addedCount,
    removedCount,
    maxDropRatio,
    minimumCount,
  });

  if (nextCount === 0 && previousCount > 0) {
    return rejection('empty_snapshot');
  }

  if (previousCount >= 2 && nextCount < minimumCount) {
    return rejection('catastrophic_drop');
  }

  if (previousCount === 0 && nextCount === 0) {
    return rejection('empty_initial_snapshot');
  }

  return {
    sourceId,
    accepted: true,
    previousCount,
    nextCount,
    addedCount,
    removedCount,
  };
}
