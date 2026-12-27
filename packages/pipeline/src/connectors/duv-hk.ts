import { DUV_MIN_DELAY_MS } from '../http/polite-client';
import {
  sourceRaceRecordSchema,
  type Category,
  type LocalizedText,
  type SourceRaceRecord,
} from '../schema';
import { buildIsoDate, type ParsedDateRange } from './dates';
import { SourceParseError } from './errors';
import {
  buildRaceId,
  decodeHtmlEntities,
  makeUniqueId,
  stripHtmlTags,
} from './text';
import { verificationDate, type ConnectorContext } from './types';

export const DUV_HK_SOURCE_ID = 'duv-hk';
export const DUV_HK_CALENDAR_URL = 'https://statistik.d-u-v.org/calendar.php';
export const DUV_HK_EVENT_DETAIL_BASE_URL =
  'https://statistik.d-u-v.org/eventdetail.php';
export const DUV_HK_SERIES = 'duv';
/** DUV robots.txt declares Crawl-delay: 20; enforced by PoliteClient host floor. */
export const DUV_HK_MIN_DELAY_MS = DUV_MIN_DELAY_MS;

const MILES_TO_KM = 1.609344;
const DATE_CELL_HINT = /^\d{1,2}\.\s*(?:\d{1,2}\.|-)/;
const DISTANCE_CELL_PATTERN =
  /^\s*\d+(?:[.,]\d+)?\s*(?:km|mi|h)\b(?:\s*[,/]\s*\d+(?:[.,]\d+)?\s*(?:km|mi|h)\b)*\s*$/i;

