import type { Discipline, Region, RegistrationStatus } from '@mynextrace/pipeline';

import {
  formatChipLabel,
  formatRemoveFilterLabel,
  formatResultCount,
  getDictionary,
  localePath,
  type Locale,
} from '../i18n';
import { formatMonthLabel } from '../i18n/format';
import {
  DEFAULT_FILTER_STATE,
  hasActiveFilters,
  matchesFilter,
  parseFilterParams,
  toFilterParams,
  toIsoDate,
  type DirectoryFilterState,
  type RaceFilterRecord,
} from '../lib/filter';

type ChipKey = 'discipline' | 'region' | 'month' | 'status' | 'q' | 'past';

interface ChipDefinition {
  key: ChipKey;
  label: string;
}

const SVG_NS = 'http://www.w3.org/2000/svg';

function query<T extends Element>(selector: string): T {
  const element = document.querySelector<T>(selector);
  if (element === null) {
    throw new Error(`Missing required directory element: ${selector}`);
  }
  return element;
}

function readRecord(element: HTMLElement): RaceFilterRecord {
  const data = element.dataset;
  return {
    discipline: data.discipline as Discipline,
    region: data.region as Region,
    startDate: data.startDate ?? '',
    ...(data.endDate !== undefined && data.endDate !== ''
      ? { endDate: data.endDate }
      : {}),
    status: data.status as RegistrationStatus,
    searchText: data.search ?? '',
  };
}

function createCloseIcon(): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('class', 'icon');
  svg.setAttribute('width', '12');
  svg.setAttribute('height', '12');
  svg.setAttribute('viewBox', '0 0 12 12');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.6');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  const path = document.createElementNS(SVG_NS, 'path');
  path.setAttribute('d', 'M3 3l6 6M9 3l-6 6');
  svg.append(path);
  return svg;
}

