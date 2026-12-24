import { describe, expect, it } from 'vitest';

import { evaluateSnapshotUpdate } from '../src/guard';

function records(ids: readonly string[]): { id: string }[] {
  return ids.map((id) => ({ id }));
}

function numberedRecords(count: number): { id: string }[] {
  return Array.from({ length: count }, (_, index) => ({
    id: `race-${String(index + 1)}`,
  }));
}

describe('evaluateSnapshotUpdate', () => {
  it('accepts normal additions, updates, and small removals with change counts', () => {
    const additions = evaluateSnapshotUpdate(
      'utmb',
      records(['race-a', 'race-b']),
      records(['race-a', 'race-b', 'race-c']),
    );
    expect(additions).toMatchObject({
      sourceId: 'utmb',
      accepted: true,
      previousCount: 2,
      nextCount: 3,
      addedCount: 1,
      removedCount: 0,
    });

    const updates = evaluateSnapshotUpdate(
      'hk-m-mark',
      [{ id: 'race-a', name: 'Old name' }],
      [{ id: 'race-a', name: 'New name' }],
    );
    expect(updates).toMatchObject({
      sourceId: 'hk-m-mark',
      accepted: true,
      previousCount: 1,
      nextCount: 1,
      addedCount: 0,
      removedCount: 0,
    });

    const smallRemoval = evaluateSnapshotUpdate(
      'hyrox',
      records(['race-a', 'race-b', 'race-c', 'race-d']),
      records(['race-a', 'race-b', 'race-c']),
    );
    expect(smallRemoval).toMatchObject({
      sourceId: 'hyrox',
      accepted: true,
      previousCount: 4,
      nextCount: 3,
      addedCount: 0,
      removedCount: 1,
    });
  });

  it('accepts an initial non-empty snapshot', () => {
    const result = evaluateSnapshotUpdate(
      'utmb',
      records([]),
      records(['race-a', 'race-b']),
    );

    expect(result).toMatchObject({
      sourceId: 'utmb',
      accepted: true,
      previousCount: 0,
      nextCount: 2,
      addedCount: 2,
      removedCount: 0,
    });
  });

  it('rejects an empty snapshot when the previous snapshot had records', () => {
    const result = evaluateSnapshotUpdate(
      'utmb',
      records(['race-a', 'race-b']),
      records([]),
    );

    expect(result).toMatchObject({
      sourceId: 'utmb',
      accepted: false,
      reason: 'empty_snapshot',
      previousCount: 2,
      nextCount: 0,
      addedCount: 0,
      removedCount: 2,
    });
  });

  it('rejects an empty initial snapshot', () => {
    const result = evaluateSnapshotUpdate('hyrox', records([]), records([]));

    expect(result).toMatchObject({
      sourceId: 'hyrox',
      accepted: false,
      reason: 'empty_initial_snapshot',
      previousCount: 0,
      nextCount: 0,
      addedCount: 0,
      removedCount: 0,
    });
  });

  it('rejects a catastrophic drop greater than 50%', () => {
    const result = evaluateSnapshotUpdate(
      'utmb',
      numberedRecords(10),
      numberedRecords(4),
    );

    expect(result).toMatchObject({
      sourceId: 'utmb',
      accepted: false,
      reason: 'catastrophic_drop',
      previousCount: 10,
      nextCount: 4,
      addedCount: 0,
      removedCount: 6,
    });
  });

  it('accepts an exact 50% drop', () => {
    const result = evaluateSnapshotUpdate(
      'utmb',
      numberedRecords(10),
      numberedRecords(5),
    );

    expect(result).toMatchObject({
      sourceId: 'utmb',
      accepted: true,
      previousCount: 10,
      nextCount: 5,
      addedCount: 0,
      removedCount: 5,
    });
  });

  it('respects a custom maxDropRatio', () => {
    const accepted = evaluateSnapshotUpdate(
      'utmb',
      numberedRecords(10),
      numberedRecords(8),
      { maxDropRatio: 0.2 },
    );
    expect(accepted).toMatchObject({
      accepted: true,
      previousCount: 10,
      nextCount: 8,
    });

    const rejected = evaluateSnapshotUpdate(
      'utmb',
      numberedRecords(10),
      numberedRecords(7),
      { maxDropRatio: 0.2 },
    );
    expect(rejected).toMatchObject({
      accepted: false,
      reason: 'catastrophic_drop',
      previousCount: 10,
      nextCount: 7,
    });
  });

  it('accepts an exact 70% drop without IEEE-754 over-rounding', () => {
    const result = evaluateSnapshotUpdate(
      'utmb',
      numberedRecords(10),
      numberedRecords(3),
      { maxDropRatio: 0.7 },
    );

    expect(result).toMatchObject({
      accepted: true,
      previousCount: 10,
      nextCount: 3,
      addedCount: 0,
      removedCount: 7,
    });
  });
});
