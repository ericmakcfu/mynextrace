import assert from 'node:assert/strict';
import { test } from 'node:test';

import { raceIdSchema } from '@mynextrace/pipeline/schema';

import {
  parseRaceSubmissionIssue,
  slugifyRaceId,
} from '../src/lib/admin/issue-parser.ts';

const ISSUE_9 = {
  number: 9,
  title: '[Race]: Henderson Land x Pok Oi Central Charity Run 2027',
  body: `### Race Name (English / Traditional Chinese if applicable)

Henderson Land x Pok Oi Central Charity Run 2027 / 恒基x博愛中環慈善跑2027

### Discipline

Road Running

### Date & Location

2027-02-14, Hong Kong

### Official Event URL

https://pokoirun.hk/

### Categories, registration window, or correction details

_No response_`,
};

test('parses the real community issue #9 fixture', () => {
  const parsed = parseRaceSubmissionIssue(ISSUE_9);
  assert.deepEqual(parsed, {
    issueNumber: 9,
    suggestedId: 'henderson-land-x-pok-oi-central-charity-run-2027',
    name: {
      en: 'Henderson Land x Pok Oi Central Charity Run 2027',
      'zh-HK': '恒基x博愛中環慈善跑2027',
    },
    discipline: 'road',
    startDate: '2027-02-14',
    region: 'hk',
    countryCode: 'HK',
    city: { en: 'Hong Kong', 'zh-HK': '香港' },
    officialUrl: 'https://pokoirun.hk/',
  });
});

test('parses trail race with a global location and readable details note', () => {
  const parsed = parseRaceSubmissionIssue({
    number: 12,
    title: '[Race]: UTMB Mont-Blanc 2027',
    body: `### Race Name (English / Traditional Chinese if applicable)

UTMB Mont-Blanc 2027 / UTMB 勃朗峰越野賽 2027

### Discipline

Trail Running

### Date & Location

2027-08-20, Chamonix, France

### Official Event URL

https://utmb.world/utmb-mont-blanc

### Categories, registration window, or correction details

171 km, 10000 m elevation gain.
Registration opens 2027-01-15.`,
  });

  assert.equal(parsed.name.en, 'UTMB Mont-Blanc 2027');
  assert.equal(parsed.name['zh-HK'], 'UTMB 勃朗峰越野賽 2027');
  assert.equal(parsed.discipline, 'trail');
  assert.equal(parsed.startDate, '2027-08-20');
  assert.equal(parsed.region, 'global');
  assert.equal(parsed.countryCode, undefined);
  assert.deepEqual(parsed.city, { en: 'Chamonix' });
  assert.equal(parsed.officialUrl, 'https://utmb.world/utmb-mont-blanc');
  assert.equal(
    parsed.detailsNote,
    '171 km, 10000 m elevation gain.\nRegistration opens 2027-01-15.',
  );
  assert.equal(parsed.suggestedId, 'utmb-mont-blanc-2027');
});

test('maps all discipline labels case-insensitively and accepts Chinese location text', () => {
  const road = parseRaceSubmissionIssue({
    number: 1,
    title: 'Road Race',
    body: `### Race Name (English / Traditional Chinese if applicable)

Road Race

### Discipline

road running

### Date & Location

2027-03-01, 香港`,
  });
  assert.equal(road.discipline, 'road');
  assert.equal(road.region, 'hk');
  assert.equal(road.countryCode, 'HK');
  assert.deepEqual(road.city, { en: 'Hong Kong', 'zh-HK': '香港' });

  const trail = parseRaceSubmissionIssue({
    number: 2,
    title: 'Trail Race',
    body: `### Discipline

TRAIL RUNNING`,
  });
  assert.equal(trail.discipline, 'trail');

  const hyrox = parseRaceSubmissionIssue({
    number: 3,
    title: 'HYROX Race',
    body: `### Discipline

Hyrox`,
  });
  assert.equal(hyrox.discipline, 'hyrox');

  const unknown = parseRaceSubmissionIssue({
    number: 4,
    title: 'Swim Race',
    body: `### Discipline

Swimming`,
  });
  assert.equal(unknown.discipline, undefined);
});

