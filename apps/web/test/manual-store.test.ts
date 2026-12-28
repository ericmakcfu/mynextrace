import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import type {
  ManualOverrideEntry,
  ManualRaceEntry,
  ManualRecord,
  Race,
} from '@mynextrace/pipeline/schema';

import {
  buildDefaultCommitMessage,
  clearBatchDraft,
  collectLinkedIssues,
  createEmptyBatch,
  formatCommitMessageWithCloses,
  loadBatchDraft,
  removeStagedOperation,
  saveBatchDraft,
  stageOperation,
  toggleBatchIssue,
} from '../src/lib/admin/batch.ts';
import { computeLineDiff } from '../src/lib/admin/diff.ts';
import {
  applyBatchToFiles,
  assertValidManualPath,
  buildAdminRaceList,
  computeMinimalOverride,
  DEFAULT_GLOBAL_MANUAL_PATH,
  DEFAULT_HK_MANUAL_PATH,
  DEFAULT_WA_MANUAL_PATH,
  DEFAULT_WMM_MANUAL_PATH,
  OVERRIDES_PATH,
  parseManualYamlFile,
  resolveDefaultManualFile,
  serializeManualYamlFile,
} from '../src/lib/admin/manual-store.ts';
import type {
  ManualFileSnapshot,
  RepoSnapshot,
  StagedBatch,
  StagedOperation,
} from '../src/lib/admin/types.ts';

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function makeRace(
  overrides: Partial<Race> & Pick<Race, 'id' | 'name'>,
): Race {
  return {
    discipline: 'road',
    region: 'hk',
    countryCode: 'HK',
    city: { en: 'Hong Kong', 'zh-HK': '香港' },
    venue: { en: 'Victoria Park', 'zh-HK': '維多利亞公園' },
    startDate: '2027-01-17',
    series: [],
    categories: [
      {
        name: { en: 'Marathon', 'zh-HK': '全馬' },
        distanceKm: 42.195,
      },
    ],
    registration: { status: 'closed' },
    officialUrl: 'https://example.com/race',
    provenance: {
      sources: ['manual:test'],
      lastVerifiedAt: '2026-12-25',
      hasManualOverride: true,
    },
    ...overrides,
  };
}

function toManualEntry(race: Race): ManualRaceEntry {
  return {
    id: race.id,
    name: clone(race.name),
    discipline: race.discipline,
    region: race.region,
    countryCode: race.countryCode,
    city: clone(race.city),
    ...(race.venue !== undefined ? { venue: clone(race.venue) } : {}),
    startDate: race.startDate,
    ...(race.endDate !== undefined ? { endDate: race.endDate } : {}),
    series: [...race.series],
    categories: clone(race.categories),
    registration: clone(race.registration),
    officialUrl: race.officialUrl,
    provenance: {
      sources: [...race.provenance.sources],
      lastVerifiedAt: race.provenance.lastVerifiedAt,
    },
  };
}

function makeManualFile(
  path: string,
  records: ManualRecord[],
  headerComment = '# Test header',
): ManualFileSnapshot {
  const rawText = serializeManualYamlFile(records, headerComment);
  return parseManualYamlFile(path, rawText);
}

function makeSnapshot(options: {
  canonicalRaces?: Race[];
  manualFiles?: Record<string, ManualFileSnapshot>;
}): RepoSnapshot {
  return {
    owner: 'ericmakcfu',
    repo: 'mynextrace',
    branch: 'main',
    headSha: 'a'.repeat(40),
    treeSha: 'b'.repeat(40),
    canonicalRaces: options.canonicalRaces ?? [],
    manualFiles: options.manualFiles ?? {},
  };
}

const MANUAL_RACE = makeRace({
  id: 'hk-manual-2027',
  name: {
    en: 'Hong Kong Manual Race 2027',
    'zh-HK': '香港手動賽 2027',
  },
  startDate: '2027-02-01',
});

const AUTO_RACE = makeRace({
  id: 'auto-race-2027',
  name: { en: 'Auto Race 2027', 'zh-HK': '自動賽 2027' },
  region: 'global',
  countryCode: 'JP',
  city: { en: 'Tokyo', 'zh-HK': '東京' },
  startDate: '2027-03-01',
  series: ['wmm'],
  registration: {
    status: 'closed',
    ballotOpensAt: '2026-09-11',
    ballotClosesAt: '2026-09-20',
    url: 'https://example.com/registration',
  },
  provenance: {
    sources: ['tokyo-source'],
    lastVerifiedAt: '2026-12-01',
    hasManualOverride: false,
  },
});

const AUTO_RACE_TWO = makeRace({
  id: 'auto-race-two-2027',
  name: { en: 'Auto Race Two 2027', 'zh-HK': '自動二號賽 2027' },
  region: 'global',
  countryCode: 'DE',
  city: { en: 'Berlin', 'zh-HK': '柏林' },
  startDate: '2027-01-15',
  provenance: {
    sources: ['berlin-source'],
    lastVerifiedAt: '2026-12-02',
    hasManualOverride: false,
  },
});

test('resolveDefaultManualFile routes by region and series', () => {
  assert.equal(
    resolveDefaultManualFile({ region: 'hk', series: ['wmm'] }),
    DEFAULT_HK_MANUAL_PATH,
  );
  assert.equal(
    resolveDefaultManualFile({ region: 'global', series: ['wmm'] }),
    DEFAULT_WMM_MANUAL_PATH,
  );
  assert.equal(
    resolveDefaultManualFile({
      region: 'global',
      series: ['world-athletics-label', 'wmm'],
    }),
    DEFAULT_WMM_MANUAL_PATH,
  );
  assert.equal(
    resolveDefaultManualFile({
      region: 'global',
      series: ['world-athletics-label'],
    }),
    DEFAULT_WA_MANUAL_PATH,
  );
  assert.equal(
    resolveDefaultManualFile({ region: 'global', series: [] }),
    DEFAULT_GLOBAL_MANUAL_PATH,
  );
});

test('assertValidManualPath accepts manual YAML paths and rejects path traversal', () => {
  for (const valid of [
    OVERRIDES_PATH,
    DEFAULT_HK_MANUAL_PATH,
    DEFAULT_GLOBAL_MANUAL_PATH,
    'data/manual/global/custom.yml',
    'data/manual/foo.yaml',
  ]) {
    assert.doesNotThrow(() => assertValidManualPath(valid));
  }

  for (const invalid of [
    '',
    '/data/manual/hk/local-races.yaml',
    '../data/manual/overrides.yaml',
    'data/manual/../overrides.yaml',
    'data/manual/hk/../../escape.yaml',
    'data/manual//local-races.yaml',
    'data/manual/races.json',
    'data/canonical/races.json',
    'data/manual\\local-races.yaml',
    'data/manual/.yaml',
  ]) {
    assert.throws(
      () => assertValidManualPath(invalid),
      /Invalid manual YAML path/,
      `${invalid} should be rejected`,
    );
  }
});

