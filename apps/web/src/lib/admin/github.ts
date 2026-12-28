import type { Race } from '@mynextrace/pipeline/schema';

import {
  assertValidManualPath,
  parseManualYamlFile,
} from './manual-store.ts';
import type {
  GitHubIssue,
  ManualFileSnapshot,
  PublishMode,
  PublishResult,
  RepoSnapshot,
} from './types.ts';

export type FetchLike = (
  input: RequestInfo | URL,
  init?: RequestInit,
) => Promise<Response>;

export interface GitHubAdminClientConfig {
  owner: string;
  repo: string;
  branch: string;
  token: string;
  fetchImpl?: FetchLike;
}

export interface PublishBatchParams {
  baseHeadSha: string;
  baseTreeSha: string;
  files: ReadonlyArray<{ path: string; content: string }>;
  commitMessage: string;
  mode: PublishMode;
  prTitle?: string;
  prBody?: string;
  onProgress?: (step: string) => void;
}

export interface GitHubAdminClient {
  loadRepoSnapshot(): Promise<RepoSnapshot>;
  listRaceIssues(): Promise<GitHubIssue[]>;
  publishBatch(params: PublishBatchParams): Promise<PublishResult>;
}

export class GitHubApiError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(message: string, status: number, code: string) {
    super(message);
    this.name = 'GitHubApiError';
    this.status = status;
    this.code = code;
  }
}

export class GitHubAuthError extends GitHubApiError {
  constructor(
    message: string,
    status = 401,
    code = status === 401 ? 'UNAUTHORIZED' : 'FORBIDDEN',
  ) {
    super(message, status, code);
    this.name = 'GitHubAuthError';
  }
}

export class GitHubConflictError extends GitHubApiError {
  constructor(message: string, status = 409, code = 'CONFLICT') {
    super(message, status, code);
    this.name = 'GitHubConflictError';
  }
}

