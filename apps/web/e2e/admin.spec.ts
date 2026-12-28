import { expect, test, type Page, type Route } from '@playwright/test';

import { appPath } from './base-path.ts';

const OWNER = 'ericmakcfu';
const REPO = 'mynextrace';
const BRANCH = 'main';
const HEAD_SHA = '1111111111111111111111111111111111111111';
const TREE_SHA = '2222222222222222222222222222222222222222';
const LOCAL_BLOB_SHA = 'a'.repeat(40);
const OVERRIDES_BLOB_SHA = 'b'.repeat(40);
const CANONICAL_BLOB_SHA = 'c'.repeat(40);
const README_BLOB_SHA = 'd'.repeat(40);
const REPO_API_PREFIX = `/repos/${OWNER}/${REPO}`;
const TOKEN = 'github_pat_test_token_123';
const TOKEN_STORAGE_KEY = `mynextrace:admin:token:${OWNER}/${REPO}@${BRANCH}`;
const DRAFT_STORAGE_KEY = `mynextrace:admin:draft:${OWNER}/${REPO}@${BRANCH}`;

const LOCAL_RACES_YAML = `# Flagship Hong Kong local road, trail, and HYROX races (2027 editions).
# Source tier: manual-curated (see docs/sources.md).

- id: hk-marathon-2027
  name:
    en: Standard Chartered Hong Kong Marathon 2027
    zh-HK: 渣打香港馬拉松 2027
  discipline: road
  region: hk
  countryCode: HK
  city:
    en: Hong Kong
    zh-HK: 香港
  venue:
    en: Nathan Road, Tsim Sha Tsui to Victoria Park, Causeway Bay
    zh-HK: 尖沙咀彌敦道至銅鑼灣維多利亞公園
  startDate: '2027-01-17'
  series:
    - hk-m-mark
    - hkaaa
    - world-athletics-label
  categories:
    - name:
        en: Marathon
        zh-HK: 全馬
      distanceKm: 42.195
  registration:
    status: closed
    ballotOpensAt: '2026-09-11'
    ballotClosesAt: '2026-09-20'
    url: https://www.hkmarathon.com/event-important-note
  officialUrl: https://www.hkmarathon.com/
  provenance:
    sources:
      - manual:hk-local
    lastVerifiedAt: '2026-12-25'
`;

const OVERRIDES_YAML = `# Field-level manual overrides for automated (or curated) races.
# Each entry targets an existing Race id (or declared alias).
[]
`;

const CANONICAL_RACES = [
  {
    id: 'taipei-marathon-2027',
    name: { en: 'Taipei Marathon 2027', 'zh-HK': '臺北馬拉松 2027' },
    discipline: 'road',
    region: 'global',
    countryCode: 'TW',
    city: { en: 'Taipei', 'zh-HK': '臺北' },
    venue: { en: 'Taipei City Hall Plaza', 'zh-HK': '臺北市政府廣場' },
    startDate: '2027-12-19',
    series: ['world-athletics-label'],
    categories: [
      {
        name: { en: 'Marathon', 'zh-HK': '全馬' },
        distanceKm: 42.195,
      },
      {
        name: { en: 'Half Marathon', 'zh-HK': '半馬' },
        distanceKm: 21.0975,
      },
    ],
    registration: {
      status: 'upcoming',
      opensAt: '2027-06-01',
      url: 'https://www.taipeicitymarathon.com/',
    },
    officialUrl: 'https://www.taipeicitymarathon.com/',
    provenance: {
      sources: ['source:world-athletics'],
      lastVerifiedAt: '2026-12-20',
      hasManualOverride: false,
    },
  },
  {
    id: 'utmb-mont-blanc-2027',
    name: { en: 'UTMB Mont-Blanc 2027', 'zh-HK': 'UTMB 勃朗峰越野賽 2027' },
    discipline: 'trail',
    region: 'global',
    countryCode: 'FR',
    city: { en: 'Chamonix', 'zh-HK': '夏慕尼' },
    startDate: '2027-08-27',
    endDate: '2027-08-29',
    series: ['utmb-world-series'],
    categories: [
      {
        name: { en: 'UTMB', 'zh-HK': 'UTMB 組' },
        distanceKm: 171,
        elevationGainM: 10000,
      },
    ],
    registration: {
      status: 'ballot',
      ballotOpensAt: '2027-01-10',
      ballotClosesAt: '2027-01-25',
      url: 'https://utmb.world/utmb-mont-blanc',
    },
    officialUrl: 'https://utmb.world/utmb-mont-blanc',
    provenance: {
      sources: ['source:utmb'],
      lastVerifiedAt: '2026-12-20',
      hasManualOverride: false,
    },
  },
  {
    id: 'osaka-marathon-2027',
    name: { en: 'Osaka Marathon 2027', 'zh-HK': '大阪馬拉松 2027' },
    discipline: 'road',
    region: 'global',
    countryCode: 'JP',
    city: { en: 'Osaka', 'zh-HK': '大阪' },
    startDate: '2027-02-28',
    series: ['world-athletics-label'],
    categories: [
      {
        name: { en: 'Marathon', 'zh-HK': '全馬' },
        distanceKm: 42.195,
      },
    ],
    registration: {
      status: 'upcoming',
      opensAt: '2026-10-01',
    },
    officialUrl: 'https://www.osaka-marathon.com/',
    provenance: {
      sources: ['source:world-athletics'],
      lastVerifiedAt: '2026-12-20',
      hasManualOverride: false,
    },
  },
];

interface MockIssuePayload {
  number: number;
  title: string;
  body: string;
  htmlUrl?: string;
  author?: string;
  updatedAt?: string;
}

function buildIssue(payload: MockIssuePayload): Record<string, unknown> {
  return {
    number: payload.number,
    title: payload.title,
    body: payload.body,
    html_url:
      payload.htmlUrl ??
      `https://github.com/${OWNER}/${REPO}/issues/${payload.number}`,
    state: 'open',
    labels: [{ name: 'race-data' }, { name: 'needs-triage' }],
    user: { login: payload.author ?? 'hkrunner' },
    created_at: '2026-12-20T08:00:00Z',
    updated_at: payload.updatedAt ?? '2026-12-26T09:30:00Z',
  };
}