test('parseManualYamlFile preserves leading comments and parses repo files', () => {
  const raw = readFileSync(
    fileURLToPath(
      new URL('../../../data/manual/hk/local-races.yaml', import.meta.url),
    ),
    'utf8',
  );
  const parsed = parseManualYamlFile(DEFAULT_HK_MANUAL_PATH, raw);
  assert.equal(parsed.path, DEFAULT_HK_MANUAL_PATH);
  assert.equal(parsed.rawText, raw);
  assert.equal(
    parsed.headerComment,
    '# Flagship Hong Kong local road, trail, and HYROX races (2027 editions).\n# Source tier: manual-curated (see docs/sources.md).',
  );
  assert.ok(parsed.records.length >= 7);
  assert.ok(parsed.records.some((record) => record.id === 'hk-marathon-2027'));

  const overridesRaw = readFileSync(
    fileURLToPath(
      new URL('../../../data/manual/overrides.yaml', import.meta.url),
    ),
    'utf8',
  );
  const overrides = parseManualYamlFile(OVERRIDES_PATH, overridesRaw);
  assert.match(overrides.headerComment, /^# Field-level manual overrides/);
  assert.ok(Array.isArray(overrides.records));
});

test('parseManualYamlFile handles empty, comment-only, wrapped and invalid files', () => {
  const empty = parseManualYamlFile('data/manual/empty.yaml', '');
  assert.equal(empty.headerComment, '');
  assert.deepEqual(empty.records, []);

  const commentOnly = parseManualYamlFile(
    'data/manual/empty.yaml',
    '# Header\n# Line 2\n',
  );
  assert.equal(commentOnly.headerComment, '# Header\n# Line 2');
  assert.deepEqual(commentOnly.records, []);

  const wrapped = parseManualYamlFile(
    'data/manual/wrapped.yaml',
    '# Wrap\n\nraces:\n  - id: foo-2027\n    suppressed: true\n',
  );
  assert.equal(wrapped.headerComment, '# Wrap');
  assert.deepEqual(wrapped.records, [{ id: 'foo-2027', suppressed: true }]);

  assert.throws(
    () => parseManualYamlFile('bad.yaml', 'foo: bar\n'),
    /Invalid manual data file bad\.yaml/,
  );
});

test('serializeManualYamlFile is deterministic, indented and round-trips', () => {
  const entries = [toManualEntry(MANUAL_RACE)];
  const text = serializeManualYamlFile(entries, '# Header line');
  assert.ok(text.startsWith('# Header line\n\n- id: hk-manual-2027\n'));
  assert.ok(text.endsWith('\n'));
  assert.ok(!text.endsWith('\n\n'));
  assert.match(text, /\n {2}name:\n {4}en: /);

  assert.equal(serializeManualYamlFile([]), '[]\n');
  assert.equal(serializeManualYamlFile([], '# Header'), '# Header\n\n[]\n');
  assert.equal(
    serializeManualYamlFile(entries, '   '),
    serializeManualYamlFile(entries),
  );

  const parsed = parseManualYamlFile('round-trip.yaml', text);
  assert.equal(parsed.headerComment, '# Header line');
  assert.deepEqual(parsed.records, entries);
  assert.equal(
    serializeManualYamlFile(parsed.records, parsed.headerComment),
    text,
  );
});

test('computeLineDiff handles empty inputs and deterministic LCS edits', () => {
  assert.deepEqual(computeLineDiff('', ''), []);
  assert.deepEqual(computeLineDiff('', 'a\nb\n'), [
    { type: 'add', text: 'a' },
    { type: 'add', text: 'b' },
  ]);
  assert.deepEqual(computeLineDiff('a\nb\n', ''), [
    { type: 'remove', text: 'a' },
    { type: 'remove', text: 'b' },
  ]);
  assert.deepEqual(computeLineDiff('a\nb\nc\n', 'a\nb\nc\n'), [
    { type: 'context', text: 'a' },
    { type: 'context', text: 'b' },
    { type: 'context', text: 'c' },
  ]);
  assert.deepEqual(computeLineDiff('a\nb\nc\n', 'a\nx\nc\n'), [
    { type: 'context', text: 'a' },
    { type: 'remove', text: 'b' },
    { type: 'add', text: 'x' },
    { type: 'context', text: 'c' },
  ]);
  assert.deepEqual(computeLineDiff('a\n', 'a\nb\n'), [
    { type: 'context', text: 'a' },
    { type: 'add', text: 'b' },
  ]);
});

test('stageOperation coalesces operations per race id without mutating input', () => {
  const empty = createEmptyBatch();
  const newRace = makeRace({
    id: 'new-race-2027',
    name: { en: 'New Race 2027', 'zh-HK': '新賽 2027' },
  });
  const baseEntry = toManualEntry(newRace);
  const addOp: StagedOperation = {
    type: 'add',
    id: 'new-race-2027',
    targetFile: DEFAULT_HK_MANUAL_PATH,
    entry: baseEntry,
    linkedIssues: [9],
  };

  const staged = stageOperation(empty, addOp);
  assert.deepEqual(empty, createEmptyBatch());
  assert.equal(staged.operations.length, 1);

  const updatedEntry: ManualRaceEntry = {
    ...clone(baseEntry),
    name: { en: 'New Race 2027 Updated', 'zh-HK': '新賽 2027 更新' },
  };
  const edited = stageOperation(staged, {
    type: 'edit-manual',
    id: 'new-race-2027',
    targetFile: DEFAULT_HK_MANUAL_PATH,
    entry: updatedEntry,
    linkedIssues: [12, 9],
  });
  assert.equal(edited.operations.length, 1);
  const editedOp = edited.operations[0]!;
  assert.equal(editedOp.type, 'add');
  if (editedOp.type === 'add') {
    assert.deepEqual(editedOp.entry, updatedEntry);
    assert.deepEqual(editedOp.linkedIssues, [9, 12]);
  }

  const deleted = stageOperation(edited, {
    type: 'delete-manual',
    id: 'new-race-2027',
    targetFile: DEFAULT_HK_MANUAL_PATH,
    linkedIssues: [],
  });
  assert.deepEqual(deleted.operations, []);
  assert.deepEqual(deleted.linkedIssues, []);
});

test('stageOperation coalesces edits, overrides, suppression and linked issues', () => {
  const manualEntry = toManualEntry(MANUAL_RACE);
  let batch = stageOperation(createEmptyBatch(), {
    type: 'edit-manual',
    id: MANUAL_RACE.id,
    targetFile: DEFAULT_HK_MANUAL_PATH,
    entry: manualEntry,
    linkedIssues: [3],
  });
  batch = stageOperation(batch, {
    type: 'delete-manual',
    id: MANUAL_RACE.id,
    targetFile: DEFAULT_HK_MANUAL_PATH,
    linkedIssues: [4, 3],
  });
  assert.equal(batch.operations.length, 1);
  assert.equal(batch.operations[0]!.type, 'delete-manual');
  assert.deepEqual(batch.operations[0]!.linkedIssues, [3, 4]);

  const override: ManualOverrideEntry = {
    id: AUTO_RACE.id,
    name: { en: 'Renamed Auto Race 2027' },
    provenance: { lastVerifiedAt: '2026-12-28' },
  };
  let overrideBatch = stageOperation(createEmptyBatch(), {
    type: 'edit-override',
    id: AUTO_RACE.id,
    override,
    linkedIssues: [5],
  });
  overrideBatch = stageOperation(overrideBatch, {
    type: 'suppress',
    id: AUTO_RACE.id,
    linkedIssues: [6],
  });
  assert.equal(overrideBatch.operations.length, 1);
  assert.equal(overrideBatch.operations[0]!.type, 'edit-override');
  if (overrideBatch.operations[0]!.type === 'edit-override') {
    assert.deepEqual(overrideBatch.operations[0]!.override, {
      id: AUTO_RACE.id,
      name: { en: 'Renamed Auto Race 2027' },
      provenance: { lastVerifiedAt: '2026-12-28' },
      suppressed: true,
    });
  }
  assert.deepEqual(overrideBatch.operations[0]!.linkedIssues, [5, 6]);

  let suppressThenEdit = stageOperation(createEmptyBatch(), {
    type: 'suppress',
    id: AUTO_RACE.id,
    linkedIssues: [7],
  });
  suppressThenEdit = stageOperation(suppressThenEdit, {
    type: 'edit-override',
    id: AUTO_RACE.id,
    override: {
      id: AUTO_RACE.id,
      name: { en: 'Edited After Suppress' },
      suppressed: false,
    },
    linkedIssues: [8],
  });
  assert.equal(suppressThenEdit.operations.length, 1);
  assert.equal(suppressThenEdit.operations[0]!.type, 'edit-override');
  if (suppressThenEdit.operations[0]!.type === 'edit-override') {
    assert.deepEqual(suppressThenEdit.operations[0]!.override, {
      id: AUTO_RACE.id,
      name: { en: 'Edited After Suppress' },
      suppressed: true,
    });
  }
  assert.deepEqual(suppressThenEdit.operations[0]!.linkedIssues, [7, 8]);

  let toggled = stageOperation(createEmptyBatch(), {
    type: 'suppress',
    id: AUTO_RACE.id,
    linkedIssues: [1],
  });
  toggled = stageOperation(toggled, {
    type: 'unsuppress',
    id: AUTO_RACE.id,
    linkedIssues: [2],
  });
  assert.deepEqual(toggled.operations, []);

  let unsuppressThenSuppress = stageOperation(createEmptyBatch(), {
    type: 'unsuppress',
    id: AUTO_RACE.id,
    linkedIssues: [],
  });
  unsuppressThenSuppress = stageOperation(unsuppressThenSuppress, {
    type: 'suppress',
    id: AUTO_RACE.id,
    linkedIssues: [],
  });
  assert.deepEqual(unsuppressThenSuppress.operations, []);

  let editedOverride = stageOperation(createEmptyBatch(), {
    type: 'edit-override',
    id: AUTO_RACE.id,
    override: {
      id: AUTO_RACE.id,
      suppressed: true,
      name: { en: 'Still Here' },
    },
    linkedIssues: [],
  });
  editedOverride = stageOperation(editedOverride, {
    type: 'unsuppress',
    id: AUTO_RACE.id,
    linkedIssues: [],
  });
  assert.equal(editedOverride.operations[0]!.type, 'edit-override');
  if (editedOverride.operations[0]!.type === 'edit-override') {
    assert.deepEqual(editedOverride.operations[0]!.override, {
      id: AUTO_RACE.id,
      name: { en: 'Still Here' },
    });
  }
});

test('stageOperation coalesces delete-manual + add and edit-manual + add into edit-manual', () => {
  const updatedEntry: ManualRaceEntry = {
    ...toManualEntry(MANUAL_RACE),
    name: { en: 'Updated Manual Race 2027', 'zh-HK': '更新手動賽 2027' },
  };

  let afterDelete = stageOperation(createEmptyBatch(), {
    type: 'delete-manual',
    id: MANUAL_RACE.id,
    targetFile: DEFAULT_HK_MANUAL_PATH,
    linkedIssues: [1],
  });
  afterDelete = stageOperation(afterDelete, {
    type: 'add',
    id: MANUAL_RACE.id,
    targetFile: DEFAULT_GLOBAL_MANUAL_PATH,
    entry: updatedEntry,
    linkedIssues: [2, 1],
  });
  assert.equal(afterDelete.operations.length, 1);
  const deleteAddOp = afterDelete.operations[0]!;
  assert.equal(deleteAddOp.type, 'edit-manual');
  if (deleteAddOp.type === 'edit-manual') {
    assert.equal(deleteAddOp.id, MANUAL_RACE.id);
    assert.equal(deleteAddOp.targetFile, DEFAULT_GLOBAL_MANUAL_PATH);
    assert.deepEqual(deleteAddOp.entry, updatedEntry);
    assert.deepEqual(deleteAddOp.linkedIssues, [1, 2]);
  }

  let afterEdit = stageOperation(createEmptyBatch(), {
    type: 'edit-manual',
    id: MANUAL_RACE.id,
    targetFile: DEFAULT_HK_MANUAL_PATH,
    entry: toManualEntry(MANUAL_RACE),
    linkedIssues: [3],
  });
  afterEdit = stageOperation(afterEdit, {
    type: 'add',
    id: MANUAL_RACE.id,
    targetFile: DEFAULT_GLOBAL_MANUAL_PATH,
    entry: updatedEntry,
    linkedIssues: [4],
  });
  assert.equal(afterEdit.operations.length, 1);
  const editAddOp = afterEdit.operations[0]!;
  assert.equal(editAddOp.type, 'edit-manual');
  if (editAddOp.type === 'edit-manual') {
    assert.equal(editAddOp.targetFile, DEFAULT_GLOBAL_MANUAL_PATH);
    assert.deepEqual(editAddOp.entry, updatedEntry);
    assert.deepEqual(editAddOp.linkedIssues, [3, 4]);
  }
});

test('removeStagedOperation, toggleBatchIssue and collectLinkedIssues', () => {
  const newRace = makeRace({
    id: 'new-race-2027',
    name: { en: 'New Race 2027' },
  });
  let batch: StagedBatch = {
    operations: [
      {
        type: 'add',
        id: newRace.id,
        targetFile: DEFAULT_HK_MANUAL_PATH,
        entry: toManualEntry(newRace),
        linkedIssues: [9, 3],
      },
      {
        type: 'suppress',
        id: AUTO_RACE.id,
        linkedIssues: [9],
      },
    ],
    linkedIssues: [12, 9],
  };

  assert.deepEqual(collectLinkedIssues(batch), [3, 9, 12]);
  assert.deepEqual(batch.linkedIssues, [12, 9], 'input is not mutated');

  batch = toggleBatchIssue(batch, 9);
  assert.deepEqual(batch.linkedIssues, [12]);
  batch = toggleBatchIssue(batch, 15);
  assert.deepEqual(batch.linkedIssues, [12, 15]);
  batch = toggleBatchIssue(batch, 15);
  assert.deepEqual(batch.linkedIssues, [12]);

  batch = removeStagedOperation(batch, newRace.id);
  assert.deepEqual(
    batch.operations.map((operation) => operation.id),
    [AUTO_RACE.id],
  );
  batch = removeStagedOperation(batch, 'missing-id');
  assert.equal(batch.operations.length, 1);
});

test('buildDefaultCommitMessage summarizes actions and closes linked issues', () => {
  assert.deepEqual(buildDefaultCommitMessage(createEmptyBatch()), {
    title: 'chore(data): no changes',
    body: '',
    fullMessage: 'chore(data): no changes',
  });

  const newRace = makeRace({
    id: 'new-race-2027',
    name: { en: 'New Race 2027' },
  });
  const batch: StagedBatch = {
    operations: [
      {
        type: 'add',
        id: newRace.id,
        targetFile: DEFAULT_HK_MANUAL_PATH,
        entry: toManualEntry(newRace),
        linkedIssues: [9],
      },
      {
        type: 'edit-override',
        id: AUTO_RACE.id,
        override: { id: AUTO_RACE.id, name: { en: 'Updated' } },
        linkedIssues: [12],
      },
    ],
    linkedIssues: [],
  };
  const message = buildDefaultCommitMessage(batch);
  assert.equal(message.title, 'chore(data): add 1 race, update 1 race');
  assert.equal(
    message.body,
    '- add new-race-2027\n- update auto-race-2027\n\nCloses #9, Closes #12',
  );
  assert.equal(
    message.fullMessage,
    'chore(data): add 1 race, update 1 race\n\n- add new-race-2027\n- update auto-race-2027\n\nCloses #9, Closes #12',
  );

  const twoUpdates: StagedBatch = {
    operations: [
      {
        type: 'edit-manual',
        id: MANUAL_RACE.id,
        targetFile: DEFAULT_HK_MANUAL_PATH,
        entry: toManualEntry(MANUAL_RACE),
        linkedIssues: [],
      },
      {
        type: 'edit-override',
        id: AUTO_RACE.id,
        override: { id: AUTO_RACE.id, name: { en: 'Updated' } },
        linkedIssues: [],
      },
    ],
    linkedIssues: [],
  };
  assert.equal(
    buildDefaultCommitMessage(twoUpdates).title,
    'chore(data): update 2 races',
  );

  const deletesAndSuppress: StagedBatch = {
    operations: [
      {
        type: 'delete-manual',
        id: MANUAL_RACE.id,
        targetFile: DEFAULT_HK_MANUAL_PATH,
        linkedIssues: [],
      },
      {
        type: 'suppress',
        id: AUTO_RACE.id,
        linkedIssues: [],
      },
    ],
    linkedIssues: [],
  };
  assert.equal(
    buildDefaultCommitMessage(deletesAndSuppress).title,
    'chore(data): delete 1 race, suppress 1 race',
  );
});

test('formatCommitMessageWithCloses deduplicates and appends Closes footers', () => {
  assert.equal(
    formatCommitMessageWithCloses(
      'chore(data): update 1 race\n\n- update foo-2027\n\nCloses #9',
      [9, 12],
    ),
    'chore(data): update 1 race\n\n- update foo-2027\n\nCloses #9, Closes #12',
  );
  assert.equal(
    formatCommitMessageWithCloses('chore: x\n\nCloses #9, Closes #12', [9, 12]),
    'chore: x\n\nCloses #9, Closes #12',
  );
  assert.equal(
    formatCommitMessageWithCloses('chore: x\n\nbody', [12, 9, 9]),
    'chore: x\n\nbody\n\nCloses #9, Closes #12',
  );
  assert.equal(
    formatCommitMessageWithCloses('', [9]),
    'Closes #9',
  );
  assert.equal(
    formatCommitMessageWithCloses('fix: x\n\nFixes #9', [9]),
    'fix: x\n\nFixes #9',
  );
  assert.equal(
    formatCommitMessageWithCloses('chore: x', []),
    'chore: x',
  );
});

test('draft persistence stores, loads, clears and rejects corrupt drafts', () => {
  const store = new Map<string, string>();
  const storage = {
    setItem(key: string, value: string): void {
      store.set(key, value);
    },
    getItem(key: string): string | null {
      return store.get(key) ?? null;
    },
    removeItem(key: string): void {
      store.delete(key);
    },
  };
  const key = 'ericmakcfu/mynextrace@main';
  const batch: StagedBatch = {
    operations: [
      {
        type: 'suppress',
        id: AUTO_RACE.id,
        linkedIssues: [9],
      },
    ],
    linkedIssues: [12],
  };

  assert.equal(loadBatchDraft(storage, key), null);
  saveBatchDraft(storage, key, batch);
  assert.deepEqual(loadBatchDraft(storage, key), batch);
  clearBatchDraft(storage, key);
  assert.equal(loadBatchDraft(storage, key), null);

  storage.setItem(key, '{not json');
  assert.equal(loadBatchDraft(storage, key), null);
  storage.setItem(key, JSON.stringify({ operations: [], linkedIssues: 'bad' }));
  assert.equal(loadBatchDraft(storage, key), null);
  storage.setItem(
    key,
    JSON.stringify({
      operations: [{ type: 'unknown', id: 'x', linkedIssues: [] }],
      linkedIssues: [],
    }),
  );
  assert.equal(loadBatchDraft(storage, key), null);

  const validManualEntry = toManualEntry(MANUAL_RACE);
  const newRaceEntry = toManualEntry(
    makeRace({ id: 'new-race-2027', name: { en: 'New Race 2027' } }),
  );
  const mixedBatch: StagedBatch = {
    operations: [
      {
        type: 'add',
        id: 'new-race-2027',
        targetFile: DEFAULT_HK_MANUAL_PATH,
        entry: newRaceEntry,
        linkedIssues: [],
      },
      {
        type: 'edit-manual',
        id: MANUAL_RACE.id,
        targetFile: DEFAULT_HK_MANUAL_PATH,
        entry: validManualEntry,
        linkedIssues: [],
      },
      {
        type: 'edit-override',
        id: AUTO_RACE.id,
        override: { id: AUTO_RACE.id, suppressed: true },
        linkedIssues: [],
      },
      {
        type: 'delete-manual',
        id: MANUAL_RACE.id,
        targetFile: DEFAULT_HK_MANUAL_PATH,
        linkedIssues: [],
      },
    ],
    linkedIssues: [],
  };
  saveBatchDraft(storage, key, mixedBatch);
  assert.deepEqual(loadBatchDraft(storage, key), mixedBatch);

  const invalidDrafts: unknown[] = [
    {
      operations: [
        { type: 'add', id: 'x', targetFile: DEFAULT_HK_MANUAL_PATH, linkedIssues: [] },
      ],
      linkedIssues: [],
    },
    {
      operations: [
        {
          type: 'add',
          id: 'x',
          targetFile: DEFAULT_HK_MANUAL_PATH,
          entry: 'not-an-object',
          linkedIssues: [],
        },
      ],
      linkedIssues: [],
    },
    {
      operations: [
        { type: 'edit-manual', id: 'x', entry: validManualEntry, linkedIssues: [] },
      ],
      linkedIssues: [],
    },
    {
      operations: [
        {
          type: 'edit-manual',
          id: 'x',
          targetFile: 42,
          entry: validManualEntry,
          linkedIssues: [],
        },
      ],
      linkedIssues: [],
    },
    {
      operations: [
        { type: 'edit-override', id: 'x', linkedIssues: [] },
      ],
      linkedIssues: [],
    },
    {
      operations: [
        {
          type: 'edit-override',
          id: 'x',
          override: { id: 'different-id' },
          linkedIssues: [],
        },
      ],
      linkedIssues: [],
    },
    {
      operations: [{ type: 'delete-manual', id: 'x', linkedIssues: [] }],
      linkedIssues: [],
    },
  ];
  for (const draft of invalidDrafts) {
    storage.setItem(key, JSON.stringify(draft));
    assert.equal(loadBatchDraft(storage, key), null);
  }
});

test('draft storage guards SecurityError and quota failures', () => {
  const batch: StagedBatch = {
    operations: [
      { type: 'suppress', id: AUTO_RACE.id, linkedIssues: [9] },
    ],
    linkedIssues: [],
  };
  const securityError = Object.assign(new Error('storage blocked'), {
    name: 'SecurityError',
  });
  const throwingGet = {
    getItem(): string | null {
      throw securityError;
    },
  };
  assert.equal(loadBatchDraft(throwingGet, 'draft-key'), null);

  const throwingSet = {
    setItem(): void {
      throw securityError;
    },
  };
  assert.doesNotThrow(() => saveBatchDraft(throwingSet, 'draft-key', batch));

  const throwingRemove = {
    removeItem(): void {
      throw Object.assign(new Error('quota exceeded'), {
        name: 'QuotaExceededError',
      });
    },
  };
  assert.doesNotThrow(() => clearBatchDraft(throwingRemove, 'draft-key'));
});

test('computeMinimalOverride emits only fields that differ from canonical', () => {
  const unchanged = computeMinimalOverride(
    AUTO_RACE,
    toManualEntry(AUTO_RACE),
    undefined,
    '2026-12-28',
  );
  assert.deepEqual(unchanged, {
    id: AUTO_RACE.id,
    provenance: { lastVerifiedAt: '2026-12-28' },
  });

  const editedName = toManualEntry(AUTO_RACE);
  editedName.name = { ...editedName.name, 'zh-HK': '東京馬拉松新名 2027' };
  const nameOverride = computeMinimalOverride(
    AUTO_RACE,
    editedName,
    undefined,
    '2026-12-28',
  );
  assert.deepEqual(nameOverride, {
    id: AUTO_RACE.id,
    name: { 'zh-HK': '東京馬拉松新名 2027' },
    provenance: { lastVerifiedAt: '2026-12-28' },
  });

  const edited = toManualEntry(AUTO_RACE);
  edited.discipline = 'trail';
  edited.series = ['utmb-world-series'];
  edited.categories = [
    { name: { en: '100K', 'zh-HK': '一百公里' }, distanceKm: 100 },
  ];
  edited.registration = {
    status: 'open',
    ballotOpensAt: '2026-09-11',
    ballotClosesAt: '2026-09-20',
    url: 'https://example.com/registration',
  };
  edited.officialUrl = 'https://example.com/updated';
  edited.aliases = ['auto-race-alias-2027'];
  const multiOverride = computeMinimalOverride(
    AUTO_RACE,
    edited,
    undefined,
    '2026-12-28',
  );
  assert.deepEqual(multiOverride, {
    id: AUTO_RACE.id,
    discipline: 'trail',
    series: ['utmb-world-series'],
    categories: [
      { name: { en: '100K', 'zh-HK': '一百公里' }, distanceKm: 100 },
    ],
    registration: { status: 'open' },
    officialUrl: 'https://example.com/updated',
    aliases: ['auto-race-alias-2027'],
    provenance: { lastVerifiedAt: '2026-12-28' },
  });
});

test('computeMinimalOverride reverts previously overridden fields back to canonical', () => {
  const existing: ManualOverrideEntry = {
    id: AUTO_RACE.id,
    name: { en: 'Old English Name', 'zh-HK': '舊中文名' },
    venue: { en: 'Old Venue' },
    startDate: '2027-04-01',
    registration: { status: 'open', opensAt: '2027-01-01' },
    aliases: ['auto-race-alias-2027'],
    suppressed: true,
    provenance: {
      sources: ['manual:existing'],
      lastVerifiedAt: '2026-01-01',
    },
  };

  const fullyReverted = computeMinimalOverride(
    AUTO_RACE,
    toManualEntry(AUTO_RACE),
    existing,
    '2026-12-28',
  );
  assert.deepEqual(fullyReverted, {
    id: AUTO_RACE.id,
    aliases: ['auto-race-alias-2027'],
    suppressed: true,
    provenance: {
      sources: ['manual:existing'],
      lastVerifiedAt: '2026-12-28',
    },
  });

  const partiallyEdited = toManualEntry(AUTO_RACE);
  partiallyEdited.name = {
    ...partiallyEdited.name,
    'zh-HK': '新中文名 2027',
  };
  partiallyEdited.discipline = 'trail';
  const partialOverride = computeMinimalOverride(
    AUTO_RACE,
    partiallyEdited,
    existing,
    '2026-12-28',
  );
  assert.deepEqual(partialOverride, {
    id: AUTO_RACE.id,
    name: { 'zh-HK': '新中文名 2027' },
    discipline: 'trail',
    aliases: ['auto-race-alias-2027'],
    suppressed: true,
    provenance: {
      sources: ['manual:existing'],
      lastVerifiedAt: '2026-12-28',
    },
  });
  assert.equal('startDate' in partialOverride, false);
  assert.equal('venue' in partialOverride, false);
  assert.equal('registration' in partialOverride, false);

  const existingRegistrationOnly: ManualOverrideEntry = {
    id: AUTO_RACE.id,
    registration: { status: 'open', opensAt: '2027-01-01' },
  };
  const clearedRegistration = computeMinimalOverride(
    AUTO_RACE,
    toManualEntry(AUTO_RACE),
    existingRegistrationOnly,
    '2026-12-28',
  );
  assert.deepEqual(clearedRegistration, {
    id: AUTO_RACE.id,
    provenance: { lastVerifiedAt: '2026-12-28' },
  });

  const explicitlyChangedMetadata = {
    ...toManualEntry(AUTO_RACE),
    aliases: ['new-alias-2027'],
    suppressed: false,
  };
  const metadataOverride = computeMinimalOverride(
    AUTO_RACE,
    explicitlyChangedMetadata,
    existing,
    '2026-12-28',
  );
  assert.deepEqual(metadataOverride.aliases, ['new-alias-2027']);
  assert.equal(metadataOverride.suppressed, false);

  const invalidEdited = {
    ...toManualEntry(AUTO_RACE),
    officialUrl: 'http://not-https.example.com',
  } as unknown as ManualRaceEntry;
  assert.throws(
    () =>
      computeMinimalOverride(AUTO_RACE, invalidEdited, undefined, '2026-12-28'),
    /Invalid manual override/,
  );
  assert.throws(
    () =>
      computeMinimalOverride(
        AUTO_RACE,
        { ...toManualEntry(AUTO_RACE), id: 'wrong-id-2027' },
        undefined,
        '2026-12-28',
      ),
    /does not match/,
  );
});

test('buildAdminRaceList classifies manual, automated, overridden and suppressed races', () => {
  const manualEntry = toManualEntry(MANUAL_RACE);
  const snapshot = makeSnapshot({
    canonicalRaces: [MANUAL_RACE, AUTO_RACE, AUTO_RACE_TWO],
    manualFiles: {
      [DEFAULT_HK_MANUAL_PATH]: makeManualFile(DEFAULT_HK_MANUAL_PATH, [
        manualEntry,
      ]),
      [OVERRIDES_PATH]: makeManualFile(
        OVERRIDES_PATH,
        [
          {
            id: AUTO_RACE.id,
            name: { 'zh-HK': '東京新名 2027' },
            registration: { status: 'open' },
            provenance: { lastVerifiedAt: '2026-12-28' },
          },
        ],
        '# Overrides',
      ),
    },
  });

  const list = buildAdminRaceList(snapshot);
  assert.deepEqual(
    list.map((record) => record.id),
    [AUTO_RACE_TWO.id, MANUAL_RACE.id, AUTO_RACE.id],
  );

  const manual = list.find((record) => record.id === MANUAL_RACE.id)!;
  assert.equal(manual.layer, 'manual');
  assert.equal(manual.manualFilePath, DEFAULT_HK_MANUAL_PATH);
  assert.equal(manual.hasOverride, false);
  assert.equal(manual.suppressed, false);
  assert.deepEqual(manual.manualEntry, manualEntry);
  assert.deepEqual(manual.canonicalRace, MANUAL_RACE);
  assert.equal(manual.race?.name.en, MANUAL_RACE.name.en);

  const automated = list.find((record) => record.id === AUTO_RACE_TWO.id)!;
  assert.equal(automated.layer, 'automated');
  assert.equal(automated.manualFilePath, undefined);
  assert.equal(automated.hasOverride, false);
  assert.equal(automated.manualEntry, undefined);
  assert.deepEqual(automated.race, AUTO_RACE_TWO);

  const overridden = list.find((record) => record.id === AUTO_RACE.id)!;
  assert.equal(overridden.layer, 'overridden');
  assert.equal(overridden.hasOverride, true);
  assert.equal(overridden.suppressed, false);
  assert.equal(overridden.race?.name.en, AUTO_RACE.name.en);
  assert.equal(overridden.race?.name['zh-HK'], '東京新名 2027');
  assert.equal(overridden.race?.registration.status, 'open');
  assert.equal(
    overridden.race?.registration.ballotOpensAt,
    '2026-09-11',
  );
  assert.equal(overridden.overrideEntry?.id, AUTO_RACE.id);
});

test('buildAdminRaceList includes suppressed overrides and staged previews', () => {
  const manualEntry = toManualEntry(MANUAL_RACE);
  const snapshot = makeSnapshot({
    canonicalRaces: [AUTO_RACE, AUTO_RACE_TWO],
    manualFiles: {
      [DEFAULT_HK_MANUAL_PATH]: makeManualFile(DEFAULT_HK_MANUAL_PATH, [
        manualEntry,
      ]),
      [OVERRIDES_PATH]: makeManualFile(
        OVERRIDES_PATH,
        [
          { id: AUTO_RACE.id, suppressed: true },
          { id: 'stale-suppressed-2027', suppressed: true },
        ],
        '# Overrides',
      ),
    },
  });

  const baseList = buildAdminRaceList(snapshot);
  const suppressed = baseList.find((record) => record.id === AUTO_RACE.id)!;
  assert.equal(suppressed.layer, 'suppressed');
  assert.equal(suppressed.suppressed, true);
  assert.equal(suppressed.hasOverride, true);
  assert.equal(suppressed.race?.name.en, AUTO_RACE.name.en);
  assert.deepEqual(suppressed.overrideEntry, {
    id: AUTO_RACE.id,
    suppressed: true,
  });

  const stale = baseList.find(
    (record) => record.id === 'stale-suppressed-2027',
  )!;
  assert.equal(stale.layer, 'suppressed');
  assert.equal(stale.suppressed, true);
  assert.equal(stale.race, undefined);

  const newRace = makeRace({
    id: 'staged-new-2027',
    name: { en: 'Staged New 2027', 'zh-HK': '暫存新賽 2027' },
    startDate: '2027-04-01',
  });
  const editedManual = {
    ...clone(manualEntry),
    name: { en: 'Edited Manual 2027', 'zh-HK': '已編輯手動賽 2027' },
  };
  const editedOverride: ManualOverrideEntry = {
    id: AUTO_RACE_TWO.id,
    name: { en: 'Staged Auto Two 2027' },
    provenance: { lastVerifiedAt: '2026-12-28' },
  };
  const batch: StagedBatch = {
    operations: [
      {
        type: 'add',
        id: newRace.id,
        targetFile: DEFAULT_HK_MANUAL_PATH,
        entry: toManualEntry(newRace),
        linkedIssues: [],
      },
      {
        type: 'edit-manual',
        id: MANUAL_RACE.id,
        targetFile: DEFAULT_HK_MANUAL_PATH,
        entry: editedManual,
        linkedIssues: [],
      },
      {
        type: 'edit-override',
        id: AUTO_RACE_TWO.id,
        override: editedOverride,
        linkedIssues: [],
      },
      {
        type: 'unsuppress',
        id: AUTO_RACE.id,
        linkedIssues: [],
      },
      {
        type: 'suppress',
        id: 'stale-suppressed-2027',
        linkedIssues: [],
      },
    ],
    linkedIssues: [],
  };

  const stagedList = buildAdminRaceList(snapshot, batch);
  const stagedNew = stagedList.find((record) => record.id === newRace.id)!;
  assert.equal(stagedNew.layer, 'manual');
  assert.equal(stagedNew.manualFilePath, DEFAULT_HK_MANUAL_PATH);
  assert.equal(stagedNew.race?.name.en, 'Staged New 2027');

  const stagedEdit = stagedList.find(
    (record) => record.id === MANUAL_RACE.id,
  )!;
  assert.equal(stagedEdit.race?.name.en, 'Edited Manual 2027');
  assert.equal(stagedEdit.manualEntry?.name.en, 'Edited Manual 2027');

  const stagedOverride = stagedList.find(
    (record) => record.id === AUTO_RACE_TWO.id,
  )!;
  assert.equal(stagedOverride.layer, 'overridden');
  assert.equal(stagedOverride.race?.name.en, 'Staged Auto Two 2027');

  const unsuppressed = stagedList.find(
    (record) => record.id === AUTO_RACE.id,
  )!;
  assert.equal(unsuppressed.layer, 'automated');
  assert.equal(unsuppressed.suppressed, false);
  assert.equal(unsuppressed.hasOverride, false);

  const stillSuppressed = stagedList.find(
    (record) => record.id === 'stale-suppressed-2027',
  )!;
  assert.equal(stillSuppressed.layer, 'suppressed');
  assert.equal(stillSuppressed.suppressed, true);

  const deleteBatch: StagedBatch = {
    operations: [
      {
        type: 'delete-manual',
        id: MANUAL_RACE.id,
        targetFile: DEFAULT_HK_MANUAL_PATH,
        linkedIssues: [],
      },
    ],
    linkedIssues: [],
  };
  const afterDelete = buildAdminRaceList(snapshot, deleteBatch);
  assert.equal(
    afterDelete.some((record) => record.id === MANUAL_RACE.id),
    false,
  );

  const originalList = buildAdminRaceList(snapshot);
  assert.equal(
    originalList.some((record) => record.id === newRace.id),
    false,
    'staged previews never mutate the base snapshot',
  );
});

test('applyBatchToFiles adds races to existing and newly created manual files', () => {
  const manualEntry = toManualEntry(MANUAL_RACE);
  const snapshot = makeSnapshot({
    canonicalRaces: [MANUAL_RACE],
    manualFiles: {
      [DEFAULT_HK_MANUAL_PATH]: makeManualFile(DEFAULT_HK_MANUAL_PATH, [
        manualEntry,
      ]),
    },
  });
  const newHkRace = makeRace({
    id: 'new-hk-2027',
    name: { en: 'New HK Race 2027', 'zh-HK': '新香港賽 2027' },
    startDate: '2027-05-01',
  });
  const addHkBatch: StagedBatch = {
    operations: [
      {
        type: 'add',
        id: newHkRace.id,
        targetFile: resolveDefaultManualFile(newHkRace),
        entry: toManualEntry(newHkRace),
        linkedIssues: [9],
      },
    ],
    linkedIssues: [9],
  };
  const diffs = applyBatchToFiles(snapshot, addHkBatch);
  assert.equal(diffs.length, 1);
  const hkDiff = diffs[0]!;
  assert.equal(hkDiff.path, DEFAULT_HK_MANUAL_PATH);
  assert.equal(hkDiff.status, 'modified');
  assert.equal(
    hkDiff.before,
    snapshot.manualFiles[DEFAULT_HK_MANUAL_PATH]!.rawText,
  );
  const parsedHk = parseManualYamlFile(hkDiff.path, hkDiff.after);
  assert.equal(parsedHk.headerComment, '# Test header');
  assert.equal(parsedHk.records.length, 2);
  assert.deepEqual(parsedHk.records[1], toManualEntry(newHkRace));
  assert.ok(
    hkDiff.lines.some(
      (line) => line.type === 'add' && line.text.includes('new-hk-2027'),
    ),
  );
  assert.equal(
    snapshot.manualFiles[DEFAULT_HK_MANUAL_PATH]!.records.length,
    1,
    'snapshot is not mutated',
  );

  const newGlobalRace = makeRace({
    id: 'global-new-2027',
    name: { en: 'Global New 2027', 'zh-HK': '全球新賽 2027' },
    region: 'global',
    countryCode: 'DE',
    city: { en: 'Berlin', 'zh-HK': '柏林' },
    startDate: '2027-06-01',
    provenance: {
      sources: ['manual:test'],
      lastVerifiedAt: '2026-12-25',
      hasManualOverride: false,
    },
  });
  const emptyOverridesSnapshot = makeSnapshot({
    manualFiles: {
      [OVERRIDES_PATH]: makeManualFile(OVERRIDES_PATH, [], '# Overrides'),
    },
  });
  const addGlobalBatch: StagedBatch = {
    operations: [
      {
        type: 'add',
        id: newGlobalRace.id,
        targetFile: resolveDefaultManualFile(newGlobalRace),
        entry: toManualEntry(newGlobalRace),
        linkedIssues: [],
      },
    ],
    linkedIssues: [],
  };
  const globalDiffs = applyBatchToFiles(emptyOverridesSnapshot, addGlobalBatch);
  assert.equal(globalDiffs.length, 1);
  const globalDiff = globalDiffs[0]!;
  assert.equal(globalDiff.path, DEFAULT_GLOBAL_MANUAL_PATH);
  assert.equal(globalDiff.status, 'added');
  assert.equal(globalDiff.before, '');
  const parsedGlobal = parseManualYamlFile(globalDiff.path, globalDiff.after);
  assert.equal(parsedGlobal.headerComment, '');
  assert.deepEqual(parsedGlobal.records, [toManualEntry(newGlobalRace)]);
  assert.ok(globalDiff.lines.every((line) => line.type === 'add'));
});

test('applyBatchToFiles rejects invalid target paths and overrides.yaml as targetFile', () => {
  const manualEntry = toManualEntry(MANUAL_RACE);
  const newRace = makeRace({
    id: 'path-guard-new-2027',
    name: { en: 'Path Guard New 2027' },
  });
  const snapshot = makeSnapshot({
    canonicalRaces: [MANUAL_RACE],
    manualFiles: {
      [DEFAULT_HK_MANUAL_PATH]: makeManualFile(DEFAULT_HK_MANUAL_PATH, [
        manualEntry,
      ]),
    },
  });

  const invalidBatches: StagedBatch[] = [
    {
      operations: [
        {
          type: 'add',
          id: newRace.id,
          targetFile: 'data/manual/../escape.yaml',
          entry: toManualEntry(newRace),
          linkedIssues: [],
        },
      ],
      linkedIssues: [],
    },
    {
      operations: [
        {
          type: 'add',
          id: newRace.id,
          targetFile: OVERRIDES_PATH,
          entry: toManualEntry(newRace),
          linkedIssues: [],
        },
      ],
      linkedIssues: [],
    },
    {
      operations: [
        {
          type: 'edit-manual',
          id: MANUAL_RACE.id,
          targetFile: '/data/manual/hk/local-races.yaml',
          entry: manualEntry,
          linkedIssues: [],
        },
      ],
      linkedIssues: [],
    },
    {
      operations: [
        {
          type: 'edit-manual',
          id: MANUAL_RACE.id,
          targetFile: OVERRIDES_PATH,
          entry: manualEntry,
          linkedIssues: [],
        },
      ],
      linkedIssues: [],
    },
    {
      operations: [
        {
          type: 'delete-manual',
          id: MANUAL_RACE.id,
          targetFile: 'data/canonical/races.json',
          linkedIssues: [],
        },
      ],
      linkedIssues: [],
    },
    {
      operations: [
        {
          type: 'delete-manual',
          id: MANUAL_RACE.id,
          targetFile: OVERRIDES_PATH,
          linkedIssues: [],
        },
      ],
      linkedIssues: [],
    },
  ];

  for (const batch of invalidBatches) {
    assert.throws(
      () => applyBatchToFiles(snapshot, batch),
      /Invalid (?:manual YAML path|target manual file)/,
    );
  }
  assert.equal(
    snapshot.manualFiles[DEFAULT_HK_MANUAL_PATH]!.records.length,
    1,
  );
});

test('applyBatchToFiles moves manual entries when edit-manual changes targetFile', () => {
  const manualEntry = toManualEntry(MANUAL_RACE);
  const snapshot = makeSnapshot({
    canonicalRaces: [MANUAL_RACE],
    manualFiles: {
      [DEFAULT_HK_MANUAL_PATH]: makeManualFile(DEFAULT_HK_MANUAL_PATH, [
        manualEntry,
      ]),
    },
  });
  const movedEntry: ManualRaceEntry = {
    ...clone(manualEntry),
    region: 'global',
    countryCode: 'GB',
    city: { en: 'London' },
    name: { en: 'Moved Manual Race 2027', 'zh-HK': '搬遷手動賽 2027' },
  };
  const diffs = applyBatchToFiles(snapshot, {
    operations: [
      {
        type: 'edit-manual',
        id: MANUAL_RACE.id,
        targetFile: DEFAULT_GLOBAL_MANUAL_PATH,
        entry: movedEntry,
        linkedIssues: [],
      },
    ],
    linkedIssues: [],
  });
  assert.deepEqual(
    diffs.map((diff) => diff.path),
    [DEFAULT_GLOBAL_MANUAL_PATH, DEFAULT_HK_MANUAL_PATH],
  );
  const globalDiff = diffs[0]!;
  assert.equal(globalDiff.status, 'added');
  assert.equal(globalDiff.before, '');
  assert.deepEqual(
    parseManualYamlFile(globalDiff.path, globalDiff.after).records,
    [movedEntry],
  );
  const hkDiff = diffs[1]!;
  assert.equal(hkDiff.status, 'modified');
  const hkParsed = parseManualYamlFile(hkDiff.path, hkDiff.after);
  assert.equal(hkParsed.headerComment, '# Test header');
  assert.deepEqual(hkParsed.records, []);
});

test('coalesced delete-manual + add edits and moves the existing race', () => {
  const manualEntry = toManualEntry(MANUAL_RACE);
  const snapshot = makeSnapshot({
    canonicalRaces: [MANUAL_RACE],
    manualFiles: {
      [DEFAULT_HK_MANUAL_PATH]: makeManualFile(DEFAULT_HK_MANUAL_PATH, [
        manualEntry,
      ]),
    },
  });
  const replacementEntry: ManualRaceEntry = {
    ...clone(manualEntry),
    name: { en: 'Re-added Manual Race 2027', 'zh-HK': '重新加入手動賽 2027' },
  };
  let batch = stageOperation(createEmptyBatch(), {
    type: 'delete-manual',
    id: MANUAL_RACE.id,
    targetFile: DEFAULT_HK_MANUAL_PATH,
    linkedIssues: [1],
  });
  batch = stageOperation(batch, {
    type: 'add',
    id: MANUAL_RACE.id,
    targetFile: DEFAULT_GLOBAL_MANUAL_PATH,
    entry: replacementEntry,
    linkedIssues: [2],
  });
  assert.equal(batch.operations[0]!.type, 'edit-manual');

  const diffs = applyBatchToFiles(snapshot, batch);
  assert.deepEqual(
    diffs.map((diff) => diff.path),
    [DEFAULT_GLOBAL_MANUAL_PATH, DEFAULT_HK_MANUAL_PATH],
  );
  assert.deepEqual(
    parseManualYamlFile(DEFAULT_GLOBAL_MANUAL_PATH, diffs[0]!.after).records,
    [replacementEntry],
  );
  assert.deepEqual(
    parseManualYamlFile(DEFAULT_HK_MANUAL_PATH, diffs[1]!.after).records,
    [],
  );
});

test('applyBatchToFiles rejects duplicate ids and invalid entries', () => {
  const manualEntry = toManualEntry(MANUAL_RACE);
  const snapshot = makeSnapshot({
    canonicalRaces: [MANUAL_RACE, AUTO_RACE],
    manualFiles: {
      [DEFAULT_HK_MANUAL_PATH]: makeManualFile(DEFAULT_HK_MANUAL_PATH, [
        manualEntry,
      ]),
    },
  });

  const duplicateManual: StagedBatch = {
    operations: [
      {
        type: 'add',
        id: MANUAL_RACE.id,
        targetFile: DEFAULT_HK_MANUAL_PATH,
        entry: manualEntry,
        linkedIssues: [],
      },
    ],
    linkedIssues: [],
  };
  assert.throws(
    () => applyBatchToFiles(snapshot, duplicateManual),
    /Duplicate race id/,
  );

  const duplicateCanonical: StagedBatch = {
    operations: [
      {
        type: 'add',
        id: AUTO_RACE.id,
        targetFile: DEFAULT_GLOBAL_MANUAL_PATH,
        entry: toManualEntry(AUTO_RACE),
        linkedIssues: [],
      },
    ],
    linkedIssues: [],
  };
  assert.throws(
    () => applyBatchToFiles(snapshot, duplicateCanonical),
    /Duplicate race id/,
  );

  const invalidEntry = {
    ...toManualEntry(MANUAL_RACE),
    id: 'invalid-entry-2027',
    countryCode: 'hk',
  } as unknown as ManualRaceEntry;
  const invalidBatch: StagedBatch = {
    operations: [
      {
        type: 'add',
        id: invalidEntry.id,
        targetFile: DEFAULT_GLOBAL_MANUAL_PATH,
        entry: invalidEntry,
        linkedIssues: [],
      },
    ],
    linkedIssues: [],
  };
  assert.throws(
    () => applyBatchToFiles(snapshot, invalidBatch),
    /Invalid manual race entry/,
  );
});

test('applyBatchToFiles edits manual entries in place and validates overrides', () => {
  const manualEntry = toManualEntry(MANUAL_RACE);
  const snapshot = makeSnapshot({
    canonicalRaces: [MANUAL_RACE, AUTO_RACE],
    manualFiles: {
      [DEFAULT_HK_MANUAL_PATH]: makeManualFile(DEFAULT_HK_MANUAL_PATH, [
        manualEntry,
      ]),
      [OVERRIDES_PATH]: makeManualFile(OVERRIDES_PATH, [], '# Overrides'),
    },
  });
  const updatedManual: ManualRaceEntry = {
    ...clone(manualEntry),
    name: { en: 'Hong Kong Manual Race 2027', 'zh-HK': '香港手動賽更新 2027' },
  };
  const editDiffs = applyBatchToFiles(snapshot, {
    operations: [
      {
        type: 'edit-manual',
        id: MANUAL_RACE.id,
        targetFile: DEFAULT_HK_MANUAL_PATH,
        entry: updatedManual,
        linkedIssues: [],
      },
    ],
    linkedIssues: [],
  });
  assert.equal(editDiffs.length, 1);
  assert.equal(editDiffs[0]!.path, DEFAULT_HK_MANUAL_PATH);
  assert.equal(editDiffs[0]!.status, 'modified');
  const parsedEdited = parseManualYamlFile(
    editDiffs[0]!.path,
    editDiffs[0]!.after,
  );
  assert.equal(parsedEdited.headerComment, '# Test header');
  assert.deepEqual(parsedEdited.records[0], updatedManual);

  const editedAuto = toManualEntry(AUTO_RACE);
  editedAuto.name = { ...editedAuto.name, 'zh-HK': '自動賽更新 2027' };
  const override = computeMinimalOverride(
    AUTO_RACE,
    editedAuto,
    undefined,
    '2026-12-28',
  );
  const overrideDiffs = applyBatchToFiles(snapshot, {
    operations: [
      {
        type: 'edit-override',
        id: AUTO_RACE.id,
        override,
        linkedIssues: [],
      },
    ],
    linkedIssues: [],
  });
  assert.equal(overrideDiffs.length, 1);
  assert.equal(overrideDiffs[0]!.path, OVERRIDES_PATH);
  assert.equal(overrideDiffs[0]!.status, 'modified');
  const parsedOverride = parseManualYamlFile(
    OVERRIDES_PATH,
    overrideDiffs[0]!.after,
  );
  assert.equal(parsedOverride.headerComment, '# Overrides');
  assert.deepEqual(parsedOverride.records, [override]);

  const invalidOverrideBatch: StagedBatch = {
    operations: [
      {
        type: 'edit-override',
        id: AUTO_RACE.id,
        override: {
          id: AUTO_RACE.id,
          name: { en: '   ' },
        } as unknown as ManualOverrideEntry,
        linkedIssues: [],
      },
    ],
    linkedIssues: [],
  };
  assert.throws(
    () => applyBatchToFiles(snapshot, invalidOverrideBatch),
    /Invalid manual override entry/,
  );
  assert.throws(
    () =>
      applyBatchToFiles(snapshot, {
        operations: [
          {
            type: 'edit-manual',
            id: 'missing-manual-2027',
            targetFile: DEFAULT_HK_MANUAL_PATH,
            entry: { ...manualEntry, id: 'missing-manual-2027' },
            linkedIssues: [],
          },
        ],
        linkedIssues: [],
      }),
    /no existing manual entry found/,
  );
});

test('applyBatchToFiles deletes manual entries and matching overrides', () => {
  const manualEntry = toManualEntry(MANUAL_RACE);
  const snapshot = makeSnapshot({
    canonicalRaces: [MANUAL_RACE, AUTO_RACE],
    manualFiles: {
      [DEFAULT_HK_MANUAL_PATH]: makeManualFile(DEFAULT_HK_MANUAL_PATH, [
        manualEntry,
      ]),
      [OVERRIDES_PATH]: makeManualFile(
        OVERRIDES_PATH,
        [
          {
            id: MANUAL_RACE.id,
            name: { en: 'Should be removed with manual delete' },
          },
          { id: AUTO_RACE.id, name: { en: 'Keep me' } },
        ],
        '# Overrides',
      ),
    },
  });
  const diffs = applyBatchToFiles(snapshot, {
    operations: [
      {
        type: 'delete-manual',
        id: MANUAL_RACE.id,
        targetFile: DEFAULT_HK_MANUAL_PATH,
        linkedIssues: [],
      },
    ],
    linkedIssues: [],
  });
  assert.deepEqual(
    diffs.map((diff) => diff.path),
    [DEFAULT_HK_MANUAL_PATH, OVERRIDES_PATH],
  );
  const hkAfter = parseManualYamlFile(diffs[0]!.path, diffs[0]!.after);
  assert.equal(hkAfter.headerComment, '# Test header');
  assert.deepEqual(hkAfter.records, []);
  const overridesAfter = parseManualYamlFile(
    OVERRIDES_PATH,
    diffs[1]!.after,
  );
  assert.equal(overridesAfter.headerComment, '# Overrides');
  assert.deepEqual(overridesAfter.records, [
    { id: AUTO_RACE.id, name: { en: 'Keep me' } },
  ]);

  assert.throws(
    () =>
      applyBatchToFiles(snapshot, {
        operations: [
          {
            type: 'delete-manual',
            id: 'missing-manual-2027',
            targetFile: DEFAULT_HK_MANUAL_PATH,
            linkedIssues: [],
          },
        ],
        linkedIssues: [],
      }),
    /no existing manual entry found/,
  );
});

test('applyBatchToFiles suppresses and unsuppresses automated races', () => {
  const snapshotWithoutOverrides = makeSnapshot({
    canonicalRaces: [AUTO_RACE],
    manualFiles: {
      [DEFAULT_HK_MANUAL_PATH]: makeManualFile(DEFAULT_HK_MANUAL_PATH, []),
    },
  });
  const suppressDiffs = applyBatchToFiles(snapshotWithoutOverrides, {
    operations: [
      {
        type: 'suppress',
        id: AUTO_RACE.id,
        linkedIssues: [],
      },
    ],
    linkedIssues: [],
  });
  assert.equal(suppressDiffs.length, 1);
  assert.equal(suppressDiffs[0]!.path, OVERRIDES_PATH);
  assert.equal(suppressDiffs[0]!.status, 'added');
  assert.deepEqual(
    parseManualYamlFile(OVERRIDES_PATH, suppressDiffs[0]!.after).records,
    [{ id: AUTO_RACE.id, suppressed: true }],
  );

  const snapshotWithOverride = makeSnapshot({
    canonicalRaces: [AUTO_RACE],
    manualFiles: {
      [OVERRIDES_PATH]: makeManualFile(
        OVERRIDES_PATH,
        [
          {
            id: AUTO_RACE.id,
            name: { en: 'Existing Override' },
            provenance: { lastVerifiedAt: '2026-01-01' },
          },
        ],
        '# Overrides',
      ),
    },
  });
  const mergeSuppressDiffs = applyBatchToFiles(snapshotWithOverride, {
    operations: [
      { type: 'suppress', id: AUTO_RACE.id, linkedIssues: [] },
    ],
    linkedIssues: [],
  });
  assert.equal(mergeSuppressDiffs.length, 1);
  assert.deepEqual(
    parseManualYamlFile(OVERRIDES_PATH, mergeSuppressDiffs[0]!.after).records,
    [
      {
        id: AUTO_RACE.id,
        name: { en: 'Existing Override' },
        provenance: { lastVerifiedAt: '2026-01-01' },
        suppressed: true,
      },
    ],
  );
  assert.equal(
    applyBatchToFiles(snapshotWithOverride, {
      operations: [
        { type: 'suppress', id: AUTO_RACE.id, linkedIssues: [] },
      ],
      linkedIssues: [],
    }).length,
    1,
    'suppress adds suppression when an override already exists',
  );

  const suppressedSnapshot = makeSnapshot({
    canonicalRaces: [],
    manualFiles: {
      [OVERRIDES_PATH]: makeManualFile(
        OVERRIDES_PATH,
        [
          {
            id: AUTO_RACE.id,
            name: { en: 'Keep Field' },
            suppressed: true,
            provenance: { lastVerifiedAt: '2026-01-01' },
          },
        ],
        '# Overrides',
      ),
    },
  });
  const unsuppressDiffs = applyBatchToFiles(suppressedSnapshot, {
    operations: [
      { type: 'unsuppress', id: AUTO_RACE.id, linkedIssues: [] },
    ],
    linkedIssues: [],
  });
  assert.equal(unsuppressDiffs.length, 1);
  const unsuppressedRecords = parseManualYamlFile(
    OVERRIDES_PATH,
    unsuppressDiffs[0]!.after,
  ).records;
  assert.deepEqual(unsuppressedRecords, [
    {
      id: AUTO_RACE.id,
      name: { en: 'Keep Field' },
      provenance: { lastVerifiedAt: '2026-01-01' },
    },
  ]);

  const onlySuppressedSnapshot = makeSnapshot({
    canonicalRaces: [],
    manualFiles: {
      [OVERRIDES_PATH]: makeManualFile(
        OVERRIDES_PATH,
        [{ id: AUTO_RACE.id, suppressed: true }],
        '# Overrides',
      ),
    },
  });
  const removedOverrideDiffs = applyBatchToFiles(onlySuppressedSnapshot, {
    operations: [
      { type: 'unsuppress', id: AUTO_RACE.id, linkedIssues: [] },
    ],
    linkedIssues: [],
  });
  assert.equal(removedOverrideDiffs.length, 1);
  const emptied = parseManualYamlFile(
    OVERRIDES_PATH,
    removedOverrideDiffs[0]!.after,
  );
  assert.equal(emptied.headerComment, '# Overrides');
  assert.deepEqual(emptied.records, []);

  assert.deepEqual(
    applyBatchToFiles(onlySuppressedSnapshot, {
      operations: [
        { type: 'unsuppress', id: 'not-suppressed-2027', linkedIssues: [] },
      ],
      linkedIssues: [],
    }),
    [],
  );
});

test('applyBatchToFiles removes suppressed flags from full manual entries', () => {
  const suppressedManual = {
    ...toManualEntry(MANUAL_RACE),
    suppressed: true,
  };
  const snapshot = makeSnapshot({
    canonicalRaces: [],
    manualFiles: {
      [DEFAULT_HK_MANUAL_PATH]: makeManualFile(DEFAULT_HK_MANUAL_PATH, [
        suppressedManual,
      ]),
    },
  });
  const diffs = applyBatchToFiles(snapshot, {
    operations: [
      { type: 'unsuppress', id: MANUAL_RACE.id, linkedIssues: [] },
    ],
    linkedIssues: [],
  });
  assert.equal(diffs.length, 1);
  assert.equal(diffs[0]!.path, DEFAULT_HK_MANUAL_PATH);
  const records = parseManualYamlFile(
    DEFAULT_HK_MANUAL_PATH,
    diffs[0]!.after,
  ).records;
  assert.deepEqual(records, [toManualEntry(MANUAL_RACE)]);
});

test('applyBatchToFiles returns sorted diffs and skips no-op operations', () => {
  const newGlobalRace = makeRace({
    id: 'global-new-2027',
    name: { en: 'Global New 2027' },
    region: 'global',
    countryCode: 'DE',
    city: { en: 'Berlin' },
    startDate: '2027-06-01',
  });
  const snapshot = makeSnapshot({
    canonicalRaces: [AUTO_RACE],
    manualFiles: {
      [OVERRIDES_PATH]: makeManualFile(
        OVERRIDES_PATH,
        [{ id: AUTO_RACE.id, suppressed: true }],
        '# Overrides',
      ),
    },
  });
  const diffs = applyBatchToFiles(snapshot, {
    operations: [
      {
        type: 'add',
        id: newGlobalRace.id,
        targetFile: DEFAULT_GLOBAL_MANUAL_PATH,
        entry: toManualEntry(newGlobalRace),
        linkedIssues: [],
      },
      { type: 'unsuppress', id: AUTO_RACE.id, linkedIssues: [] },
    ],
    linkedIssues: [],
  });
  assert.deepEqual(
    diffs.map((diff) => diff.path),
    [DEFAULT_GLOBAL_MANUAL_PATH, OVERRIDES_PATH],
  );

  const suppressThenUnsuppressBatch: StagedBatch = {
    operations: [
      { type: 'unsuppress', id: AUTO_RACE.id, linkedIssues: [] },
    ],
    linkedIssues: [],
  };
  const emptyBatchAfterToggle = stageOperation(
    stageOperation(createEmptyBatch(), {
      type: 'suppress',
      id: AUTO_RACE.id,
      linkedIssues: [],
    }),
    {
      type: 'unsuppress',
      id: AUTO_RACE.id,
      linkedIssues: [],
    },
  );
  assert.deepEqual(emptyBatchAfterToggle.operations, []);
  assert.deepEqual(
    applyBatchToFiles(snapshot, emptyBatchAfterToggle),
    [],
  );
  assert.equal(suppressThenUnsuppressBatch.operations.length, 1);
});
