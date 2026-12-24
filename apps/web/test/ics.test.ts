import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { Race } from '@mynextrace/pipeline';

import { buildRaceIcs } from '../src/lib/ics.ts';
import { buildCorrectionIssueUrl } from '../src/lib/links.ts';

function makeRace(overrides: Partial<Race> & Pick<Race, 'id' | 'name'>): Race {
  return {
    discipline: 'road',
    region: 'hk',
    countryCode: 'HK',
    city: { en: 'Hong Kong', 'zh-HK': '香港' },
    venue: {
      en: 'Nathan Road, Tsim Sha Tsui; to Victoria Park',
      'zh-HK': '尖沙咀彌敦道至銅鑼灣維多利亞公園',
    },
    startDate: '2027-01-17',
    series: [],
    categories: [
      {
        name: { en: 'Marathon', 'zh-HK': '全馬' },
        distanceKm: 42.195,
      },
      {
        name: { en: '10K', 'zh-HK': '十公里' },
        distanceKm: 10,
        elevationGainM: 120,
      },
    ],
    registration: {
      status: 'closed',
      ballotOpensAt: '2026-09-11',
      ballotClosesAt: '2026-09-20',
    },
    officialUrl: 'https://www.hkmarathon.com/',
    provenance: {
      sources: ['manual:hk-local'],
      lastVerifiedAt: '2026-12-25',
      hasManualOverride: true,
    },
    ...overrides,
  };
}

function unfold(ics: string): string {
  return ics.replace(/\r\n[ \t]/g, '');
}

function physicalLines(ics: string): string[] {
  return ics.split('\r\n').filter((line) => line !== '');
}

test('buildRaceIcs emits a valid RFC 5545 calendar with CRLF and exclusive all-day DTEND', () => {
  const race = makeRace({
    id: 'hk-marathon-2027',
    name: {
      en: 'Standard Chartered Hong Kong Marathon 2027',
      'zh-HK': '渣打香港馬拉松 2027',
    },
  });

  const ics = buildRaceIcs(race, 'en');

  assert.ok(ics.startsWith('BEGIN:VCALENDAR\r\n'));
  assert.ok(ics.endsWith('END:VCALENDAR\r\n'));
  assert.ok(!/(?<!\r)\n/.test(ics), 'every line ending must be CRLF');
  assert.ok(!/\r(?!\n)/.test(ics), 'bare CR is not allowed');

  const lines = physicalLines(ics);
  assert.ok(lines.includes('VERSION:2.0'));
  assert.ok(lines.includes('PRODID:-//mynextrace//Race Calendar//EN'));
  assert.ok(lines.includes('CALSCALE:GREGORIAN'));

  const unfolded = unfold(ics);
  assert.ok(unfolded.includes('BEGIN:VEVENT\r\n'));
  assert.ok(unfolded.includes('UID:hk-marathon-2027-race@mynextrace.org\r\n'));
  assert.ok(unfolded.includes('DTSTART;VALUE=DATE:20270117\r\n'));
  assert.ok(unfolded.includes('DTEND;VALUE=DATE:20270118\r\n'));
  assert.ok(
    unfolded.includes('SUMMARY:Standard Chartered Hong Kong Marathon 2027\r\n'),
  );
  assert.ok(
    unfolded.includes(
      'LOCATION:Nathan Road\\, Tsim Sha Tsui\\; to Victoria Park\\, Hong Kong\\, HK\r\n',
    ),
  );
  assert.ok(unfolded.includes('URL:https://www.hkmarathon.com/\r\n'));
  assert.ok(unfolded.includes('DESCRIPTION:'));
  assert.ok(unfolded.includes('Marathon (42.195 km)'));
  assert.ok(unfolded.includes('10K (10 km'));
  assert.ok(unfolded.includes('+120 m'));
  assert.ok(unfolded.includes('https://www.hkmarathon.com/'));
});

