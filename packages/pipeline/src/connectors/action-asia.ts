import {
  isHttpsUrl,
  isValidIsoDate,
  sourceRaceRecordSchema,
  type Category,
  type RegistrationWindow,
  type SourceRaceRecord,
} from '../schema';
import { buildIsoDate } from './dates';
import { SourceParseError } from './errors';
import {
  buildRaceId,
  decodeHtmlEntities,
  makeUniqueId,
  stripHtmlTags,
} from './text';
import {
  verificationDate,
  type ConnectorContext,
} from './types';

export const ACTION_ASIA_SOURCE_ID = 'action-asia';
export const ACTION_ASIA_POSTS_URL =
  'https://actionasiaevents.com/wp-json/wp/v2/posts?per_page=50&_fields=id,link,slug,title,content';
export const ACTION_ASIA_SERIES = 'action-asia';

export interface ActionAsiaParseOptions {
  /** Inclusive ISO date cutoff; defaults to 30 days before verifiedAt. */
  minDate?: string;
}

interface ParsedDateRange {
  startDate: string;
  endDate?: string;
}

const MIN_DATE_GRACE_DAYS = 30;

const MONTH_LOOKUP: Readonly<Record<string, number>> = {
  jan: 1,
  feb: 2,
  mar: 3,
  apr: 4,
  may: 5,
  jun: 6,
  jul: 7,
  aug: 8,
  sep: 9,
  oct: 10,
  nov: 11,
  dec: 12,
};

const MONTH_PATTERN =
  '(?:january|jan|february|feb|march|mar|april|apr|may|june|jun|july|jul|august|aug|september|sept|sep|october|oct|november|nov|december|dec)';

const NON_HK_PATTERNS: ReadonlyArray<RegExp> = [
  /\btaiwan\b/i,
  /\btaipei\b/i,
  /\bnepal\b/i,
  /\bkathmandu\b/i,
  /\bmongolia\b/i,
  /\bulaanbaatar\b/i,
  /\bkazakhstan\b/i,
  /\balmaty\b/i,
  /\byunnan\b/i,
  /\blijiang\b/i,
  /\bthailand\b/i,
  /\bjapan\b/i,
  /\baustralia\b/i,
  /\bmalaysia\b/i,
  /\bsingapore\b/i,
  /\bphilippines\b/i,
  /台灣|台北|尼泊爾|蒙古|哈薩克|雲南|泰國|日本|澳洲|馬來西亞|新加坡|菲律賓/,
];

const HK_PATTERNS: ReadonlyArray<RegExp> = [
  /\bhong[\s-]+kong\b/i,
  /\bhk[\s-]*sar\b/i,
  /\blantau\b/i,
  /\bsai[\s-]+kung\b/i,
  /\bhk\s*50\b/i,
  /\bhysan\b/i,
  /\bisland[\s-]+hike\b/i,
  /\btai[\s-]+mo[\s-]+shan\b/i,
  /\bmaclehose\b/i,
  /\bpat[\s-]+sin[\s-]+leng\b/i,
  /香港/,
];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function shiftIsoDate(isoDate: string, days: number): string {
  const [year, month, day] = isoDate.split('-').map(Number) as [
    number,
    number,
    number,
  ];
  return new Date(Date.UTC(year, month - 1, day + days))
    .toISOString()
    .slice(0, 10);
}

function decodeAdditionalEntities(value: string): string {
  return value
    .replace(/&mdash;/gi, '—')
    .replace(/&ndash;/gi, '–')
    .replace(/&hellip;/gi, '…')
    .replace(/&lsquo;|&rsquo;/gi, "'")
    .replace(/&ldquo;|&rdquo;/gi, '"')
    .replace(/&middot;/gi, '·');
}

function cleanText(value: string): string {
  return decodeAdditionalEntities(stripHtmlTags(value))
    .replace(/\s+/g, ' ')
    .trim();
}

function htmlToPlainText(html: string): string {
  return cleanText(
    html
      .replace(/<style\b[\s\S]*?<\/style>/gi, ' ')
      .replace(/<script\b[\s\S]*?<\/script>/gi, ' '),
  );
}

const ACTION_ASIA_SOLD_OUT_PATTERN =
  /\b(?:sold\s*out|entries?\s*full|quota\s*full|race\s*is\s*full)\b|已滿額|名額已滿/i;
const ACTION_ASIA_CLOSED_PATTERN =
  /\b(?:registration\s*(?:is\s*)?closed|entr(?:y|ies)\s*(?:is|are)?\s*closed)\b|報名已截止|已截止報名/i;