const ISSUE_9_BODY = `### Race Name (English / Traditional Chinese if applicable)

Henderson Land x Pok Oi Central Charity Run 2027 / 恒基x博愛中環慈善跑2027

### Discipline

Road Running

### Date & Location

2027-02-14, Hong Kong

### Official Event URL

https://pokoirun.hk/

### Categories, registration window, or correction details

_No response_`;

const DEFAULT_ISSUE_9 = buildIssue({
  number: 9,
  title: '[Race]: Henderson Land x Pok Oi Central Charity Run 2027',
  body: ISSUE_9_BODY,
});

const XSS_ISSUE_BODY = `### Race Name (English / Traditional Chinese if applicable)

<img src=x onerror=alert(1)> Evil Fun Run 2027 / <script>window.__xss=1</script>惡意跑

### Discipline

Road Running

### Date & Location

2027-05-01, Hong Kong

### Official Event URL

https://evil.example/

### Categories, registration window, or correction details

<img src=x onerror="window.__xss=2">
<script>window.__xss=3</script>`;

interface RecordedRequest {
  method: string;
  path: string;
  search: string;
  url: string;
  body: unknown;
  status?: number;
  response?: unknown;
}

interface TreeEntry {
  path: string;
  mode: string;
  type: string;
  sha: string;
}

interface CommitRecord {
  tree: string;
}

interface MockOptions {
  issues?: Record<string, unknown>[];
  unsafeCommitUrl?: boolean;
  unsafePrUrl?: boolean;
  overridesYaml?: string;
}

const CORS_HEADERS: Record<string, string> = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'GET, POST, PATCH, OPTIONS',
  'access-control-allow-headers':
    'Authorization, Content-Type, Accept, X-GitHub-Api-Version',
};

class GitHubApiMock {
  readonly requests: RecordedRequest[] = [];
  headSha = HEAD_SHA;
  private readonly blobs = new Map<string, string>();
  private readonly trees = new Map<string, TreeEntry[]>();
  private readonly commits = new Map<string, CommitRecord>();
  private readonly issues: Record<string, unknown>[];
  private readonly unsafeCommitUrl: boolean;
  private readonly unsafePrUrl: boolean;
  private blobCounter = 1;
  private treeCounter = 1;
  private commitCounter = 1;

  constructor(options: MockOptions = {}) {
    this.unsafeCommitUrl = options.unsafeCommitUrl ?? false;
    this.unsafePrUrl = options.unsafePrUrl ?? false;
    this.blobs.set(LOCAL_BLOB_SHA, LOCAL_RACES_YAML);
    this.blobs.set(OVERRIDES_BLOB_SHA, options.overridesYaml ?? OVERRIDES_YAML);
    this.blobs.set(CANONICAL_BLOB_SHA, JSON.stringify(CANONICAL_RACES, null, 2));
    this.blobs.set(README_BLOB_SHA, '# mynextrace\n');
    const initialTree: TreeEntry[] = [
      {
        path: 'data/manual/hk/local-races.yaml',
        mode: '100644',
        type: 'blob',
        sha: LOCAL_BLOB_SHA,
      },
      {
        path: 'data/manual/overrides.yaml',
        mode: '100644',
        type: 'blob',
        sha: OVERRIDES_BLOB_SHA,
      },
      {
        path: 'data/canonical/races.json',
        mode: '100644',
        type: 'blob',
        sha: CANONICAL_BLOB_SHA,
      },
      {
        path: 'README.md',
        mode: '100644',
        type: 'blob',
        sha: README_BLOB_SHA,
      },
    ];
    this.trees.set(TREE_SHA, initialTree);
    this.commits.set(HEAD_SHA, { tree: TREE_SHA });
    this.issues = options.issues ?? [DEFAULT_ISSUE_9];
  }

  moveHead(newSha: string): void {
    this.commits.set(newSha, { tree: TREE_SHA });
    this.headSha = newSha;
  }

  private async respond(
    route: Route,
    record: RecordedRequest | null,
    status: number,
    payload: unknown,
  ): Promise<void> {
    if (record !== null) {
      record.status = status;
      record.response = payload;
    }
    await route.fulfill({
      status,
      headers: {
        ...CORS_HEADERS,
        'content-type': 'application/json; charset=utf-8',
      },
      body: JSON.stringify(payload),
    });
  }