test('buildRaceIcs uses endDate + 1 day for multi-day races and localizes zh-HK', () => {
  const race = makeRace({
    id: 'translantau-2027',
    name: {
      en: 'TransLantau by UTMB 2027',
      'zh-HK': '大嶼山越野賽 by UTMB 2027',
    },
    discipline: 'trail',
    startDate: '2027-11-12',
    endDate: '2027-11-14',
    city: { en: 'Hong Kong', 'zh-HK': '香港' },
    venue: { en: 'Mui Wo, Lantau Island', 'zh-HK': '大嶼山梅窩' },
    categories: [
      {
        name: { en: 'TransLantau100', 'zh-HK': '大嶼山100' },
        distanceKm: 104,
        elevationGainM: 4500,
      },
    ],
    registration: { status: 'upcoming' },
    officialUrl: 'https://translantau.utmb.world/',
  });

  const ics = buildRaceIcs(race, 'zh-HK');
  const unfolded = unfold(ics);

  assert.ok(unfolded.includes('DTSTART;VALUE=DATE:20271112\r\n'));
  assert.ok(unfolded.includes('DTEND;VALUE=DATE:20271115\r\n'));
  assert.ok(unfolded.includes('UID:translantau-2027-race@mynextrace.org\r\n'));
  assert.ok(unfolded.includes('SUMMARY:大嶼山越野賽 by UTMB 2027\r\n'));
  assert.ok(unfolded.includes('LOCATION:大嶼山梅窩\\, 香港\\, HK\r\n'));
  assert.ok(unfolded.includes('URL:https://translantau.utmb.world/\r\n'));
  assert.ok(unfolded.includes('大嶼山100 (104 km'));
  assert.ok(unfolded.includes('+4500 m'));
});

test('all-day DTEND crosses month and year boundaries', () => {
  const race = makeRace({
    id: 'year-end-race',
    name: { en: 'Year End Race' },
    startDate: '2027-12-31',
    registration: { status: 'open' },
    categories: [{ name: { en: '5K' }, distanceKm: 5 }],
  });

  const ics = unfold(buildRaceIcs(race, 'en'));
  assert.ok(ics.includes('DTSTART;VALUE=DATE:20271231\r\n'));
  assert.ok(ics.includes('DTEND;VALUE=DATE:20280101\r\n'));
});

test('buildRaceIcs adds registration and ballot opening reminder VEVENTs', () => {
  const race = makeRace({
    id: 'hk-marathon-2027',
    name: { en: 'Hong Kong Marathon 2027' },
    registration: {
      status: 'closed',
      opensAt: '2026-08-27',
      closesAt: '2026-09-30',
      ballotOpensAt: '2026-09-11T09:00:00+08:00',
      ballotClosesAt: '2026-09-20',
    },
  });

  const ics = unfold(buildRaceIcs(race, 'en'));
  const eventCount = ics.match(/BEGIN:VEVENT/g)?.length ?? 0;
  assert.equal(eventCount, 3);

  assert.ok(ics.includes('UID:hk-marathon-2027-race@mynextrace.org\r\n'));
  assert.ok(ics.includes('UID:hk-marathon-2027-reg-open@mynextrace.org\r\n'));
  assert.ok(
    ics.includes('UID:hk-marathon-2027-ballot-open@mynextrace.org\r\n'),
  );

  const registrationStart = ics.indexOf(
    'UID:hk-marathon-2027-reg-open@mynextrace.org',
  );
  const registrationEnd = ics.indexOf('END:VEVENT', registrationStart);
  const registrationEvent = ics.slice(registrationStart, registrationEnd);
  assert.ok(registrationEvent.includes('DTSTART;VALUE=DATE:20260827\r\n'));
  assert.ok(registrationEvent.includes('DTEND;VALUE=DATE:20260828\r\n'));
  assert.ok(registrationEvent.includes('SUMMARY:Hong Kong Marathon 2027: Registration opens\r\n'));

  const ballotStart = ics.indexOf(
    'UID:hk-marathon-2027-ballot-open@mynextrace.org',
  );
  const ballotEnd = ics.indexOf('END:VEVENT', ballotStart);
  const ballotEvent = ics.slice(ballotStart, ballotEnd);
  assert.ok(ballotEvent.includes('DTSTART;VALUE=DATE:20260911\r\n'));
  assert.ok(ballotEvent.includes('DTEND;VALUE=DATE:20260912\r\n'));
  assert.ok(ballotEvent.includes('SUMMARY:Hong Kong Marathon 2027: Ballot opens\r\n'));

  const zhIcs = unfold(buildRaceIcs(race, 'zh-HK'));
  assert.ok(zhIcs.includes('SUMMARY:香港馬拉松 2027：開放報名\r\n') || zhIcs.includes('SUMMARY:Hong Kong Marathon 2027：開放報名\r\n'));
});