interface GitHubTreeEntry {
  path?: string;
  mode?: string;
  type?: string;
  sha?: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Decodes a base64-encoded UTF-8 GitHub blob without Node.js Buffer APIs.
 */
export function decodeGitHubBase64Utf8(content: string): string {
  const normalized = content.replace(/\s+/g, '');
  const binary = atob(normalized);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return new TextDecoder('utf-8').decode(bytes);
}

function firstLine(message: string): string {
  const normalized = message.replace(/\r\n/g, '\n').trim();
  const newlineIndex = normalized.indexOf('\n');
  return (
    newlineIndex === -1 ? normalized : normalized.slice(0, newlineIndex)
  ).trim();
}

function restOfCommitMessage(message: string): string {
  const normalized = message.replace(/\r\n/g, '\n').trim();
  const newlineIndex = normalized.indexOf('\n');
  if (newlineIndex === -1) {
    return '';
  }
  return normalized
    .slice(newlineIndex + 1)
    .replace(/^\n+/g, '')
    .trimEnd();
}

function formatBackstageTimestamp(date: Date): string {
  const year = String(date.getUTCFullYear()).padStart(4, '0');
  const month = String(date.getUTCMonth() + 1).padStart(2, '0');
  const day = String(date.getUTCDate()).padStart(2, '0');
  const hours = String(date.getUTCHours()).padStart(2, '0');
  const minutes = String(date.getUTCMinutes()).padStart(2, '0');
  const seconds = String(date.getUTCSeconds()).padStart(2, '0');
  return `${year}${month}${day}-${hours}${minutes}${seconds}`;
}

function createApiError(
  status: number,
  apiMessage: string,
  path: string,
): GitHubApiError {
  const detail = apiMessage.length > 0 ? `: ${apiMessage}` : '';
  if (status === 401) {
    return new GitHubAuthError(
      `GitHub authentication failed (401). Check that the token is valid and has not expired${detail}`,
      401,
      'UNAUTHORIZED',
    );
  }
  if (status === 403) {
    return new GitHubAuthError(
      `GitHub denied access (403). Ensure the fine-grained PAT grants Contents read/write, Issues read, and Pull requests read/write permissions${detail}`,
      403,
      'FORBIDDEN',
    );
  }
  if (status === 404) {
    return new GitHubApiError(
      `GitHub resource not found for ${path} (404). Check the repository owner, name, branch, and token permissions${detail}`,
      404,
      'NOT_FOUND',
    );
  }
  if (status === 409) {
    return new GitHubConflictError(
      `GitHub reported a conflict (409) for ${path}${detail}`,
      409,
      'CONFLICT',
    );
  }
  if (status === 422) {
    return new GitHubConflictError(
      `GitHub rejected the update (422) for ${path}${detail}`,
      422,
      'CONFLICT',
    );
  }
  return new GitHubApiError(
    `GitHub API request failed with status ${status} for ${path}${detail}`,
    status,
    `HTTP_${status}`,
  );
}

export function createGitHubAdminClient(
  config: GitHubAdminClientConfig,
): GitHubAdminClient {
  const { owner, repo, branch, token } = config;
  const fetchImpl: FetchLike =
    config.fetchImpl ??
    ((input, init) => globalThis.fetch(input, init));

  const repoPath = `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;
  const branchPath = branch
    .split('/')
    .map((segment) => encodeURIComponent(segment))
    .join('/');

  async function apiRequest<T>(
    path: string,
    options: { method?: string; body?: unknown } = {},
  ): Promise<T> {
    const url = `https://api.github.com${path}`;
    const headers: Record<string, string> = {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
    };
    const init: RequestInit = {
      method: options.method ?? 'GET',
      headers,
    };
    if (options.body !== undefined) {
      headers['Content-Type'] = 'application/json';
      init.body = JSON.stringify(options.body);
    }

    let response: Response;
    try {
      response = await fetchImpl(url, init);
    } catch (error) {
      throw new GitHubApiError(
        `GitHub API request failed: ${error instanceof Error ? error.message : String(error)}`,
        0,
        'NETWORK_ERROR',
      );
    }

    if (!response.ok) {
      let apiMessage = '';
      try {
        const text = await response.text();
        if (text.trim().length > 0) {
          try {
            const payload: unknown = JSON.parse(text);
            if (isRecord(payload) && typeof payload.message === 'string') {
              apiMessage = payload.message;
            } else {
              apiMessage = text.trim().slice(0, 300);
            }
          } catch {
            apiMessage = text.trim().slice(0, 300);
          }
        }
      } catch {
        apiMessage = '';
      }
      throw createApiError(response.status, apiMessage, path);
    }

    const text = await response.text();
    if (text.trim().length === 0) {
      return undefined as T;
    }
    try {
      return JSON.parse(text) as T;
    } catch (error) {
      throw new GitHubApiError(
        `GitHub API returned invalid JSON for ${path}: ${error instanceof Error ? error.message : String(error)}`,
        response.status,
        'INVALID_RESPONSE',
      );
    }
  }

  async function fetchBlobText(sha: string): Promise<string> {
    const blob = await apiRequest<{
      content?: string;
      encoding?: string;
    }>(`${repoPath}/git/blobs/${sha}`);
    if (typeof blob.content !== 'string') {
      throw new GitHubApiError(
        `GitHub blob ${sha} response did not include content`,
        500,
        'INVALID_RESPONSE',
      );
    }
    if (blob.encoding === 'utf-8' || blob.encoding === 'utf8') {
      return blob.content;
    }
    return decodeGitHubBase64Utf8(blob.content);
  }

