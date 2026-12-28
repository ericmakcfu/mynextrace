import {
  manualRaceEntrySchema,
  type Category,
  type Discipline,
  type LocalizedText,
  type ManualOverrideEntry,
  type ManualRaceEntry,
  type Region,
  type RegistrationStatus,
  type RegistrationWindow,
} from '@mynextrace/pipeline/schema';

import {
  getDictionary,
  type Dictionary,
  type Locale,
} from '../i18n';
import {
  DEFAULT_GLOBAL_MANUAL_PATH,
  GitHubApiError,
  GitHubAuthError,
  GitHubConflictError,
  OVERRIDES_PATH,
  applyBatchToFiles,
  buildAdminRaceList,
  buildDefaultCommitMessage,
  clearBatchDraft,
  collectLinkedIssues,
  computeMinimalOverride,
  createEmptyBatch,
  createGitHubAdminClient,
  formatCommitMessageWithCloses,
  loadBatchDraft,
  parseRaceSubmissionIssue,
  removeStagedOperation,
  resolveDefaultManualFile,
  saveBatchDraft,
  stageOperation,
  toggleBatchIssue,
  type AdminRaceRecord,
  type FileDiff,
  type GitHubAdminClient,
  type GitHubIssue,
  type ParsedIssueDraft,
  type PublishMode,
  type PublishResult,
  type RepoSnapshot,
  type StagedBatch,
  type StagedOperation,
} from '../lib/admin';

type AdminDict = Dictionary['admin'];
type TabName = 'races' | 'issues' | 'batch';
type StorageMode = 'local' | 'session';
type EditorMode = 'add' | 'edit-manual' | 'edit-override';
type ErrorKind = 'conflict' | 'auth' | 'error';

const KNOWN_SERIES = [
  'wmm',
  'utmb-world-series',
  'world-athletics-label',
  'hyrox',
  'hk-m-mark',
  'hkaaa',
] as const;

interface EditorState {
  mode: EditorMode;
  record?: AdminRaceRecord;
  draftIssue?: ParsedIssueDraft;
  detailsNote?: string;
  targetFileTouched: boolean;
  returnFocus: HTMLElement | null;
}

interface EditorPrefill {
  id: string;
  targetFile: string;
  name: LocalizedText;
  discipline: Discipline;
  region: Region;
  countryCode: string;
  city: LocalizedText;
  venue?: LocalizedText;
  startDate: string;
  endDate?: string;
  series: string[];
  categories: Category[];
  registration: RegistrationWindow;
  officialUrl: string;
  aliases?: string[];
  linkedIssues: number[];
  detailsNote?: string;
}

interface PublishErrorInfo {
  kind: ErrorKind;
  title: string;
  message: string;
}

type Child = Node | string | null | undefined | false;
type AttrValue = string | number | boolean | null | undefined;

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs: Record<string, AttrValue> = {},
  children: Child[] = [],
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (value === undefined || value === null || value === false) {
      continue;
    }
    if (key === 'text') {
      node.textContent = String(value);
      continue;
    }
    if (key === 'class') {
      node.className = String(value);
      continue;
    }
    node.setAttribute(key, value === true ? '' : String(value));
  }
  for (const child of children) {
    if (child === null || child === undefined || child === false) {
      continue;
    }
    node.append(child);
  }
  return node;
}

function query<T extends Element>(selector: string): T {
  const found = document.querySelector<T>(selector);
  if (found === null) {
    throw new Error(`Missing required backstage element: ${selector}`);
  }
  return found;
}

function createSvgIcon(
  paths: readonly string[],
  width = 12,
  height = 12,
): SVGSVGElement {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('class', 'icon');
  svg.setAttribute('width', String(width));
  svg.setAttribute('height', String(height));
  svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.6');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  for (const d of paths) {
    const path = document.createElementNS(ns, 'path');
    path.setAttribute('d', d);
    svg.append(path);
  }
  return svg;
}

function createCloseIcon(): SVGSVGElement {
  return createSvgIcon(['M3 3l6 6M9 3l-6 6']);
}

function createExternalIcon(): SVGSVGElement {
  return createSvgIcon([
    'M7 2.5h2.5V5',
    'M9.5 2.5 5 7',
    'M5 2.5H3a.5.5 0 0 0-.5.5v6a.5.5 0 0 0 .5.5h6a.5.5 0 0 0 .5-.5V7',
  ]);
}

function escapeSelectorValue(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

function fillTemplate(
  template: string,
  values: Record<string, string | number>,
): string {
  let result = template;
  for (const [key, value] of Object.entries(values)) {
    result = result.split(`{${key}}`).join(String(value));
  }
  return result;
}

function shortSha(sha: string): string {
  return sha.slice(0, 7);
}

function firstLine(message: string): string {
  const normalized = message.replace(/\r\n/g, '\n').trim();
  const newline = normalized.indexOf('\n');
  return (newline === -1 ? normalized : normalized.slice(0, newline)).trim();
}

function todayIso(): string {
  const now = new Date();
  const year = String(now.getFullYear()).padStart(4, '0');
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function dedupeStrings(values: readonly string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const value of values) {
    if (value.length > 0 && !seen.has(value)) {
      seen.add(value);
      result.push(value);
    }
  }
  return result;
}

function splitCommaList(raw: string): string[] {
  return raw
    .split(',')
    .map((part) => part.trim())
    .filter((part) => part.length > 0);
}

function toSafeHttpsUrl(raw: string | null | undefined): string | null {
  if (typeof raw !== 'string') {
    return null;
  }
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return null;
  }
  try {
    const url = new URL(trimmed);
    if (url.protocol !== 'https:') {
      return null;
    }
    return url.href;
  } catch {
    return null;
  }
}

function addDescribedBy(control: HTMLElement, id: string): void {
  const existing = (control.getAttribute('aria-describedby') ?? '')
    .split(/\s+/)
    .filter((token) => token.length > 0);
  if (!existing.includes(id)) {
    existing.push(id);
    control.setAttribute('aria-describedby', existing.join(' '));
  }
}

function removeDescribedBy(control: HTMLElement, id: string): void {
  const remaining = (control.getAttribute('aria-describedby') ?? '')
    .split(/\s+/)
    .filter((token) => token.length > 0 && token !== id);
  if (remaining.length > 0) {
    control.setAttribute('aria-describedby', remaining.join(' '));
  } else {
    control.removeAttribute('aria-describedby');
  }
}

function formatIssueDate(value: string, locale: Locale): string {
  if (value.trim().length === 0) {
    return '—';
  }
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return value;
  }
  try {
    return new Intl.DateTimeFormat(locale === 'zh-HK' ? 'zh-HK' : 'en', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    }).format(date);
  } catch {
    return value;
  }
}

function localeText(text: LocalizedText, locale: Locale): string {
  if (locale === 'zh-HK') {
    return text['zh-HK'] ?? text.en;
  }
  return text.en;
}

function hasMeaningfulOverrideFields(override: ManualOverrideEntry): boolean {
  return Object.keys(override).some(
    (key) => key !== 'id' && key !== 'provenance',
  );
}

function stripClosesIssue(message: string, issueNumber: number): string {
  const token = `Closes #${issueNumber}`;
  let result = message.replace(
    new RegExp(`,\\s*${token}`, 'gi'),
    '',
  );
  result = result.replace(new RegExp(`${token},\\s*`, 'gi'), '');
  result = result.replace(
    new RegExp(`(^|\\n)${token}(?=\\n|$)`, 'gi'),
    '$1',
  );
  return result.replace(/\n{3,}/g, '\n\n').replace(/\s+$/g, '');
}

function removeIssueFromBatch(
  current: StagedBatch,
  issueNumber: number,
): StagedBatch {
  return {
    operations: current.operations.map(
      (operation) =>
        ({
          ...operation,
          linkedIssues: operation.linkedIssues.filter(
            (value) => value !== issueNumber,
          ),
        }) as StagedOperation,
    ),
    linkedIssues: current.linkedIssues.filter(
      (value) => value !== issueNumber,
    ),
  };
}

function localizedFieldError(
  key: string,
  admin: AdminDict,
): string {
  const errors = admin.editor.fieldErrors;
  if (key === 'id') return errors.id;
  if (key === 'name.en') return errors.nameEn;
  if (key === 'name.zh-HK') return errors.nameZh;
  if (key === 'discipline') return errors.discipline;
  if (key === 'region') return errors.region;
  if (key === 'countryCode') return errors.countryCode;
  if (key === 'city.en') return errors.cityEn;
  if (key === 'city.zh-HK') return errors.cityZh;
  if (key === 'venue.en') return errors.venueEn;
  if (key === 'venue.zh-HK') return errors.venueZh;
  if (key === 'startDate') return errors.startDate;
  if (key === 'endDate') return errors.endDate;
  if (key === 'series' || key.startsWith('series.')) return errors.series;
  if (key === 'categories') return errors.categories;
  if (/^categories\.\d+\.name\.en$/.test(key)) return errors.categoryNameEn;
  if (/^categories\.\d+\.name\.zh-HK$/.test(key)) {
    return errors.categoryNameZh;
  }
  if (/^categories\.\d+\.distanceKm$/.test(key)) return errors.distanceKm;
  if (/^categories\.\d+\.elevationGainM$/.test(key)) {
    return errors.elevationGainM;
  }
  if (key.startsWith('categories.')) return errors.categories;
  if (key === 'registration.status') return errors.registrationStatus;
  if (key === 'registration.url') return errors.registrationUrl;
  if (key.startsWith('registration.')) return errors.registrationTimestamp;
  if (key === 'officialUrl') return errors.officialUrl;
  if (key === 'aliases' || key.startsWith('aliases.')) return errors.aliases;
  if (key === 'targetFile') return errors.targetFile;
  return errors.general;
}