  async handle(route: Route): Promise<void> {
    const request = route.request();
    const method = request.method();
    if (method === 'OPTIONS') {
      await route.fulfill({ status: 204, headers: CORS_HEADERS });
      return;
    }
    const url = new URL(request.url());
    const path = url.pathname;
    if (!path.startsWith(REPO_API_PREFIX)) {
      await this.respond(route, null, 404, { message: 'Not Found' });
      return;
    }
    const suffix = path.slice(REPO_API_PREFIX.length);
    let body: unknown;
    const rawBody = request.postData();
    if (rawBody !== null && rawBody.length > 0) {
      try {
        body = JSON.parse(rawBody) as unknown;
      } catch {
        body = rawBody;
      }
    }
    const record: RecordedRequest = {
      method,
      path,
      search: url.search,
      url: request.url(),
      body,
    };
    this.requests.push(record);

    if (method === 'GET' && suffix === `/git/ref/heads/${BRANCH}`) {
      await this.respond(route, record, 200, {
        ref: `refs/heads/${BRANCH}`,
        object: { sha: this.headSha, type: 'commit' },
      });
      return;
    }

    if (method === 'GET' && suffix.startsWith('/git/commits/')) {
      const sha = decodeURIComponent(suffix.slice('/git/commits/'.length));
      const commit = this.commits.get(sha);
      if (commit === undefined) {
        await this.respond(route, record, 404, { message: 'Commit not found' });
        return;
      }
      await this.respond(route, record, 200, {
        sha,
        tree: { sha: commit.tree },
      });
      return;
    }

    if (method === 'GET' && suffix.startsWith('/git/trees/')) {
      const sha = decodeURIComponent(suffix.slice('/git/trees/'.length));
      const entries = this.trees.get(sha);
      if (entries === undefined) {
        await this.respond(route, record, 404, { message: 'Tree not found' });
        return;
      }
      await this.respond(route, record, 200, {
        sha,
        tree: entries,
        truncated: false,
      });
      return;
    }

    if (method === 'GET' && suffix.startsWith('/git/blobs/')) {
      const sha = decodeURIComponent(suffix.slice('/git/blobs/'.length));
      const content = this.blobs.get(sha);
      if (content === undefined) {
        await this.respond(route, record, 404, { message: 'Blob not found' });
        return;
      }
      await this.respond(route, record, 200, {
        sha,
        content: Buffer.from(content, 'utf8').toString('base64'),
        encoding: 'base64',
      });
      return;
    }

    if (method === 'GET' && suffix === '/issues') {
      await this.respond(route, record, 200, this.issues);
      return;
    }

    if (method === 'POST' && suffix === '/git/blobs') {
      const payload = body as { content?: string; encoding?: string };
      const content = typeof payload.content === 'string' ? payload.content : '';
      const sha = `7${String(this.blobCounter).padStart(39, '0')}`;
      this.blobCounter += 1;
      this.blobs.set(sha, content);
      await this.respond(route, record, 201, { sha });
      return;
    }

    if (method === 'POST' && suffix === '/git/trees') {
      const payload = body as {
        base_tree?: string;
        tree?: TreeEntry[];
      };
      const baseEntries =
        typeof payload.base_tree === 'string'
          ? this.trees.get(payload.base_tree) ?? []
          : [];
      const merged = new Map<string, TreeEntry>();
      for (const entry of baseEntries) {
        merged.set(entry.path, entry);
      }
      for (const entry of payload.tree ?? []) {
        merged.set(entry.path, entry);
      }
      const sha = `8${String(this.treeCounter).padStart(39, '0')}`;
      this.treeCounter += 1;
      this.trees.set(sha, [...merged.values()]);
      await this.respond(route, record, 201, { sha });
      return;
    }

    if (method === 'POST' && suffix === '/git/commits') {
      const payload = body as {
        message?: string;
        tree?: string;
        parents?: string[];
      };
      const sha = `9${String(this.commitCounter).padStart(39, '0')}`;
      this.commitCounter += 1;
      this.commits.set(sha, { tree: payload.tree ?? TREE_SHA });
      await this.respond(route, record, 201, {
        sha,
        html_url: this.unsafeCommitUrl
          ? 'javascript:alert(1)'
          : `https://github.com/${OWNER}/${REPO}/commit/${sha}`,
        message: payload.message,
      });
      return;
    }

    if (method === 'PATCH' && suffix === `/git/refs/heads/${BRANCH}`) {
      const payload = body as { sha?: string; force?: boolean };
      if (typeof payload.sha === 'string') {
        this.headSha = payload.sha;
      }
      await this.respond(route, record, 200, {
        ref: `refs/heads/${BRANCH}`,
        object: { sha: this.headSha, type: 'commit' },
      });
      return;
    }

    if (method === 'POST' && suffix === '/git/refs') {
      const payload = body as { ref?: string; sha?: string };
      await this.respond(route, record, 201, {
        ref: payload.ref,
        object: { sha: payload.sha, type: 'commit' },
      });
      return;
    }

    if (method === 'POST' && suffix === '/pulls') {
      const payload = body as {
        head?: string;
        base?: string;
        title?: string;
        body?: string;
      };
      await this.respond(route, record, 201, {
        number: 42,
        html_url: this.unsafePrUrl
          ? 'javascript:alert(1)'
          : `https://github.com/${OWNER}/${REPO}/pull/42`,
        title: payload.title,
        body: payload.body,
        head: { ref: payload.head },
        base: { ref: payload.base },
      });
      return;
    }

    await this.respond(route, record, 404, {
      message: `Unhandled mock route: ${method} ${suffix}`,
    });
  }
}

function trackPageErrors(page: Page): {
  consoleErrors: string[];
  pageErrors: string[];
} {
  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error') {
      consoleErrors.push(message.text());
    }
  });
  page.on('pageerror', (error) => {
    pageErrors.push(error.message);
  });
  return { consoleErrors, pageErrors };
}

async function setupMock(page: Page, mock: GitHubApiMock): Promise<void> {
  await page.route('https://api.github.com/**', async (route) => {
    await mock.handle(route);
  });
}

async function connect(page: Page): Promise<void> {
  await page.getByTestId('token-input').fill(TOKEN);
  await page.getByTestId('connect-button').click();
  await expect(page.getByTestId('workbench')).toBeVisible();
}

test('/admin/ and /zh-hk/admin/ are noindex, unlinked from public nav, and error-free', async ({
  page,
}) => {
  const errors = trackPageErrors(page);

  const routes = [
    { path: '/admin/', lang: 'en', heading: 'Backstage Workbench' },
    { path: '/zh-hk/admin/', lang: 'zh-HK', heading: '後台工作台' },
  ];

  for (const route of routes) {
    const response = await page.goto(appPath(route.path), {
      waitUntil: 'networkidle',
    });
    expect(response?.status()).toBe(200);
    await expect(page.locator('html')).toHaveAttribute('lang', route.lang);
    await expect(page.locator('head meta[name="robots"]')).toHaveAttribute(
      'content',
      'noindex, nofollow',
    );
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(
      route.heading,
    );
    await expect(page.getByTestId('auth-panel')).toBeVisible();
    await expect(page.getByTestId('token-input')).toHaveAttribute(
      'type',
      'password',
    );
    await expect(page.getByTestId('storage-local')).toBeChecked();
    await expect(page.getByTestId('connect-button')).toBeVisible();

    const publicAdminLinks = await page
      .locator(
        'header a:not([data-lang-switch]), footer a:not([data-lang-switch])',
      )
      .evaluateAll((links) =>
        links.filter((link) =>
          (link.getAttribute('href') ?? '').includes('/admin'),
        ).length,
      );
    expect(publicAdminLinks).toBe(0);
    await expect(
      page.locator('header nav a[href*="/admin"], footer nav a[href*="/admin"]'),
    ).toHaveCount(0);
  }

  await page.goto(appPath('/admin/'), { waitUntil: 'networkidle' });
  await expect(page.locator('[data-lang-switch="zh-HK"]')).toHaveAttribute(
    'href',
    appPath('/zh-hk/admin/'),
  );
  await page.locator('[data-lang-switch="zh-HK"]').click();
  await page.waitForURL(
    (url) => url.pathname === appPath('/zh-hk/admin/'),
  );
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('後台工作台');

  for (const viewport of [
    { width: 375, height: 812 },
    { width: 1280, height: 800 },
  ]) {
    await page.setViewportSize(viewport);
    await page.goto(appPath('/admin/'), { waitUntil: 'networkidle' });
    const overflow = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    }));
    expect(
      overflow.scrollWidth,
      `admin overflow at ${viewport.width}px`,
    ).toBeLessThanOrEqual(overflow.innerWidth);
  }

  expect(errors.consoleErrors).toEqual([]);
  expect(errors.pageErrors).toEqual([]);
});