  return {
    async loadRepoSnapshot(): Promise<RepoSnapshot> {
      const refData = await apiRequest<{
        object?: { sha?: string };
        sha?: string;
      }>(`${repoPath}/git/ref/heads/${branchPath}`);
      const headSha = refData.object?.sha ?? refData.sha;
      if (typeof headSha !== 'string' || headSha.length === 0) {
        throw new GitHubApiError(
          'GitHub ref response did not include a commit SHA',
          500,
          'INVALID_RESPONSE',
        );
      }

      const commitData = await apiRequest<{
        tree?: { sha?: string };
        treeSha?: string;
      }>(`${repoPath}/git/commits/${headSha}`);
      const treeSha = commitData.tree?.sha ?? commitData.treeSha;
      if (typeof treeSha !== 'string' || treeSha.length === 0) {
        throw new GitHubApiError(
          'GitHub commit response did not include a tree SHA',
          500,
          'INVALID_RESPONSE',
        );
      }

      const treeData = await apiRequest<{ tree?: GitHubTreeEntry[] }>(
        `${repoPath}/git/trees/${treeSha}?recursive=1`,
      );
      const entries = Array.isArray(treeData.tree) ? treeData.tree : [];
      const blobRequests: Array<{
        path: string;
        sha: string;
        kind: 'manual' | 'canonical';
      }> = [];
      for (const entry of entries) {
        if (
          entry.type !== 'blob' ||
          typeof entry.path !== 'string' ||
          typeof entry.sha !== 'string'
        ) {
          continue;
        }
        if (entry.path === 'data/canonical/races.json') {
          blobRequests.push({
            path: entry.path,
            sha: entry.sha,
            kind: 'canonical',
          });
        } else if (
          entry.path.startsWith('data/manual/') &&
          (entry.path.endsWith('.yaml') || entry.path.endsWith('.yml'))
        ) {
          blobRequests.push({
            path: entry.path,
            sha: entry.sha,
            kind: 'manual',
          });
        }
      }

      const manualFiles: Record<string, ManualFileSnapshot> = {};
      let canonicalRawText: string | undefined;
      for (const entry of blobRequests) {
        const rawText = await fetchBlobText(entry.sha);
        if (entry.kind === 'canonical') {
          canonicalRawText = rawText;
        } else {
          manualFiles[entry.path] = parseManualYamlFile(entry.path, rawText);
        }
      }

      let canonicalRaces: Race[] = [];
      if (canonicalRawText !== undefined) {
        try {
          const parsed: unknown = JSON.parse(canonicalRawText);
          if (!Array.isArray(parsed)) {
            throw new Error('expected a top-level JSON array');
          }
          canonicalRaces = parsed as Race[];
        } catch (error) {
          throw new GitHubApiError(
            `Failed to parse data/canonical/races.json: ${error instanceof Error ? error.message : String(error)}`,
            500,
            'INVALID_CANONICAL_DATA',
          );
        }
      }

      return {
        owner,
        repo,
        branch,
        headSha,
        treeSha,
        manualFiles,
        canonicalRaces,
      };
    },

    async listRaceIssues(): Promise<GitHubIssue[]> {
      const data = await apiRequest<unknown>(
        `${repoPath}/issues?labels=race-data&state=open&per_page=100`,
      );
      if (!Array.isArray(data)) {
        throw new GitHubApiError(
          'GitHub issues response was not an array',
          500,
          'INVALID_RESPONSE',
        );
      }
      const issues: GitHubIssue[] = [];
      for (const item of data) {
        if (!isRecord(item)) {
          continue;
        }
        if ('pull_request' in item) {
          continue;
        }
        if (typeof item.number !== 'number') {
          continue;
        }
        const labels: string[] = [];
        if (Array.isArray(item.labels)) {
          for (const label of item.labels) {
            if (typeof label === 'string') {
              labels.push(label);
            } else if (isRecord(label) && typeof label.name === 'string') {
              labels.push(label.name);
            }
          }
        }
        const author =
          isRecord(item.user) && typeof item.user.login === 'string'
            ? item.user.login
            : '';
        const createdAt =
          typeof item.created_at === 'string' ? item.created_at : '';
        const updatedAt =
          typeof item.updated_at === 'string' ? item.updated_at : createdAt;
        issues.push({
          number: item.number,
          title: typeof item.title === 'string' ? item.title : '',
          body: typeof item.body === 'string' ? item.body : '',
          htmlUrl: typeof item.html_url === 'string' ? item.html_url : '',
          state: item.state === 'closed' ? 'closed' : 'open',
          labels,
          author,
          createdAt,
          updatedAt,
        });
      }
      return issues;
    },

    async publishBatch(params: PublishBatchParams): Promise<PublishResult> {
      if (params.files.length === 0) {
        throw new Error(
          'Cannot publish an empty batch: at least one manual YAML file is required',
        );
      }
      for (const file of params.files) {
        assertValidManualPath(file.path);
      }

      const report = (step: string): void => {
        params.onProgress?.(step);
      };

      report('Checking remote branch head');
      const refData = await apiRequest<{
        object?: { sha?: string };
        sha?: string;
      }>(`${repoPath}/git/ref/heads/${branchPath}`);
      const remoteHeadSha = refData.object?.sha ?? refData.sha;
      if (remoteHeadSha !== params.baseHeadSha) {
        throw new GitHubConflictError(
          `Remote branch "${branch}" moved to ${remoteHeadSha ?? 'an unknown commit'}, expected ${params.baseHeadSha}. Reload the latest repository state before publishing.`,
          409,
          'CONFLICT',
        );
      }

      report('Creating blobs');
      const treeEntries: Array<{
        path: string;
        mode: string;
        type: string;
        sha: string;
      }> = [];
      for (const file of params.files) {
        const blob = await apiRequest<{ sha?: string }>(
          `${repoPath}/git/blobs`,
          {
            method: 'POST',
            body: {
              content: file.content,
              encoding: 'utf-8',
            },
          },
        );
        if (typeof blob.sha !== 'string') {
          throw new GitHubApiError(
            `GitHub blob creation response for ${file.path} did not include a SHA`,
            500,
            'INVALID_RESPONSE',
          );
        }
        treeEntries.push({
          path: file.path,
          mode: '100644',
          type: 'blob',
          sha: blob.sha,
        });
      }

      report('Creating tree');
      const tree = await apiRequest<{ sha?: string }>(
        `${repoPath}/git/trees`,
        {
          method: 'POST',
          body: {
            base_tree: params.baseTreeSha,
            tree: treeEntries,
          },
        },
      );
      if (typeof tree.sha !== 'string') {
        throw new GitHubApiError(
          'GitHub tree creation response did not include a SHA',
          500,
          'INVALID_RESPONSE',
        );
      }

      report('Creating commit');
      const commit = await apiRequest<{ sha?: string; html_url?: string }>(
        `${repoPath}/git/commits`,
        {
          method: 'POST',
          body: {
            message: params.commitMessage,
            tree: tree.sha,
            parents: [params.baseHeadSha],
          },
        },
      );
      if (typeof commit.sha !== 'string') {
        throw new GitHubApiError(
          'GitHub commit creation response did not include a SHA',
          500,
          'INVALID_RESPONSE',
        );
      }
      const commitSha = commit.sha;
      const commitUrl =
        typeof commit.html_url === 'string' && commit.html_url.length > 0
          ? commit.html_url
          : `https://github.com/${owner}/${repo}/commit/${commitSha}`;

      if (params.mode === 'direct') {
        report('Updating branch ref');
        await apiRequest<unknown>(`${repoPath}/git/refs/heads/${branchPath}`, {
          method: 'PATCH',
          body: {
            sha: commitSha,
            force: false,
          },
        });
        return {
          mode: 'direct',
          commitSha,
          commitUrl,
        };
      }

      const branchName = `chore/backstage-${formatBackstageTimestamp(new Date())}`;
      report('Creating branch ref');
      await apiRequest<unknown>(`${repoPath}/git/refs`, {
        method: 'POST',
        body: {
          ref: `refs/heads/${branchName}`,
          sha: commitSha,
        },
      });

      report('Opening pull request');
      const prTitle =
        params.prTitle !== undefined && params.prTitle.trim().length > 0
          ? params.prTitle
          : firstLine(params.commitMessage);
      const prBody =
        params.prBody !== undefined && params.prBody.length > 0
          ? params.prBody
          : restOfCommitMessage(params.commitMessage);
      const pullRequest = await apiRequest<{
        number?: number;
        html_url?: string;
      }>(`${repoPath}/pulls`, {
        method: 'POST',
        body: {
          head: branchName,
          base: branch,
          title: prTitle,
          body: prBody,
        },
      });
      if (typeof pullRequest.number !== 'number') {
        throw new GitHubApiError(
          'GitHub pull request creation response did not include a number',
          500,
          'INVALID_RESPONSE',
        );
      }
      return {
        mode: 'pr',
        commitSha,
        commitUrl,
        prNumber: pullRequest.number,
        prUrl:
          typeof pullRequest.html_url === 'string' &&
          pullRequest.html_url.length > 0
            ? pullRequest.html_url
            : `https://github.com/${owner}/${repo}/pull/${pullRequest.number}`,
        branchName,
      };
    },
  };
}