const ACTION_ASIA_UPCOMING_PATTERN =
  /\b(?:entry\s*starts\s*soon|registration\s*opens?\s*soon|coming\s*soon|opening\s*soon)\b|即將開放報名|即將接受報名/i;
const ACTION_ASIA_REGISTRATION_ANCHOR_TEXT =
  /\b(?:register\s*now|online\s*(?:registration|entry)|sign\s*up\s*now|enter\s*now)\b|立即報名|網上報名/i;

const ACTION_ASIA_EVENTBRITE_HOST_PATTERN =
  /(?:^|\.)eventbrite\.[a-z]{2,}(?:\.[a-z]{2,})?$/;

const ACTION_ASIA_SECTION_BOUNDARY =
  /About\s+This\s+Event|More\s+Events|Share\s+This|<[^>]*\b(?:class|id)\s*=\s*["'][^"']*(?:about-event|more-events|share-this)[^"']*["'][^>]*>/i;

const ACTION_ASIA_HEADER_BOUNDARY = /About\s+This\s+Event|More\s+Events|Share\s+This/i;

function sliceActionAsiaEntryHtml(rawContentHtml: string): string {
  const boundary = rawContentHtml.search(ACTION_ASIA_SECTION_BOUNDARY);
  return boundary === -1 ? rawContentHtml : rawContentHtml.slice(0, boundary);
}

function sliceActionAsiaHeaderText(headerPlainText: string): string {
  const boundary = headerPlainText.search(ACTION_ASIA_HEADER_BOUNDARY);
  return boundary === -1
    ? headerPlainText
    : headerPlainText.slice(0, boundary);
}

function isTimingResultsUrl(url: URL): boolean {
  const host = url.hostname.toLowerCase();
  const isTimingHost =
    host === 'raceresults.com.hk' ||
    host.endsWith('.raceresults.com.hk') ||
    host === 'racetimingsolutions.com' ||
    host.endsWith('.racetimingsolutions.com');
  if (!isTimingHost) {
    return false;
  }
  if (host.startsWith('results.')) {
    return true;
  }
  const path = url.pathname.toLowerCase();
  return /(?:^|\/)(?:results?|leaderboards?|livecoverage)(?:\/|$)/.test(path);
}

function isKnownActionAsiaRegistrationHost(url: URL): boolean {
  const host = url.hostname.toLowerCase();
  const matchesDomain = (domain: string): boolean =>
    host === domain || host.endsWith(`.${domain}`);
  return (
    matchesDomain('active.com') ||
    (matchesDomain('raceresults.com.hk') && !isTimingResultsUrl(url)) ||
    matchesDomain('raceroster.com') ||
    ACTION_ASIA_EVENTBRITE_HOST_PATTERN.test(host) ||
    matchesDomain('regonline.com') ||
    (matchesDomain('racetimingsolutions.com') && !isTimingResultsUrl(url)) ||
    matchesDomain('itsyourrace.com')
  );
}

export function extractActionAsiaRegistration(
  rawContentHtml: string,
  headerPlainText: string,
): RegistrationWindow {
  const entryHtml = sliceActionAsiaEntryHtml(rawContentHtml);
  const rawAnchorPattern = /<a\b([^>]*)>([\s\S]*?)<\/a>/gi;
  const candidateUrls: string[] = [];
  for (const match of entryHtml.matchAll(rawAnchorPattern)) {
    const attrs = match[1] ?? '';
    const visibleText = cleanText(match[2] ?? '');
    const hrefMatch =
      /\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/i.exec(attrs);
    if (hrefMatch === null) {
      continue;
    }
    const rawHref = decodeHtmlEntities(
      hrefMatch[1] ?? hrefMatch[2] ?? hrefMatch[3] ?? '',
    ).trim();
    if (
      rawHref.length === 0 ||
      rawHref.startsWith('#') ||
      /^(?:mailto|javascript|tel):/i.test(rawHref) ||
      !isHttpsUrl(rawHref)
    ) {
      continue;
    }
    let parsed: URL;
    try {
      parsed = new URL(rawHref);
    } catch {
      continue;
    }
    if (isTimingResultsUrl(parsed)) {
      continue;
    }
    if (
      ACTION_ASIA_REGISTRATION_ANCHOR_TEXT.test(visibleText) ||
      isKnownActionAsiaRegistrationHost(parsed)
    ) {
      candidateUrls.push(rawHref);
    }
  }

  const entryText = htmlToPlainText(entryHtml);
  const scopedHeader = sliceActionAsiaHeaderText(headerPlainText);
  const cueText = `${scopedHeader}\n${entryText}`;

  if (ACTION_ASIA_SOLD_OUT_PATTERN.test(cueText)) {
    return { status: 'sold_out' };
  }
  if (ACTION_ASIA_CLOSED_PATTERN.test(cueText)) {
    return { status: 'closed' };
  }
  if (candidateUrls.length > 0) {
    return { status: 'open', url: candidateUrls[0]! };
  }
  if (ACTION_ASIA_UPCOMING_PATTERN.test(cueText)) {
    return { status: 'upcoming' };
  }
  return { status: 'unknown' };
}

function readRenderedField(value: unknown): string {
  if (typeof value === 'string') {
    return value;
  }
  if (isRecord(value) && typeof value.rendered === 'string') {
    return value.rendered;
  }
  return '';
}

function parseMonthName(value: string): number | undefined {
  return MONTH_LOOKUP[value.trim().slice(0, 3).toLowerCase()];
}

interface DateToken {
  index: number;
  end: number;
  startDate: string;
  endDate?: string;
}

function buildRangeEnd(
  startDate: string,
  year: number,
  month: number,
  rawRangeDay: string | undefined,
): string | undefined {
  if (rawRangeDay === undefined) {
    return undefined;
  }
  const parsedEnd = buildIsoDate(year, month, Number(rawRangeDay));
  if (parsedEnd === undefined || parsedEnd < startDate) {
    return undefined;
  }
  return parsedEnd === startDate ? undefined : parsedEnd;
}

function findDateTokens(text: string): DateToken[] {
  const tokens: DateToken[] = [];

  for (const match of text.matchAll(/\b(\d{4})-(\d{2})-(\d{2})\b/g)) {
    const isoDate = buildIsoDate(
      Number(match[1]),
      Number(match[2]),
      Number(match[3]),
    );
    if (isoDate !== undefined) {
      const index = match.index ?? 0;
      tokens.push({
        index,
        end: index + match[0].length,
        startDate: isoDate,
      });
    }
  }

  const dayFirstPattern = new RegExp(
    `\\b(\\d{1,2})(?:st|nd|rd|th)?(?:\\s*-\\s*(\\d{1,2})(?:st|nd|rd|th)?)?\\s+(${MONTH_PATTERN})\\s*,?\\s*(\\d{4})\\b`,
    'gi',
  );
  for (const match of text.matchAll(dayFirstPattern)) {
    const month = parseMonthName(match[3] ?? '');
    if (month === undefined) {
      continue;
    }
    const year = Number(match[4]);
    const startDate = buildIsoDate(year, month, Number(match[1]));
    if (startDate === undefined) {
      continue;
    }
    const endDate = buildRangeEnd(startDate, year, month, match[2]);
    const index = match.index ?? 0;
    tokens.push({
      index,
      end: index + match[0].length,
      startDate,
      ...(endDate !== undefined ? { endDate } : {}),
    });
  }

  const monthFirstPattern = new RegExp(
    `\\b(${MONTH_PATTERN})\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:\\s*-\\s*(\\d{1,2})(?:st|nd|rd|th)?)?\\s*,?\\s*(\\d{4})\\b`,
    'gi',
  );
  for (const match of text.matchAll(monthFirstPattern)) {
    const month = parseMonthName(match[1] ?? '');
    if (month === undefined) {
      continue;
    }
    const year = Number(match[4]);
    const startDate = buildIsoDate(year, month, Number(match[2]));
    if (startDate === undefined) {
      continue;
    }
    const endDate = buildRangeEnd(startDate, year, month, match[3]);
    const index = match.index ?? 0;
    tokens.push({
      index,
      end: index + match[0].length,
      startDate,
      ...(endDate !== undefined ? { endDate } : {}),
    });
  }

  tokens.sort((a, b) => a.index - b.index);
  const nonOverlapping: DateToken[] = [];
  for (const token of tokens) {
    const previous = nonOverlapping[nonOverlapping.length - 1];
    if (previous !== undefined && token.index < previous.end) {
      continue;
    }
    nonOverlapping.push(token);
  }
  return nonOverlapping;
}

function parseActionAsiaDateRange(value: string): ParsedDateRange | undefined {
  const normalized = value.replace(/[\u2013\u2014]/g, '-');
  const tokens = findDateTokens(normalized);
  if (tokens.length === 0) {
    return undefined;
  }
  const first = tokens[0]!;
  let endDate = first.endDate;
  if (endDate === undefined && tokens[1] !== undefined) {
    const between = normalized.slice(first.end, tokens[1].index).trim();
    if (/\bto\b/i.test(between) || /^[-&]$/.test(between)) {
      endDate = tokens[1].startDate;
    }
  }
  if (endDate !== undefined && endDate <= first.startDate) {
    endDate = undefined;
  }
  return {
    startDate: first.startDate,
    ...(endDate !== undefined ? { endDate } : {}),
  };
}

function extractDateField(plainContent: string): string | undefined {
  const match = /Date\s*[:：]\s*/i.exec(plainContent);
  if (match === null) {
    return undefined;
  }
  const rest = plainContent.slice(match.index + match[0].length, match.index + match[0].length + 240);
  const stop =
    /\s*(?:Start Time|Start Location|Distance|Category|Aim|Register now|Event Info|Quota|Share This|活動名稱|起步時間|起點位置|賽程)/i.exec(
      rest,
    );
  return stop === null ? rest : rest.slice(0, stop.index);
}

function extractEventHeader(plainContent: string): string {
  const dateIndex = plainContent.search(/Date\s*[:：]/i);
  const stopIndices = [
    plainContent.search(/About This Event/i),
    plainContent.search(/More Events/i),
    plainContent.search(/Share This/i),
  ].filter((index) => index !== -1);
  if (dateIndex !== -1) {
    const afterDate = stopIndices.filter((index) => index > dateIndex);
    const end =
      afterDate.length > 0
        ? Math.min(...afterDate)
        : Math.min(plainContent.length, dateIndex + 900);
    return plainContent.slice(dateIndex, Math.min(end, dateIndex + 1000));
  }
  const end =
    stopIndices.length > 0 ? Math.min(...stopIndices) : plainContent.length;
  return plainContent.slice(0, Math.min(end, 1200));
}

function formatDistanceLabel(value: number): string {
  return String(Number(value.toFixed(3)));
}

function extractCategories(header: string, plainContent: string): Category[] {
  const source = header.length > 0 ? header : plainContent;
  const distanceMatch =
    /Distance\s*[:：]\s*(.*?)(?=\s*(?:Category|Aim|Register now|Event Info|Quota|Start Time|Start Location|活動名稱|起步時間|起點位置)|$)/i.exec(
      source,
    );
  const segment = distanceMatch?.[1] ?? source.slice(0, 500);
  const cleaned = segment.split(/\bover\b|\(/i)[0] ?? segment;

  const seen = new Map<number, { en: boolean; zh: boolean }>();
  for (const match of cleaned.matchAll(/(\d+(?:\.\d+)?)\s*(km|公里)(?![A-Za-z])/gi)) {
    const value = Number(match[1]);
    if (!Number.isFinite(value) || value <= 0 || value > 500) {
      continue;
    }
    const key = Math.round(value * 1000) / 1000;
    const entry = seen.get(key) ?? { en: false, zh: false };
    if ((match[2] ?? '').toLowerCase() === '公里') {
      entry.zh = true;
    } else {
      entry.en = true;
    }
    seen.set(key, entry);
  }

  const categories: Category[] = [];
  for (const [value, cues] of seen) {
    const label = `${formatDistanceLabel(value)}K`;
    categories.push({
      name: {
        en: label,
        ...(cues.zh ? { 'zh-HK': `${formatDistanceLabel(value)}公里` } : {}),
      },
      distanceKm: value,
    });
  }
  categories.sort(
    (a, b) =>
      (a.distanceKm ?? Number.MAX_SAFE_INTEGER) -
        (b.distanceKm ?? Number.MAX_SAFE_INTEGER) ||
      a.name.en.localeCompare(b.name.en),
  );
  return categories;
}

function inferDiscipline(scopeText: string): 'trail' | 'road' {
  const hasTrailCue =
    /\b(?:trail|trail\s+running|hike|hiking|ultra|mountain|skyrunning|fell\s+running)\b|越野|山徑|山跑|遠足/i.test(
      scopeText,
    );
  const hasRoadCue =
    /\b(?:road\s+(?:race|running|run)|street\s+run(?:ning)?)\b|路跑|道路賽/i.test(
      scopeText,
    );
  return hasRoadCue && !hasTrailCue ? 'road' : 'trail';
}

function normalizePostTitle(rawTitle: string): string {
  return cleanText(rawTitle)
    .replace(/^(?:19|20)\d{2}\s*[-–—]\s*/u, '')
    .trim();
}

export function parseActionAsiaPosts(
  posts: unknown,
  verifiedAt: string,
  options: ActionAsiaParseOptions = {},
): SourceRaceRecord[] {
  if (!Array.isArray(posts)) {
    throw new SourceParseError(
      ACTION_ASIA_SOURCE_ID,
      'Unexpected Action Asia API payload: expected a JSON array of posts',
    );
  }
  const minDate =
    options.minDate ??
    (isValidIsoDate(verifiedAt)
      ? shiftIsoDate(verifiedAt, -MIN_DATE_GRACE_DAYS)
      : undefined);
  if (minDate === undefined || !isValidIsoDate(minDate)) {
    throw new SourceParseError(
      ACTION_ASIA_SOURCE_ID,
      `Invalid minDate option or verifiedAt date: ${String(options.minDate ?? verifiedAt)}`,
    );
  }

  const records: SourceRaceRecord[] = [];
  const usedIds = new Set<string>();

  for (const entry of posts) {
    if (!isRecord(entry)) {
      throw new SourceParseError(
        ACTION_ASIA_SOURCE_ID,
        'Unexpected Action Asia post entry: expected an object',
      );
    }
    const slug = typeof entry.slug === 'string' ? entry.slug.trim() : '';
    const link = typeof entry.link === 'string' ? entry.link.trim() : '';
    const title = normalizePostTitle(readRenderedField(entry.title));
    if (slug.length === 0 || title.length === 0 || !isHttpsUrl(link)) {
      throw new SourceParseError(
        ACTION_ASIA_SOURCE_ID,
        'Malformed Action Asia post entry: missing slug, title, or https link',
      );
    }

    const rawContentHtml = readRenderedField(entry.content);
    const plainContent = htmlToPlainText(
      sliceActionAsiaEntryHtml(rawContentHtml),
    );
    const header = extractEventHeader(plainContent);
    const scopeText = `${slug}\n${title}\n${header}`;

    if (NON_HK_PATTERNS.some((pattern) => pattern.test(scopeText))) {
      continue;
    }
    if (!HK_PATTERNS.some((pattern) => pattern.test(scopeText))) {
      continue;
    }

    const dateField = extractDateField(plainContent);
    let dateRange: ParsedDateRange | undefined;
    if (dateField !== undefined) {
      dateRange = parseActionAsiaDateRange(dateField);
      if (dateRange === undefined) {
        // Explicit but undated Date: fields (e.g. TBA) are skipped rather than guessed.
        continue;
      }
    }
    if (dateRange === undefined) {
      dateRange = parseActionAsiaDateRange(title);
    }
    if (dateRange === undefined) {
      dateRange = parseActionAsiaDateRange(header);
    }
    if (dateRange === undefined) {
      // Undated news/recap posts are skipped rather than fabricated.
      continue;
    }
    if (dateRange.startDate < minDate) {
      continue;
    }

    const categories = extractCategories(header, plainContent);
    const discipline = inferDiscipline(scopeText);
    const rawId = buildRaceId(title, dateRange.startDate);
    const baseId = rawId.startsWith('-')
      ? `${ACTION_ASIA_SOURCE_ID}-${dateRange.startDate}`
      : rawId;
    const id = makeUniqueId(baseId, usedIds);

    const record: SourceRaceRecord = {
      id,
      name: { en: title },
      discipline,
      region: 'hk',
      countryCode: 'HK',
      city: { en: 'Hong Kong', 'zh-HK': '香港' },
      startDate: dateRange.startDate,
      ...(dateRange.endDate !== undefined
        ? { endDate: dateRange.endDate }
        : {}),
      series: [ACTION_ASIA_SERIES],
      categories,
      registration: extractActionAsiaRegistration(rawContentHtml, header),
      officialUrl: link,
      provenance: {
        sources: [ACTION_ASIA_SOURCE_ID],
        lastVerifiedAt: verifiedAt,
        hasManualOverride: false,
      },
    };
    records.push(sourceRaceRecordSchema.parse(record));
  }

  records.sort(
    (a, b) =>
      (a.startDate < b.startDate ? -1 : a.startDate > b.startDate ? 1 : 0) ||
      (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  );
  return records;
}

export async function fetchActionAsiaRaces(
  context: ConnectorContext,
): Promise<SourceRaceRecord[]> {
  const verifiedAt = verificationDate(context);
  const payload = await context.client.getJson<unknown>(ACTION_ASIA_POSTS_URL);
  return parseActionAsiaPosts(payload, verifiedAt);
}

export const actionAsiaConnector = {
  id: 'action-asia' as const,
  displayName: 'Action Asia Events',
  fetchRaces: fetchActionAsiaRaces,
};