function initAdmin(): void {
  const root = query<HTMLElement>('[data-admin-root]');
  const owner = root.dataset.owner ?? 'ericmakcfu';
  const repo = root.dataset.repo ?? 'mynextrace';
  const branch = root.dataset.branch ?? 'main';
  const locale: Locale = root.dataset.locale === 'zh-HK' ? 'zh-HK' : 'en';
  const t = getDictionary(locale);
  const admin = t.admin;
  const repoSlug = `${owner}/${repo}`;
  const draftKey = `mynextrace:admin:draft:${owner}/${repo}@${branch}`;
  const tokenKey = `mynextrace:admin:token:${owner}/${repo}@${branch}`;
  const storageModeKey = `mynextrace:admin:token-storage:${owner}/${repo}@${branch}`;
  const knownSeriesSet = new Set<string>(KNOWN_SERIES);

  /* ------------------------------------------------------------------ *
   * Element references
   * ------------------------------------------------------------------ */

  const authPanel = query<HTMLElement>('[data-testid="auth-panel"]');
  const connectForm = query<HTMLFormElement>('[data-testid="connect-form"]');
  const tokenInput = query<HTMLInputElement>('[data-testid="token-input"]');
  const storageRadios = Array.from(
    document.querySelectorAll<HTMLInputElement>('input[name="storage-mode"]'),
  );
  const authError = query<HTMLElement>('[data-testid="auth-error"]');
  const connectButton = query<HTMLButtonElement>(
    '[data-testid="connect-button"]',
  );

  const workbench = query<HTMLElement>('[data-testid="workbench"]');
  const headShaElement = query<HTMLElement>('[data-testid="head-sha"]');
  const refreshButton = query<HTMLButtonElement>(
    '[data-testid="refresh-button"]',
  );
  const disconnectButton = query<HTMLButtonElement>(
    '[data-testid="disconnect-button"]',
  );
  const statusRegion = query<HTMLElement>('[data-testid="admin-status"]');
  const tabButtons = Array.from(
    document.querySelectorAll<HTMLButtonElement>('[role="tab"][data-tab]'),
  );
  const tabPanels = new Map<TabName, HTMLElement>();
  for (const panel of document.querySelectorAll<HTMLElement>(
    '[data-panel]',
  )) {
    const name = panel.dataset.panel;
    if (name === 'races' || name === 'issues' || name === 'batch') {
      tabPanels.set(name, panel);
    }
  }
  const issuesCountElement = query<HTMLElement>(
    '[data-testid="issues-count"]',
  );
  const batchCountElement = query<HTMLElement>(
    '[data-testid="batch-count"]',
  );

  const racesSearchInput = query<HTMLInputElement>(
    '[data-testid="races-search"]',
  );
  const disciplineFilter = query<HTMLSelectElement>(
    '[data-testid="filter-discipline"]',
  );
  const regionFilter = query<HTMLSelectElement>(
    '[data-testid="filter-region"]',
  );
  const layerFilter = query<HTMLSelectElement>(
    '[data-testid="filter-layer"]',
  );
  const addRaceButton = query<HTMLButtonElement>(
    '[data-testid="add-race-button"]',
  );
  const clearRaceFiltersButton = query<HTMLButtonElement>(
    '[data-testid="clear-race-filters"]',
  );
  const racesCountElement = query<HTMLElement>(
    '[data-testid="races-count"]',
  );
  const racesList = query<HTMLElement>('[data-testid="races-list"]');
  const racesEmpty = query<HTMLElement>('[data-testid="races-empty"]');
  const racesEmptyClear = query<HTMLButtonElement>(
    '[data-testid="races-empty-clear"]',
  );

  const issuesLoadingElement = query<HTMLElement>(
    '[data-testid="issues-loading"]',
  );
  const issuesErrorElement = query<HTMLElement>(
    '[data-testid="issues-error"]',
  );
  const issuesErrorText = query<HTMLElement>(
    '[data-testid="issues-error-text"]',
  );
  const issuesRetryButton = query<HTMLButtonElement>(
    '[data-testid="issues-retry"]',
  );
  const issuesList = query<HTMLElement>('[data-testid="issues-list"]');
  const issuesEmpty = query<HTMLElement>('[data-testid="issues-empty"]');

  const batchOpsElement = query<HTMLElement>('[data-testid="batch-ops"]');
  const batchEmptyElement = query<HTMLElement>('[data-testid="batch-empty"]');
  const clearAllButton = query<HTMLButtonElement>(
    '[data-testid="clear-all-button"]',
  );
  const batchAddRaceButton = query<HTMLButtonElement>(
    '[data-testid="batch-add-race"]',
  );
  const batchIssuesElement = query<HTMLElement>(
    '[data-testid="batch-issues"]',
  );
  const batchIssuesEmpty = query<HTMLElement>(
    '[data-testid="batch-issues-empty"]',
  );
  const batchIssueForm = query<HTMLFormElement>(
    '[data-testid="batch-issue-form"]',
  );
  const batchIssueInput = query<HTMLInputElement>(
    '[data-testid="batch-issue-input"]',
  );
  const batchIssueError = query<HTMLElement>(
    '[data-testid="batch-issue-error"]',
  );
  const diffPreview = query<HTMLElement>('[data-testid="diff-preview"]');
  const diffError = query<HTMLElement>('[data-testid="diff-error"]');
  const commitMessageInput = query<HTMLTextAreaElement>(
    '[data-testid="commit-message"]',
  );
  const commitError = query<HTMLElement>('[data-testid="commit-error"]');
  const publishModeRadios = Array.from(
    document.querySelectorAll<HTMLInputElement>('input[name="publish-mode"]'),
  );
  const prTitleField = query<HTMLElement>('[data-pr-title-field]');
  const prTitleInput = query<HTMLInputElement>('[data-testid="pr-title"]');
  const publishButton = query<HTMLButtonElement>(
    '[data-testid="publish-button"]',
  );
  const publishProgress = query<HTMLElement>(
    '[data-testid="publish-progress"]',
  );
  const publishProgressText = query<HTMLElement>(
    '[data-testid="publish-progress-text"]',
  );
  const publishStepsElement = query<HTMLElement>(
    '[data-testid="publish-steps"]',
  );
  const publishErrorElement = query<HTMLElement>(
    '[data-testid="publish-error"]',
  );
  const publishErrorTitle = query<HTMLElement>(
    '[data-testid="publish-error-title"]',
  );
  const publishErrorText = query<HTMLElement>(
    '[data-testid="publish-error-text"]',
  );
  const reloadRemoteButton = query<HTMLButtonElement>(
    '[data-testid="reload-remote-button"]',
  );
  const publishSuccessElement = query<HTMLElement>(
    '[data-testid="publish-success"]',
  );
  const publishSuccessTitle = query<HTMLElement>(
    '[data-testid="publish-success-title"]',
  );
  const publishSuccessText = query<HTMLElement>(
    '[data-testid="publish-success-text"]',
  );
  const publishLink = query<HTMLAnchorElement>('[data-testid="publish-link"]');

  const drawerBackdrop = query<HTMLElement>(
    '[data-testid="editor-backdrop"]',
  );
  const drawer = query<HTMLElement>('[data-testid="race-editor"]');
  const editorTitle = query<HTMLElement>('[data-testid="editor-title"]');
  const editorSource = query<HTMLElement>('[data-testid="editor-source"]');
  const editorCloseButton = query<HTMLButtonElement>(
    '[data-testid="editor-close"]',
  );
  const editorForm = query<HTMLFormElement>('[data-testid="editor-form"]');
  const editorGeneralError = query<HTMLElement>(
    '[data-testid="editor-general-error"]',
  );
  const editorGeneralErrorText = query<HTMLElement>(
    '[data-testid="editor-general-error-text"]',
  );
  const detailsNoteElement = query<HTMLElement>(
    '[data-testid="editor-details-note"]',
  );
  const detailsNoteText = query<HTMLElement>(
    '[data-testid="editor-details-note-text"]',
  );
  const editorIdInput = query<HTMLInputElement>('[data-testid="editor-id"]');
  const targetFileSelect = query<HTMLSelectElement>(
    '[data-testid="editor-target-file"]',
  );
  const targetFileField = targetFileSelect.closest<HTMLElement>('.admin-field');
  const editorNameEn = query<HTMLInputElement>(
    '[data-testid="editor-name-en"]',
  );
  const editorNameZh = query<HTMLInputElement>(
    '[data-testid="editor-name-zh"]',
  );
  const editorDiscipline = query<HTMLSelectElement>(
    '[data-testid="editor-discipline"]',
  );
  const editorRegion = query<HTMLSelectElement>(
    '[data-testid="editor-region"]',
  );
  const editorCountry = query<HTMLInputElement>(
    '[data-testid="editor-country"]',
  );
  const editorCityEn = query<HTMLInputElement>(
    '[data-testid="editor-city-en"]',
  );
  const editorCityZh = query<HTMLInputElement>(
    '[data-testid="editor-city-zh"]',
  );
  const editorVenueEn = query<HTMLInputElement>(
    '[data-testid="editor-venue-en"]',
  );
  const editorVenueZh = query<HTMLInputElement>(
    '[data-testid="editor-venue-zh"]',
  );
  const editorStartDate = query<HTMLInputElement>(
    '[data-testid="editor-start-date"]',
  );
  const editorEndDate = query<HTMLInputElement>(
    '[data-testid="editor-end-date"]',
  );
  const seriesCheckboxes = Array.from(
    drawer.querySelectorAll<HTMLInputElement>('input[name="series"]'),
  );
  const editorSeriesCustom = query<HTMLInputElement>(
    '[data-testid="editor-series-custom"]',
  );
  const categoryRowsContainer = query<HTMLElement>(
    '[data-testid="editor-categories"]',
  );
  const addCategoryButton = query<HTMLButtonElement>(
    '[data-testid="add-category-button"]',
  );
  const editorRegistrationStatus = query<HTMLSelectElement>(
    '[data-testid="editor-registration-status"]',
  );
  const editorRegistrationUrl = query<HTMLInputElement>(
    '[data-testid="editor-registration-url"]',
  );
  const editorRegistrationOpens = query<HTMLInputElement>(
    '[data-testid="editor-registration-opens"]',
  );
  const editorRegistrationCloses = query<HTMLInputElement>(
    '[data-testid="editor-registration-closes"]',
  );
  const editorRegistrationBallotOpens = query<HTMLInputElement>(
    '[data-testid="editor-registration-ballot-opens"]',
  );
  const editorRegistrationBallotCloses = query<HTMLInputElement>(
    '[data-testid="editor-registration-ballot-closes"]',
  );
  const editorOfficialUrl = query<HTMLInputElement>(
    '[data-testid="editor-official-url"]',
  );
  const editorAliases = query<HTMLInputElement>(
    '[data-testid="editor-aliases"]',
  );
  const editorLinkedIssues = query<HTMLInputElement>(
    '[data-testid="editor-linked-issues"]',
  );
  const editorCancelButton = query<HTMLButtonElement>(
    '[data-testid="editor-cancel"]',
  );

  const stickyBar = query<HTMLElement>('[data-testid="sticky-batch-bar"]');
  const stickyOpCount = query<HTMLElement>('[data-testid="sticky-op-count"]');
  const stickyIssueCount = query<HTMLElement>(
    '[data-testid="sticky-issue-count"]',
  );
  const stickyReviewButton = query<HTMLButtonElement>(
    '[data-testid="sticky-review-button"]',
  );

  /* ------------------------------------------------------------------ *
   * Application state
   * ------------------------------------------------------------------ */

  let client: GitHubAdminClient | null = null;
  let snapshot: RepoSnapshot | null = null;
  let issues: GitHubIssue[] = [];
  let issuesLoading = false;
  let issuesError: string | null = null;
  let batch: StagedBatch = loadBatchDraft(window.localStorage, draftKey) ?? createEmptyBatch();
  let activeTab: TabName = 'races';
  const filters = {
    search: '',
    discipline: 'all',
    region: 'all',
    layer: 'all',
  };
  let commitMessage = '';
  let commitMessageDirty = false;
  let prTitle = '';
  let prTitleDirty = false;
  let publishMode: PublishMode = 'direct';
  let publishing = false;
  let refreshing = false;
  let connecting = false;
  let publishResult: PublishResult | null = null;
  let publishError: PublishErrorInfo | null = null;
  let publishStepKeys: Array<keyof AdminDict['batch']['steps']> = [];
  let publishActiveStepKey: keyof AdminDict['batch']['steps'] | null = null;
  let editor: EditorState | null = null;
  let categoryUid = 0;
  let diffHasError = false;
  let diffHasChanges = false;
  let inertBackgroundState: Array<{
    element: HTMLElement;
    inert: boolean;
    ariaHidden: string | null;
  }> = [];

  /* ------------------------------------------------------------------ *
   * Storage & error helpers
   * ------------------------------------------------------------------ */

  function announce(message: string): void {
    statusRegion.textContent = message;
  }

  function readSavedToken(): { token: string; mode: StorageMode } | null {
    try {
      const savedMode = window.localStorage.getItem(storageModeKey);
      const mode: StorageMode = savedMode === 'session' ? 'session' : 'local';
      const localToken = window.localStorage.getItem(tokenKey);
      const sessionToken = window.sessionStorage.getItem(tokenKey);
      if (mode === 'session' && sessionToken !== null && sessionToken.length > 0) {
        return { token: sessionToken, mode: 'session' };
      }
      if (localToken !== null && localToken.length > 0) {
        return { token: localToken, mode: 'local' };
      }
      if (sessionToken !== null && sessionToken.length > 0) {
        return { token: sessionToken, mode: 'session' };
      }
    } catch {
      // Storage may be unavailable; fall through to the connect view.
    }
    return null;
  }

  function storeToken(tokenValue: string, mode: StorageMode): void {
    try {
      window.localStorage.removeItem(tokenKey);
      window.sessionStorage.removeItem(tokenKey);
      if (mode === 'session') {
        window.sessionStorage.setItem(tokenKey, tokenValue);
      } else {
        window.localStorage.setItem(tokenKey, tokenValue);
      }
      window.localStorage.setItem(storageModeKey, mode);
    } catch {
      // Token persistence is best effort; the connection still works in-memory.
    }
  }

  function clearStoredToken(): void {
    try {
      window.localStorage.removeItem(tokenKey);
      window.sessionStorage.removeItem(tokenKey);
      window.localStorage.removeItem(storageModeKey);
    } catch {
      // Ignore unavailable storage.
    }
  }

  function syncStorageRadios(mode: StorageMode): void {
    for (const radio of storageRadios) {
      radio.checked = radio.value === mode;
    }
  }

  function selectedStorageMode(): StorageMode {
    const checked = storageRadios.find((radio) => radio.checked);
    return checked?.value === 'session' ? 'session' : 'local';
  }

  function mapError(error: unknown): { kind: ErrorKind; message: string } {
    if (error instanceof GitHubConflictError) {
      return { kind: 'conflict', message: admin.batch.conflictBody };
    }
    if (error instanceof GitHubAuthError) {
      return {
        kind: 'auth',
        message:
          error.status === 403 ? admin.errors.forbidden : admin.errors.unauthorized,
      };
    }
    if (error instanceof GitHubApiError) {
      if (error.code === 'NETWORK_ERROR') {
        return { kind: 'error', message: admin.errors.network };
      }
      if (error.status === 401) {
        return { kind: 'auth', message: admin.errors.unauthorized };
      }
      if (error.status === 403) {
        return { kind: 'auth', message: admin.errors.forbidden };
      }
      if (error.status === 404) {
        return { kind: 'error', message: admin.errors.notFound };
      }
      if (error.status === 409 || error.status === 422) {
        return { kind: 'conflict', message: admin.batch.conflictBody };
      }
      return { kind: 'error', message: admin.errors.generic };
    }
    return {
      kind: 'error',
      message: error instanceof Error ? error.message : admin.errors.generic,
    };
  }

  function setAuthError(message: string | null): void {
    if (message === null || message.length === 0) {
      authError.textContent = '';
      authError.hidden = true;
      return;
    }
    authError.textContent = message;
    authError.hidden = false;
  }

  function setConnectBusy(busy: boolean): void {
    connectButton.disabled = busy;
    connectButton.textContent = busy
      ? admin.auth.connecting
      : admin.auth.connect;
  }

  /* ------------------------------------------------------------------ *
   * Commit message sync
   * ------------------------------------------------------------------ */

  function syncPrTitleFromCommit(): void {
    if (prTitleDirty) {
      return;
    }
    prTitle = firstLine(commitMessage);
    prTitleInput.value = prTitle;
  }

  function rebuildCommitMessage(): void {
    if (batch.operations.length === 0) {
      if (!commitMessageDirty) {
        commitMessage = '';
      }
    } else if (!commitMessageDirty) {
      commitMessage = buildDefaultCommitMessage(batch).fullMessage;
    } else {
      commitMessage = formatCommitMessageWithCloses(
        commitMessage,
        collectLinkedIssues(batch),
      );
    }
    commitMessageInput.value = commitMessage;
    syncPrTitleFromCommit();
  }

  /* ------------------------------------------------------------------ *
   * Tabs and sticky bar
   * ------------------------------------------------------------------ */

  function setActiveTab(tab: TabName): void {
    activeTab = tab;
    for (const button of tabButtons) {
      const isActive = button.dataset.tab === tab;
      button.setAttribute('aria-selected', isActive ? 'true' : 'false');
      button.tabIndex = isActive ? 0 : -1;
    }
    for (const [name, panel] of tabPanels) {
      panel.hidden = name !== activeTab;
    }
  }

  function renderTabsCounts(): void {
    issuesCountElement.textContent = String(issues.length);
    batchCountElement.textContent = String(batch.operations.length);
  }

  function renderStickyBar(): void {
    const visible =
      client !== null &&
      snapshot !== null &&
      !workbench.hidden &&
      batch.operations.length > 0;
    stickyBar.hidden = !visible;
    root.classList.toggle('is-batching', visible);
    if (!visible) {
      return;
    }
    const linkedCount = collectLinkedIssues(batch).length;
    stickyOpCount.textContent = fillTemplate(admin.sticky.opCount, {
      count: batch.operations.length,
    });
    stickyIssueCount.textContent = fillTemplate(admin.sticky.issueCount, {
      count: linkedCount,
    });
  }

  /* ------------------------------------------------------------------ *
   * Workbench bar
   * ------------------------------------------------------------------ */

  function renderWorkbenchBar(): void {
    if (snapshot === null) {
      headShaElement.textContent = `${admin.workbench.headPrefix} ${admin.workbench.headLoading}`;
      return;
    }
    headShaElement.textContent = `${admin.workbench.headPrefix} ${shortSha(snapshot.headSha)}`;
  }

  /* ------------------------------------------------------------------ *
   * Races tab
   * ------------------------------------------------------------------ */

  function stagedIds(): Set<string> {
    return new Set(batch.operations.map((operation) => operation.id));
  }

  function raceMatchesFilters(
    record: AdminRaceRecord,
    staged: ReadonlySet<string>,
    queryText: string,
  ): boolean {
    const race = record.race;
    if (filters.discipline !== 'all' && race?.discipline !== filters.discipline) {
      return false;
    }
    if (filters.region !== 'all' && race?.region !== filters.region) {
      return false;
    }
    if (filters.layer === 'staged') {
      if (!staged.has(record.id)) {
        return false;
      }
    } else if (filters.layer !== 'all' && record.layer !== filters.layer) {
      return false;
    }
    if (queryText.length === 0) {
      return true;
    }
    const haystack: string[] = [record.id];
    if (race !== undefined) {
      haystack.push(race.name.en);
      if (race.name['zh-HK'] !== undefined) haystack.push(race.name['zh-HK']);
      haystack.push(race.city.en);
      if (race.city['zh-HK'] !== undefined) haystack.push(race.city['zh-HK']);
      if (race.venue !== undefined) {
        haystack.push(race.venue.en);
        if (race.venue['zh-HK'] !== undefined) {
          haystack.push(race.venue['zh-HK']);
        }
      }
    }
    return haystack.some((value) => value.toLowerCase().includes(queryText));
  }

  function layerBadge(record: AdminRaceRecord): HTMLElement {
    if (record.layer === 'manual') {
      return el('span', {
        class: 'admin-badge admin-badge--manual',
        text: admin.races.badges.manual,
      });
    }
    if (record.layer === 'automated') {
      return el('span', {
        class: 'admin-badge admin-badge--automated',
        text: admin.races.badges.automated,
      });
    }
    if (record.layer === 'overridden') {
      return el('span', {
        class: 'admin-badge admin-badge--overridden',
        text: admin.races.badges.overridden,
      });
    }
    return el('span', {
      class: 'admin-badge admin-badge--suppressed',
      text: admin.races.badges.suppressed,
    });
  }

  function syncRaceFilterControls(): void {
    racesSearchInput.value = filters.search;
    disciplineFilter.value = filters.discipline;
    regionFilter.value = filters.region;
    layerFilter.value = filters.layer;
  }

  function clearRaceFilters(): void {
    filters.search = '';
    filters.discipline = 'all';
    filters.region = 'all';
    filters.layer = 'all';
    syncRaceFilterControls();
    renderRaces();
  }

  function renderRaces(): void {
    let records: AdminRaceRecord[] = [];
    if (snapshot !== null) {
      try {
        records = buildAdminRaceList(snapshot, batch);
      } catch {
        records = [];
      }
    }
    const staged = stagedIds();
    const queryText = filters.search.trim().toLowerCase();
    const visible = records.filter((record) =>
      raceMatchesFilters(record, staged, queryText),
    );

    racesCountElement.textContent = fillTemplate(admin.races.count, {
      shown: visible.length,
      total: records.length,
    });

    const filtersActive =
      filters.search.trim().length > 0 ||
      filters.discipline !== 'all' ||
      filters.region !== 'all' ||
      filters.layer !== 'all';
    clearRaceFiltersButton.hidden = !filtersActive;

    const rows = visible.map((record) => renderRaceRow(record, staged));
    racesList.replaceChildren(...rows);
    const empty = snapshot !== null && visible.length === 0;
    racesEmpty.hidden = !empty;
  }

  function renderRaceRow(
    record: AdminRaceRecord,
    staged: ReadonlySet<string>,
  ): HTMLElement {
    const race = record.race;
    const displayName =
      race !== undefined ? localeText(race.name, locale) : record.id;
    const alternateName =
      race === undefined
        ? undefined
        : locale === 'en'
          ? race.name['zh-HK']
          : race.name['zh-HK'] !== undefined
            ? race.name.en
            : undefined;
    const alternateLang = locale === 'en' ? 'zh-HK' : 'en';
    const isStaged = staged.has(record.id);

    const row = el('li', {
      class: 'admin-race-row',
      'data-testid': 'race-row',
      'data-race-id': record.id,
      'data-discipline': race?.discipline ?? '',
      'data-region': race?.region ?? '',
      'data-layer': record.layer,
      'data-staged': isStaged ? 'true' : 'false',
    });

    const dateCell = el('div', { class: 'admin-race-row__date' }, [
      el('time', {
        class: 'admin-race-date tabular',
        datetime: race?.startDate ?? '',
        text: race?.startDate ?? '—',
      }),
      el('span', {
        class: 'admin-race-region',
        text:
          race !== undefined
            ? `${t.disciplines[race.discipline]} · ${t.regions[race.region]}`
            : record.layer,
      }),
    ]);

    const badges = el('div', { class: 'admin-race-badges' }, [
      layerBadge(record),
    ]);
    if (isStaged) {
      badges.append(
        el('span', {
          class: 'admin-badge admin-badge--staged',
          text: admin.races.badges.staged,
        }),
      );
    }
    if (race !== undefined) {
      badges.prepend(
        el('span', {
          class: `admin-badge admin-badge--discipline-${race.discipline}`,
          text: t.disciplines[race.discipline],
        }),
      );
    }

    const metaParts: Child[] = [
      el('span', {
        class: 'admin-race-id',
        text: record.id,
      }),
    ];
    if (race !== undefined) {
      const city = localeText(race.city, locale);
      const venue = race.venue !== undefined ? localeText(race.venue, locale) : '';
      metaParts.push(
        el('span', {
          text: [city, race.countryCode, venue].filter((p) => p.length > 0).join(' · '),
        }),
      );
    }
    if (record.manualFilePath !== undefined) {
      metaParts.push(
        el('span', {
          class: 'admin-race-file',
          text: record.manualFilePath,
        }),
      );
    }

    const headline = el('div', { class: 'admin-race-headline' }, [
      el('h3', { class: 'admin-race-title', text: displayName }),
      badges,
    ]);
    const bodyChildren: Child[] = [headline];
    if (alternateName !== undefined && alternateName !== displayName) {
      bodyChildren.push(
        el('p', {
          class: 'admin-race-alt',
          lang: alternateLang,
          text: alternateName,
        }),
      );
    }
    bodyChildren.push(
      el('p', { class: 'admin-race-meta' }, metaParts),
    );
    const bodyCell = el('div', { class: 'admin-race-row__body' }, bodyChildren);

    const actions = el('div', { class: 'admin-race-row__actions' });

    const canEdit =
      record.race !== undefined ||
      record.canonicalRace !== undefined ||
      record.manualEntry !== undefined;
    if (canEdit) {
      const editButton = el('button', {
        type: 'button',
        class: 'admin-button admin-button--secondary admin-button--small',
        'data-testid': 'edit-race',
        text: admin.races.actions.edit,
      });
      editButton.setAttribute(
        'aria-label',
        `${admin.races.actions.edit} ${displayName}`,
      );
      editButton.addEventListener('click', () => openEditEditor(record));
      actions.append(editButton);
    }

    if (record.manualFilePath !== undefined) {
      const deleteButton = el('button', {
        type: 'button',
        class: 'admin-button admin-button--danger admin-button--small',
        'data-testid': 'delete-race',
        text: admin.races.actions.delete,
      });
      deleteButton.setAttribute(
        'aria-label',
        `${admin.races.actions.delete} ${displayName}`,
      );
      deleteButton.addEventListener('click', () => {
        const targetFile = record.manualFilePath;
        if (targetFile === undefined) return;
        const next = stageOperation(batch, {
          type: 'delete-manual',
          id: record.id,
          targetFile,
          linkedIssues: [],
        });
        setBatch(next, {
          announce: fillTemplate(admin.status.stagedDelete, { id: record.id }),
        });
      });
      actions.append(deleteButton);
      if (record.suppressed) {
        actions.append(
          createUnsuppressButton(record.id, displayName),
        );
      }
    } else if (record.suppressed) {
      actions.append(createUnsuppressButton(record.id, displayName));
    } else {
      const suppressButton = el('button', {
        type: 'button',
        class: 'admin-button admin-button--danger admin-button--small',
        'data-testid': 'suppress-race',
        text: admin.races.actions.suppress,
      });
      suppressButton.setAttribute(
        'aria-label',
        `${admin.races.actions.suppress} ${displayName}`,
      );
      suppressButton.addEventListener('click', () => {
        const next = stageOperation(batch, {
          type: 'suppress',
          id: record.id,
          linkedIssues: [],
        });
        setBatch(next, {
          announce: fillTemplate(admin.status.stagedSuppress, {
            id: record.id,
          }),
        });
      });
      actions.append(suppressButton);
    }

    row.append(dateCell, bodyCell, actions);
    return row;
  }

  function createUnsuppressButton(
    raceId: string,
    displayName: string,
  ): HTMLButtonElement {
    const button = el('button', {
      type: 'button',
      class: 'admin-button admin-button--secondary admin-button--small',
      'data-testid': 'unsuppress-race',
      text: admin.races.actions.unsuppress,
    });
    button.setAttribute(
      'aria-label',
      `${admin.races.actions.unsuppress} ${displayName}`,
    );
    button.addEventListener('click', () => {
      const next = stageOperation(batch, {
        type: 'unsuppress',
        id: raceId,
        linkedIssues: [],
      });
      setBatch(next, {
        announce: fillTemplate(admin.status.stagedUnsuppress, { id: raceId }),
      });
    });
    return button;
  }

  /* ------------------------------------------------------------------ *
   * Community issues tab
   * ------------------------------------------------------------------ */

  function renderIssues(): void {
    issuesLoadingElement.hidden = !issuesLoading;
    issuesErrorElement.hidden = issuesError === null;
    if (issuesError !== null) {
      issuesErrorText.textContent = issuesError;
    }
    issuesRetryButton.disabled = issuesLoading;
    issuesEmpty.hidden = !(
      !issuesLoading &&
      issuesError === null &&
      issues.length === 0
    );

    const linkedIssues = new Set(collectLinkedIssues(batch));
    const cards = issues.map((issue) => renderIssueCard(issue, linkedIssues));
    issuesList.replaceChildren(...cards);
  }

  function previewRow(label: string, value: string): HTMLElement {
    return el('div', { class: 'issue-preview__row' }, [
      el('dt', { text: label }),
      el('dd', { text: value }),
    ]);
  }

  function renderIssueCard(
    issue: GitHubIssue,
    linkedIssues: ReadonlySet<number>,
  ): HTMLElement {
    const parsed = parseRaceSubmissionIssue(issue);
    const linked = linkedIssues.has(issue.number);
    const card = el('li', {
      class: 'issue-card',
      'data-testid': 'issue-card',
      'data-issue-number': issue.number,
      ...(parsed.discipline !== undefined
        ? { 'data-discipline': parsed.discipline }
        : {}),
    });

    const title = el('h3', { class: 'issue-title', text: issue.title });
    const head = el('div', { class: 'issue-card__head' }, [
      el('span', {
        class: 'issue-number',
        text: `#${issue.number}`,
      }),
      title,
    ]);

    const metaParts: Child[] = [];
    if (issue.author.length > 0) {
      metaParts.push(
        el('span', {
          text: fillTemplate(admin.issues.byAuthor, { author: issue.author }),
        }),
      );
    }
    metaParts.push(
      el('span', {
        text: fillTemplate(admin.issues.updated, {
          date: formatIssueDate(issue.updatedAt, locale),
        }),
      }),
    );
    const meta = el('p', { class: 'issue-meta' }, metaParts);

    const previewRows: HTMLElement[] = [];
    const hasStructuredData =
      parsed.name.en.length > 0 ||
      parsed.discipline !== undefined ||
      parsed.startDate !== undefined ||
      parsed.officialUrl !== undefined ||
      parsed.region !== undefined ||
      parsed.city !== undefined;
    if (hasStructuredData) {
      const nameValue =
        parsed.name['zh-HK'] !== undefined && parsed.name['zh-HK'].length > 0
          ? `${parsed.name.en} / ${parsed.name['zh-HK']}`
          : parsed.name.en;
      previewRows.push(previewRow(admin.issues.fieldName, nameValue || '—'));
      previewRows.push(
        previewRow(
          admin.issues.fieldDiscipline,
          parsed.discipline !== undefined
            ? t.disciplines[parsed.discipline]
            : '—',
        ),
      );
      previewRows.push(
        previewRow(admin.issues.fieldDate, parsed.startDate ?? '—'),
      );
      if (parsed.region !== undefined) {
        previewRows.push(
          previewRow(admin.issues.fieldRegion, t.regions[parsed.region]),
        );
      }
      if (parsed.city !== undefined) {
        const cityValue =
          parsed.city['zh-HK'] !== undefined && parsed.city['zh-HK'].length > 0
            ? `${parsed.city.en} / ${parsed.city['zh-HK']}`
            : parsed.city.en;
        previewRows.push(previewRow(admin.issues.fieldCity, cityValue));
      }
      previewRows.push(
        previewRow(admin.issues.fieldUrl, parsed.officialUrl ?? '—'),
      );
    }
    const preview = el('div', { class: 'issue-preview' }, [
      el('p', {
        class: 'issue-preview__title',
        text: admin.issues.previewTitle,
      }),
      ...(previewRows.length > 0
        ? [el('dl', { class: 'issue-preview__grid' }, previewRows)]
        : [
            el('p', {
              class: 'issue-preview__empty',
              text: admin.issues.previewEmpty,
            }),
          ]),
    ]);

    const githubHref =
      toSafeHttpsUrl(issue.htmlUrl) ??
      `https://github.com/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/issues/${issue.number}`;
    const githubLink = el('a', {
      class: 'admin-button admin-button--secondary',
      href: githubHref,
      target: '_blank',
      rel: 'noopener noreferrer',
      'data-testid': 'issue-github-link',
    });
    githubLink.append(
      el('span', { text: admin.issues.viewOnGitHub }),
      createExternalIcon(),
    );

    const draftButton = el('button', {
      type: 'button',
      class: 'admin-button admin-button--primary',
      'data-testid': 'draft-issue-button',
      text: admin.issues.draftRace,
    });
    draftButton.addEventListener('click', () => openDraftFromIssue(issue));

    const linkButton = el('button', {
      type: 'button',
      class: 'admin-button admin-button--secondary',
      'data-testid': 'link-issue-button',
      'aria-pressed': linked ? 'true' : 'false',
      text: linked ? admin.issues.linkedToBatch : admin.issues.linkToBatch,
    });
    linkButton.addEventListener('click', () => toggleIssueLink(issue.number));

    const actions = el('div', { class: 'issue-actions' }, [
      draftButton,
      githubLink,
      linkButton,
    ]);

    card.append(head, meta, preview, actions);
    return card;
  }

  function toggleIssueLink(issueNumber: number): void {
    const currentlyLinked = collectLinkedIssues(batch).includes(issueNumber);
    if (currentlyLinked) {
      const next = removeIssueFromBatch(batch, issueNumber);
      setBatch(next, {
        announce: fillTemplate(admin.status.issueUnlinked, {
          number: issueNumber,
        }),
        strippedIssue: issueNumber,
      });
    } else {
      const next = toggleBatchIssue(batch, issueNumber);
      setBatch(next, {
        announce: fillTemplate(admin.status.issueLinked, {
          number: issueNumber,
        }),
      });
    }
  }

  async function loadIssues(): Promise<void> {
    if (client === null || issuesLoading) {
      return;
    }
    issuesLoading = true;
    issuesError = null;
    renderIssues();
    try {
      issues = await client.listRaceIssues();
      issuesError = null;
    } catch (error) {
      issuesError = mapError(error).message;
    } finally {
      issuesLoading = false;
      renderIssues();
      renderTabsCounts();
    }
  }

  /* ------------------------------------------------------------------ *
   * Staged batch tab
   * ------------------------------------------------------------------ */

  function operationActionLabel(operation: StagedOperation): string {
    switch (operation.type) {
      case 'add':
        return admin.batch.actionLabels.add;
      case 'edit-manual':
        return admin.batch.actionLabels.editManual;
      case 'edit-override':
        return admin.batch.actionLabels.editOverride;
      case 'delete-manual':
        return admin.batch.actionLabels.deleteManual;
      case 'suppress':
        return admin.batch.actionLabels.suppress;
      case 'unsuppress':
        return admin.batch.actionLabels.unsuppress;
    }
  }

  function operationTargetFile(operation: StagedOperation): string {
    switch (operation.type) {
      case 'add':
      case 'edit-manual':
      case 'delete-manual':
        return operation.targetFile;
      case 'edit-override':
      case 'suppress':
      case 'unsuppress':
        return OVERRIDES_PATH;
    }
  }

  function renderBatchOps(): void {
    const hasOperations = batch.operations.length > 0;
    batchEmptyElement.hidden = hasOperations;
    clearAllButton.disabled = !hasOperations;

    const items = batch.operations.map((operation) => {
      const isDestructive =
        operation.type === 'delete-manual' || operation.type === 'suppress';
      const main = el('div', { class: 'batch-op__main' });
      const line = el('div', { class: 'batch-op__line' }, [
        el('span', {
          class: `admin-badge ${
            isDestructive ? 'admin-badge--suppressed' : 'admin-badge--staged'
          }`,
          text: operationActionLabel(operation),
        }),
        el('span', {
          class: 'batch-op__id',
          text: operation.id,
        }),
      ]);
      if (operation.linkedIssues.length > 0) {
        line.append(
          el(
            'span',
            { class: 'batch-op__issues' },
            operation.linkedIssues.map((issueNumber) =>
              el('span', {
                class: 'issue-pill',
                text: `#${issueNumber}`,
              }),
            ),
          ),
        );
      }
      const meta = el('p', { class: 'batch-op__meta' }, [
        el('span', { text: `${admin.batch.targetFile}:` }),
        el('span', {
          class: 'batch-op__path',
          text: operationTargetFile(operation),
        }),
      ]);
      main.append(line, meta);

      const revertButton = el('button', {
        type: 'button',
        class: 'admin-button admin-button--ghost admin-button--small',
        'data-testid': 'revert-op',
        'data-race-id': operation.id,
        text: admin.batch.revert,
      });
      revertButton.setAttribute(
        'aria-label',
        `${admin.batch.revert} ${operation.id}`,
      );
      revertButton.addEventListener('click', () => {
        const next = removeStagedOperation(batch, operation.id);
        setBatch(next, {
          announce: fillTemplate(admin.status.opReverted, {
            id: operation.id,
          }),
        });
      });

      return el(
        'li',
        {
          class: 'batch-op',
          'data-testid': 'batch-op',
          'data-race-id': operation.id,
          'data-op-type': operation.type,
        },
        [main, revertButton],
      );
    });
    batchOpsElement.replaceChildren(...items);
  }

  function renderBatchIssues(): void {
    const linked = collectLinkedIssues(batch);
    batchIssuesEmpty.hidden = linked.length > 0;
    const chips = linked.map((issueNumber) => {
      const label = el('span', {
        class: 'batch-issue-chip__label',
        text: `#${issueNumber}`,
      });
      const removeButton = el('button', {
        type: 'button',
        class: 'batch-issue-chip__remove',
        'data-testid': 'remove-issue-chip',
        'aria-label': `${admin.issues.unlinkFromBatch} #${issueNumber}`,
      });
      removeButton.append(createCloseIcon());
      removeButton.addEventListener('click', () => {
        const next = removeIssueFromBatch(batch, issueNumber);
        setBatch(next, {
          announce: fillTemplate(admin.status.issueUnlinked, {
            number: issueNumber,
          }),
          strippedIssue: issueNumber,
        });
      });
      return el(
        'li',
        {
          class: 'batch-issue-chip',
          'data-testid': 'batch-issue-chip',
          'data-issue-number': issueNumber,
        },
        [label, removeButton],
      );
    });
    batchIssuesElement.replaceChildren(...chips);
  }

  function renderDiff(): void {
    diffError.hidden = true;
    diffError.textContent = '';
    diffHasError = false;
    diffHasChanges = false;
    if (snapshot === null || batch.operations.length === 0) {
      diffPreview.replaceChildren(
        el('p', { class: 'admin-hint', text: admin.batch.diffEmpty }),
      );
      return;
    }
    let diffs: FileDiff[];
    try {
      diffs = applyBatchToFiles(snapshot, batch);
    } catch (error) {
      diffPreview.replaceChildren();
      diffError.textContent = fillTemplate(admin.batch.diffError, {
        message: error instanceof Error ? error.message : String(error),
      });
      diffError.hidden = false;
      diffHasError = true;
      return;
    }
    if (diffs.length === 0) {
      diffPreview.replaceChildren(
        el('p', { class: 'admin-hint', text: admin.batch.diffEmpty }),
      );
      return;
    }
    diffHasChanges = true;
    const files = diffs.map((diff) => {
      const lines = diff.lines.map((line) =>
        el(
          'div',
          {
            class: `diff-line diff-line--${line.type}`,
            'data-diff-type': line.type,
          },
          [
            el('span', {
              class: 'diff-line__mark',
              text: line.type === 'add' ? '+' : line.type === 'remove' ? '-' : ' ',
            }),
            el('span', { class: 'diff-line__text', text: line.text }),
          ],
        ),
      );
      return el(
        'div',
        {
          class: 'diff-file',
          'data-testid': 'diff-file',
          'data-path': diff.path,
          'data-status': diff.status,
        },
        [
          el('div', { class: 'diff-file__head' }, [
            el('span', { class: 'diff-file__path', text: diff.path }),
            el('span', {
              class: 'diff-file__status',
              text:
                diff.status === 'added'
                  ? admin.batch.diffStatusAdded
                  : admin.batch.diffStatusModified,
            }),
          ]),
          el('div', { class: 'diff-file__body' }, lines),
        ],
      );
    });
    diffPreview.replaceChildren(...files);
  }

  function renderPublishProgress(): void {
    if (publishStepKeys.length === 0) {
      publishStepsElement.replaceChildren();
      publishProgressText.textContent = admin.batch.publishing;
      return;
    }
    const activeIndex = publishActiveStepKey
      ? publishStepKeys.indexOf(publishActiveStepKey)
      : -1;
    const steps = publishStepKeys.map((key, index) => {
      const state =
        activeIndex === -1
          ? ''
          : index < activeIndex
            ? ' is-done'
            : index === activeIndex
              ? ' is-active'
              : '';
      return el('li', {
        class: `publish-step${state}`,
        text: admin.batch.steps[key],
      });
    });
    publishStepsElement.replaceChildren(...steps);
    publishProgressText.textContent =
      publishActiveStepKey !== null
        ? admin.batch.steps[publishActiveStepKey]
        : admin.batch.publishing;
  }

  function renderPublishFeedback(): void {
    publishButton.disabled =
      publishing ||
      batch.operations.length === 0 ||
      snapshot === null ||
      diffHasError ||
      !diffHasChanges;
    publishButton.textContent = publishing
      ? admin.batch.publishing
      : admin.batch.publish;
    publishProgress.hidden = !publishing;
    if (publishing) {
      renderPublishProgress();
    }

    if (publishError !== null) {
      publishErrorElement.hidden = false;
      publishErrorTitle.textContent = publishError.title;
      publishErrorText.textContent = publishError.message;
      const isConflict = publishError.kind === 'conflict';
      reloadRemoteButton.hidden = !isConflict;
      reloadRemoteButton.disabled = refreshing;
      reloadRemoteButton.textContent = refreshing
        ? admin.batch.reloading
        : admin.batch.reloadRemote;
    } else {
      publishErrorElement.hidden = true;
      reloadRemoteButton.hidden = true;
    }

    if (publishResult !== null) {
      publishSuccessElement.hidden = false;
      const sha = shortSha(publishResult.commitSha);
      const rawUrl =
        publishResult.mode === 'pr'
          ? (publishResult.prUrl ?? publishResult.commitUrl)
          : publishResult.commitUrl;
      const fallbackUrl =
        publishResult.mode === 'pr' && publishResult.prNumber !== undefined
          ? `https://github.com/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/pull/${encodeURIComponent(String(publishResult.prNumber))}`
          : `https://github.com/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/commit/${encodeURIComponent(publishResult.commitSha)}`;
      const safeUrl =
        toSafeHttpsUrl(rawUrl) ?? toSafeHttpsUrl(fallbackUrl);
      if (safeUrl !== null) {
        publishLink.href = safeUrl;
      } else {
        publishLink.removeAttribute('href');
      }
      if (publishResult.mode === 'pr') {
        publishSuccessTitle.textContent = admin.batch.successPrTitle;
        publishSuccessText.textContent = fillTemplate(
          admin.batch.successPrBody,
          {
            sha,
            branchName: publishResult.branchName ?? '',
            number: publishResult.prNumber ?? '',
          },
        );
        publishLink.textContent = fillTemplate(admin.batch.viewPullRequest, {
          number: publishResult.prNumber ?? '',
        });
      } else {
        publishSuccessTitle.textContent = admin.batch.successDirectTitle;
        publishSuccessText.textContent = fillTemplate(
          admin.batch.successDirectBody,
          { sha, branch },
        );
        publishLink.textContent = fillTemplate(admin.batch.viewCommit, { sha });
      }
    } else {
      publishSuccessElement.hidden = true;
      publishLink.removeAttribute('href');
    }
  }

  function renderBatch(): void {
    renderBatchOps();
    renderBatchIssues();
    renderDiff();
    renderPublishFeedback();
  }

  function setBatch(
    next: StagedBatch,
    options: {
      announce?: string;
      strippedIssue?: number;
    } = {},
  ): void {
    batch = next;
    saveBatchDraft(window.localStorage, draftKey, batch);
    publishResult = null;
    publishError = null;
    if (batch.operations.length === 0 && !commitMessageDirty) {
      commitMessage = '';
    }
    if (options.strippedIssue !== undefined && commitMessageDirty) {
      commitMessage = stripClosesIssue(
        commitMessage,
        options.strippedIssue,
      );
      if (batch.operations.length > 0) {
        commitMessage = formatCommitMessageWithCloses(
          commitMessage,
          collectLinkedIssues(batch),
        );
      }
    }
    rebuildCommitMessage();
    renderTabsCounts();
    renderRaces();
    renderIssues();
    renderBatch();
    renderStickyBar();
    if (options.announce !== undefined) {
      announce(options.announce);
    }
  }

  /* ------------------------------------------------------------------ *
   * Editor drawer
   * ------------------------------------------------------------------ */

  function ensureTargetFileOption(path: string): void {
    if (path.length === 0) return;
    const exists = Array.from(targetFileSelect.options).some(
      (option) => option.value === path,
    );
    if (!exists) {
      targetFileSelect.append(el('option', { value: path, text: path }));
    }
  }

  function populateTargetFileOptions(selected: string): void {
    const paths = new Set<string>();
    if (snapshot !== null) {
      for (const path of Object.keys(snapshot.manualFiles)) {
        if (path !== OVERRIDES_PATH) {
          paths.add(path);
        }
      }
    }
    paths.add(DEFAULT_GLOBAL_MANUAL_PATH);
    if (selected.length > 0 && selected !== OVERRIDES_PATH) {
      paths.add(selected);
    }
    const sorted = [...paths].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    targetFileSelect.replaceChildren(
      ...sorted.map((path) => el('option', { value: path, text: path })),
    );
    targetFileSelect.value =
      selected.length > 0 && selected !== OVERRIDES_PATH
        ? selected
        : DEFAULT_GLOBAL_MANUAL_PATH;
  }

  function updateEditorSource(): void {
    if (editor === null) return;
    if (editor.mode === 'edit-override') {
      editorSource.textContent = admin.editor.sourceOverride;
      return;
    }
    editorSource.textContent = fillTemplate(admin.editor.sourceManual, {
      file: targetFileSelect.value,
    });
  }

  function clearEditorErrors(): void {
    for (const errorElement of drawer.querySelectorAll<HTMLElement>(
      '.field-error',
    )) {
      const errorId = errorElement.id;
      if (errorId.length > 0) {
        const field = errorElement.closest<HTMLElement>('.admin-field');
        const control = field?.querySelector<HTMLElement>(
          'input, select, textarea',
        );
        if (control !== null && control !== undefined) {
          removeDescribedBy(control, errorId);
        }
      }
      errorElement.textContent = '';
      errorElement.hidden = true;
    }
    for (const control of drawer.querySelectorAll<HTMLElement>(
      '[aria-invalid]',
    )) {
      control.removeAttribute('aria-invalid');
    }
    editorGeneralError.hidden = true;
    editorGeneralErrorText.textContent = '';
  }

  function renderEditorErrors(errors: Record<string, string>): void {
    clearEditorErrors();
    const unmatched: string[] = [];
    for (const [key, message] of Object.entries(errors)) {
      if (key === 'general') continue;
      const errorElement = drawer.querySelector<HTMLElement>(
        `.field-error[data-error-for="${escapeSelectorValue(key)}"]`,
      );
      if (errorElement === null) {
        unmatched.push(message);
        continue;
      }
      errorElement.textContent = message;
      errorElement.hidden = false;
      const field = errorElement.closest<HTMLElement>('.admin-field');
      const control = field?.querySelector<HTMLElement>(
        'input, select, textarea',
      );
      if (control !== null && control !== undefined) {
        control.setAttribute('aria-invalid', 'true');
        if (errorElement.id.length > 0) {
          addDescribedBy(control, errorElement.id);
        }
      }
    }
    const general =
      errors.general ??
      (unmatched.length > 0 ? unmatched.join(' ') : undefined);
    if (general !== undefined) {
      editorGeneralError.hidden = false;
      editorGeneralErrorText.textContent = general;
    }
    const firstInvalid = drawer.querySelector<HTMLElement>(
      '[aria-invalid="true"]',
    );
    firstInvalid?.focus();
  }

  function refreshCategoryRowLabels(): void {
    const rows = Array.from(
      categoryRowsContainer.querySelectorAll<HTMLElement>('.category-row'),
    );
    rows.forEach((row, index) => {
      const legend = row.querySelector<HTMLElement>('.category-row__legend');
      if (legend !== null) {
        legend.textContent = fillTemplate(admin.editor.categoryLabel, {
          index: index + 1,
        });
      }
      const removeButton = row.querySelector<HTMLButtonElement>(
        '.category-row__remove',
      );
      if (removeButton !== null) {
        removeButton.setAttribute(
          'aria-label',
          fillTemplate(admin.editor.removeCategory, { index: index + 1 }),
        );
      }
      const errorElements =
        row.querySelectorAll<HTMLElement>('.field-error');
      errorElements.forEach((errorElement) => {
        const base = errorElement.dataset.errorBase ?? '';
        errorElement.setAttribute(
          'data-error-for',
          `categories.${index}.${base}`,
        );
      });
    });
  }

  function createCategoryField(
    uid: number,
    fieldKey: string,
    labelText: string,
    inputType: string,
    inputAttrs: Record<string, AttrValue>,
    errorBase: string,
    testId: string,
  ): HTMLElement {
    const inputId = `category-${uid}-${fieldKey}`;
    const input = el('input', {
      id: inputId,
      class: `admin-input${inputType === 'number' ? ' tabular' : ''}`,
      type: inputType,
      ...(inputType === 'number' ? { step: 'any', min: '0' } : {}),
      ...inputAttrs,
      'data-cat': fieldKey,
      'data-testid': testId,
    });
    const error = el('p', {
      id: `field-error-category-${uid}-${fieldKey}`,
      class: 'field-error',
      'data-error-for': `categories.0.${errorBase}`,
      'data-error-base': errorBase,
      hidden: true,
    });
    return el('div', { class: 'admin-field' }, [
      el('label', {
        class: 'admin-label',
        for: inputId,
        text: labelText,
      }),
      input,
      error,
    ]);
  }

  function addCategoryRow(
    values: {
      nameEn?: string;
      nameZh?: string;
      distanceKm?: string;
      elevationGainM?: string;
    } = {},
  ): void {
    categoryUid += 1;
    const uid = categoryUid;
    const row = el('div', {
      class: 'category-row',
      'data-testid': 'category-row',
      role: 'group',
      'aria-labelledby': `category-legend-${uid}`,
    });
    const legend = el('p', {
      class: 'category-row__legend',
      id: `category-legend-${uid}`,
    });
    const removeButton = el('button', {
      type: 'button',
      class: 'admin-button admin-button--danger category-row__remove',
      'data-testid': 'category-remove',
      text: admin.races.actions.delete,
    });
    removeButton.addEventListener('click', () => {
      row.remove();
      refreshCategoryRowLabels();
      clearEditorErrors();
    });
    const head = el('div', { class: 'category-row__head' }, [
      legend,
      removeButton,
    ]);
    const grid = el('div', { class: 'category-row__grid' }, [
      createCategoryField(
        uid,
        'nameEn',
        admin.editor.categoryNameEn,
        'text',
        { autocomplete: 'off', value: values.nameEn ?? '' },
        'name.en',
        'category-name-en',
      ),
      createCategoryField(
        uid,
        'nameZh',
        admin.editor.categoryNameZh,
        'text',
        { autocomplete: 'off', lang: 'zh-HK', value: values.nameZh ?? '' },
        'name.zh-HK',
        'category-name-zh',
      ),
      createCategoryField(
        uid,
        'distanceKm',
        admin.editor.distanceKmLabel,
        'number',
        { inputmode: 'decimal', value: values.distanceKm ?? '' },
        'distanceKm',
        'category-distance',
      ),
      createCategoryField(
        uid,
        'elevationGainM',
        admin.editor.elevationGainMLabel,
        'number',
        { inputmode: 'numeric', value: values.elevationGainM ?? '' },
        'elevationGainM',
        'category-elevation',
      ),
    ]);
    row.append(head, grid);
    categoryRowsContainer.append(row);
    refreshCategoryRowLabels();
  }

  function currentFormSeries(): string[] {
    const checked = seriesCheckboxes
      .filter((checkbox) => checkbox.checked)
      .map((checkbox) => checkbox.value);
    const custom = splitCommaList(editorSeriesCustom.value);
    return dedupeStrings([...checked, ...custom]);
  }

  function updateTargetFileForRouting(): void {
    if (editor === null || editor.mode !== 'add' || editor.targetFileTouched) {
      return;
    }
    const region: Region = editorRegion.value === 'global' ? 'global' : 'hk';
    const series = currentFormSeries();
    const resolved = resolveDefaultManualFile({ region, series });
    ensureTargetFileOption(resolved);
    targetFileSelect.value = resolved;
    updateEditorSource();
  }

  function getEditorTitle(mode: EditorMode, hasDraft: boolean): string {
    if (mode === 'edit-manual') return admin.editor.editManualTitle;
    if (mode === 'edit-override') return admin.editor.editOverrideTitle;
    return hasDraft ? admin.editor.draftTitle : admin.editor.addTitle;
  }

  function setBackgroundInert(inert: boolean): void {
    if (inert) {
      if (inertBackgroundState.length > 0) {
        return;
      }
      const selectors = [
        '.site-header',
        '.site-footer',
        '.skip-link',
        '.admin-heading',
        '.admin-status',
        '.admin-auth',
        '.admin-connected',
        '.admin-sticky',
      ];
      const elements = new Set<HTMLElement>();
      for (const selector of selectors) {
        for (const element of document.querySelectorAll<HTMLElement>(
          selector,
        )) {
          if (element !== drawer && !element.contains(drawer)) {
            elements.add(element);
          }
        }
      }
      inertBackgroundState = [...elements].map((element) => ({
        element,
        inert: element.inert,
        ariaHidden: element.getAttribute('aria-hidden'),
      }));
      for (const element of elements) {
        element.inert = true;
        element.setAttribute('aria-hidden', 'true');
      }
      return;
    }
    for (const state of inertBackgroundState) {
      state.element.inert = state.inert;
      if (state.ariaHidden === null) {
        state.element.removeAttribute('aria-hidden');
      } else {
        state.element.setAttribute('aria-hidden', state.ariaHidden);
      }
    }
    inertBackgroundState = [];
  }

  function openEditor(
    nextEditor: EditorState,
    prefill: EditorPrefill,
  ): void {
    editor = nextEditor;
    clearEditorErrors();

    editorTitle.textContent = getEditorTitle(
      nextEditor.mode,
      nextEditor.draftIssue !== undefined,
    );

    const isOverride = nextEditor.mode === 'edit-override';
    editorIdInput.value = prefill.id;
    editorIdInput.readOnly = nextEditor.mode !== 'add';
    if (nextEditor.mode === 'add') {
      editorIdInput.removeAttribute('aria-readonly');
    } else {
      editorIdInput.setAttribute('aria-readonly', 'true');
    }

    populateTargetFileOptions(prefill.targetFile);
    if (targetFileField !== null) {
      targetFileField.hidden = isOverride;
    }
    targetFileSelect.disabled = isOverride;

    editorNameEn.value = prefill.name.en;
    editorNameZh.value = prefill.name['zh-HK'] ?? '';
    editorDiscipline.value = prefill.discipline;
    editorRegion.value = prefill.region;
    editorCountry.value = prefill.countryCode;
    editorCityEn.value = prefill.city.en;
    editorCityZh.value = prefill.city['zh-HK'] ?? '';
    editorVenueEn.value = prefill.venue?.en ?? '';
    editorVenueZh.value = prefill.venue?.['zh-HK'] ?? '';
    editorStartDate.value = prefill.startDate;
    editorEndDate.value = prefill.endDate ?? '';

    for (const checkbox of seriesCheckboxes) {
      checkbox.checked = prefill.series.includes(checkbox.value);
    }
    const customSeries = prefill.series.filter(
      (seriesId) => !knownSeriesSet.has(seriesId),
    );
    editorSeriesCustom.value = customSeries.join(', ');

    categoryRowsContainer.replaceChildren();
    if (prefill.categories.length === 0) {
      addCategoryRow();
    } else {
      for (const category of prefill.categories) {
        addCategoryRow({
          nameEn: category.name.en,
          nameZh: category.name['zh-HK'] ?? '',
          distanceKm:
            category.distanceKm !== undefined
              ? String(category.distanceKm)
              : '',
          elevationGainM:
            category.elevationGainM !== undefined
              ? String(category.elevationGainM)
              : '',
        });
      }
    }

    editorRegistrationStatus.value = prefill.registration.status;
    editorRegistrationOpens.value = prefill.registration.opensAt ?? '';
    editorRegistrationCloses.value = prefill.registration.closesAt ?? '';
    editorRegistrationBallotOpens.value =
      prefill.registration.ballotOpensAt ?? '';
    editorRegistrationBallotCloses.value =
      prefill.registration.ballotClosesAt ?? '';
    editorRegistrationUrl.value = prefill.registration.url ?? '';

    editorOfficialUrl.value = prefill.officialUrl;
    editorAliases.value = (prefill.aliases ?? []).join(', ');
    editorLinkedIssues.value = prefill.linkedIssues
      .map((issueNumber) => `#${issueNumber}`)
      .join(', ');

    const note = prefill.detailsNote ?? nextEditor.detailsNote;
    if (note !== undefined && note.trim().length > 0) {
      detailsNoteElement.hidden = false;
      detailsNoteText.textContent = note;
    } else {
      detailsNoteElement.hidden = true;
      detailsNoteText.textContent = '';
    }

    updateEditorSource();
    setBackgroundInert(true);
    drawerBackdrop.hidden = false;
    drawer.hidden = false;
    document.body.classList.add('admin-drawer-open');
    editorNameEn.focus();
  }

  function closeEditor(): void {
    if (drawer.hidden) {
      return;
    }
    const returnFocus = editor?.returnFocus ?? null;
    drawer.hidden = true;
    drawerBackdrop.hidden = true;
    setBackgroundInert(false);
    document.body.classList.remove('admin-drawer-open');
    editor = null;
    clearEditorErrors();
    if (returnFocus !== null && returnFocus.isConnected) {
      returnFocus.focus();
    }
  }

  function prefillFromRecord(record: AdminRaceRecord): EditorPrefill {
    const existingOperation = batch.operations.find(
      (operation) => operation.id === record.id,
    );
    const linkedIssues = existingOperation
      ? [...existingOperation.linkedIssues]
      : [];
    if (record.manualEntry !== undefined && record.manualFilePath !== undefined) {
      const entry = record.manualEntry;
      return {
        id: entry.id,
        targetFile: record.manualFilePath,
        name: entry.name,
        discipline: entry.discipline,
        region: entry.region,
        countryCode: entry.countryCode,
        city: entry.city,
        ...(entry.venue !== undefined ? { venue: entry.venue } : {}),
        startDate: entry.startDate,
        ...(entry.endDate !== undefined ? { endDate: entry.endDate } : {}),
        series: [...entry.series],
        categories: entry.categories,
        registration: entry.registration,
        officialUrl: entry.officialUrl,
        ...(entry.aliases !== undefined ? { aliases: [...entry.aliases] } : {}),
        linkedIssues,
      };
    }
    const race = record.race ?? record.canonicalRace;
    if (race === undefined) {
      throw new Error(`Race ${record.id} has no data to edit`);
    }
    return {
      id: race.id,
      targetFile: OVERRIDES_PATH,
      name: race.name,
      discipline: race.discipline,
      region: race.region,
      countryCode: race.countryCode,
      city: race.city,
      ...(race.venue !== undefined ? { venue: race.venue } : {}),
      startDate: race.startDate,
      ...(race.endDate !== undefined ? { endDate: race.endDate } : {}),
      series: [...race.series],
      categories: race.categories,
      registration: race.registration,
      officialUrl: race.officialUrl,
      ...(record.overrideEntry?.aliases !== undefined
        ? { aliases: [...record.overrideEntry.aliases] }
        : {}),
      linkedIssues,
    };
  }

  function openEditEditor(record: AdminRaceRecord): void {
    if (
      record.race === undefined &&
      record.canonicalRace === undefined &&
      record.manualEntry === undefined
    ) {
      return;
    }
    const returnFocus =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    const prefill = prefillFromRecord(record);
    const isManual =
      record.manualFilePath !== undefined && record.manualEntry !== undefined;
    openEditor(
      {
        mode: isManual ? 'edit-manual' : 'edit-override',
        record,
        targetFileTouched: isManual,
        returnFocus,
      },
      prefill,
    );
  }

  function openAddEditor(): void {
    const returnFocus =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    const targetFile = resolveDefaultManualFile({ region: 'hk', series: [] });
    openEditor(
      {
        mode: 'add',
        targetFileTouched: false,
        returnFocus,
      },
      {
        id: '',
        targetFile,
        name: { en: '' },
        discipline: 'road',
        region: 'hk',
        countryCode: 'HK',
        city: { en: '' },
        startDate: '',
        series: [],
        categories: [],
        registration: { status: 'unknown' },
        officialUrl: '',
        linkedIssues: [],
      },
    );
  }

  function openDraftFromIssue(issue: GitHubIssue): void {
    const returnFocus =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    const parsed = parseRaceSubmissionIssue(issue);
    const region: Region = parsed.region ?? 'hk';
    const discipline: Discipline = parsed.discipline ?? 'road';
    const countryCode =
      parsed.countryCode ?? (region === 'hk' ? 'HK' : '');
    const city: LocalizedText =
      parsed.city ??
      (region === 'hk'
        ? { en: 'Hong Kong', 'zh-HK': '香港' }
        : { en: '' });
    const targetFile = resolveDefaultManualFile({ region, series: [] });
    openEditor(
      {
        mode: 'add',
        draftIssue: parsed,
        detailsNote: parsed.detailsNote,
        targetFileTouched: false,
        returnFocus,
      },
      {
        id: parsed.suggestedId,
        targetFile,
        name: parsed.name,
        discipline,
        region,
        countryCode,
        city,
        startDate: parsed.startDate ?? '',
        series: [],
        categories: [],
        registration: { status: 'unknown' },
        officialUrl: parsed.officialUrl ?? '',
        linkedIssues: [issue.number],
        ...(parsed.detailsNote !== undefined
          ? { detailsNote: parsed.detailsNote }
          : {}),
      },
    );
  }

  function parseLinkedIssueInput(
    raw: string,
  ): { numbers: number[]; valid: boolean } {
    const trimmed = raw.trim();
    if (trimmed.length === 0) {
      return { numbers: [], valid: true };
    }
    const tokens = trimmed.split(/[,\s]+/).filter((token) => token.length > 0);
    const numbers: number[] = [];
    for (const token of tokens) {
      const match = /^#?(\d+)$/.exec(token);
      if (match === null) {
        return { numbers: [], valid: false };
      }
      const parsed = Number(match[1]);
      if (!Number.isInteger(parsed) || parsed <= 0) {
        return { numbers: [], valid: false };
      }
      numbers.push(parsed);
    }
    return { numbers: [...new Set(numbers)], valid: true };
  }

  function stageEditorChange(): void {
    if (editor === null || snapshot === null) {
      return;
    }
    clearEditorErrors();
    const errors: Record<string, string> = {};
    const fieldErrors = admin.editor.fieldErrors;
    const addError = (key: string, message: string): void => {
      if (!(key in errors)) {
        errors[key] = message;
      }
    };

    const mode = editor.mode;
    const id = editorIdInput.value.trim();
    const targetFile = targetFileSelect.value;

    const nameEn = editorNameEn.value.trim();
    const nameZh = editorNameZh.value.trim();
    if (editorNameZh.value.length > 0 && nameZh.length === 0) {
      addError('name.zh-HK', fieldErrors.nameZh);
    }
    const name: LocalizedText = {
      en: nameEn,
      ...(nameZh.length > 0 ? { 'zh-HK': nameZh } : {}),
    };

    const discipline = editorDiscipline.value as Discipline;
    const region = editorRegion.value as Region;
    const countryCode = editorCountry.value.trim().toUpperCase();

    const cityEn = editorCityEn.value.trim();
    const cityZh = editorCityZh.value.trim();
    if (editorCityZh.value.length > 0 && cityZh.length === 0) {
      addError('city.zh-HK', fieldErrors.cityZh);
    }
    const city: LocalizedText = {
      en: cityEn,
      ...(cityZh.length > 0 ? { 'zh-HK': cityZh } : {}),
    };

    const venueEn = editorVenueEn.value.trim();
    const venueZh = editorVenueZh.value.trim();
    if (editorVenueZh.value.length > 0 && venueZh.length === 0) {
      addError('venue.zh-HK', fieldErrors.venueZh);
    }
    if (editorVenueZh.value.trim().length > 0 && venueEn.length === 0) {
      addError('venue.en', fieldErrors.venueEn);
    }
    const venue: LocalizedText | undefined =
      venueEn.length > 0 || venueZh.length > 0
        ? {
            en: venueEn,
            ...(venueZh.length > 0 ? { 'zh-HK': venueZh } : {}),
          }
        : undefined;

    const startDate = editorStartDate.value.trim();
    const endDate = editorEndDate.value.trim();
    if (
      startDate.length > 0 &&
      endDate.length > 0 &&
      /^\d{4}-\d{2}-\d{2}$/.test(startDate) &&
      /^\d{4}-\d{2}-\d{2}$/.test(endDate) &&
      endDate < startDate
    ) {
      addError('endDate', fieldErrors.endBeforeStart);
    }

    const series = currentFormSeries();

    const categories: Category[] = [];
    const categoryRowDomIndex: number[] = [];
    const categoryRows = Array.from(
      categoryRowsContainer.querySelectorAll<HTMLElement>('.category-row'),
    );
    categoryRows.forEach((row, domIndex) => {
      const nameEnInput = row.querySelector<HTMLInputElement>(
        '[data-cat="nameEn"]',
      );
      const nameZhInput = row.querySelector<HTMLInputElement>(
        '[data-cat="nameZh"]',
      );
      const distanceInput = row.querySelector<HTMLInputElement>(
        '[data-cat="distanceKm"]',
      );
      const elevationInput = row.querySelector<HTMLInputElement>(
        '[data-cat="elevationGainM"]',
      );
      const rawNameEn = nameEnInput?.value ?? '';
      const rawNameZh = nameZhInput?.value ?? '';
      const rawDistance = distanceInput?.value.trim() ?? '';
      const rawElevation = elevationInput?.value.trim() ?? '';
      if (
        rawNameEn.trim().length === 0 &&
        rawNameZh.trim().length === 0 &&
        rawDistance.length === 0 &&
        rawElevation.length === 0
      ) {
        return;
      }
      categoryRowDomIndex.push(domIndex);
      const catNameEn = rawNameEn.trim();
      const catNameZh = rawNameZh.trim();
      if (rawNameZh.length > 0 && catNameZh.length === 0) {
        addError(
          `categories.${domIndex}.name.zh-HK`,
          fieldErrors.categoryNameZh,
        );
      }
      const category: Category = {
        name: {
          en: catNameEn,
          ...(catNameZh.length > 0 ? { 'zh-HK': catNameZh } : {}),
        },
      };
      if (rawDistance.length > 0) {
        const value = Number(rawDistance);
        if (!Number.isFinite(value)) {
          addError(
            `categories.${domIndex}.distanceKm`,
            fieldErrors.distanceKm,
          );
        } else {
          category.distanceKm = value;
        }
      }
      if (rawElevation.length > 0) {
        const value = Number(rawElevation);
        if (!Number.isFinite(value)) {
          addError(
            `categories.${domIndex}.elevationGainM`,
            fieldErrors.elevationGainM,
          );
        } else {
          category.elevationGainM = value;
        }
      }
      categories.push(category);
    });

    const registration: RegistrationWindow = {
      status: editorRegistrationStatus.value as RegistrationStatus,
      ...(editorRegistrationOpens.value.trim().length > 0
        ? { opensAt: editorRegistrationOpens.value.trim() }
        : {}),
      ...(editorRegistrationCloses.value.trim().length > 0
        ? { closesAt: editorRegistrationCloses.value.trim() }
        : {}),
      ...(editorRegistrationBallotOpens.value.trim().length > 0
        ? { ballotOpensAt: editorRegistrationBallotOpens.value.trim() }
        : {}),
      ...(editorRegistrationBallotCloses.value.trim().length > 0
        ? { ballotClosesAt: editorRegistrationBallotCloses.value.trim() }
        : {}),
      ...(editorRegistrationUrl.value.trim().length > 0
        ? { url: editorRegistrationUrl.value.trim() }
        : {}),
    };

    const officialUrl = editorOfficialUrl.value.trim();
    const aliases = splitCommaList(editorAliases.value);
    const linkedResult = parseLinkedIssueInput(editorLinkedIssues.value);
    if (!linkedResult.valid) {
      addError('linkedIssues', fieldErrors.linkedIssues);
    }

    const existingManualProvenance =
      mode === 'edit-manual' ? editor.record?.manualEntry?.provenance : undefined;
    const provenanceSources =
      existingManualProvenance !== undefined &&
      existingManualProvenance.sources.length > 0
        ? [...existingManualProvenance.sources]
        : ['manual:backstage'];
    const candidate: Record<string, unknown> = {
      id,
      name,
      discipline,
      region,
      countryCode,
      city,
      startDate,
      series,
      categories,
      registration,
      officialUrl,
      provenance: {
        sources: provenanceSources,
        lastVerifiedAt: todayIso(),
        hasManualOverride: true,
      },
    };
    if (venue !== undefined) candidate.venue = venue;
    if (endDate.length > 0) candidate.endDate = endDate;
    if (aliases.length > 0) candidate.aliases = aliases;
    if (mode === 'edit-manual' && editor.record?.manualEntry?.suppressed === true) {
      candidate.suppressed = true;
    }

    if (
      mode !== 'edit-override' &&
      (targetFile.trim().length === 0 || targetFile === OVERRIDES_PATH)
    ) {
      addError('targetFile', fieldErrors.targetFile);
    }

    if (mode === 'add' && id.length > 0 && snapshot !== null) {
      const duplicateCanonical = snapshot.canonicalRaces.some(
        (race) => race.id === id,
      );
      const duplicateManual = Object.values(snapshot.manualFiles).some((file) =>
        file.records.some((record) => record.id === id),
      );
      const duplicateStagedAdd = batch.operations.some(
        (operation) => operation.type === 'add' && operation.id === id,
      );
      if (duplicateCanonical || duplicateManual || duplicateStagedAdd) {
        addError('id', fieldErrors.duplicateId);
      }
    }

    const parsedEntry = manualRaceEntrySchema.safeParse(candidate);
    if (!parsedEntry.success) {
      for (const issue of parsedEntry.error.issues) {
        const rawKey = issue.path.map((part) => String(part)).join('.');
        let key = rawKey.startsWith('aliases.')
          ? 'aliases'
          : rawKey.startsWith('series.')
            ? 'series'
            : rawKey;
        const categoryMatch = /^categories\.(\d+)\.(.+)$/.exec(key);
        if (categoryMatch !== null) {
          const categoryIndex = Number(categoryMatch[1]);
          const categorySuffix = categoryMatch[2] ?? '';
          const domIndex = categoryRowDomIndex[categoryIndex];
          key =
            domIndex === undefined
              ? 'categories'
              : `categories.${domIndex}.${categorySuffix}`;
        }
        if (key === 'id' && errors.id === fieldErrors.duplicateId) {
          continue;
        }
        addError(key, localizedFieldError(key, admin));
      }
    }

    if (Object.keys(errors).length > 0) {
      renderEditorErrors(errors);
      return;
    }

    if (parsedEntry.success === false) {
      renderEditorErrors({ general: fieldErrors.general });
      return;
    }

    if (mode === 'edit-override') {
      const canonical = editor.record?.canonicalRace;
      if (canonical === undefined) {
        renderEditorErrors({ general: fieldErrors.general });
        return;
      }
      let override: ManualOverrideEntry;
      try {
        override = computeMinimalOverride(
          canonical,
          parsedEntry.data,
          editor.record?.overrideEntry,
          todayIso(),
        );
      } catch (error) {
        renderEditorErrors({
          general: error instanceof Error ? error.message : fieldErrors.general,
        });
        return;
      }
      if (!hasMeaningfulOverrideFields(override)) {
        renderEditorErrors({ general: fieldErrors.noChanges });
        return;
      }
      const next = stageOperation(batch, {
        type: 'edit-override',
        id,
        override,
        linkedIssues: linkedResult.numbers,
      });
      closeEditor();
      setBatch(next, {
        announce: fillTemplate(admin.status.stagedEditOverride, { id }),
      });
      return;
    }

    const entry: ManualRaceEntry = parsedEntry.data;
    const operation: StagedOperation =
      mode === 'add'
        ? {
            type: 'add',
            id,
            targetFile,
            entry,
            linkedIssues: linkedResult.numbers,
          }
        : {
            type: 'edit-manual',
            id,
            targetFile,
            entry,
            linkedIssues: linkedResult.numbers,
          };
    const next = stageOperation(batch, operation);
    closeEditor();
    setBatch(next, {
      announce: fillTemplate(
        mode === 'add' ? admin.status.stagedAdd : admin.status.stagedEditManual,
        { id },
      ),
    });
  }

  /* ------------------------------------------------------------------ *
   * Publish flow
   * ------------------------------------------------------------------ */

  const STEP_KEY_MAP: Record<string, keyof AdminDict['batch']['steps']> = {
    'Checking remote branch head': 'checkingHead',
    'Creating blobs': 'creatingBlobs',
    'Creating tree': 'creatingTree',
    'Creating commit': 'creatingCommit',
    'Updating branch ref': 'updatingRef',
    'Creating branch ref': 'creatingBranch',
    'Opening pull request': 'openingPr',
  };

  function setPublishError(next: PublishErrorInfo | null): void {
    publishError = next;
    renderPublishFeedback();
  }

  async function handlePublish(): Promise<void> {
    if (publishing || client === null || snapshot === null) {
      return;
    }
    if (batch.operations.length === 0) {
      return;
    }
    publishError = null;
    publishResult = null;
    commitError.hidden = true;
    commitError.textContent = '';
    commitMessageInput.removeAttribute('aria-invalid');

    const finalMessage = formatCommitMessageWithCloses(
      commitMessage,
      collectLinkedIssues(batch),
    ).trim();
    if (firstLine(finalMessage).length === 0) {
      commitError.textContent = admin.batch.commitRequired;
      commitError.hidden = false;
      commitMessageInput.setAttribute('aria-invalid', 'true');
      commitMessageInput.focus();
      return;
    }

    let diffs: FileDiff[];
    try {
      diffs = applyBatchToFiles(snapshot, batch);
    } catch (error) {
      setPublishError({
        kind: 'error',
        title: admin.batch.errorTitle,
        message: fillTemplate(admin.batch.diffError, {
          message: error instanceof Error ? error.message : String(error),
        }),
      });
      return;
    }
    if (diffs.length === 0) {
      setPublishError({
        kind: 'error',
        title: admin.batch.errorTitle,
        message: admin.batch.diffEmpty,
      });
      return;
    }

    const targetClient = client;
    const targetSnapshot = snapshot;
    publishing = true;
    publishStepKeys =
      publishMode === 'pr'
        ? [
            'checkingHead',
            'creatingBlobs',
            'creatingTree',
            'creatingCommit',
            'creatingBranch',
            'openingPr',
          ]
        : [
            'checkingHead',
            'creatingBlobs',
            'creatingTree',
            'creatingCommit',
            'updatingRef',
          ];
    publishActiveStepKey = 'checkingHead';
    renderPublishFeedback();

    try {
      const result = await targetClient.publishBatch({
        baseHeadSha: targetSnapshot.headSha,
        baseTreeSha: targetSnapshot.treeSha,
        files: diffs.map((diff) => ({ path: diff.path, content: diff.after })),
        commitMessage: finalMessage,
        mode: publishMode,
        ...(publishMode === 'pr'
          ? { prTitle: prTitle.trim() || firstLine(finalMessage) }
          : {}),
        onProgress: (step) => {
          const key = STEP_KEY_MAP[step];
          if (key !== undefined) {
            publishActiveStepKey = key;
            renderPublishProgress();
          }
        },
      });

      publishing = false;
      publishActiveStepKey = null;
      publishResult = result;
      publishError = null;
      commitMessageDirty = false;
      prTitleDirty = false;
      commitMessage = '';
      prTitle = '';
      batch = createEmptyBatch();
      clearBatchDraft(window.localStorage, draftKey);
      rebuildCommitMessage();
      renderTabsCounts();
      renderRaces();
      renderIssues();
      renderBatch();
      renderStickyBar();
      announce(admin.status.published);

      await refreshFromGitHub({ announceSuccess: false, quietError: true });
    } catch (error) {
      publishing = false;
      publishActiveStepKey = null;
      const mapped = mapError(error);
      if (mapped.kind === 'conflict') {
        setPublishError({
          kind: 'conflict',
          title: admin.batch.conflictTitle,
          message: admin.batch.conflictBody,
        });
      } else {
        setPublishError({
          kind: mapped.kind,
          title: admin.batch.errorTitle,
          message: mapped.message,
        });
      }
    } finally {
      publishing = false;
      publishActiveStepKey = null;
      renderPublishFeedback();
    }
  }

  /* ------------------------------------------------------------------ *
   * Connect / refresh / disconnect
   * ------------------------------------------------------------------ */

  function showAuthView(): void {
    authPanel.hidden = false;
    workbench.hidden = true;
    stickyBar.hidden = true;
    root.classList.remove('is-batching');
    closeEditor();
  }

  async function connectWithToken(
    tokenValue: string,
    mode: StorageMode,
    options: { restore?: boolean } = {},
  ): Promise<void> {
    if (connecting) return;
    connecting = true;
    setAuthError(null);
    setConnectBusy(true);
    try {
      const nextClient = createGitHubAdminClient({
        owner,
        repo,
        branch,
        token: tokenValue,
      });
      const nextSnapshot = await nextClient.loadRepoSnapshot();
      let nextIssues: GitHubIssue[] = [];
      let nextIssuesError: string | null = null;
      try {
        nextIssues = await nextClient.listRaceIssues();
      } catch (error) {
        nextIssuesError = mapError(error).message;
      }

      client = nextClient;
      snapshot = nextSnapshot;
      issues = nextIssues;
      issuesError = nextIssuesError;
      issuesLoading = false;
      publishResult = null;
      publishError = null;
      storeToken(tokenValue, mode);
      syncStorageRadios(mode);
      setAuthError(null);
      tokenInput.value = '';
      authPanel.hidden = true;
      workbench.hidden = false;
      rebuildCommitMessage();
      updateAll();
      setActiveTab(activeTab);
      syncRaceFilterControls();
      announce(
        fillTemplate(admin.status.connected, {
          repo: repoSlug,
          sha: shortSha(nextSnapshot.headSha),
        }),
      );
    } catch (error) {
      if (options.restore === true) {
        clearStoredToken();
      }
      const mapped = mapError(error);
      setAuthError(mapped.message);
    } finally {
      connecting = false;
      setConnectBusy(false);
    }
  }

  function disconnect(): void {
    clearStoredToken();
    client = null;
    snapshot = null;
    issues = [];
    issuesError = null;
    issuesLoading = false;
    publishResult = null;
    publishError = null;
    publishing = false;
    tokenInput.value = '';
    setAuthError(null);
    showAuthView();
    renderWorkbenchBar();
    announce(admin.status.disconnected);
    tokenInput.focus();
  }

  async function refreshFromGitHub(
    options: {
      announceSuccess?: boolean;
      quietError?: boolean;
      conflictReload?: boolean;
    } = {},
  ): Promise<boolean> {
    if (client === null || refreshing) {
      return false;
    }
    refreshing = true;
    refreshButton.disabled = true;
    refreshButton.textContent = admin.workbench.refreshing;
    if (options.conflictReload === true) {
      renderPublishFeedback();
    }
    try {
      const nextSnapshot = await client.loadRepoSnapshot();
      snapshot = nextSnapshot;
      let nextIssuesError: string | null = null;
      try {
        issues = await client.listRaceIssues();
      } catch (error) {
        nextIssuesError = mapError(error).message;
      }
      issuesError = nextIssuesError;
      issuesLoading = false;
      if (options.conflictReload === true) {
        publishError = null;
      }
      updateAll();
      if (options.announceSuccess !== false) {
        announce(
          fillTemplate(admin.status.refreshed, {
            repo: repoSlug,
            sha: shortSha(nextSnapshot.headSha),
          }),
        );
      } else if (options.conflictReload === true) {
        announce(admin.status.reloaded);
      }
      return true;
    } catch (error) {
      const mapped = mapError(error);
      if (options.conflictReload === true) {
        setPublishError({
          kind: mapped.kind,
          title: admin.batch.errorTitle,
          message: mapped.message,
        });
      } else if (options.quietError !== true) {
        announce(mapped.message);
      }
      return false;
    } finally {
      refreshing = false;
      refreshButton.disabled = false;
      refreshButton.textContent = admin.workbench.refresh;
      renderWorkbenchBar();
      renderPublishFeedback();
    }
  }

  function updateAll(): void {
    renderWorkbenchBar();
    renderTabsCounts();
    renderRaces();
    renderIssues();
    renderBatch();
    renderStickyBar();
  }

  /* ------------------------------------------------------------------ *
   * Event wiring
   * ------------------------------------------------------------------ */

  connectForm.addEventListener('submit', (event) => {
    event.preventDefault();
    const value = tokenInput.value.trim();
    if (value.length === 0) {
      setAuthError(admin.auth.tokenRequired);
      tokenInput.focus();
      return;
    }
    const mode = selectedStorageMode();
    void connectWithToken(value, mode);
  });

  refreshButton.addEventListener('click', () => {
    void refreshFromGitHub();
  });

  disconnectButton.addEventListener('click', () => {
    disconnect();
  });

  for (const button of tabButtons) {
    button.addEventListener('click', () => {
      const tab = button.dataset.tab;
      if (tab === 'races' || tab === 'issues' || tab === 'batch') {
        setActiveTab(tab);
      }
    });
    button.addEventListener('keydown', (event) => {
      if (
        event.key !== 'ArrowRight' &&
        event.key !== 'ArrowLeft' &&
        event.key !== 'Home' &&
        event.key !== 'End'
      ) {
        return;
      }
      event.preventDefault();
      const currentIndex = tabButtons.indexOf(button);
      let nextIndex: number;
      if (event.key === 'ArrowRight') {
        nextIndex = (currentIndex + 1) % tabButtons.length;
      } else if (event.key === 'ArrowLeft') {
        nextIndex =
          (currentIndex - 1 + tabButtons.length) % tabButtons.length;
      } else if (event.key === 'Home') {
        nextIndex = 0;
      } else {
        nextIndex = tabButtons.length - 1;
      }
      const nextButton = tabButtons[nextIndex];
      if (nextButton !== undefined) {
        const tab = nextButton.dataset.tab;
        if (tab === 'races' || tab === 'issues' || tab === 'batch') {
          setActiveTab(tab);
          nextButton.focus();
        }
      }
    });
  }

  racesSearchInput.addEventListener('input', () => {
    filters.search = racesSearchInput.value;
    renderRaces();
  });
  disciplineFilter.addEventListener('change', () => {
    filters.discipline = disciplineFilter.value;
    renderRaces();
  });
  regionFilter.addEventListener('change', () => {
    filters.region = regionFilter.value;
    renderRaces();
  });
  layerFilter.addEventListener('change', () => {
    filters.layer = layerFilter.value;
    renderRaces();
  });
  clearRaceFiltersButton.addEventListener('click', clearRaceFilters);
  racesEmptyClear.addEventListener('click', clearRaceFilters);
  addRaceButton.addEventListener('click', openAddEditor);

  issuesRetryButton.addEventListener('click', () => {
    void loadIssues();
  });

  clearAllButton.addEventListener('click', () => {
    batch = createEmptyBatch();
    clearBatchDraft(window.localStorage, draftKey);
    commitMessageDirty = false;
    prTitleDirty = false;
    commitMessage = '';
    prTitle = '';
    rebuildCommitMessage();
    publishResult = null;
    publishError = null;
    renderTabsCounts();
    renderRaces();
    renderIssues();
    renderBatch();
    renderStickyBar();
    announce(admin.status.batchCleared);
  });

  batchAddRaceButton.addEventListener('click', openAddEditor);

  batchIssueForm.addEventListener('submit', (event) => {
    event.preventDefault();
    const parsed = parseLinkedIssueInput(batchIssueInput.value);
    if (!parsed.valid || parsed.numbers.length !== 1) {
      batchIssueError.textContent = admin.batch.invalidIssue;
      batchIssueError.hidden = false;
      batchIssueInput.focus();
      return;
    }
    batchIssueError.hidden = true;
    batchIssueError.textContent = '';
    const issueNumber = parsed.numbers[0]!;
    batchIssueInput.value = '';
    if (collectLinkedIssues(batch).includes(issueNumber)) {
      announce(
        fillTemplate(admin.status.issueLinked, { number: issueNumber }),
      );
      return;
    }
    const next = toggleBatchIssue(batch, issueNumber);
    setBatch(next, {
      announce: fillTemplate(admin.status.issueLinked, {
        number: issueNumber,
      }),
    });
  });

  batchIssueInput.addEventListener('input', () => {
    batchIssueError.hidden = true;
    batchIssueError.textContent = '';
  });

  commitMessageInput.addEventListener('input', () => {
    commitMessage = commitMessageInput.value;
    commitMessageDirty = true;
    commitError.hidden = true;
    commitError.textContent = '';
    commitMessageInput.removeAttribute('aria-invalid');
    if (!prTitleDirty) {
      prTitle = firstLine(commitMessage);
      prTitleInput.value = prTitle;
    }
  });

  prTitleInput.addEventListener('input', () => {
    prTitleDirty = true;
    prTitle = prTitleInput.value;
  });

  for (const radio of publishModeRadios) {
    radio.addEventListener('change', () => {
      if (!radio.checked) return;
      publishMode = radio.value === 'pr' ? 'pr' : 'direct';
      prTitleField.hidden = publishMode !== 'pr';
      if (publishMode === 'pr' && !prTitleDirty) {
        prTitle = firstLine(commitMessage);
        prTitleInput.value = prTitle;
      }
      renderPublishFeedback();
    });
  }

  publishButton.addEventListener('click', () => {
    void handlePublish();
  });

  reloadRemoteButton.addEventListener('click', () => {
    void refreshFromGitHub({ conflictReload: true });
  });

  stickyReviewButton.addEventListener('click', () => {
    setActiveTab('batch');
    const batchTab = tabButtons.find((button) => button.dataset.tab === 'batch');
    batchTab?.focus();
    tabPanels.get('batch')?.scrollIntoView({ block: 'start' });
  });

  editorCloseButton.addEventListener('click', closeEditor);
  editorCancelButton.addEventListener('click', closeEditor);
  drawerBackdrop.addEventListener('click', closeEditor);

  editorForm.addEventListener('submit', (event) => {
    event.preventDefault();
    stageEditorChange();
  });

  editorForm.addEventListener('input', () => {
    clearEditorErrors();
  });

  editorCountry.addEventListener('input', () => {
    editorCountry.value = editorCountry.value
      .toUpperCase()
      .replace(/[^A-Z]/g, '')
      .slice(0, 2);
  });

  targetFileSelect.addEventListener('change', () => {
    if (editor !== null) {
      editor.targetFileTouched = true;
      updateEditorSource();
    }
  });

  editorRegion.addEventListener('change', updateTargetFileForRouting);
  for (const checkbox of seriesCheckboxes) {
    checkbox.addEventListener('change', updateTargetFileForRouting);
  }
  editorSeriesCustom.addEventListener('input', updateTargetFileForRouting);

  addCategoryButton.addEventListener('click', () => {
    addCategoryRow();
    clearEditorErrors();
  });

  document.addEventListener('keydown', (event) => {
    if (drawer.hidden) {
      return;
    }
    if (event.key === 'Escape') {
      event.preventDefault();
      closeEditor();
      return;
    }
    if (event.key !== 'Tab') {
      return;
    }
    const focusable = Array.from(
      drawer.querySelectorAll<HTMLElement>(
        'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])',
      ),
    ).filter((element) => !element.hidden && element.offsetParent !== null);
    if (focusable.length === 0) {
      return;
    }
    const first = focusable[0]!;
    const last = focusable[focusable.length - 1]!;
    if (!drawer.contains(document.activeElement)) {
      event.preventDefault();
      first.focus();
      return;
    }
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  });

  /* ------------------------------------------------------------------ *
   * Boot
   * ------------------------------------------------------------------ */

  publishMode = 'direct';
  prTitleField.hidden = true;
  syncRaceFilterControls();
  renderTabsCounts();
  renderWorkbenchBar();
  rebuildCommitMessage();
  updateAll();
  setActiveTab(activeTab);

  const saved = readSavedToken();
  if (saved !== null) {
    syncStorageRadios(saved.mode);
    void connectWithToken(saved.token, saved.mode, { restore: true });
  } else {
    showAuthView();
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initAdmin, { once: true });
} else {
  initAdmin();
}