test('buildRaceIcs omits reminders when opening dates are not announced', () => {
  const race = makeRace({
    id: 'no-dates-race',
    name: { en: 'No Dates Race' },
    registration: { status: 'unknown', closesAt: '2026-10-01' },
  });

  const ics = unfold(buildRaceIcs(race, 'en'));
  assert.equal(ics.match(/BEGIN:VEVENT/g)?.length ?? 0, 1);
  assert.ok(!ics.includes('reg-open@mynextrace.org'));
  assert.ok(!ics.includes('ballot-open@mynextrace.org'));
});

test('buildRaceIcs escapes text values and folds lines to 75 octets', () => {
  const longName = `Race, Day; Test\\Run ${'很長的賽事名稱'.repeat(8)}`;
  const race = makeRace({
    id: 'escape-race',
    name: { en: longName },
    venue: { en: 'Start, Point; A\\B\nLine Two' },
    registration: { status: 'open' },
  });

  const ics = buildRaceIcs(race, 'en');

  for (const line of physicalLines(ics)) {
    assert.ok(
      Buffer.byteLength(line, 'utf8') <= 75,
      `line exceeds 75 octets: ${line}`,
    );
  }

  const unfolded = unfold(ics);
  assert.ok(
    unfolded.includes(
      'SUMMARY:Race\\, Day\\; Test\\\\Run 很長的賽事名稱很長的賽事名稱很長的賽事名稱很長的賽事名稱很長的賽事名稱很長的賽事名稱很長的賽事名稱很長的賽事名稱\r\n',
    ),
  );
  assert.ok(
    unfolded.includes('LOCATION:Start\\, Point\\; A\\\\B\\nLine Two\\, Hong Kong\\, HK\r\n'),
  );
  assert.ok(ics.includes('\r\n '), 'long lines must be folded');
});

test('buildCorrectionIssueUrl pre-fills the race submission issue template', () => {
  const race = makeRace({
    id: 'trail-race-2027',
    name: {
      en: 'Trail & Fun 100K',
      'zh-HK': '越野 & 樂 100K',
    },
    discipline: 'trail',
    startDate: '2027-11-12',
    endDate: '2027-11-14',
    city: { en: 'Hong Kong', 'zh-HK': '香港' },
    officialUrl: 'https://example.com/trail?race=1&lang=en',
  });

  const raw = buildCorrectionIssueUrl(race);
  assert.ok(
    raw.startsWith(
      'https://github.com/ericmakcfu/mynextrace/issues/new?template=race_submission.yml&',
    ),
  );

  const url = new URL(raw);
  assert.equal(url.pathname, '/ericmakcfu/mynextrace/issues/new');
  assert.equal(url.searchParams.get('template'), 'race_submission.yml');
  assert.equal(url.searchParams.get('title'), '[Race]: Trail & Fun 100K');
  assert.equal(
    url.searchParams.get('race-name'),
    'Trail & Fun 100K / 越野 & 樂 100K',
  );
  assert.equal(url.searchParams.get('discipline'), 'Trail Running');
  assert.equal(
    url.searchParams.get('date-location'),
    '2027-11-12 to 2027-11-14, Hong Kong',
  );
  assert.equal(
    url.searchParams.get('official-url'),
    'https://example.com/trail?race=1&lang=en',
  );
});

test('buildCorrectionIssueUrl maps road and hyrox disciplines to template options', () => {
  const road = makeRace({
    id: 'road-race-2027',
    name: { en: 'Road Race 2027' },
    discipline: 'road',
    city: { en: 'Tokyo' },
  });
  const roadUrl = new URL(buildCorrectionIssueUrl(road));
  assert.equal(roadUrl.searchParams.get('discipline'), 'Road Running');
  assert.equal(
    roadUrl.searchParams.get('date-location'),
    '2027-01-17, Tokyo',
  );
  assert.equal(roadUrl.searchParams.get('race-name'), 'Road Race 2027');

  const hyrox = makeRace({
    id: 'hyrox-race-2027',
    name: { en: 'HYROX Race 2027' },
    discipline: 'hyrox',
  });
  const hyroxUrl = new URL(buildCorrectionIssueUrl(hyrox));
  assert.equal(hyroxUrl.searchParams.get('discipline'), 'HYROX');
});
