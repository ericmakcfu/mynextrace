import type {
  Discipline,
  ManualOverrideEntry,
  ManualRaceEntry,
  ManualRecord,
  Race,
  Region,
} from '@mynextrace/pipeline/schema';

import type { DiffLine } from './diff.ts';

export type RaceLayer = 'manual' | 'automated' | 'overridden' | 'suppressed';

export interface AdminRaceRecord {
  id: string;
  race?: Race;
  layer: RaceLayer;
  manualFilePath?: string;
  hasOverride: boolean;
  suppressed: boolean;
  overrideEntry?: ManualOverrideEntry;
  canonicalRace?: Race;
  manualEntry?: ManualRaceEntry;
}

export interface ManualFileSnapshot {
  path: string;
  rawText: string;
  headerComment: string;
  records: ManualRecord[];
}

export interface RepoSnapshot {
  owner: string;
  repo: string;
  branch: string;
  headSha: string;
  treeSha: string;
  manualFiles: Record<string, ManualFileSnapshot>;
  canonicalRaces: Race[];
}

export interface GitHubIssue {
  number: number;
  title: string;
  body: string;
  htmlUrl: string;
  state: 'open' | 'closed';
  labels: string[];
  author: string;
  createdAt: string;
  updatedAt: string;
}

export interface ParsedIssueDraft {
  issueNumber: number;
  suggestedId: string;
  name: { en: string; 'zh-HK'?: string };
  discipline?: Discipline;
  startDate?: string;
  region?: Region;
  countryCode?: string;
  city?: { en: string; 'zh-HK'?: string };
  officialUrl?: string;
  detailsNote?: string;
}

export type StagedOperation =
  | {
      type: 'add';
      id: string;
      targetFile: string;
      entry: ManualRaceEntry;
      linkedIssues: number[];
    }
  | {
      type: 'edit-manual';
      id: string;
      targetFile: string;
      entry: ManualRaceEntry;
      linkedIssues: number[];
    }
  | {
      type: 'edit-override';
      id: string;
      override: ManualOverrideEntry;
      linkedIssues: number[];
    }
  | {
      type: 'delete-manual';
      id: string;
      targetFile: string;
      linkedIssues: number[];
    }
  | {
      type: 'suppress';
      id: string;
      linkedIssues: number[];
    }
  | {
      type: 'unsuppress';
      id: string;
      linkedIssues: number[];
    };

export interface StagedBatch {
  operations: StagedOperation[];
  linkedIssues: number[];
}

export interface FileDiff {
  path: string;
  status: 'modified' | 'added';
  before: string;
  after: string;
  lines: DiffLine[];
}

export type PublishMode = 'direct' | 'pr';

export interface PublishResult {
  mode: PublishMode;
  commitSha: string;
  commitUrl: string;
  prNumber?: number;
  prUrl?: string;
  branchName?: string;
}
