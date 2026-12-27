import { readFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { expect, test, type Page } from '@playwright/test';

import { formatDateShort } from '../src/i18n/format.ts';
import { appPath } from './base-path.ts';

interface CanonicalRace {
  id: string;
  name: { en: string; 'zh-HK'?: string };
  discipline: 'road' | 'trail' | 'hyrox';
  city: { en: string; 'zh-HK'?: string };
  venue?: { en: string; 'zh-HK'?: string };
  startDate: string;
  endDate?: string;
  categories: Array<{
    name: { en: string; 'zh-HK'?: string };
    distanceKm?: number;
    elevationGainM?: number;
  }>;
  registration: {
    status: string;
    opensAt?: string;
    closesAt?: string;
    ballotOpensAt?: string;
    ballotClosesAt?: string;
    url?: string;
  };
  officialUrl: string;
  provenance: {
    sources: string[];
    lastVerifiedAt: string;
    hasManualOverride: boolean;
  };
}

const canonicalRaces = JSON.parse(
  readFileSync(
    fileURLToPath(new URL('../../../data/canonical/races.json', import.meta.url)),
    'utf8',
  ),
) as CanonicalRace[];

function requireRace(id: string): CanonicalRace {
  const race = canonicalRaces.find((candidate) => candidate.id === id);
  expect(race, `canonical race ${id} should exist`).toBeDefined();
  return race!;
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

test('directory "Race details" opens race detail with facts, registration, provenance, and correction link', async ({
  page,
}) => {
  const errors = trackPageErrors(page);
  const race = requireRace('hk-marathon-2027');

  await page.goto(appPath('/'), { waitUntil: 'networkidle' });
  const card = page.locator(`[data-race-id="${race.id}"]`);
  await expect(card).toBeVisible();

  const detailsLink = card.getByTestId('details-link');
  await expect(detailsLink).toHaveText('Race details');
  await detailsLink.click();
  await page.waitForURL(
    (url) => url.pathname === appPath(`/races/${race.id}/`),
  );

  await expect(page.getByTestId('race-detail')).toHaveAttribute(
    'data-race-id',
    race.id,
  );
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    race.name.en,
  );
  if (race.name['zh-HK'] !== undefined) {
    await expect(page.getByTestId('race-detail')).toContainText(
      race.name['zh-HK'],
    );
  }
  await expect(page.getByTestId('race-detail')).toContainText('Closed');
  await expect(page.getByTestId('back-to-directory')).toHaveAttribute(
    'href',
    appPath('/'),
  );

  const categoriesTable = page.getByTestId('categories-table');
  await expect(categoriesTable).toBeVisible();
  await expect(
    categoriesTable.locator('thead th[scope="col"]'),
  ).toHaveCount(2);
  await expect(categoriesTable).toContainText('Marathon');
  await expect(categoriesTable).toContainText('42.195 km');
  await expect(categoriesTable).toContainText('Half Marathon');
  await expect(categoriesTable).toContainText('21.0975 km');

  const registrationPanel = page.getByTestId('registration-panel');
  await expect(registrationPanel).toBeVisible();
  await expect(registrationPanel).toContainText('Not announced');
  await expect(registrationPanel).toContainText('Ballot');
  expect(race.registration.ballotOpensAt).toBeDefined();
  expect(race.registration.ballotClosesAt).toBeDefined();
  await expect(registrationPanel).toContainText(
    formatDateShort(race.registration.ballotOpensAt!, 'en'),
  );
  await expect(registrationPanel).toContainText(
    formatDateShort(race.registration.ballotClosesAt!, 'en'),
  );
  await expect(page.getByTestId('registration-cta')).toHaveAttribute(
    'href',
    race.registration.url ?? race.officialUrl,
  );
  await expect(page.getByTestId('registration-cta')).toHaveAttribute(
    'target',
    '_blank',
  );
  await expect(page.getByTestId('registration-cta')).toHaveAttribute(
    'rel',
    /noopener/,
  );
  await expect(page.getByTestId('registration-cta')).toHaveAttribute(
    'rel',
    /noreferrer/,
  );
  if (race.registration.url !== undefined) {
    await expect(page.getByTestId('official-site-link')).toHaveAttribute(
      'href',
      race.officialUrl,
    );
  }

  const provenancePanel = page.getByTestId('provenance-panel');
  await expect(provenancePanel).toBeVisible();
  for (const source of race.provenance.sources) {
    await expect(provenancePanel).toContainText(source);
  }
  await expect(provenancePanel).toContainText(
    formatDateShort(race.provenance.lastVerifiedAt, 'en'),
  );
  await expect(provenancePanel).toContainText('Active');

  const correctionLink = page.getByTestId('correction-link');
  await expect(correctionLink).toContainText('Report correction on GitHub');
  await expect(correctionLink).toHaveAttribute('target', '_blank');
  await expect(correctionLink).toHaveAttribute('rel', /noopener/);
  await expect(correctionLink).toHaveAttribute('rel', /noreferrer/);
  const correctionHref = await correctionLink.getAttribute('href');
  expect(correctionHref).toBeTruthy();
  const correctionUrl = new URL(correctionHref!);
  expect(correctionUrl.origin).toBe('https://github.com');
  expect(correctionUrl.pathname).toBe('/ericmakcfu/mynextrace/issues/new');
  expect(correctionUrl.searchParams.get('template')).toBe('race_submission.yml');
  expect(correctionUrl.searchParams.get('title')).toContain(race.name.en);
  expect(correctionUrl.searchParams.get('race-name')).toContain(race.name.en);
  expect(correctionUrl.searchParams.get('discipline')).toBe('Road Running');
  expect(correctionUrl.searchParams.get('date-location')).toContain(
    race.startDate,
  );
  expect(correctionUrl.searchParams.get('official-url')).toBe(race.officialUrl);

  expect(errors.consoleErrors).toEqual([]);
  expect(errors.pageErrors).toEqual([]);
});

test('trail detail shows elevation gain and zh-HK switcher toggles the localized detail page', async ({
  page,
}) => {
  const errors = trackPageErrors(page);
  const race = requireRace('translantau-2027');

  await page.goto(appPath(`/races/${race.id}/`), {
    waitUntil: 'networkidle',
  });
  const categoriesTable = page.getByTestId('categories-table');
  await expect(
    categoriesTable.locator('thead th[scope="col"]'),
  ).toHaveCount(3);
  await expect(categoriesTable).toContainText('TransLantau100');
  await expect(categoriesTable).toContainText('104 km');
  await expect(categoriesTable).toContainText('+4500 m');

  await page.locator('[data-lang-switch="zh-HK"]').click();
  await page.waitForURL(
    (url) => url.pathname === appPath(`/zh-hk/races/${race.id}/`),
  );
  await expect(page.locator('html')).toHaveAttribute('lang', 'zh-HK');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    race.name['zh-HK'] ?? race.name.en,
  );
  const detail = page.getByTestId('race-detail');
  await expect(detail).toContainText('賽事日期');
  await expect(detail).toContainText('報名資訊');
  await expect(detail).toContainText('組別與距離');
  await expect(detail).toContainText('資料來源');
  await expect(page.getByTestId('back-to-directory')).toHaveAttribute(
    'href',
    appPath('/zh-hk/'),
  );
  await expect(page.getByTestId('correction-link')).toContainText(
    '在 GitHub 回報更正',
  );

  await page.locator('[data-lang-switch="en"]').click();
  await page.waitForURL(
    (url) => url.pathname === appPath(`/races/${race.id}/`),
  );
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    race.name.en,
  );

  expect(errors.consoleErrors).toEqual([]);
  expect(errors.pageErrors).toEqual([]);
});