test('full backstage workflow: connect, draft from issue #9, edit/suppress, diff, direct push, and PR publish', async ({
  page,
}) => {
  const errors = trackPageErrors(page);
  const mock = new GitHubApiMock();
  await setupMock(page, mock);
  await page.goto(appPath('/admin/'), { waitUntil: 'networkidle' });

  /* 2. Connect with mock PAT and load races, issue #9, and HEAD SHA. */
  await connect(page);
  await expect(page.getByTestId('token-input')).toHaveValue('');
  await expect(page.getByTestId('repo-label')).toHaveText(
    `${OWNER}/${REPO} · ${BRANCH}`,
  );
  await expect(page.getByTestId('head-sha')).toHaveText(
    `HEAD ${HEAD_SHA.slice(0, 7)}`,
  );
  await expect(page.getByTestId('issues-count')).toHaveText('1');
  await expect(page.getByTestId('race-row')).toHaveCount(4);
  await expect(page.getByTestId('races-count')).toContainText(
    'Showing 4 of 4 races',
  );
  expect(
    await page.evaluate((key) => localStorage.getItem(key), TOKEN_STORAGE_KEY),
  ).toBe(TOKEN);

  /* 3. Community Issues -> draft race from #9 -> stage Add race. */
  await page.getByTestId('tab-issues').click();
  const issueCard = page.locator(
    '[data-testid="issue-card"][data-issue-number="9"]',
  );
  await expect(issueCard).toBeVisible();
  await expect(issueCard).toContainText('#9');
  await expect(issueCard).toContainText(
    '[Race]: Henderson Land x Pok Oi Central Charity Run 2027',
  );
  await expect(issueCard).toContainText('hkrunner');
  await expect(issueCard).toContainText(
    'Henderson Land x Pok Oi Central Charity Run 2027 / 恒基x博愛中環慈善跑2027',
  );
  const githubLink = issueCard.getByTestId('issue-github-link');
  await expect(githubLink).toHaveAttribute(
    'href',
    `https://github.com/${OWNER}/${REPO}/issues/9`,
  );
  await expect(githubLink).toHaveAttribute('target', '_blank');
  await expect(githubLink).toHaveAttribute('rel', /noopener/);
  await expect(githubLink).toHaveAttribute('rel', /noreferrer/);

  await issueCard.getByTestId('draft-issue-button').click();
  await expect(page.getByTestId('race-editor')).toBeVisible();
  await expect(page.getByTestId('editor-title')).toHaveText(
    'Draft Race from Issue',
  );
  await expect(page.getByTestId('editor-id')).toHaveValue(
    'henderson-land-x-pok-oi-central-charity-run-2027',
  );
  await expect(page.getByTestId('editor-name-en')).toHaveValue(
    'Henderson Land x Pok Oi Central Charity Run 2027',
  );
  await expect(page.getByTestId('editor-name-zh')).toHaveValue(
    '恒基x博愛中環慈善跑2027',
  );
  await expect(page.getByTestId('editor-discipline')).toHaveValue('road');
  await expect(page.getByTestId('editor-region')).toHaveValue('hk');
  await expect(page.getByTestId('editor-country')).toHaveValue('HK');
  await expect(page.getByTestId('editor-city-en')).toHaveValue('Hong Kong');
  await expect(page.getByTestId('editor-start-date')).toHaveValue(
    '2027-02-14',
  );
  await expect(page.getByTestId('editor-official-url')).toHaveValue(
    'https://pokoirun.hk/',
  );
  await expect(page.getByTestId('editor-target-file')).toHaveValue(
    'data/manual/hk/local-races.yaml',
  );
  await expect(page.getByTestId('editor-linked-issues')).toHaveValue('#9');
  await page.getByTestId('editor-stage').click();
  await expect(page.getByTestId('race-editor')).toBeHidden();
  await expect(page.getByTestId('sticky-batch-bar')).toBeVisible();
  await expect(page.getByTestId('sticky-op-count')).toContainText('1');
  await expect(page.getByTestId('batch-count')).toHaveText('1');
  await expect(issueCard.getByTestId('link-issue-button')).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  expect(
    await page.evaluate((key) => localStorage.getItem(key), DRAFT_STORAGE_KEY),
  ).not.toBeNull();

  /* 4. Races -> edit automated race -> stage minimal override -> suppress another. */
  await page.getByTestId('tab-races').click();
  const taipeiRow = page.locator(
    '[data-testid="race-row"][data-race-id="taipei-marathon-2027"]',
  );
  await expect(taipeiRow).toBeVisible();
  await expect(taipeiRow).toContainText('Auto');
  await taipeiRow.getByTestId('edit-race').click();
  await expect(page.getByTestId('race-editor')).toBeVisible();
  await expect(page.getByTestId('editor-title')).toHaveText(
    'Edit Automated Race',
  );
  await expect(page.getByTestId('editor-id')).toHaveValue(
    'taipei-marathon-2027',
  );
  await expect(page.getByTestId('editor-id')).toHaveAttribute('readonly', '');
  await expect(page.getByTestId('editor-target-file')).toBeHidden();
  await page.getByTestId('editor-name-zh').fill('臺北馬拉松 2027（更新）');
  await page.getByTestId('editor-registration-status').selectOption('open');
  await page.getByTestId('editor-stage').click();
  await expect(page.getByTestId('race-editor')).toBeHidden();
  await expect(page.getByTestId('sticky-op-count')).toContainText('2');
  await expect(taipeiRow).toContainText('Override');
  await expect(taipeiRow).toContainText('Staged');

  const utmbRow = page.locator(
    '[data-testid="race-row"][data-race-id="utmb-mont-blanc-2027"]',
  );
  await expect(utmbRow).toBeVisible();
  await utmbRow.getByTestId('suppress-race').click();
  await expect(page.getByTestId('sticky-op-count')).toContainText('3');
  await expect(utmbRow).toContainText('Suppressed');
  await expect(utmbRow.getByTestId('unsuppress-race')).toBeVisible();

  /* 5. Staged Batch -> 3 ops, both file diffs, Closes #9 commit message. */
  await page.getByTestId('tab-batch').click();
  await expect(page.getByTestId('batch-op')).toHaveCount(3);
  const batchOps = page.getByTestId('batch-op');
  await expect(batchOps.nth(0)).toContainText(
    'henderson-land-x-pok-oi-central-charity-run-2027',
  );
  await expect(batchOps.nth(1)).toContainText('taipei-marathon-2027');
  await expect(batchOps.nth(2)).toContainText('utmb-mont-blanc-2027');

  const diffFiles = page.getByTestId('diff-file');
  await expect(diffFiles).toHaveCount(2);
  const localDiff = page.locator(
    '[data-testid="diff-file"][data-path="data/manual/hk/local-races.yaml"]',
  );
  await expect(localDiff).toBeVisible();
  await expect(localDiff).toContainText(
    'henderson-land-x-pok-oi-central-charity-run-2027',
  );
  await expect(localDiff.locator('[data-diff-type="add"]').first()).toBeVisible();
  const overridesDiff = page.locator(
    '[data-testid="diff-file"][data-path="data/manual/overrides.yaml"]',
  );
  await expect(overridesDiff).toBeVisible();
  await expect(overridesDiff).toContainText('taipei-marathon-2027');
  await expect(overridesDiff).toContainText('utmb-mont-blanc-2027');
  await expect(overridesDiff).toContainText('suppressed: true');
  await expect(overridesDiff.locator('[data-diff-type="remove"]').first()).toBeVisible();

  const commitMessageInput = page.getByTestId('commit-message');
  const initialCommitMessage = await commitMessageInput.inputValue();
  expect(initialCommitMessage.split('\n')[0]).toMatch(/^chore\(data\):/);
  expect(initialCommitMessage).toContain('Closes #9');
  await expect(page.getByTestId('batch-issues')).toContainText('#9');

  /* Link/unlink manual issue chip sync check. */
  await page.getByTestId('batch-issue-input').fill('#12');
  await page.getByTestId('batch-issue-add').click();
  await expect(page.getByTestId('batch-issues')).toContainText('#12');
  await expect(commitMessageInput).toHaveValue(/Closes #12/);
  await page
    .locator('[data-testid="batch-issue-chip"][data-issue-number="12"]')
    .getByTestId('remove-issue-chip')
    .click();
  await expect(page.getByTestId('batch-issues')).not.toContainText('#12');
  await expect(commitMessageInput).not.toHaveValue(/Closes #12/);
  await expect(commitMessageInput).toHaveValue(/Closes #9/);

  /* 6. Publish in Direct push mode with exact Git Data API assertions. */
  const directStart = mock.requests.length;
  await expect(page.getByTestId('mode-direct')).toBeChecked();
  await page.getByTestId('publish-button').click();
  const successBanner = page.getByTestId('publish-success');
  await expect(successBanner).toBeVisible();
  await expect(page.getByTestId('publish-success-title')).toHaveText(
    'Commit published to main',
  );

  const directRequests = mock.requests.slice(directStart);
  const blobPosts = directRequests.filter(
    (request) =>
      request.method === 'POST' && request.path.endsWith('/git/blobs'),
  );
  expect(blobPosts).toHaveLength(2);
  for (const blobPost of blobPosts) {
    const blobBody = blobPost.body as { content: string; encoding: string };
    expect(blobBody.encoding).toBe('utf-8');
  }
  const blobContents = blobPosts.map(
    (request) => (request.body as { content: string }).content,
  );
  expect(
    blobContents.some(
      (content) =>
        content.includes('henderson-land-x-pok-oi-central-charity-run-2027') &&
        content.includes('恒基x博愛中環慈善跑2027'),
    ),
  ).toBe(true);
  expect(
    blobContents.some(
      (content) =>
        content.includes('taipei-marathon-2027') &&
        content.includes('臺北馬拉松 2027（更新）') &&
        content.includes('status: open') &&
        content.includes('utmb-mont-blanc-2027') &&
        content.includes('suppressed: true'),
    ),
  ).toBe(true);

  const createdBlobShas = blobPosts.map(
    (request) => (request.response as { sha: string }).sha,
  );
  const treePost = directRequests.find(
    (request) =>
      request.method === 'POST' && request.path.endsWith('/git/trees'),
  );
  expect(treePost).toBeDefined();
  const treeBody = treePost!.body as {
    base_tree: string;
    tree: Array<{
      path: string;
      mode: string;
      type: string;
      sha: string;
    }>;
  };
  expect(treeBody.base_tree).toBe(TREE_SHA);
  expect(treeBody.tree).toHaveLength(2);
  expect(treeBody.tree.map((entry) => entry.path).sort()).toEqual([
    'data/manual/hk/local-races.yaml',
    'data/manual/overrides.yaml',
  ]);
  for (const entry of treeBody.tree) {
    expect(entry.mode).toBe('100644');
    expect(entry.type).toBe('blob');
    expect(createdBlobShas).toContain(entry.sha);
  }
  const createdTreeSha = (treePost!.response as { sha: string }).sha;

  const commitPost = directRequests.find(
    (request) =>
      request.method === 'POST' && request.path.endsWith('/git/commits'),
  );
  expect(commitPost).toBeDefined();
  const commitBody = commitPost!.body as {
    message: string;
    tree: string;
    parents: string[];
  };
  expect(commitBody.tree).toBe(createdTreeSha);
  expect(commitBody.parents).toEqual([HEAD_SHA]);
  expect(commitBody.message.split('\n')[0]).toMatch(/^chore\(data\):/);
  expect(commitBody.message).toContain('Closes #9');
  expect(commitBody.message).toContain('- add henderson-land-x-pok-oi-central-charity-run-2027');
  expect(commitBody.message).toContain('- update taipei-marathon-2027');
  expect(commitBody.message).toContain('- suppress utmb-mont-blanc-2027');
  const createdCommitSha = (commitPost!.response as { sha: string }).sha;

  const patchRef = directRequests.find(
    (request) =>
      request.method === 'PATCH' &&
      request.path.endsWith(`/git/refs/heads/${BRANCH}`),
  );
  expect(patchRef).toBeDefined();
  expect(patchRef!.body).toEqual({
    sha: createdCommitSha,
    force: false,
  });

  const publishLink = page.getByTestId('publish-link');
  await expect(publishLink).toHaveAttribute(
    'href',
    `https://github.com/${OWNER}/${REPO}/commit/${createdCommitSha}`,
  );
  await expect(publishLink).toHaveText(
    `View commit ${createdCommitSha.slice(0, 7)}`,
  );
  await expect(page.getByTestId('sticky-batch-bar')).toBeHidden();
  await expect(page.getByTestId('batch-count')).toHaveText('0');
  await expect(page.getByTestId('head-sha')).toHaveText(
    `HEAD ${createdCommitSha.slice(0, 7)}`,
  );
  await expect(successBanner).toBeVisible();
  expect(
    await page.evaluate((key) => localStorage.getItem(key), DRAFT_STORAGE_KEY),
  ).toBeNull();

  /* 7. Stage another change and publish in Open PR mode. */
  await page.getByTestId('tab-races').click();
  const osakaRow = page.locator(
    '[data-testid="race-row"][data-race-id="osaka-marathon-2027"]',
  );
  await expect(osakaRow).toBeVisible();
  await osakaRow.getByTestId('suppress-race').click();
  await expect(page.getByTestId('sticky-op-count')).toContainText('1');

  await page.getByTestId('tab-batch').click();
  await expect(page.getByTestId('batch-op')).toHaveCount(1);
  const prStart = mock.requests.length;
  await page.getByTestId('mode-pr').check();
  await expect(page.getByTestId('pr-title')).toBeVisible();
  const prCommitMessage = await page.getByTestId('commit-message').inputValue();
  const expectedPrTitle = prCommitMessage.split('\n')[0]!.trim();
  expect(expectedPrTitle).toMatch(/^chore\(data\):/);
  await expect(page.getByTestId('pr-title')).toHaveValue(expectedPrTitle);
  await page.getByTestId('publish-button').click();
  await expect(page.getByTestId('publish-success')).toBeVisible();
  await expect(page.getByTestId('publish-success-title')).toHaveText(
    'Pull request opened',
  );

  const prRequests = mock.requests.slice(prStart);
  expect(
    prRequests.some(
      (request) => request.method === 'PATCH',
    ),
  ).toBe(false);
  const refCreate = prRequests.find(
    (request) =>
      request.method === 'POST' && request.path.endsWith('/git/refs'),
  );
  expect(refCreate).toBeDefined();
  const refCreateBody = refCreate!.body as { ref: string; sha: string };
  expect(refCreateBody.ref).toMatch(
    /^refs\/heads\/chore\/backstage-\d{8}-\d{6}$/,
  );
  const branchName = refCreateBody.ref.replace('refs/heads/', '');
  const prCommitPost = prRequests.find(
    (request) =>
      request.method === 'POST' && request.path.endsWith('/git/commits'),
  );
  expect(prCommitPost).toBeDefined();
  const prCommitSha = (prCommitPost!.response as { sha: string }).sha;
  expect(refCreateBody.sha).toBe(prCommitSha);

  const pullPost = prRequests.find(
    (request) =>
      request.method === 'POST' && request.path.endsWith('/pulls'),
  );
  expect(pullPost).toBeDefined();
  const pullBody = pullPost!.body as {
    head: string;
    base: string;
    title: string;
    body: string;
  };
  expect(pullBody.head).toBe(branchName);
  expect(pullBody.base).toBe(BRANCH);
  expect(pullBody.title).toBe(expectedPrTitle);
  expect(pullBody.body).toContain('- suppress osaka-marathon-2027');

  await expect(page.getByTestId('publish-link')).toHaveAttribute(
    'href',
    `https://github.com/${OWNER}/${REPO}/pull/42`,
  );
  await expect(page.getByTestId('publish-link')).toHaveText(
    'View pull request #42',
  );

  expect(errors.consoleErrors).toEqual([]);
  expect(errors.pageErrors).toEqual([]);
});

test('publish conflict preserves the staged batch and offers reload from GitHub', async ({
  page,
}) => {
  const errors = trackPageErrors(page);
  const mock = new GitHubApiMock();
  await setupMock(page, mock);
  await page.goto(appPath('/admin/'), { waitUntil: 'networkidle' });
  await connect(page);

  const osakaRow = page.locator(
    '[data-testid="race-row"][data-race-id="osaka-marathon-2027"]',
  );
  await osakaRow.getByTestId('suppress-race').click();
  await page.getByTestId('tab-batch').click();
  await expect(page.getByTestId('batch-op')).toHaveCount(1);

  const movedHeadSha = '3333333333333333333333333333333333333333';
  mock.moveHead(movedHeadSha);
  const publishIndex = mock.requests.length;
  await page.getByTestId('publish-button').click();

  const errorBanner = page.getByTestId('publish-error');
  await expect(errorBanner).toBeVisible();
  await expect(page.getByTestId('publish-error-title')).toHaveText(
    'main moved on GitHub',
  );
  const reloadButton = page.getByTestId('reload-remote-button');
  await expect(reloadButton).toBeVisible();
  const publishRequests = mock.requests.slice(publishIndex);
  expect(
    publishRequests.some(
      (request) =>
        request.method === 'POST' && request.path.endsWith('/git/blobs'),
    ),
  ).toBe(false);
  await expect(page.getByTestId('batch-op')).toHaveCount(1);

  await reloadButton.click();
  await expect(errorBanner).toBeHidden();
  await expect(page.getByTestId('head-sha')).toHaveText(
    `HEAD ${movedHeadSha.slice(0, 7)}`,
  );
  await expect(page.getByTestId('batch-op')).toHaveCount(1);

  expect(errors.consoleErrors).toEqual([]);
  expect(errors.pageErrors).toEqual([]);
});

test('issue text renders as literal text with no injected DOM elements or XSS', async ({
  page,
}) => {
  const errors = trackPageErrors(page);
  const mock = new GitHubApiMock({
    issues: [
      buildIssue({
        number: 21,
        title:
          '[Race]: <img src=x onerror=alert(1)> Evil Fun Run 2027',
        body: XSS_ISSUE_BODY,
        htmlUrl: 'javascript:alert(1)',
        author: 'mallory',
        updatedAt: '2026-12-27T12:00:00Z',
      }),
    ],
  });
  await setupMock(page, mock);
  await page.goto(appPath('/admin/'), { waitUntil: 'networkidle' });
  await connect(page);

  await page.getByTestId('tab-issues').click();
  const issueCard = page.locator(
    '[data-testid="issue-card"][data-issue-number="21"]',
  );
  await expect(issueCard).toBeVisible();
  await expect(issueCard).toContainText(
    '<img src=x onerror=alert(1)> Evil Fun Run 2027',
  );
  await expect(issueCard).toContainText(
    '<script>window.__xss=1</script>惡意跑',
  );
  await expect(issueCard.locator('img, script')).toHaveCount(0);
  const githubLink = issueCard.getByTestId('issue-github-link');
  await expect(githubLink).toHaveAttribute(
    'href',
    `https://github.com/${OWNER}/${REPO}/issues/21`,
  );
  await expect(page.locator('a[href^="javascript:"]')).toHaveCount(0);
  expect(
    await page.evaluate(() => (window as unknown as { __xss?: unknown }).__xss),
  ).toBeUndefined();
  expect(await page.locator('[onerror]').count()).toBe(0);

  await issueCard.getByTestId('draft-issue-button').click();
  await expect(page.getByTestId('race-editor')).toBeVisible();
  await expect(page.getByTestId('editor-name-en')).toHaveValue(
    '<img src=x onerror=alert(1)> Evil Fun Run 2027',
  );
  await expect(page.getByTestId('editor-name-zh')).toHaveValue(
    '<script>window.__xss=1</script>惡意跑',
  );
  const detailsNote = page.getByTestId('editor-details-note');
  await expect(detailsNote).toBeVisible();
  await expect(detailsNote).toContainText(
    '<img src=x onerror="window.__xss=2">',
  );
  await expect(detailsNote).toContainText(
    '<script>window.__xss=3</script>',
  );
  await expect(detailsNote.locator('img, script')).toHaveCount(0);
  expect(await page.locator('[onerror]').count()).toBe(0);
  expect(
    await page.evaluate(() => (window as unknown as { __xss?: unknown }).__xss),
  ).toBeUndefined();

  await page.getByTestId('editor-cancel').click();
  await expect(page.getByTestId('race-editor')).toBeHidden();

  expect(errors.consoleErrors).toEqual([]);
  expect(errors.pageErrors).toEqual([]);
});

test('unsafe API-supplied publish URLs fall back to safe GitHub links', async ({
  page,
}) => {
  const errors = trackPageErrors(page);
  const mock = new GitHubApiMock({
    unsafeCommitUrl: true,
    unsafePrUrl: true,
  });
  await setupMock(page, mock);
  await page.goto(appPath('/admin/'), { waitUntil: 'networkidle' });
  await connect(page);
  await expect(page.getByTestId('token-input')).toHaveValue('');

  await page.getByTestId('tab-races').click();
  await page
    .locator('[data-testid="race-row"][data-race-id="osaka-marathon-2027"]')
    .getByTestId('suppress-race')
    .click();
  await page.getByTestId('tab-batch').click();
  const directStart = mock.requests.length;
  await page.getByTestId('publish-button').click();
  await expect(page.getByTestId('publish-success')).toBeVisible();
  const commitPost = mock.requests
    .slice(directStart)
    .find(
      (request) =>
        request.method === 'POST' && request.path.endsWith('/git/commits'),
    );
  expect(commitPost).toBeDefined();
  const commitSha = (commitPost!.response as { sha: string }).sha;
  await expect(page.getByTestId('publish-link')).toHaveAttribute(
    'href',
    `https://github.com/${OWNER}/${REPO}/commit/${commitSha}`,
  );
  await expect(page.locator('a[href^="javascript:"]')).toHaveCount(0);

  await page.getByTestId('tab-races').click();
  await page
    .locator('[data-testid="race-row"][data-race-id="taipei-marathon-2027"]')
    .getByTestId('suppress-race')
    .click();
  await page.getByTestId('tab-batch').click();
  await page.getByTestId('mode-pr').check();
  await page.getByTestId('publish-button').click();
  await expect(page.getByTestId('publish-success-title')).toHaveText(
    'Pull request opened',
  );
  await expect(page.getByTestId('publish-link')).toHaveAttribute(
    'href',
    `https://github.com/${OWNER}/${REPO}/pull/42`,
  );
  await expect(page.locator('a[href^="javascript:"]')).toHaveCount(0);

  expect(errors.consoleErrors).toEqual([]);
  expect(errors.pageErrors).toEqual([]);
});

test('editor validation links errors, remaps blank category rows, guards staged duplicate ids, and restores inert state', async ({
  page,
}) => {
  const errors = trackPageErrors(page);
  const mock = new GitHubApiMock({
    overridesYaml: `# Orphan override.\n- id: orphan-race-2027\n  suppressed: true\n`,
  });
  await setupMock(page, mock);
  await page.goto(appPath('/admin/'), { waitUntil: 'networkidle' });
  await connect(page);

  /* Orphan suppressed overrides cannot be edited and expose no Edit action. */
  const orphanRow = page.locator(
    '[data-testid="race-row"][data-race-id="orphan-race-2027"]',
  );
  await expect(orphanRow).toBeVisible();
  await expect(orphanRow.getByTestId('edit-race')).toHaveCount(0);
  await expect(orphanRow.getByTestId('unsuppress-race')).toBeVisible();

  await page.getByTestId('add-race-button').click();
  const drawer = page.getByTestId('race-editor');
  await expect(drawer).toBeVisible();
  await expect(drawer).toHaveAttribute('role', 'dialog');
  await expect(drawer).toHaveAttribute('aria-modal', 'true');
  expect(await drawer.evaluate((element) => element.tagName)).toBe('DIV');
  await expect(page.locator('.admin-connected')).toHaveAttribute('inert', '');
  await expect(page.locator('.admin-connected')).toHaveAttribute(
    'aria-hidden',
    'true',
  );
  await expect(page.locator('.site-header')).toHaveAttribute('inert', '');
  await expect(page.locator('.site-footer')).toHaveAttribute('inert', '');

  /* Submitting an empty form shows inline, programmatically linked errors. */
  await page.getByTestId('editor-stage').click();
  await expect(drawer).toBeVisible();
  const nameError = page.locator('#field-error-name-en');
  await expect(nameError).toBeVisible();
  await expect(nameError).toHaveText('English name is required.');
  const nameInput = page.getByTestId('editor-name-en');
  await expect(nameInput).toHaveAttribute('aria-invalid', 'true');
  await expect(nameInput).toHaveAttribute(
    'aria-describedby',
    'field-error-name-en',
  );

  await page.getByTestId('editor-id').fill('test-validation-race-2027');
  await nameInput.fill('Validation Test Race 2027');
  await expect(nameInput).not.toHaveAttribute('aria-describedby');
  await expect(nameInput).not.toHaveAttribute('aria-invalid');
  await page.getByTestId('editor-city-en').fill('Hong Kong');
  await page.getByTestId('editor-start-date').fill('2027-06-01');
  await page
    .getByTestId('editor-official-url')
    .fill('https://example.com/race');

  /* A blank first row is skipped; Zod's filtered index must map to DOM row 2. */
  await page.getByTestId('add-category-button').click();
  const categoryRows = page.getByTestId('category-row');
  await expect(categoryRows).toHaveCount(2);
  await categoryRows.nth(1).getByTestId('category-distance').fill('10');
  await page.getByTestId('editor-stage').click();
  await expect(drawer).toBeVisible();
  const secondRowName = categoryRows.nth(1).getByTestId('category-name-en');
  await expect(secondRowName).toHaveAttribute('aria-invalid', 'true');
  const categoryErrorId = await secondRowName.getAttribute('aria-describedby');
  expect(categoryErrorId).toBeTruthy();
  const categoryError = drawer.locator(`[id="${categoryErrorId!}"]`);
  await expect(categoryError).toBeVisible();
  await expect(categoryError).toHaveText('English category name is required.');
  await expect(categoryRows.nth(0).locator('.field-error:visible')).toHaveCount(0);

  await secondRowName.fill('10K');
  await page.getByTestId('editor-stage').click();
  await expect(drawer).toBeHidden();
  await expect(page.locator('.admin-connected')).not.toHaveAttribute('inert');
  await expect(page.locator('.site-header')).not.toHaveAttribute('inert');

  /* Small action controls meet the 40px touch target minimum. */
  const addedRow = page.locator(
    '[data-testid="race-row"][data-race-id="test-validation-race-2027"]',
  );
  await expect(addedRow).toBeVisible();
  const editBox = await addedRow.getByTestId('edit-race').boundingBox();
  expect(editBox).not.toBeNull();
  expect(editBox!.height).toBeGreaterThanOrEqual(40);

  /* Adding the same ID as an already-staged add is rejected. */
  await page.getByTestId('add-race-button').click();
  await expect(drawer).toBeVisible();
  await page.getByTestId('editor-id').fill('test-validation-race-2027');
  await page.getByTestId('editor-name-en').fill('Duplicate Attempt 2027');
  await page.getByTestId('editor-city-en').fill('Hong Kong');
  await page.getByTestId('editor-start-date').fill('2027-06-01');
  await page
    .getByTestId('editor-official-url')
    .fill('https://example.com/race');
  await page.getByTestId('editor-stage').click();
  await expect(drawer).toBeVisible();
  const idError = page.locator('#field-error-id');
  await expect(idError).toBeVisible();
  await expect(idError).toHaveText(
    'A race with this ID already exists in the repository.',
  );
  await expect(page.getByTestId('editor-id')).toHaveAttribute(
    'aria-describedby',
    'field-error-id',
  );
  await page.keyboard.press('Escape');
  await expect(drawer).toBeHidden();
  await expect(page.locator('.admin-connected')).not.toHaveAttribute('inert');

  /* Commit message error has a stable id/role and is linked via aria-describedby. */
  await page.getByTestId('tab-batch').click();
  const commitMessage = page.getByTestId('commit-message');
  await expect(commitMessage).toHaveAttribute(
    'aria-describedby',
    'commit-error',
  );
  const commitError = page.locator('#commit-error');
  await expect(commitError).toHaveAttribute('role', 'alert');
  await commitMessage.fill('');
  await page.getByTestId('publish-button').click();
  await expect(commitError).toBeVisible();
  await expect(commitError).toHaveText(
    'Enter a commit message before publishing.',
  );
  await expect(commitMessage).toHaveAttribute('aria-invalid', 'true');

  /* Clear All removes the persisted draft without re-saving an empty batch. */
  await page.getByTestId('clear-all-button').click();
  await expect(page.getByTestId('batch-empty')).toBeVisible();
  expect(
    await page.evaluate((key) => localStorage.getItem(key), DRAFT_STORAGE_KEY),
  ).toBeNull();

  expect(errors.consoleErrors).toEqual([]);
  expect(errors.pageErrors).toEqual([]);
});
