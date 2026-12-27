import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { expect, test, type Page } from '@playwright/test';

import { appPath } from './base-path.ts';

interface CanonicalRace {
  id: string;
  name: { en: string; 'zh-HK'?: string };
  discipline: 'road' | 'trail' | 'hyrox';
  region: 'hk' | 'global';
  startDate: string;
  endDate?: string;
  registration: { status: string };
  officialUrl: string;
}

const canonicalRaces = JSON.parse(
  readFileSync(
    fileURLToPath(new URL('../../../data/canonical/races.json', import.meta.url)),
    'utf8',
  ),
) as CanonicalRace[];

function localIsoDate(date: Date): string {
  const year = String(date.getFullYear()).padStart(4, '0');
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

const today = localIsoDate(new Date());
const upcomingRaces = canonicalRaces.filter(
  (race) => (race.endDate ?? race.startDate) >= today,
);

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

async function visibleRaceIds(page: Page): Promise<string[]> {
  return page
    .locator('[data-testid="race-item"]:visible')
    .evaluateAll((elements) =>
      elements.map((element) => element.getAttribute('data-race-id') ?? ''),
    );
}

async function selectDiscipline(
  page: Page,
  discipline: 'all' | 'road' | 'trail' | 'hyrox',
): Promise<void> {
  await page.getByTestId(`discipline-${discipline}`).click();
}

async function selectRegion(
  page: Page,
  region: 'all' | 'hk' | 'global',
): Promise<void> {
  await page.getByTestId(`region-${region}`).click();
}

test('/ renders upcoming races from canonical data with no errors', async ({
  page,
}) => {
  const errors = trackPageErrors(page);

  const response = await page.goto(appPath('/'), { waitUntil: 'networkidle' });
  expect(response?.status()).toBe(200);

  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(page.getByTestId('race-item')).toHaveCount(
    canonicalRaces.length,
  );
  await expect(page.locator('[data-testid="race-item"]:visible')).toHaveCount(
    upcomingRaces.length,
  );
  await expect(page.getByTestId('race-count')).toContainText(
    String(upcomingRaces.length),
  );
  await expect(page.getByTestId('race-count')).toContainText(
    String(canonicalRaces.length),
  );
  expect(await visibleRaceIds(page)).toEqual(upcomingRaces.map((race) => race.id));

  const firstRace = upcomingRaces[0]!;
  const firstItem = page.locator(`[data-race-id="${firstRace.id}"]`);
  await expect(firstItem).toContainText(firstRace.name.en);
  if (firstRace.name['zh-HK'] !== undefined) {
    await expect(firstItem).toContainText(firstRace.name['zh-HK']);
  }

  const officialLink = firstItem.getByTestId('official-link');
  await expect(officialLink).toHaveAttribute('href', firstRace.officialUrl);
  await expect(officialLink).toHaveAttribute('target', '_blank');
  await expect(officialLink).toHaveAttribute('rel', /noopener/);
  await expect(officialLink).toHaveAttribute('rel', /noreferrer/);
  await expect(firstItem.getByTestId('details-link')).toHaveAttribute(
    'href',
    appPath(`/races/${firstRace.id}/`),
  );

  await page.getByTestId('past-toggle').check();
  await expect(page.locator('[data-testid="race-item"]:visible')).toHaveCount(
    canonicalRaces.length,
  );
  await page.getByTestId('past-toggle').uncheck();
  await expect(page.locator('[data-testid="race-item"]:visible')).toHaveCount(
    upcomingRaces.length,
  );

  expect(errors.consoleErrors).toEqual([]);
  expect(errors.pageErrors).toEqual([]);
});

test('/zh-hk/ renders localized upcoming races with no errors', async ({
  page,
}) => {
  const errors = trackPageErrors(page);

  const response = await page.goto(appPath('/zh-hk/'), {
    waitUntil: 'networkidle',
  });
  expect(response?.status()).toBe(200);

  await expect(page.locator('html')).toHaveAttribute('lang', 'zh-HK');
  await expect(page.getByTestId('race-item')).toHaveCount(
    canonicalRaces.length,
  );
  await expect(page.locator('[data-testid="race-item"]:visible')).toHaveCount(
    upcomingRaces.length,
  );
  await expect(page.getByTestId('race-count')).toContainText(
    String(upcomingRaces.length),
  );
  await expect(page.getByTestId('race-count')).toContainText(
    String(canonicalRaces.length),
  );
  expect(await visibleRaceIds(page)).toEqual(upcomingRaces.map((race) => race.id));

  const firstRace = upcomingRaces[0]!;
  const firstItem = page.locator(`[data-race-id="${firstRace.id}"]`);
  await expect(firstItem).toContainText(
    firstRace.name['zh-HK'] ?? firstRace.name.en,
  );
  await expect(firstItem.getByTestId('details-link')).toHaveAttribute(
    'href',
    appPath(`/zh-hk/races/${firstRace.id}/`),
  );
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('賽事目錄');

  expect(errors.consoleErrors).toEqual([]);
  expect(errors.pageErrors).toEqual([]);
});

test('multi-facet filtering updates results, URL state, chips, and survives reload', async ({
  page,
}) => {
  await page.goto(appPath('/'), { waitUntil: 'networkidle' });

  await selectDiscipline(page, 'trail');
  await selectRegion(page, 'hk');

  const expectedTrailHongKong = upcomingRaces
    .filter((race) => race.discipline === 'trail' && race.region === 'hk')
    .map((race) => race.id);
  await expect.poll(() => visibleRaceIds(page)).toEqual(expectedTrailHongKong);

  let url = new URL(page.url());
  expect(url.searchParams.get('discipline')).toBe('trail');
  expect(url.searchParams.get('region')).toBe('hk');

  await expect(
    page.getByTestId('active-filters').locator('[data-chip-key]'),
  ).toHaveCount(2);
  await expect(page.getByTestId('clear-filters')).toBeVisible();

  await page.getByTestId('status-select').selectOption('upcoming');
  const expectedUpcoming = upcomingRaces
    .filter(
      (race) =>
        race.discipline === 'trail' &&
        race.region === 'hk' &&
        race.registration.status === 'upcoming',
    )
    .map((race) => race.id);
  await expect.poll(() => visibleRaceIds(page)).toEqual(expectedUpcoming);
  expect(new URL(page.url()).searchParams.get('status')).toBe('upcoming');

  await page.getByTestId('month-select').selectOption('2027-11');
  const expectedNovember = upcomingRaces
    .filter(
      (race) =>
        race.discipline === 'trail' &&
        race.region === 'hk' &&
        race.registration.status === 'upcoming' &&
        race.startDate.startsWith('2027-11'),
    )
    .map((race) => race.id);
  await expect.poll(() => visibleRaceIds(page)).toEqual(expectedNovember);
  expect(new URL(page.url()).searchParams.get('month')).toBe('2027-11');

  await page.getByTestId('search-input').fill('oxfam');
  const expectedSearch = expectedNovember.filter((id) => id.includes('oxfam'));
  await expect.poll(() => visibleRaceIds(page)).toEqual(expectedSearch);
  url = new URL(page.url());
  expect(url.searchParams.get('q')).toBe('oxfam');

  await page.reload({ waitUntil: 'networkidle' });
  expect(await visibleRaceIds(page)).toEqual(expectedSearch);
  await expect(
    page.getByTestId('discipline-trail').locator('input'),
  ).toBeChecked();
  await expect(page.getByTestId('region-hk').locator('input')).toBeChecked();
  await expect(page.getByTestId('month-select')).toHaveValue('2027-11');
  await expect(page.getByTestId('status-select')).toHaveValue('upcoming');
  await expect(page.getByTestId('search-input')).toHaveValue('oxfam');

  await page.getByTestId('active-filters').locator('[data-chip-key="month"]').click();
  expect(new URL(page.url()).searchParams.get('month')).toBeNull();
  await page.getByTestId('active-filters').locator('[data-chip-key="q"]').click();
  expect(new URL(page.url()).searchParams.get('q')).toBeNull();
  await page.getByTestId('active-filters').locator('[data-chip-key="discipline"]').click();
  expect(new URL(page.url()).searchParams.get('discipline')).toBeNull();
  await expect(page.getByTestId('region-hk').locator('input')).toBeChecked();

  await page.getByTestId('clear-filters').click();
  await expect.poll(() => visibleRaceIds(page)).toEqual(
    upcomingRaces.map((race) => race.id),
  );
  expect(new URL(page.url()).search).toBe('');
  await expect(page.getByTestId('active-filters')).toBeHidden();
  await expect(page.getByTestId('clear-filters')).toBeHidden();
});

test('bilingual search matches across languages in either UI locale', async ({
  page,
}) => {
  await page.goto(appPath('/'), { waitUntil: 'networkidle' });
  await page.getByTestId('search-input').fill('香港');
  await expect(
    page.locator('[data-race-id="hk-marathon-2027"]'),
  ).toBeVisible();
  expect(new URL(page.url()).searchParams.get('q')).toBe('香港');

  await page.getByTestId('search-input').fill('渣打');
  const charterResults = await visibleRaceIds(page);
  expect(charterResults.length).toBeGreaterThanOrEqual(1);
  expect(charterResults).toContain('hk-marathon-2027');

  await page.goto(appPath('/zh-hk/'), { waitUntil: 'networkidle' });
  await page.getByTestId('search-input').fill('Tokyo');
  const tokyoResults = await visibleRaceIds(page);
  expect(tokyoResults.length).toBeGreaterThanOrEqual(1);
  expect(tokyoResults).toContain('tokyo-marathon-2027');
  await expect(
    page.locator('[data-race-id="tokyo-marathon-2027"]'),
  ).toContainText('東京馬拉松 2027');
  expect(new URL(page.url()).searchParams.get('q')).toBe('Tokyo');
});

test('language switcher preserves active query params and switches UI chrome', async ({
  page,
}) => {
  await page.goto(appPath('/?discipline=trail&region=hk'), {
    waitUntil: 'networkidle',
  });

  const expectedIds = upcomingRaces
    .filter((race) => race.discipline === 'trail' && race.region === 'hk')
    .map((race) => race.id);
  await expect.poll(() => visibleRaceIds(page)).toEqual(expectedIds);

  await page.locator('[data-lang-switch="zh-HK"]').click();
  await page.waitForURL((current) => current.pathname === appPath('/zh-hk/'));
  await expect(page.locator('html')).toHaveAttribute('lang', 'zh-HK');

  let url = new URL(page.url());
  expect(url.pathname).toBe(appPath('/zh-hk/'));
  expect(url.searchParams.get('discipline')).toBe('trail');
  expect(url.searchParams.get('region')).toBe('hk');
  expect(await visibleRaceIds(page)).toEqual(expectedIds);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('賽事目錄');
  await expect(
    page.locator('[data-race-id="hk100-2027"]'),
  ).toContainText('香港100越野賽 2027');
  await expect(page.getByTestId('discipline-trail')).toContainText('越野跑');

  await page.locator('[data-lang-switch="en"]').click();
  await page.waitForURL((current) => current.pathname === appPath('/'));
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');

  url = new URL(page.url());
  expect(url.pathname).toBe(appPath('/'));
  expect(url.searchParams.get('discipline')).toBe('trail');
  expect(url.searchParams.get('region')).toBe('hk');
  expect(await visibleRaceIds(page)).toEqual(expectedIds);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    'Race Directory',
  );
  await expect(page.locator('[data-race-id="hk100-2027"]')).toContainText(
    'Hong Kong 100 Ultra Marathon 2027',
  );
});