function initDirectory(): void {
  const locale: Locale =
    document.documentElement.lang === 'zh-HK' ? 'zh-HK' : 'en';
  const t = getDictionary(locale);
  const todayIso = toIsoDate(new Date());

  const form = query<HTMLFormElement>('[data-testid="filter-bar"]');
  const searchInput = query<HTMLInputElement>('[data-testid="search-input"]');
  const monthSelect = query<HTMLSelectElement>('[data-testid="month-select"]');
  const statusSelect = query<HTMLSelectElement>('[data-testid="status-select"]');
  const pastToggle = query<HTMLInputElement>('[data-testid="past-toggle"]');
  const disciplineInputs = Array.from(
    form.querySelectorAll<HTMLInputElement>('input[name="discipline"]'),
  );
  const regionInputs = Array.from(
    form.querySelectorAll<HTMLInputElement>('input[name="region"]'),
  );
  const countElement = query<HTMLElement>('[data-testid="race-count"]');
  const raceList = query<HTMLElement>('[data-testid="race-list"]');
  const emptyState = query<HTMLElement>('[data-testid="empty-state"]');
  const activeFilters =
    query<HTMLUListElement>('[data-testid="active-filters"]');
  const clearButton =
    query<HTMLButtonElement>('[data-testid="clear-filters"]');
  const clearEmptyButton = query<HTMLButtonElement>(
    '[data-testid="clear-filters-empty"]',
  );

  const items = Array.from(
    document.querySelectorAll<HTMLElement>('[data-testid="race-item"]'),
  ).map((element) => ({
    element,
    record: readRecord(element),
  }));

  function normalizeMonth(next: DirectoryFilterState): DirectoryFilterState {
    if (next.month === '') {
      return next;
    }
    const hasOption = Array.from(monthSelect.options).some(
      (option) => option.value === next.month,
    );
    return hasOption ? next : { ...next, month: '' };
  }

  let state = normalizeMonth(parseFilterParams(window.location.search));

  function readControls(): DirectoryFilterState {
    const discipline =
      disciplineInputs.find((input) => input.checked)?.value ?? 'all';
    const region = regionInputs.find((input) => input.checked)?.value ?? 'all';
    return {
      discipline: discipline as DirectoryFilterState['discipline'],
      region: region as DirectoryFilterState['region'],
      month: monthSelect.value,
      status: statusSelect.value as DirectoryFilterState['status'],
      q: searchInput.value.trim(),
      past: pastToggle.checked,
    };
  }

  function syncControls(options: { syncSearch?: boolean } = {}): void {
    const syncSearch = options.syncSearch ?? true;
    for (const input of disciplineInputs) {
      input.checked = input.value === state.discipline;
    }
    for (const input of regionInputs) {
      input.checked = input.value === state.region;
    }
    monthSelect.value = state.month;
    statusSelect.value = state.status;
    if (syncSearch && searchInput.value !== state.q) {
      searchInput.value = state.q;
    }
    pastToggle.checked = state.past;
  }

  function buildChips(): ChipDefinition[] {
    const chips: ChipDefinition[] = [];
    if (state.discipline !== 'all') {
      chips.push({
        key: 'discipline',
        label: formatChipLabel(
          locale,
          t.filters.discipline,
          t.disciplines[state.discipline],
        ),
      });
    }
    if (state.region !== 'all') {
      chips.push({
        key: 'region',
        label: formatChipLabel(
          locale,
          t.filters.region,
          t.regions[state.region],
        ),
      });
    }
    if (state.month !== '') {
      chips.push({
        key: 'month',
        label: formatChipLabel(
          locale,
          t.filters.month,
          formatMonthLabel(state.month, locale),
        ),
      });
    }
    if (state.status !== 'all') {
      chips.push({
        key: 'status',
        label: formatChipLabel(
          locale,
          t.filters.status,
          t.statuses[state.status],
        ),
      });
    }
    const q = state.q.trim();
    if (q !== '') {
      chips.push({
        key: 'q',
        label: formatChipLabel(locale, t.filters.search, q),
      });
    }
    if (state.past) {
      chips.push({ key: 'past', label: t.filters.past });
    }
    return chips;
  }

  function renderChips(): void {
    const chips = buildChips();
    const chipElements = chips.map((chip) => {
      const listItem = document.createElement('li');
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'chip';
      button.dataset.chipKey = chip.key;
      button.setAttribute(
        'aria-label',
        formatRemoveFilterLabel(locale, chip.label),
      );
      const label = document.createElement('span');
      label.textContent = chip.label;
      button.append(label, createCloseIcon());
      listItem.append(button);
      return listItem;
    });
    activeFilters.replaceChildren(...chipElements);
    activeFilters.hidden = chips.length === 0;
    clearButton.hidden = !hasActiveFilters(state);
  }

  function render(): void {
    let visibleCount = 0;
    for (const item of items) {
      const visible = matchesFilter(item.record, state, todayIso);
      item.element.hidden = !visible;
      if (visible) {
        visibleCount += 1;
      }
    }
    raceList.hidden = visibleCount === 0;
    emptyState.hidden = visibleCount > 0;
    countElement.textContent = formatResultCount(t, visibleCount, items.length);
    renderChips();
  }

  function syncUrl(): void {
    const currentBasePath = import.meta.env.BASE_URL;
    const queryString = toFilterParams(state).toString();
    const suffix = queryString === '' ? '' : `?${queryString}`;
    window.history.replaceState(
      null,
      '',
      `${window.location.pathname}${suffix}${window.location.hash}`,
    );
    for (const link of document.querySelectorAll<HTMLAnchorElement>(
      '[data-lang-switch="en"]',
    )) {
      link.href = `${localePath('en', '/', currentBasePath)}${suffix}`;
    }
    for (const link of document.querySelectorAll<HTMLAnchorElement>(
      '[data-lang-switch="zh-HK"]',
    )) {
      link.href = `${localePath('zh-HK', '/', currentBasePath)}${suffix}`;
    }
  }

  function applyState(
    next: DirectoryFilterState,
    options: { syncSearch?: boolean } = {},
  ): void {
    state = next;
    syncControls(options);
    render();
    syncUrl();
  }

  function resetFilters(focusSearch = false): void {
    applyState({ ...DEFAULT_FILTER_STATE });
    if (focusSearch) {
      searchInput.focus();
    }
  }

  form.addEventListener('submit', (event) => {
    event.preventDefault();
  });
  for (const input of [...disciplineInputs, ...regionInputs]) {
    input.addEventListener('change', () => applyState(readControls()));
  }
  monthSelect.addEventListener('change', () => applyState(readControls()));
  statusSelect.addEventListener('change', () => applyState(readControls()));
  pastToggle.addEventListener('change', () => applyState(readControls()));
  searchInput.addEventListener('input', () =>
    applyState(readControls(), { syncSearch: false }),
  );

  activeFilters.addEventListener('click', (event) => {
    const target =
      event.target instanceof Element
        ? event.target.closest<HTMLButtonElement>('[data-chip-key]')
        : null;
    if (target === null) {
      return;
    }
    const key = target.dataset.chipKey;
    const next: DirectoryFilterState = { ...state };
    switch (key) {
      case 'discipline':
        next.discipline = 'all';
        break;
      case 'region':
        next.region = 'all';
        break;
      case 'month':
        next.month = '';
        break;
      case 'status':
        next.status = 'all';
        break;
      case 'q':
        next.q = '';
        break;
      case 'past':
        next.past = false;
        break;
      default:
        return;
    }
    applyState(next);
  });

  clearButton.addEventListener('click', () => resetFilters());
  clearEmptyButton.addEventListener('click', () => resetFilters(true));

  window.addEventListener('popstate', () => {
    applyState(normalizeMonth(parseFilterParams(window.location.search)));
  });

  applyState(state);
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initDirectory, { once: true });
} else {
  initDirectory();
}