function parseDuvHkDateRange(value: string): ParsedDateRange | undefined {
  const compact = value.replace(/[\u2013\u2014]/g, '-').replace(/\s+/g, '');
  if (compact.length === 0) {
    return undefined;
  }

  const single = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(compact);
  if (single !== null) {
    const startDate = buildIsoDate(
      Number(single[3]),
      Number(single[2]),
      Number(single[1]),
    );
    return startDate === undefined ? undefined : { startDate };
  }

  const sameMonthRange = /^(\d{1,2})\.-(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(compact);
  if (sameMonthRange !== null) {
    const year = Number(sameMonthRange[4]);
    const month = Number(sameMonthRange[3]);
    const startDate = buildIsoDate(year, month, Number(sameMonthRange[1]));
    const endDate = buildIsoDate(year, month, Number(sameMonthRange[2]));
    if (startDate === undefined || endDate === undefined || endDate < startDate) {
      return undefined;
    }
    return endDate === startDate ? { startDate } : { startDate, endDate };
  }

  const fullRange =
    /^(\d{1,2})\.(\d{1,2})\.(\d{4})-(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(compact);
  if (fullRange !== null) {
    const startDate = buildIsoDate(
      Number(fullRange[3]),
      Number(fullRange[2]),
      Number(fullRange[1]),
    );
    const endDate = buildIsoDate(
      Number(fullRange[6]),
      Number(fullRange[5]),
      Number(fullRange[4]),
    );
    if (startDate === undefined || endDate === undefined || endDate < startDate) {
      return undefined;
    }
    return endDate === startDate ? { startDate } : { startDate, endDate };
  }

  const crossMonthRange =
    /^(\d{1,2})\.(\d{1,2})\.-(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(compact);
  if (crossMonthRange !== null) {
    const startDay = Number(crossMonthRange[1]);
    const startMonth = Number(crossMonthRange[2]);
    const endDay = Number(crossMonthRange[3]);
    const endMonth = Number(crossMonthRange[4]);
    const endYear = Number(crossMonthRange[5]);
    const startYear = startMonth > endMonth ? endYear - 1 : endYear;
    const startDate = buildIsoDate(startYear, startMonth, startDay);
    const endDate = buildIsoDate(endYear, endMonth, endDay);
    if (startDate === undefined || endDate === undefined || endDate < startDate) {
      return undefined;
    }
    return endDate === startDate ? { startDate } : { startDate, endDate };
  }

  return undefined;
}

function parseDuvHkCategories(rawText: string): Category[] {
  const trimmed = rawText.trim();
  if (trimmed.length === 0) {
    return [];
  }
  const categories: Category[] = [];
  const seen = new Set<string>();
  const tokenPattern = /(\d+(?:[.,]\d+)?)\s*(km|mi|h)\b/gi;
  for (const match of trimmed.matchAll(tokenPattern)) {
    const value = Number((match[1] ?? '').replace(',', '.'));
    if (!Number.isFinite(value) || value <= 0) {
      continue;
    }
    const unit = (match[2] ?? '').toLowerCase();
    const label = `${value}${unit}`;
    if (seen.has(label)) {
      continue;
    }
    seen.add(label);
    if (unit === 'km') {
      categories.push({ name: { en: label }, distanceKm: value });
    } else if (unit === 'mi') {
      const distanceKm = Math.round(value * MILES_TO_KM * 100) / 100;
      categories.push({ name: { en: label }, distanceKm });
    } else {
      categories.push({ name: { en: label } });
    }
  }
  if (categories.length > 0) {
    return categories;
  }
  return [{ name: { en: trimmed } }];
}

function parseDuvHkVenue(rawText: string): LocalizedText | undefined {
  const stripped = rawText
    .replace(/\(HKG\)/gi, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[\s,]+|[\s,]+$/g, '')
    .trim();
  if (stripped.length === 0) {
    return undefined;
  }
  const normalized = stripped
    .toLowerCase()
    .replace(/[.,]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (
    normalized === 'hong kong' ||
    normalized === 'hongkong' ||
    normalized === 'hk'
  ) {
    return undefined;
  }
  return { en: stripped };
}

function resolveDuvHkDiscipline(title: string): 'road' | 'trail' {
  const normalized = title.toLowerCase().replace(/off[-\s]?road/g, 'trail');
  if (
    /\b(?:road|track|asphalt)\b/i.test(normalized) ||
    /公路|田徑|跑道/.test(title)
  ) {
    return 'road';
  }
  return 'trail';
}

interface DuvEventLink {
  eventId: string;
  title: string;
}

function extractDuvEventLink(cellHtml: string): DuvEventLink | undefined {
  const anchorPattern = /<a\b([^>]*)>([\s\S]*?)<\/a>/gi;
  for (const match of cellHtml.matchAll(anchorPattern)) {
    const attributes = match[1] ?? '';
    const hrefMatch =
      /\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(attributes);
    const href = decodeHtmlEntities(
      (hrefMatch?.[1] ?? hrefMatch?.[2] ?? hrefMatch?.[3] ?? '').trim(),
    );
    const eventIdMatch = /eventdetail\.php\?(?:[^#]*&)?event=(\d+)/i.exec(href);
    if (eventIdMatch === null) {
      continue;
    }
    return {
      eventId: eventIdMatch[1] ?? '',
      title: stripHtmlTags(match[2] ?? '').trim(),
    };
  }
  return undefined;
}

function compareRaceRecords(a: SourceRaceRecord, b: SourceRaceRecord): number {
  return (
    (a.startDate < b.startDate ? -1 : a.startDate > b.startDate ? 1 : 0) ||
    (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
  );
}

export function parseDuvHkCalendarHtml(
  html: string,
  verifiedAt: string,
): SourceRaceRecord[] {
  if (!/<table\b/i.test(html)) {
    throw new SourceParseError(
      DUV_HK_SOURCE_ID,
      'DUV Hong Kong calendar table is missing from the response',
    );
  }
  const rowMatches = [...html.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)];
  if (rowMatches.length === 0) {
    throw new SourceParseError(
      DUV_HK_SOURCE_ID,
      'DUV Hong Kong calendar table has no rows',
    );
  }

  const records: SourceRaceRecord[] = [];
  const usedIds = new Set<string>();
  const seenUrls = new Set<string>();

  for (const rowMatch of rowMatches) {
    const rowHtml = rowMatch[1] ?? '';
    const cellMatches = [...rowHtml.matchAll(/<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/gi)];
    if (cellMatches.length === 0) {
      continue;
    }
    const cells = cellMatches.map((cellMatch) => {
      const cellHtml = cellMatch[1] ?? '';
      return { html: cellHtml, text: stripHtmlTags(cellHtml) };
    });

    let titleCellIndex = -1;
    let linkCandidate: DuvEventLink | undefined;
    for (const [index, cell] of cells.entries()) {
      const candidate = extractDuvEventLink(cell.html);
      if (candidate !== undefined) {
        titleCellIndex = index;
        linkCandidate = candidate;
        break;
      }
    }
    if (linkCandidate === undefined) {
      continue;
    }
    const link = linkCandidate;
    if (link.title.length === 0) {
      throw new SourceParseError(
        DUV_HK_SOURCE_ID,
        `DUV event ${link.eventId} has an empty title`,
      );
    }

    let dateCellIndex = -1;
    let dateRangeCandidate: ParsedDateRange | undefined;
    for (const [index, cell] of cells.entries()) {
      if (!DATE_CELL_HINT.test(cell.text)) {
        continue;
      }
      dateCellIndex = index;
      dateRangeCandidate = parseDuvHkDateRange(cell.text);
      if (dateRangeCandidate === undefined) {
        throw new SourceParseError(
          DUV_HK_SOURCE_ID,
          `Unsupported DUV date "${cell.text}" for event "${link.title}"`,
        );
      }
      break;
    }
    if (dateCellIndex === -1 || dateRangeCandidate === undefined) {
      throw new SourceParseError(
        DUV_HK_SOURCE_ID,
        `DUV event "${link.title}" is missing its date cell`,
      );
    }
    const dateRange = dateRangeCandidate;

    const remainingTexts = cells
      .filter((_, index) => index !== titleCellIndex && index !== dateCellIndex)
      .map((cell) => cell.text)
      .filter((text) => text.length > 0);

    const distanceIndex = remainingTexts.findIndex((text) =>
      DISTANCE_CELL_PATTERN.test(text),
    );
    let distanceText = '';
    let locationText = '';
    if (distanceIndex >= 0) {
      distanceText = remainingTexts[distanceIndex] ?? '';
      const others = remainingTexts.filter((_, index) => index !== distanceIndex);
      locationText = others[others.length - 1] ?? '';
    } else if (remainingTexts.length >= 2) {
      distanceText = remainingTexts[0] ?? '';
      locationText = remainingTexts[remainingTexts.length - 1] ?? '';
    } else if (remainingTexts.length === 1) {
      const single = remainingTexts[0] ?? '';
      if (/^\s*\d+(?:[.,]\d+)?\s*(?:km|mi|h)\b/i.test(single)) {
        distanceText = single;
      } else {
        locationText = single;
      }
    }

    const officialUrl = `${DUV_HK_EVENT_DETAIL_BASE_URL}?event=${link.eventId}`;
    if (seenUrls.has(officialUrl)) {
      continue;
    }
    seenUrls.add(officialUrl);

    const rawId = buildRaceId(link.title, dateRange.startDate);
    const baseId = rawId.startsWith('-') ? `duv-hk-${dateRange.startDate}` : rawId;
    const id = makeUniqueId(baseId, usedIds);
    const venue = parseDuvHkVenue(locationText);

    const record: SourceRaceRecord = {
      id,
      name: { en: link.title },
      discipline: resolveDuvHkDiscipline(link.title),
      region: 'hk',
      countryCode: 'HK',
      city: { en: 'Hong Kong', 'zh-HK': '香港' },
      ...(venue !== undefined ? { venue } : {}),
      startDate: dateRange.startDate,
      ...(dateRange.endDate !== undefined ? { endDate: dateRange.endDate } : {}),
      series: [DUV_HK_SERIES],
      categories: parseDuvHkCategories(distanceText),
      registration: { status: 'unknown' },
      officialUrl,
      provenance: {
        sources: [DUV_HK_SOURCE_ID],
        lastVerifiedAt: verifiedAt,
        hasManualOverride: false,
      },
    };
    records.push(sourceRaceRecordSchema.parse(record));
  }

  records.sort(compareRaceRecords);
  return records;
}

export async function fetchDuvHkRaces(
  context: ConnectorContext,
): Promise<SourceRaceRecord[]> {
  const verifiedAt = verificationDate(context);
  const currentYear = Number(verifiedAt.slice(0, 4));
  const records: SourceRaceRecord[] = [];
  const seenUrls = new Set<string>();
  const seenIds = new Set<string>();

  for (const year of [currentYear, currentYear + 1]) {
    const url = new URL(DUV_HK_CALENDAR_URL);
    url.searchParams.set('country', 'HKG');
    url.searchParams.set('year', String(year));
    const response = await context.client.get(url.toString());
    const pageRecords = parseDuvHkCalendarHtml(response.body, verifiedAt);
    for (const record of pageRecords) {
      if (seenUrls.has(record.officialUrl) || seenIds.has(record.id)) {
        continue;
      }
      seenUrls.add(record.officialUrl);
      seenIds.add(record.id);
      records.push(record);
    }
  }

  if (records.length === 0) {
    throw new SourceParseError(
      DUV_HK_SOURCE_ID,
      'DUV Hong Kong calendar returned no events',
    );
  }

  records.sort(compareRaceRecords);
  return records;
}

export const duvHkConnector = {
  id: 'duv-hk' as const,
  displayName: 'DUV Hong Kong Ultra Calendar',
  fetchRaces: fetchDuvHkRaces,
};