test('empty state appears for no matches and resets cleanly', async ({
  page,
}) => {
  await page.goto(appPath('/'), { waitUntil: 'networkidle' });

  await expect(page.getByTestId('empty-state')).toBeHidden();
  await page.getByTestId('search-input').fill('no-such-race-xyz');
  await expect(page.getByTestId('empty-state')).toBeVisible();
  await expect(page.locator('[data-testid="race-item"]:visible')).toHaveCount(0);
  await expect(page.getByTestId('race-count')).toContainText('0');
  await expect(page.getByTestId('race-count')).toContainText(
    String(canonicalRaces.length),
  );
  expect(new URL(page.url()).searchParams.get('q')).toBe('no-such-race-xyz');

  await page.getByTestId('clear-filters-empty').click();
  await expect(page.getByTestId('empty-state')).toBeHidden();
  await expect(page.locator('[data-testid="race-item"]:visible')).toHaveCount(
    upcomingRaces.length,
  );
  await expect(page.getByTestId('search-input')).toHaveValue('');
  expect(new URL(page.url()).search).toBe('');
});

test('no horizontal overflow at mobile and desktop viewports in both locales', async ({
  page,
}) => {
  const viewports = [
    { width: 375, height: 812 },
    { width: 1280, height: 800 },
  ];

  for (const viewport of viewports) {
    await page.setViewportSize(viewport);
    for (const path of ['/', '/zh-hk/', '/?discipline=trail&region=hk', '/?q=none-match']) {
      await page.goto(appPath(path), { waitUntil: 'networkidle' });
      const overflow = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
      }));
      expect(
        overflow.scrollWidth,
        `overflow on ${path} at ${viewport.width}px`,
      ).toBeLessThanOrEqual(overflow.innerWidth);
    }
  }
});

test('interactive controls meet mobile touch target size', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto(appPath('/'), { waitUntil: 'networkidle' });

  const testIds = [
    'search-input',
    'month-select',
    'status-select',
    'discipline-all',
    'discipline-road',
    'discipline-trail',
    'discipline-hyrox',
    'region-all',
    'region-hk',
    'region-global',
  ];
  for (const testId of testIds) {
    const box = await page.getByTestId(testId).boundingBox();
    expect(box, `${testId} should be visible`).not.toBeNull();
    expect(box!.height, `${testId} height`).toBeGreaterThanOrEqual(40);
  }

  const officialBox = await page
    .locator('[data-testid="race-item"]:visible')
    .first()
    .getByTestId('official-link')
    .boundingBox();
  expect(officialBox).not.toBeNull();
  expect(officialBox!.height).toBeGreaterThanOrEqual(40);
});