test('ICS export downloads a valid RFC 5545 calendar with race and ballot reminder events', async ({
  page,
}) => {
  const errors = trackPageErrors(page);
  const race = requireRace('hk-marathon-2027');

  await page.goto(appPath(`/races/${race.id}/`), {
    waitUntil: 'networkidle',
  });

  const downloadLink = page.getByTestId('ics-download');
  await expect(downloadLink).toHaveAttribute('download', `${race.id}.ics`);
  await expect(downloadLink).toContainText('Add to Calendar (.ics)');

  const [download] = await Promise.all([
    page.waitForEvent('download'),
    downloadLink.click(),
  ]);
  expect(download.suggestedFilename()).toBe(`${race.id}.ics`);
  expect(await download.failure()).toBeNull();
  const path = await download.path();
  expect(path).not.toBeNull();
  const content = await readFile(path!, 'utf8');

  const startDate = race.startDate.replace(/-/g, '');
  const lastDayParts = (race.endDate ?? race.startDate)
    .split('-')
    .map((part) => Number(part));
  const dtend = new Date(
    Date.UTC(
      lastDayParts[0] ?? 1970,
      (lastDayParts[1] ?? 1) - 1,
      (lastDayParts[2] ?? 1) + 1,
    ),
  )
    .toISOString()
    .slice(0, 10)
    .replace(/-/g, '');

  expect(content).toContain('BEGIN:VCALENDAR');
  expect(content).toContain('BEGIN:VEVENT');
  expect(content).toContain(`UID:${race.id}-race@mynextrace.org`);
  expect(content).toContain(`SUMMARY:${race.name.en}`);
  expect(content).toContain(`DTSTART;VALUE=DATE:${startDate}`);
  expect(content).toContain(`DTEND;VALUE=DATE:${dtend}`);
  expect(content).toContain(`UID:${race.id}-ballot-open@mynextrace.org`);
  expect(content).toContain('END:VCALENDAR');

  expect(errors.consoleErrors).toEqual([]);
  expect(errors.pageErrors).toEqual([]);
});

