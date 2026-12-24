import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { expect, test } from '@playwright/test';

interface CanonicalRace {
  id: string;
  name: { en: string; 'zh-HK'?: string };
  startDate: string;
}

const canonicalRaces = JSON.parse(
  readFileSync(
    fileURLToPath(new URL('../../../data/canonical/races.json', import.meta.url)),
    'utf8',
  ),
) as CanonicalRace[];

test('home page serves the canonical race list with no console errors', async ({
  page,
}) => {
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

  const response = await page.goto('/', { waitUntil: 'networkidle' });
  expect(response?.status()).toBe(200);

  await expect(page.getByTestId('race-count')).toContainText(
    String(canonicalRaces.length),
  );

  const items = page.getByTestId('race-item');
  await expect(items).toHaveCount(canonicalRaces.length);
  const renderedIds = await items.evaluateAll((elements) =>
    elements.map((element) => element.getAttribute('data-race-id')),
  );
  expect(renderedIds).toEqual(canonicalRaces.map((race) => race.id));

  const firstRace = canonicalRaces[0]!;
  const firstItem = page.locator(`[data-race-id="${firstRace.id}"]`);
  await expect(firstItem).toContainText(firstRace.name.en);
  if (firstRace.name['zh-HK'] !== undefined) {
    await expect(firstItem).toContainText(firstRace.name['zh-HK']);
  }

  expect(consoleErrors).toEqual([]);
  expect(pageErrors).toEqual([]);
});