test('splits names only when both sides are non-empty and falls back to title', () => {
  const singleLanguage = parseRaceSubmissionIssue({
    number: 5,
    title: '[Race]: Ignored',
    body: `### Race Name (English / Traditional Chinese if applicable)

Hong Kong City Half Marathon 2027`,
  });
  assert.deepEqual(singleLanguage.name, {
    en: 'Hong Kong City Half Marathon 2027',
  });

  const titleOnly = parseRaceSubmissionIssue({
    number: 6,
    title: '[Race]: Central Park Charity Run 2027 / 中環慈善跑 2027',
    body: `### Discipline

Road Running`,
  });
  assert.deepEqual(titleOnly.name, {
    en: 'Central Park Charity Run 2027',
    'zh-HK': '中環慈善跑 2027',
  });
  assert.equal(titleOnly.suggestedId, 'central-park-charity-run-2027');

  const noResponseName = parseRaceSubmissionIssue({
    number: 7,
    title: '[Race]: Fallback Run 2027',
    body: `### Race Name (English / Traditional Chinese if applicable)

_No response_`,
  });
  assert.deepEqual(noResponseName.name, { en: 'Fallback Run 2027' });
  assert.equal(noResponseName.suggestedId, 'fallback-run-2027');
});

test('extracts dates and URLs defensively and handles a missing location', () => {
  const parsed = parseRaceSubmissionIssue({
    number: 8,
    title: '[Race]: Date Test',
    body: `### Race Name (English / Traditional Chinese if applicable)

Date Test 2027

### Discipline

Road Running

### Date & Location

2027-02-30; 2027-04-11, Tokyo, Japan

### Official Event URL

http://insecure.example.com/ and <https://valid.example.com/race/>.

### Categories, registration window, or correction details

No response`,
  });

  assert.equal(parsed.startDate, '2027-04-11');
  assert.equal(parsed.region, 'global');
  assert.deepEqual(parsed.city, { en: 'Tokyo' });
  assert.equal(parsed.officialUrl, 'https://valid.example.com/race/');
  assert.equal(parsed.detailsNote, undefined);
  assert.equal(parsed.suggestedId, 'date-test-2027');
});

test('treats missing and No response sections as empty', () => {
  const parsed = parseRaceSubmissionIssue({
    number: 10,
    title: '',
    body: '',
  });
  assert.deepEqual(parsed, {
    issueNumber: 10,
    suggestedId: 'race',
    name: { en: '' },
  });

  const noResponses = parseRaceSubmissionIssue({
    number: 11,
    title: '[Race]: Missing Race',
    body: `### Race Name (English / Traditional Chinese if applicable)

_No response_

### Discipline

_No response_

### Date & Location

_No response_

### Official Event URL

_No response_

### Categories, registration window, or correction details

NO RESPONSE`,
  });
  assert.deepEqual(noResponses, {
    issueNumber: 11,
    suggestedId: 'missing-race',
    name: { en: 'Missing Race' },
  });
});

test('handles CRLF line endings and extra heading whitespace', () => {
  const parsed = parseRaceSubmissionIssue({
    number: 13,
    title: 'CRLF Race',
    body:
      '### Race Name (English / Traditional Chinese if applicable)\r\n\r\nCRLF Race 2027\r\n\r\n### Discipline\r\n\r\nHYROX\r\n\r\n### Date & Location\r\n\r\n2027-06-06, Hong Kong\r\n\r\n### Official Event URL\r\n\r\nhttps://example.com/crlf\r\n',
  });
  assert.equal(parsed.name.en, 'CRLF Race 2027');
  assert.equal(parsed.discipline, 'hyrox');
  assert.equal(parsed.startDate, '2027-06-06');
  assert.equal(parsed.region, 'hk');
  assert.equal(parsed.officialUrl, 'https://example.com/crlf');
});

test('slugifyRaceId produces valid kebab-case ids with a single year suffix', () => {
  const cases: Array<[string, string | undefined, string]> = [
    [
      'Henderson Land x Pok Oi Central Charity Run 2027',
      '2027-02-14',
      'henderson-land-x-pok-oi-central-charity-run-2027',
    ],
    ['Café 10K & Fun Run', '2027-05-01', 'cafe-10k-and-fun-run-2027'],
    ['Tokyo Marathon 2027', '2027-03-07', 'tokyo-marathon-2027'],
    ['HK100 Ultra', undefined, 'hk100-ultra'],
    ['', '2027-01-01', 'race-2027'],
    ['', undefined, 'race'],
    ['  !!!  ', '2027-12-31', 'race-2027'],
  ];

  for (const [name, startDate, expected] of cases) {
    const slug = slugifyRaceId(name, startDate);
    assert.equal(slug, expected);
    assert.equal(
      raceIdSchema.safeParse(slug).success,
      true,
      `${slug} should satisfy raceIdSchema`,
    );
  }
});