test('/sources/ and /zh-hk/sources/ render compliance policy, architecture, and audited sources', async ({
  page,
}) => {
  const errors = trackPageErrors(page);

  await page.goto(appPath('/sources/'), { waitUntil: 'networkidle' });
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    'Sources & Contribute',
  );

  const architecture = page.getByTestId('architecture');
  await expect(architecture).toContainText('Automated Source Layer');
  await expect(architecture).toContainText('Manual / Community Override');
  await expect(architecture).toContainText('Canonical Dataset');

  const policy = page.getByTestId('compliance-policy');
  await expect(policy).toContainText('Objective facts only');
  await expect(policy).toContainText('robots.txt');
  await expect(policy).toContainText('WAF');
  await expect(policy).toContainText('No compilation copying');
  await expect(policy).toContainText('Polite execution');

  const table = page.getByTestId('sources-table');
  await expect(table).toBeVisible();
  await expect(table.locator('tbody tr')).toHaveCount(19);
  await expect(table.locator('thead th[scope="col"]')).toHaveCount(5);
  for (const tier of ['automated', 'manual-curated', 'link-only', 'excluded']) {
    await expect(
      table.locator(`[data-tier="${tier}"]`).first(),
    ).toBeVisible();
  }
  expect(await table.locator('[data-tier="automated"]').count()).toBe(10);
  expect(await table.locator('[data-tier="manual-curated"]').count()).toBe(1);
  expect(await table.locator('[data-tier="link-only"]').count()).toBe(5);
  expect(await table.locator('[data-tier="excluded"]').count()).toBe(3);
  for (const sourceName of [
    'UTMB World Series',
    'DATA.GOV.HK "M" Mark Events',
    'HYROX Official',
    'HKAAA',
    'Bibly (Hong Kong)',
    'DUV (Hong Kong Calendar)',
    'HK Marathon Promotion Society (HKMP)',
    'Action Asia Events',
    'RTS / RaceResults HK',
    'AVOHK',
    'World Marathon Majors',
    'World Athletics Label Road Races',
    'Run2Gather',
    'Fitz',
    'Sportsoho',
    'Startline.hk',
    'RaceTimingSolutions Results',
    'ITRA',
    'EventHK',
  ]) {
    await expect(table).toContainText(sourceName);
  }
  await expect(table.locator('[data-source-id="run2gather"]')).toContainText(
    'audited, deferred',
  );
  await expect(table.locator('[data-source-id="racetimingsolutions-rts"]')).toContainText(
    'audited separately above',
  );
  await expect(
    page.getByText(/Audit ledger last verified 27 Dec 2026/),
  ).toBeVisible();

  const submitLink = page.getByTestId('submit-race-link');
  await expect(submitLink).toHaveAttribute(
    'href',
    'https://github.com/ericmakcfu/mynextrace/issues/new?template=race_submission.yml',
  );
  await expect(submitLink).toHaveAttribute('target', '_blank');
  await expect(submitLink).toHaveAttribute('rel', /noopener/);
  await expect(submitLink).toHaveAttribute('rel', /noreferrer/);

  const docsLink = page.getByTestId('sources-doc-link');
  await expect(docsLink).toHaveAttribute(
    'href',
    'https://github.com/ericmakcfu/mynextrace/blob/main/docs/sources.md',
  );
  await expect(docsLink).toHaveAttribute('target', '_blank');
  await expect(docsLink).toHaveAttribute('rel', /noopener/);
  await expect(docsLink).toHaveAttribute('rel', /noreferrer/);

  const contributingLink = page.getByTestId('contributing-link');
  await expect(contributingLink).toHaveAttribute(
    'href',
    'https://github.com/ericmakcfu/mynextrace/blob/main/CONTRIBUTING.md',
  );
  await expect(contributingLink).toHaveAttribute('target', '_blank');
  await expect(contributingLink).toHaveAttribute('rel', /noopener/);
  await expect(contributingLink).toHaveAttribute('rel', /noreferrer/);

  await page.locator('[data-lang-switch="zh-HK"]').click();
  await page.waitForURL((url) => url.pathname === appPath('/zh-hk/sources/'));
  await expect(page.locator('html')).toHaveAttribute('lang', 'zh-HK');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    '資料來源與貢獻',
  );
  await expect(page.getByTestId('compliance-policy')).toContainText(
    '只收錄客觀事實',
  );
  const zhTable = page.getByTestId('sources-table');
  await expect(zhTable.locator('tbody tr')).toHaveCount(19);
  expect(await zhTable.locator('[data-tier="automated"]').count()).toBe(10);
  expect(await zhTable.locator('[data-tier="manual-curated"]').count()).toBe(1);
  expect(await zhTable.locator('[data-tier="link-only"]').count()).toBe(5);
  expect(await zhTable.locator('[data-tier="excluded"]').count()).toBe(3);
  for (const sourceName of [
    'RTS / RaceResults HK',
    'AVOHK',
    'Run2Gather',
    'RaceTimingSolutions Results',
  ]) {
    await expect(zhTable).toContainText(sourceName);
  }
  await expect(zhTable.locator('[data-source-id="run2gather"]')).toContainText(
    '已審核、暫緩',
  );

  await page.locator('[data-lang-switch="en"]').click();
  await page.waitForURL((url) => url.pathname === appPath('/sources/'));
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    'Sources & Contribute',
  );

  expect(errors.consoleErrors).toEqual([]);
  expect(errors.pageErrors).toEqual([]);
});

test('detail and sources pages have zero horizontal overflow at mobile and desktop viewports', async ({
  page,
}) => {
  const viewports = [
    { width: 375, height: 812 },
    { width: 1280, height: 800 },
  ];
  const paths = [
    '/races/hk-marathon-2027/',
    '/races/hyrox-hong-kong-2027/',
    '/races/translantau-2027/',
    '/zh-hk/races/translantau-2027/',
    '/sources/',
    '/zh-hk/sources/',
  ];

  for (const viewport of viewports) {
    await page.setViewportSize(viewport);
    for (const path of paths) {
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

test('detail actions meet mobile touch target size', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto(appPath('/races/hk-marathon-2027/'), {
    waitUntil: 'networkidle',
  });

  const testIds = [
    'back-to-directory',
    'registration-cta',
    'official-site-link',
    'ics-download',
    'correction-link',
  ];
  for (const testId of testIds) {
    const box = await page.getByTestId(testId).boundingBox();
    expect(box, `${testId} should be visible`).not.toBeNull();
    expect(box!.height, `${testId} height`).toBeGreaterThanOrEqual(40);
  }
});
