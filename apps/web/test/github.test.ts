import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { Race } from '@mynextrace/pipeline/schema';

import {
  createGitHubAdminClient,
  decodeGitHubBase64Utf8,
  GitHubApiError,
  GitHubAuthError,
  GitHubConflictError,
  type FetchLike,
} from '../src/lib/admin/github.ts';
import { OVERRIDES_PATH } from '../src/lib/admin/manual-store.ts';

interface RecordedRequest {
  method: string;
  url: string;
  headers: Record<string, string>;
  body: unknown;
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function createMockFetch(
  handler: (request: RecordedRequest) => Response | Promise<Response>,
): { fetchImpl: FetchLike; requests: RecordedRequest[] } {
  const requests: RecordedRequest[] = [];
  const fetchImpl: FetchLike = async (input, init) => {
    const url =
      typeof input === 'string'
        ? input
        : input instanceof URL
          ? input.toString()
          : input.url;
    const headers: Record<string, string> = {};
    const rawHeaders = init?.headers;
    if (rawHeaders instanceof Headers) {
      rawHeaders.forEach((value, key) => {
        headers[key] = value;
      });
    } else if (Array.isArray(rawHeaders)) {
      for (const [key, value] of rawHeaders) {
        headers[key] = value;
      }
    } else if (rawHeaders !== undefined) {
      Object.assign(headers, rawHeaders);
    }
    let body: unknown;
    if (typeof init?.body === 'string') {
      try {
        body = JSON.parse(init.body) as unknown;
      } catch {
        body = init.body;
      }
    }
    const request: RecordedRequest = {
      method: init?.method ?? 'GET',
      url,
      headers,
      body,
    };
    requests.push(request);
    return handler(request);
  };
  return { fetchImpl, requests };
}

function encodeBase64(text: string): string {
  return Buffer.from(text, 'utf8').toString('base64');
}

function wrapBase64(value: string): string {
  return value.replace(/(.{76})/g, '$1\n');
}

const CANONICAL_RACE: Race = {
  id: 'canonical-race-2027',
  name: { en: 'Canonical Race 2027', 'zh-HK': '標準賽 2027' },
  discipline: 'road',
  region: 'global',
  countryCode: 'JP',
  city: { en: 'Tokyo', 'zh-HK': '東京' },
  startDate: '2027-03-01',
  series: [],
  categories: [],
  registration: { status: 'closed' },
  officialUrl: 'https://example.com/canonical',
  provenance: {
    sources: ['source:test'],
    lastVerifiedAt: '2026-12-28',
    hasManualOverride: false,
  },
};

const MANUAL_YAML = `# Hong Kong manual races — 香港
# Source tier: manual-curated

- id: hk-test-2027
  name:
    en: HK Test Race 2027
    zh-HK: 香港測試賽 2027
  discipline: road
  region: hk
  countryCode: HK
  city:
    en: Hong Kong
    zh-HK: 香港
  startDate: '2027-01-17'
  series: []
  categories: []
  registration:
    status: open
  officialUrl: https://example.com/hk-test
  provenance:
    sources:
      - manual:hk
    lastVerifiedAt: '2026-12-28'
`;

test('decodeGitHubBase64Utf8 round-trips multi-byte Traditional Chinese text', () => {
  const text = '# 香港馬拉松 2027\n\n- id: hk-marathon-2027\n  name:\n    zh-HK: 渣打香港馬拉松 2027\n';
  const encoded = wrapBase64(encodeBase64(text));
  assert.equal(decodeGitHubBase64Utf8(encoded), text);
  assert.equal(
    decodeGitHubBase64Utf8(encodeBase64('Temple Street 廟街夜市 🏃')),
    'Temple Street 廟街夜市 🏃',
  );
});

test('loadRepoSnapshot fetches ref, commit, tree and UTF-8 blobs', async () => {
  const extraYaml = '# Extra file\n\n[]\n';
  const { fetchImpl, requests } = createMockFetch((request) => {
    if (request.url.endsWith('/git/ref/heads/main')) {
      return jsonResponse({
        ref: 'refs/heads/main',
        object: { sha: 'head-sha', type: 'commit' },
      });
    }
    if (request.url.endsWith('/git/commits/head-sha')) {
      return jsonResponse({
        sha: 'head-sha',
        tree: { sha: 'tree-sha' },
      });
    }
    if (request.url.endsWith('/git/trees/tree-sha?recursive=1')) {
      return jsonResponse({
        sha: 'tree-sha',
        tree: [
          { path: 'data/manual', mode: '040000', type: 'tree', sha: 'tree-dir' },
          {
            path: 'data/manual/hk/local-races.yaml',
            mode: '100644',
            type: 'blob',
            sha: 'manual-sha',
          },
          {
            path: 'data/manual/global/extra.yml',
            mode: '100644',
            type: 'blob',
            sha: 'extra-sha',
          },
          {
            path: 'data/manual/notes.txt',
            mode: '100644',
            type: 'blob',
            sha: 'ignored-sha',
          },
          {
            path: 'data/canonical/races.json',
            mode: '100644',
            type: 'blob',
            sha: 'canonical-sha',
          },
          {
            path: 'apps/web/package.json',
            mode: '100644',
            type: 'blob',
            sha: 'package-sha',
          },
        ],
      });
    }
    if (request.url.endsWith('/git/blobs/manual-sha')) {
      return jsonResponse({
        sha: 'manual-sha',
        encoding: 'base64',
        content: wrapBase64(encodeBase64(MANUAL_YAML)),
      });
    }
    if (request.url.endsWith('/git/blobs/extra-sha')) {
      return jsonResponse({
        sha: 'extra-sha',
        encoding: 'base64',
        content: encodeBase64(extraYaml),
      });
    }
    if (request.url.endsWith('/git/blobs/canonical-sha')) {
      return jsonResponse({
        sha: 'canonical-sha',
        encoding: 'base64',
        content: wrapBase64(encodeBase64(JSON.stringify([CANONICAL_RACE]))),
      });
    }
    return jsonResponse({ message: 'unexpected request' }, 500);
  });

  const client = createGitHubAdminClient({
    owner: 'ericmakcfu',
    repo: 'mynextrace',
    branch: 'main',
    token: 'test-token',
    fetchImpl,
  });
  const snapshot = await client.loadRepoSnapshot();

  assert.equal(snapshot.owner, 'ericmakcfu');
  assert.equal(snapshot.repo, 'mynextrace');
  assert.equal(snapshot.branch, 'main');
  assert.equal(snapshot.headSha, 'head-sha');
  assert.equal(snapshot.treeSha, 'tree-sha');
  assert.deepEqual(
    Object.keys(snapshot.manualFiles).sort(),
    ['data/manual/global/extra.yml', 'data/manual/hk/local-races.yaml'],
  );
  const hkFile = snapshot.manualFiles['data/manual/hk/local-races.yaml']!;
  assert.equal(hkFile.rawText, MANUAL_YAML);
  assert.equal(
    hkFile.headerComment,
    '# Hong Kong manual races — 香港\n# Source tier: manual-curated',
  );
  assert.equal(hkFile.records[0]?.id, 'hk-test-2027');
  assert.equal(
    (hkFile.records[0] as { name?: { 'zh-HK'?: string } }).name?.['zh-HK'],
    '香港測試賽 2027',
  );
  const extraFile = snapshot.manualFiles['data/manual/global/extra.yml']!;
  assert.equal(extraFile.headerComment, '# Extra file');
  assert.deepEqual(extraFile.records, []);
  assert.deepEqual(snapshot.canonicalRaces, [CANONICAL_RACE]);

  assert.equal(requests.length, 6);
  assert.equal(
    requests[0]!.url,
    'https://api.github.com/repos/ericmakcfu/mynextrace/git/ref/heads/main',
  );
  assert.equal(requests[0]!.method, 'GET');
  assert.equal(requests[0]!.headers.Authorization, 'Bearer test-token');
  assert.equal(
    requests[1]!.url,
    'https://api.github.com/repos/ericmakcfu/mynextrace/git/commits/head-sha',
  );
  assert.equal(
    requests[2]!.url,
    'https://api.github.com/repos/ericmakcfu/mynextrace/git/trees/tree-sha?recursive=1',
  );
  assert.ok(requests.slice(3).every((request) => request.url.includes('/git/blobs/')));
});

test('listRaceIssues fetches open race-data issues and excludes pull requests', async () => {
  const { fetchImpl, requests } = createMockFetch((request) => {
    assert.equal(
      request.url,
      'https://api.github.com/repos/ericmakcfu/mynextrace/issues?labels=race-data&state=open&per_page=100',
    );
    return jsonResponse([
      {
        number: 9,
        title: '[Race]: Henderson Land x Pok Oi Central Charity Run 2027',
        body: '### Race Name\n\nHenderson Land x Pok Oi Central Charity Run 2027',
        html_url: 'https://github.com/ericmakcfu/mynextrace/issues/9',
        state: 'open',
        labels: [{ name: 'race-data' }, { name: 'needs-triage' }],
        user: { login: 'ericmakcfu' },
        created_at: '2026-12-28T05:15:04Z',
        updated_at: '2026-12-28T06:00:00Z',
      },
      {
        number: 10,
        title: 'PR that should be filtered out',
        body: 'not an issue',
        html_url: 'https://github.com/ericmakcfu/mynextrace/pull/10',
        state: 'open',
        labels: [],
        user: { login: 'bot' },
        created_at: '2026-12-28T07:00:00Z',
        updated_at: '2026-12-28T07:00:00Z',
        pull_request: { url: 'https://api.github.com/repos/x/y/pulls/10' },
      },
      {
        number: 11,
        title: '[Race]: Closed issue',
        body: null,
        html_url: 'https://github.com/ericmakcfu/mynextrace/issues/11',
        state: 'closed',
        labels: ['race-data'],
        user: { login: 'someone' },
        created_at: '2026-01-01T00:00:00Z',
        updated_at: '2026-01-02T00:00:00Z',
      },
    ]);
  });

  const client = createGitHubAdminClient({
    owner: 'ericmakcfu',
    repo: 'mynextrace',
    branch: 'main',
    token: 'issue-token',
    fetchImpl,
  });
  const issues = await client.listRaceIssues();

  assert.deepEqual(issues, [
    {
      number: 9,
      title: '[Race]: Henderson Land x Pok Oi Central Charity Run 2027',
      body: '### Race Name\n\nHenderson Land x Pok Oi Central Charity Run 2027',
      htmlUrl: 'https://github.com/ericmakcfu/mynextrace/issues/9',
      state: 'open',
      labels: ['race-data', 'needs-triage'],
      author: 'ericmakcfu',
      createdAt: '2026-12-28T05:15:04Z',
      updatedAt: '2026-12-28T06:00:00Z',
    },
    {
      number: 11,
      title: '[Race]: Closed issue',
      body: '',
      htmlUrl: 'https://github.com/ericmakcfu/mynextrace/issues/11',
      state: 'closed',
      labels: ['race-data'],
      author: 'someone',
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-01-02T00:00:00Z',
    },
  ]);
  assert.equal(requests.length, 1);
  assert.equal(requests[0]!.headers.Authorization, 'Bearer issue-token');
});

test('maps 401/403/404/409/422 responses into actionable typed errors', async () => {
  const tokenClient = (status: number, message: string) => {
    const { fetchImpl } = createMockFetch(() =>
      jsonResponse({ message }, status),
    );
    return createGitHubAdminClient({
      owner: 'owner',
      repo: 'repo',
      branch: 'main',
      token: 'token',
      fetchImpl,
    });
  };

  await assert.rejects(
    tokenClient(401, 'Bad credentials').loadRepoSnapshot(),
    (error: unknown) => {
      assert.ok(error instanceof GitHubAuthError);
      assert.ok(error instanceof GitHubApiError);
      assert.equal(error.status, 401);
      assert.equal(error.code, 'UNAUTHORIZED');
      assert.match(error.message, /Bad credentials/);
      return true;
    },
  );

  await assert.rejects(
    tokenClient(403, 'Resource not accessible').loadRepoSnapshot(),
    (error: unknown) => {
      assert.ok(error instanceof GitHubAuthError);
      assert.equal(error.status, 403);
      assert.equal(error.code, 'FORBIDDEN');
      assert.match(error.message, /fine-grained PAT/);
      return true;
    },
  );

  await assert.rejects(
    tokenClient(404, 'Not Found').loadRepoSnapshot(),
    (error: unknown) => {
      assert.ok(error instanceof GitHubApiError);
      assert.equal(error instanceof GitHubAuthError, false);
      assert.equal(error instanceof GitHubConflictError, false);
      assert.equal(error.status, 404);
      assert.equal(error.code, 'NOT_FOUND');
      assert.match(error.message, /not found/i);
      return true;
    },
  );

  await assert.rejects(
    tokenClient(409, 'Conflict').loadRepoSnapshot(),
    (error: unknown) => {
      assert.ok(error instanceof GitHubConflictError);
      assert.equal(error.status, 409);
      assert.equal(error.code, 'CONFLICT');
      return true;
    },
  );

  await assert.rejects(
    tokenClient(422, 'Update is not a fast forward').loadRepoSnapshot(),
    (error: unknown) => {
      assert.ok(error instanceof GitHubConflictError);
      assert.equal(error.status, 422);
      assert.equal(error.code, 'CONFLICT');
      assert.match(error.message, /not a fast forward/);
      return true;
    },
  );

  const { fetchImpl } = createMockFetch(() => {
    throw new Error('network down');
  });
  const networkClient = createGitHubAdminClient({
    owner: 'owner',
    repo: 'repo',
    branch: 'main',
    token: 'token',
    fetchImpl,
  });
  await assert.rejects(networkClient.loadRepoSnapshot(), (error: unknown) => {
    assert.ok(error instanceof GitHubApiError);
    assert.equal(error.status, 0);
    assert.equal(error.code, 'NETWORK_ERROR');
    return true;
  });
});

test('publishBatch rejects empty files and invalid manual paths before any fetch', async () => {
  const { fetchImpl, requests } = createMockFetch(() => {
    throw new Error('fetch should not be called');
  });
  const client = createGitHubAdminClient({
    owner: 'ericmakcfu',
    repo: 'mynextrace',
    branch: 'main',
    token: 'pat-token',
    fetchImpl,
  });
  const base = {
    baseHeadSha: 'base-head',
    baseTreeSha: 'base-tree',
    commitMessage: 'chore(data): add 1 race',
    mode: 'direct' as const,
  };

  await assert.rejects(
    client.publishBatch({ ...base, files: [] }),
    /empty batch|at least one/i,
  );
  await assert.rejects(
    client.publishBatch({
      ...base,
      files: [{ path: 'data/canonical/races.json', content: '[]\n' }],
    }),
    /Invalid manual YAML path/,
  );
  await assert.rejects(
    client.publishBatch({
      ...base,
      files: [{ path: 'data/manual/../escape.yaml', content: '[]\n' }],
    }),
    /Invalid manual YAML path/,
  );
  await assert.rejects(
    client.publishBatch({
      ...base,
      files: [{ path: '/data/manual/overrides.yaml', content: '[]\n' }],
    }),
    /Invalid manual YAML path/,
  );
  assert.equal(requests.length, 0);
});

test('publishBatch direct mode creates blobs, tree, commit and patches the branch ref', async () => {
  let blobCounter = 0;
  const files = [
    {
      path: 'data/manual/hk/local-races.yaml',
      content: '# 香港\n\n- id: hk-new-2027\n',
    },
    { path: OVERRIDES_PATH, content: '[]\n' },
  ];
  const commitMessage =
    'chore(data): update 1 race\n\n- update hk-new-2027\n\nCloses #9';
  const { fetchImpl, requests } = createMockFetch((request) => {
    if (
      request.method === 'GET' &&
      request.url.endsWith('/git/ref/heads/main')
    ) {
      return jsonResponse({ object: { sha: 'base-head' } });
    }
    if (
      request.method === 'POST' &&
      request.url.endsWith('/git/blobs')
    ) {
      const sha = `blob-sha-${blobCounter}`;
      blobCounter += 1;
      return jsonResponse({ sha });
    }
    if (
      request.method === 'POST' &&
      request.url.endsWith('/git/trees')
    ) {
      return jsonResponse({ sha: 'new-tree-sha' });
    }
    if (
      request.method === 'POST' &&
      request.url.endsWith('/git/commits')
    ) {
      return jsonResponse({ sha: 'new-commit-sha' });
    }
    if (
      request.method === 'PATCH' &&
      request.url.endsWith('/git/refs/heads/main')
    ) {
      return jsonResponse({ object: { sha: 'new-commit-sha' } });
    }
    return jsonResponse({ message: 'unexpected request' }, 500);
  });

  const client = createGitHubAdminClient({
    owner: 'ericmakcfu',
    repo: 'mynextrace',
    branch: 'main',
    token: 'pat-token',
    fetchImpl,
  });
  const steps: string[] = [];
  const result = await client.publishBatch({
    baseHeadSha: 'base-head',
    baseTreeSha: 'base-tree',
    files,
    commitMessage,
    mode: 'direct',
    onProgress: (step) => steps.push(step),
  });

  assert.deepEqual(result, {
    mode: 'direct',
    commitSha: 'new-commit-sha',
    commitUrl:
      'https://github.com/ericmakcfu/mynextrace/commit/new-commit-sha',
  });
  assert.deepEqual(steps, [
    'Checking remote branch head',
    'Creating blobs',
    'Creating tree',
    'Creating commit',
    'Updating branch ref',
  ]);
  assert.equal(requests.length, 6);
  assert.equal(
    requests[0]!.url,
    'https://api.github.com/repos/ericmakcfu/mynextrace/git/ref/heads/main',
  );
  assert.equal(
    requests[1]!.url,
    'https://api.github.com/repos/ericmakcfu/mynextrace/git/blobs',
  );
  assert.deepEqual(requests[1]!.body, {
    content: files[0]!.content,
    encoding: 'utf-8',
  });
  assert.deepEqual(requests[2]!.body, {
    content: files[1]!.content,
    encoding: 'utf-8',
  });
  assert.equal(
    requests[3]!.url,
    'https://api.github.com/repos/ericmakcfu/mynextrace/git/trees',
  );
  assert.deepEqual(requests[3]!.body, {
    base_tree: 'base-tree',
    tree: [
      {
        path: files[0]!.path,
        mode: '100644',
        type: 'blob',
        sha: 'blob-sha-0',
      },
      {
        path: files[1]!.path,
        mode: '100644',
        type: 'blob',
        sha: 'blob-sha-1',
      },
    ],
  });
  assert.equal(
    requests[4]!.url,
    'https://api.github.com/repos/ericmakcfu/mynextrace/git/commits',
  );
  assert.deepEqual(requests[4]!.body, {
    message: commitMessage,
    tree: 'new-tree-sha',
    parents: ['base-head'],
  });
  assert.equal(requests[5]!.method, 'PATCH');
  assert.equal(
    requests[5]!.url,
    'https://api.github.com/repos/ericmakcfu/mynextrace/git/refs/heads/main',
  );
  assert.deepEqual(requests[5]!.body, {
    sha: 'new-commit-sha',
    force: false,
  });
  assert.ok(
    requests.every(
      (request) => request.headers.Authorization === 'Bearer pat-token',
    ),
  );
});

test('publishBatch throws GitHubConflictError before writing when baseHeadSha is stale', async () => {
  const { fetchImpl, requests } = createMockFetch((request) => {
    if (request.url.endsWith('/git/ref/heads/main')) {
      return jsonResponse({ object: { sha: 'moved-head' } });
    }
    return jsonResponse({ sha: 'should-not-be-called' });
  });
  const client = createGitHubAdminClient({
    owner: 'ericmakcfu',
    repo: 'mynextrace',
    branch: 'main',
    token: 'pat-token',
    fetchImpl,
  });

  await assert.rejects(
    client.publishBatch({
      baseHeadSha: 'base-head',
      baseTreeSha: 'base-tree',
      files: [{ path: OVERRIDES_PATH, content: '[]\n' }],
      commitMessage: 'chore(data): update 1 race',
      mode: 'direct',
    }),
    (error: unknown) => {
      assert.ok(error instanceof GitHubConflictError);
      assert.equal(error.status, 409);
      assert.equal(error.code, 'CONFLICT');
      assert.match(error.message, /moved-head/);
      assert.match(error.message, /base-head/);
      return true;
    },
  );
  assert.equal(requests.length, 1);
  assert.equal(requests[0]!.method, 'GET');
});

test('publishBatch maps a 422 ref update failure to GitHubConflictError', async () => {
  const { fetchImpl } = createMockFetch((request) => {
    if (request.method === 'GET' && request.url.endsWith('/git/ref/heads/main')) {
      return jsonResponse({ object: { sha: 'base-head' } });
    }
    if (request.method === 'POST' && request.url.endsWith('/git/blobs')) {
      return jsonResponse({ sha: 'blob-sha' });
    }
    if (request.method === 'POST' && request.url.endsWith('/git/trees')) {
      return jsonResponse({ sha: 'tree-sha' });
    }
    if (request.method === 'POST' && request.url.endsWith('/git/commits')) {
      return jsonResponse({ sha: 'commit-sha' });
    }
    if (request.method === 'PATCH' && request.url.endsWith('/git/refs/heads/main')) {
      return jsonResponse({ message: 'Update is not a fast forward' }, 422);
    }
    return jsonResponse({ message: 'unexpected request' }, 500);
  });
  const client = createGitHubAdminClient({
    owner: 'ericmakcfu',
    repo: 'mynextrace',
    branch: 'main',
    token: 'pat-token',
    fetchImpl,
  });

  await assert.rejects(
    client.publishBatch({
      baseHeadSha: 'base-head',
      baseTreeSha: 'base-tree',
      files: [{ path: OVERRIDES_PATH, content: '[]\n' }],
      commitMessage: 'chore(data): update 1 race',
      mode: 'direct',
    }),
    (error: unknown) => {
      assert.ok(error instanceof GitHubConflictError);
      assert.equal(error.status, 422);
      assert.match(error.message, /not a fast forward/);
      return true;
    },
  );
});

test('publishBatch PR mode creates a backstage branch and opens a pull request', async () => {
  let blobCounter = 0;
  const { fetchImpl, requests } = createMockFetch((request) => {
    if (request.method === 'GET' && request.url.endsWith('/git/ref/heads/main')) {
      return jsonResponse({ object: { sha: 'base-head' } });
    }
    if (request.method === 'POST' && request.url.endsWith('/git/blobs')) {
      const sha = `blob-sha-${blobCounter}`;
      blobCounter += 1;
      return jsonResponse({ sha });
    }
    if (request.method === 'POST' && request.url.endsWith('/git/trees')) {
      return jsonResponse({ sha: 'new-tree-sha' });
    }
    if (request.method === 'POST' && request.url.endsWith('/git/commits')) {
      return jsonResponse({
        sha: 'new-commit-sha',
        html_url:
          'https://github.com/ericmakcfu/mynextrace/commit/new-commit-sha',
      });
    }
    if (request.method === 'POST' && request.url.endsWith('/git/refs')) {
      return jsonResponse({ ref: 'refs/heads/chore/backstage-test' });
    }
    if (request.method === 'POST' && request.url.endsWith('/pulls')) {
      return jsonResponse({
        number: 42,
        html_url: 'https://github.com/ericmakcfu/mynextrace/pull/42',
      });
    }
    return jsonResponse({ message: 'unexpected request' }, 500);
  });
  const client = createGitHubAdminClient({
    owner: 'ericmakcfu',
    repo: 'mynextrace',
    branch: 'main',
    token: 'pat-token',
    fetchImpl,
  });
  const commitMessage =
    'chore(data): add 1 race\n\n- add hk-new-2027\n\nCloses #9';
  const result = await client.publishBatch({
    baseHeadSha: 'base-head',
    baseTreeSha: 'base-tree',
    files: [{ path: OVERRIDES_PATH, content: '[]\n' }],
    commitMessage,
    mode: 'pr',
  });

  assert.equal(result.mode, 'pr');
  assert.equal(result.commitSha, 'new-commit-sha');
  assert.equal(
    result.commitUrl,
    'https://github.com/ericmakcfu/mynextrace/commit/new-commit-sha',
  );
  assert.equal(result.prNumber, 42);
  assert.equal(
    result.prUrl,
    'https://github.com/ericmakcfu/mynextrace/pull/42',
  );
  assert.match(result.branchName ?? '', /^chore\/backstage-\d{8}-\d{6}$/);
  const branchName = result.branchName!;

  const refCreate = requests.find(
    (request) =>
      request.method === 'POST' &&
      request.url.endsWith('/git/refs'),
  )!;
  assert.deepEqual(refCreate.body, {
    ref: `refs/heads/${branchName}`,
    sha: 'new-commit-sha',
  });
  const pullRequestCreate = requests.find(
    (request) =>
      request.method === 'POST' && request.url.endsWith('/pulls'),
  )!;
  assert.deepEqual(pullRequestCreate.body, {
    head: branchName,
    base: 'main',
    title: 'chore(data): add 1 race',
    body: '- add hk-new-2027\n\nCloses #9',
  });
  assert.equal(
    requests.some((request) => request.method === 'PATCH'),
    false,
  );
});

test('publishBatch PR mode uses explicit prTitle and prBody when supplied', async () => {
  const { fetchImpl, requests } = createMockFetch((request) => {
    if (request.method === 'GET' && request.url.endsWith('/git/ref/heads/main')) {
      return jsonResponse({ object: { sha: 'base-head' } });
    }
    if (request.method === 'POST' && request.url.endsWith('/git/blobs')) {
      return jsonResponse({ sha: 'blob-sha' });
    }
    if (request.method === 'POST' && request.url.endsWith('/git/trees')) {
      return jsonResponse({ sha: 'tree-sha' });
    }
    if (request.method === 'POST' && request.url.endsWith('/git/commits')) {
      return jsonResponse({ sha: 'commit-sha' });
    }
    if (request.method === 'POST' && request.url.endsWith('/git/refs')) {
      return jsonResponse({ ref: 'refs/heads/chore/backstage-test' });
    }
    if (request.method === 'POST' && request.url.endsWith('/pulls')) {
      return jsonResponse({
        number: 7,
        html_url: 'https://github.com/ericmakcfu/mynextrace/pull/7',
      });
    }
    return jsonResponse({ message: 'unexpected request' }, 500);
  });
  const client = createGitHubAdminClient({
    owner: 'ericmakcfu',
    repo: 'mynextrace',
    branch: 'main',
    token: 'pat-token',
    fetchImpl,
  });
  const result = await client.publishBatch({
    baseHeadSha: 'base-head',
    baseTreeSha: 'base-tree',
    files: [{ path: OVERRIDES_PATH, content: '[]\n' }],
    commitMessage: 'chore(data): add 1 race\n\n- add hk-new-2027',
    mode: 'pr',
    prTitle: 'chore(data): custom PR title',
    prBody: 'Custom PR body\n\nCloses #9',
  });
  assert.equal(result.prNumber, 7);
  const pullRequestCreate = requests.find(
    (request) =>
      request.method === 'POST' && request.url.endsWith('/pulls'),
  )!;
  assert.deepEqual(pullRequestCreate.body, {
    head: result.branchName,
    base: 'main',
    title: 'chore(data): custom PR title',
    body: 'Custom PR body\n\nCloses #9',
  });
});
