import type { Category, Race } from '@mynextrace/pipeline';

import { localizeText, type Locale } from '../i18n/index.ts';

const CRLF = '\r\n';
const ICS_LINE_OCTET_LIMIT = 75;
const textEncoder = new TextEncoder();

function escapeIcsText(value: string): string {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/\r\n|\r|\n/g, '\\n')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,');
}

function foldIcsLine(line: string): string {
  if (textEncoder.encode(line).length <= ICS_LINE_OCTET_LIMIT) {
    return line;
  }

  const chunks: string[] = [];
  let current = '';
  let currentOctets = 0;
  let limit = ICS_LINE_OCTET_LIMIT;

  for (const character of line) {
    const characterOctets = textEncoder.encode(character).length;
    if (current !== '' && currentOctets + characterOctets > limit) {
      chunks.push(current);
      current = character;
      currentOctets = characterOctets;
      limit = ICS_LINE_OCTET_LIMIT - 1;
    } else {
      current += character;
      currentOctets += characterOctets;
    }
  }
  if (current !== '') {
    chunks.push(current);
  }

  return chunks
    .map((chunk, index) => (index === 0 ? chunk : ` ${chunk}`))
    .join(CRLF);
}

function isoDatePart(value: string): string {
  return value.slice(0, 10);
}

function compactDate(value: string): string {
  return isoDatePart(value).replace(/-/g, '');
}

function addOneDay(value: string): string {
  const [year, month, day] = isoDatePart(value).split('-').map(Number);
  const date = new Date(
    Date.UTC(year ?? 1970, (month ?? 1) - 1, (day ?? 1) + 1),
  );
  const nextYear = String(date.getUTCFullYear()).padStart(4, '0');
  const nextMonth = String(date.getUTCMonth() + 1).padStart(2, '0');
  const nextDay = String(date.getUTCDate()).padStart(2, '0');
  return `${nextYear}${nextMonth}${nextDay}`;
}

function formatDtStamp(value: string): string {
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return `${value.replace(/-/g, '')}T000000Z`;
  }
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    return `${isoDatePart(value).replace(/-/g, '')}T000000Z`;
  }
  return parsed.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
}

function formatCategory(category: Category, locale: Locale): string {
  const name = localizeText(category.name, locale);
  const details: string[] = [];
  if (category.distanceKm !== undefined) {
    details.push(`${String(category.distanceKm)} km`);
  }
  if (category.elevationGainM !== undefined) {
    details.push(`+${category.elevationGainM} m`);
  }
  return details.length > 0 ? `${name} (${details.join(', ')})` : name;
}

interface EventFields {
  uid: string;
  startDate: string;
  endDate?: string;
  summary: string;
  location?: string;
  url?: string;
  description: string;
  dtstamp: string;
}

function buildEventLines(event: EventFields): string[] {
  const lastDay = event.endDate ?? event.startDate;
  const lines = [
    'BEGIN:VEVENT',
    `UID:${event.uid}`,
    `DTSTAMP:${event.dtstamp}`,
    `DTSTART;VALUE=DATE:${compactDate(event.startDate)}`,
    `DTEND;VALUE=DATE:${addOneDay(lastDay)}`,
    `SUMMARY:${escapeIcsText(event.summary)}`,
  ];
  if (event.location !== undefined && event.location !== '') {
    lines.push(`LOCATION:${escapeIcsText(event.location)}`);
  }
  if (event.url !== undefined) {
    lines.push(`URL:${event.url}`);
  }
  lines.push(`DESCRIPTION:${escapeIcsText(event.description)}`);
  lines.push('END:VEVENT');
  return lines;
}

function reminderSummary(
  raceName: string,
  phase: 'registration' | 'ballot',
  locale: Locale,
): string {
  if (locale === 'zh-HK') {
    return phase === 'registration'
      ? `${raceName}：開放報名`
      : `${raceName}：抽籤開放`;
  }
  return phase === 'registration'
    ? `${raceName}: Registration opens`
    : `${raceName}: Ballot opens`;
}

function reminderDescription(
  raceName: string,
  phase: 'registration' | 'ballot',
  officialUrl: string,
  locale: Locale,
): string {
  if (locale === 'zh-HK') {
    const label = phase === 'registration' ? '開放報名' : '抽籤開放';
    return `${raceName} ${label}。官方網站：${officialUrl}`;
  }
  const label = phase === 'registration' ? 'Registration opens' : 'Ballot opens';
  return `${raceName}: ${label}. Official site: ${officialUrl}`;
}

export function buildRaceIcs(race: Race, locale: Locale): string {
  const raceName = localizeText(race.name, locale);
  const city = localizeText(race.city, locale);
  const venue = race.venue !== undefined ? localizeText(race.venue, locale) : undefined;
  const location =
    venue !== undefined && venue !== ''
      ? `${venue}, ${city}, ${race.countryCode}`
      : `${city}, ${race.countryCode}`;

  const categorySummary = race.categories
    .map((category) => formatCategory(category, locale))
    .join(', ');
  const descriptionLines =
    categorySummary === ''
      ? [
          locale === 'zh-HK' ? '未列出組別' : 'No categories listed',
          locale === 'zh-HK'
            ? `官方網站：${race.officialUrl}`
            : `Official site: ${race.officialUrl}`,
        ]
      : [
          locale === 'zh-HK'
            ? `組別：${categorySummary}`
            : `Categories: ${categorySummary}`,
          locale === 'zh-HK'
            ? `官方網站：${race.officialUrl}`
            : `Official site: ${race.officialUrl}`,
        ];
  const dtstamp = formatDtStamp(race.provenance.lastVerifiedAt);

  const lines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//mynextrace//Race Calendar//EN',
    'CALSCALE:GREGORIAN',
    ...buildEventLines({
      uid: `${race.id}-race@mynextrace.org`,
      startDate: race.startDate,
      ...(race.endDate !== undefined ? { endDate: race.endDate } : {}),
      summary: raceName,
      location,
      url: race.officialUrl,
      description: descriptionLines.join('\n'),
      dtstamp,
    }),
  ];

  if (race.registration.opensAt !== undefined) {
    lines.push(
      ...buildEventLines({
        uid: `${race.id}-reg-open@mynextrace.org`,
        startDate: isoDatePart(race.registration.opensAt),
        summary: reminderSummary(raceName, 'registration', locale),
        location,
        url: race.officialUrl,
        description: reminderDescription(
          raceName,
          'registration',
          race.officialUrl,
          locale,
        ),
        dtstamp,
      }),
    );
  }

  if (race.registration.ballotOpensAt !== undefined) {
    lines.push(
      ...buildEventLines({
        uid: `${race.id}-ballot-open@mynextrace.org`,
        startDate: isoDatePart(race.registration.ballotOpensAt),
        summary: reminderSummary(raceName, 'ballot', locale),
        location,
        url: race.officialUrl,
        description: reminderDescription(
          raceName,
          'ballot',
          race.officialUrl,
          locale,
        ),
        dtstamp,
      }),
    );
  }

  lines.push('END:VCALENDAR');

  return `${lines.map(foldIcsLine).join(CRLF)}${CRLF}`;
}
