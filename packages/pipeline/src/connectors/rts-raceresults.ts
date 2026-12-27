import { ComplianceBlockedError } from '../http/polite-client';
import {
  isHttpsUrl,
  isValidIsoDate,
  sourceRaceRecordSchema,
  type Category,
  type Discipline,
  type LocalizedText,
  type RegistrationStatus,
  type RegistrationWindow,
  type SourceRaceRecord,
} from '../schema';
import { buildIsoDate } from './dates';
import { SourceParseError } from './errors';
import {
  buildRaceId,
  decodeHtmlEntities,
  makeUniqueId,
  slugify,
} from './text';
import { verificationDate, type ConnectorContext } from './types';

export const RTS_SOURCE_ID = 'rts-raceresults';
export const RTS_DISCOVERY_URL = 'https://www.racetimingsolutions.com/';
export const RACERESULTS_ORIGIN = 'https://www.raceresults.com.hk';
export const DEFAULT_RTS_MAX_EVENTS = 40;
export const RTS_PAST_EVENT_GRACE_DAYS = 30;

export interface RtsParseOptions {
  /** Skip events whose (endDate ?? startDate) is before this ISO date (YYYY-MM-DD). Defaults to verifiedAt - 30 days. */
  minDate?: string;
  /** Shared id set used to disambiguate duplicate race slugs. */
  usedIds?: Set<string>;
}

export interface RtsFetchOptions {
  /** Maximum number of public event overview pages fetched per run. */
  maxEvents?: number;
  /** Skip events ending before this ISO date (YYYY-MM-DD). Defaults to verifiedAt - 30 days. */
  minDate?: string;
  /** Warning sink for individually skipped event pages. */
  warn?: (message: string) => void;
}

interface AnchorData {
  href: string;
  attributes: string;
  className: string;
  label: string;
}

interface DateToken {
  index: number;
  end: number;
  iso: string;
}

const GENERIC_HONG_KONG_LOCATIONS: ReadonlySet<string> = new Set([
  'hong kong',
  'hong kong sar',
  'hong kong sar, china',
  'hong kong, china',
  'hk',
  'hksar',
  '香港',
  '香港特別行政區',
  '中国香港',
]);

const MONTH_LOOKUP: Readonly<Record<string, number>> = {
  january: 1,
  jan: 1,
  february: 2,
  feb: 2,
  march: 3,
  mar: 3,
  april: 4,
  apr: 4,
  may: 5,
  june: 6,
  jun: 6,
  july: 7,
  jul: 7,
  august: 8,
  aug: 8,
  september: 9,
  sept: 9,
  sep: 9,
  october: 10,
  oct: 10,
  november: 11,
  nov: 11,
  december: 12,
  dec: 12,
};

const WEEKDAY_PATTERN =
  /\b(?:monday|mon|tuesday|tues|tue|wednesday|wed|thursday|thurs|thur|thu|friday|fri|saturday|sat|sunday|sun)\b\.?,?/gi;
const CHINESE_WEEKDAY_PATTERN = /(?:星期|週|周)[一二三四五六日天]/g;

const NON_RUNNING_PATTERNS: ReadonlyArray<RegExp> = [
  /\bswim(?:s|ming|mer|mers)?\b/i,
  /\bswimrun\b/i,
  /\bopen[\s-]+water\b/i,
  /\btriathlon\b/i,
  /\baquathlon\b/i,
  /\bduathlon\b/i,
  /\bcycling\b/i,
  /\bcriterium\b/i,
  /\bkayak(?:ing|s)?\b/i,
  /\bcan(?:oe|oeing)\b/i,
  /\bdragon\s+boat\b/i,
  /\bstand[\s-]?up\s+paddle(?:board|boarding)?\b/i,
  /\bSUP\b/,
  /\bpaddle[\s-]?board\b/i,
  /\bpaddl(?:e|ing)\b/i,
  /游泳|渡海泳|水運會|三項鐵人|鐵人三項|鐵人賽|水陸兩項|單車|騎行|龍舟|獨木舟|直立板|槳板|划艇|帆船|滑水/,
];

const TRAIL_PATTERNS: ReadonlyArray<RegExp> = [
  /\btrails?\b/i,
  /\btrailrunning\b/i,
  /\bmountains?\b/i,
  /\bpeaks?\b/i,
  /\bhills?\b/i,
  /\blantau\b/i,
  /\btai\s+mo\s+shan\b/i,
  /\bfour\s+trails\b/i,
  /\bcountry\s+park\b/i,
  /\bultra(?:s|-trail|-marathon|marathon)?\b/i,
  /郊野/,
  /越野/,
  /山/,
  /徑/,
  /四徑/,
];

const SOCIAL_MEDIA_DOMAINS: ReadonlyArray<string> = [
  'facebook.com',
  'fb.com',
  'facebook.net',
  'instagram.com',
  'twitter.com',
  'x.com',
  'youtube.com',
  'youtu.be',
  'linkedin.com',
  'tiktok.com',
  'weibo.com',
  'weibo.cn',
  'whatsapp.com',
  'wa.me',
  't.me',
  'telegram.me',
  'threads.net',
  'line.me',
  'pinterest.com',
  'flickr.com',
  'strava.com',
];

const SOLD_OUT_PATTERN =
  /\bsold[\s-]*out\b|\bfull\b(?!\s*(?:marathons?|races?|courses?|distances?|days?|routes?|sets?|details|info|information|times?|lists?|results?|moon|series|entries|entry|run|trail|road|全馬|馬拉松|賽))/i;
const SOLD_OUT_CJK_PATTERN = /額滿|已滿額|滿額|名額已滿/;
const CLOSED_PATTERN =
  /\bregistration\s+(?:is\s+)?closed\b|\bentr(?:y|ies)\s+(?:is\s+|are\s+)?closed\b|已截止|報名截止(?!\s*(?:日期|時間|日))/i;
const UPCOMING_PATTERN =
  /\bcoming\s+soon\b|\bopening\s+soon\b|即將開放|即將接受報名|快將開放|即將開始報名/i;

const HAN_PATTERN = /\p{Script=Han}/u;
const LATIN_PATTERN = /[A-Za-z]/;
const YEAR_LIKE_TOKEN = /^(?:19|20)\d{2}(?:[/–-](?:\d{2}|(?:19|20)?\d{2}))?$/;
const SAFE_RACE_ID_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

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

function getAttribute(attributes: string, name: string): string {
  const pattern = new RegExp(
    `\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'=<>\\x60]+))`,
    'i',
  );
  const match = pattern.exec(attributes);
  if (match === null) {
    return '';
  }
  return decodeHtmlEntities(match[1] ?? match[2] ?? match[3] ?? '');
}

function parseAnchors(html: string): AnchorData[] {
  const withoutScripts = html
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ');
  const anchors: AnchorData[] = [];
  const anchorPattern = /<a\b([^>]*)>([\s\S]*?)<\/a>/gi;
  for (const match of withoutScripts.matchAll(anchorPattern)) {
    const attributes = match[1] ?? '';
    const href = getAttribute(attributes, 'href').trim();
    if (href.length === 0) {
      continue;
    }
    const className = getAttribute(attributes, 'class');
    anchors.push({
      href,
      attributes,
      className,
      label: stripHtmlDecoded(match[2] ?? ''),
    });
  }
  return anchors;
}

function stripHtmlDecoded(html: string): string {
  return decodeHtmlEntities(html.replace(/<[^>]*>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();
}

function cleanHtmlText(html: string): string {
  return decodeHtmlEntities(
    html
      .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ')
      .replace(/<[^>]*>/g, ' '),
  )
    .replace(/\s+/g, ' ')
    .trim();
}

function htmlFragmentToLines(html: string): string[] {
  const withBreaks = html.replace(/<br\s*\/?>/gi, '\n');
  return decodeHtmlEntities(withBreaks.replace(/<[^>]*>/g, ' '))
    .split(/\n+/)
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .filter((line) => line.length > 0);
}

function htmlToVisibleText(html: string): string {
  return decodeHtmlEntities(
    html
      .replace(/<head\b[^>]*>[\s\S]*?<\/head>/gi, ' ')
      .replace(/<noscript\b[^>]*>[\s\S]*?<\/noscript>/gi, ' ')
      .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ')
      .replace(/<[^>]*>/g, ' '),
  )
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Strictly validates and normalizes a public RaceResults HK event overview URL.
 * Only `https://(www.)?raceresults.com.hk/event/<digits>` is allowed; subpaths,
 * query strings, fragments, credentials, ports, and all other hosts are rejected.
 */
export function normalizeRaceresultsEventUrl(
  raw: string,
  base?: string,
): string | undefined {
  const decoded = decodeHtmlEntities(raw).trim();
  if (decoded.length === 0) {
    return undefined;
  }
  let candidate = decoded;
  if (base !== undefined) {
    try {
      candidate = new URL(decoded, base).toString();
    } catch {
      return undefined;
    }
  }
  const match =
    /^https:\/\/(?:www\.)?raceresults\.com\.hk\/event\/([0-9]+)\/?$/i.exec(
      candidate,
    );
  if (match === null) {
    return undefined;
  }
  return `${RACERESULTS_ORIGIN}/event/${match[1]}`;
}

/**
 * Extracts strictly validated public RaceResults HK event overview URLs from
 * the Race Timing Solutions discovery page in document order, deduplicated.
 */
export function parseRtsDiscoveryHtml(html: string): string[] {
  const eventUrls: string[] = [];
  const seen = new Set<string>();
  for (const anchor of parseAnchors(html)) {
    const normalized = normalizeRaceresultsEventUrl(anchor.href);
    if (normalized === undefined || seen.has(normalized)) {
      continue;
    }
    seen.add(normalized);
    eventUrls.push(normalized);
  }
  if (eventUrls.length === 0) {
    throw new SourceParseError(
      RTS_SOURCE_ID,
      'Unexpected RTS discovery markup: no valid public event links found',
    );
  }
  return eventUrls;
}

function extractHeaderCellHtml(
  html: string,
  icon: string,
): string | undefined {
  const cellPattern =
    /<td\b([^>]*)>([\s\S]*?)<\/td>\s*<td\b([^>]*)>([\s\S]*?)<\/td>/gi;
  const iconPattern = new RegExp(`\\bfa-${icon}\\b`, 'i');
  for (const match of html.matchAll(cellPattern)) {
    const firstClasses = getAttribute(match[1] ?? '', 'class')
      .split(/\s+/)
      .filter((token) => token.length > 0);
    const secondClasses = getAttribute(match[3] ?? '', 'class')
      .split(/\s+/)
      .filter((token) => token.length > 0);
    if (
      !firstClasses.includes('eventpage-header-icon') ||
      !secondClasses.includes('eventpage-header-icontext')
    ) {
      continue;
    }
    if (iconPattern.test(match[2] ?? '')) {
      return match[4] ?? '';
    }
  }
  return undefined;
}

function extractTitle(html: string): string {
  const stripPrefix = (value: string): string =>
    value
      .replace(/^Race\s+Timing\s+Solutions\s*[-–—:]\s*/i, '')
      .trim();

  const titleMatch = /<title\b[^>]*>([\s\S]*?)<\/title>/i.exec(html);
  if (titleMatch !== null) {
    const cleaned = cleanHtmlText(titleMatch[1] ?? '');
    const stripped = stripPrefix(cleaned);
    if (
      stripped.length > 0 &&
      stripped.toLowerCase() !== 'race timing solutions'
    ) {
      return stripped;
    }
  }

  const headingPattern =
    /<div\b[^>]*class\s*=\s*["'][^"']*\bpanel-heading\b[^"']*["'][^>]*>([\s\S]*?)<\/div>/gi;
  for (const match of html.matchAll(headingPattern)) {
    const candidate = stripPrefix(cleanHtmlText(match[1] ?? ''));
    const lower = candidate.toLowerCase();
    if (
      candidate.length === 0 ||
      lower === 'event information' ||
      lower === 'organiser' ||
      lower === 'organizer' ||
      lower === 'facebook' ||
      lower === 'distances'
    ) {
      continue;
    }
    return candidate;
  }

  throw new SourceParseError(
    RTS_SOURCE_ID,
    'Unexpected RaceResults HK event markup: missing event title',
  );
}

function monthNumber(value: string): number | undefined {
  return MONTH_LOOKUP[value.trim().toLowerCase()];
}

function collectDateTokens(
  text: string,
  pattern: RegExp,
  toIso: (match: RegExpExecArray) => string | undefined,
  out: DateToken[],
): void {
  for (const match of text.matchAll(pattern)) {
    const iso = toIso(match);
    if (iso === undefined) {
      continue;
    }
    const index = match.index ?? 0;
    out.push({ index, end: index + match[0].length, iso });
  }
}

function findDateTokens(text: string): DateToken[] {
  const tokens: DateToken[] = [];

  collectDateTokens(
    text,
    /\b(\d{4})-(\d{2})-(\d{2})\b/g,
    (match) =>
      buildIsoDate(Number(match[1]), Number(match[2]), Number(match[3])),
    tokens,
  );

  collectDateTokens(
    text,
    /(\d{4})\s*年\s*(\d{1,2})\s*月\s*(\d{1,2})\s*日/g,
    (match) =>
      buildIsoDate(Number(match[1]), Number(match[2]), Number(match[3])),
    tokens,
  );

  collectDateTokens(
    text,
    /(\d{1,2})(?:st|nd|rd|th)?\s+([A-Za-z]{3,})\s*,?\s+(\d{4})\b/gi,
    (match) => {
      const month = monthNumber(match[2] ?? '');
      return month === undefined
        ? undefined
        : buildIsoDate(Number(match[3]), month, Number(match[1]));
    },
    tokens,
  );

  collectDateTokens(
    text,
    /([A-Za-z]{3,})\s+(\d{1,2})(?:st|nd|rd|th)?\s*,?\s+(\d{4})\b/gi,
    (match) => {
      const month = monthNumber(match[1] ?? '');
      return month === undefined
        ? undefined
        : buildIsoDate(Number(match[3]), month, Number(match[2]));
    },
    tokens,
  );

  tokens.sort((a, b) => a.index - b.index || b.end - a.end);
  const deduped: DateToken[] = [];
  let lastEnd = -1;
  for (const token of tokens) {
    if (token.index < lastEnd) {
      continue;
    }
    deduped.push(token);
    lastEnd = token.end;
  }
  return deduped;
}

function parseDateRangeText(
  raw: string,
): { startDate: string; endDate?: string } | undefined {
  const cleaned = raw.replace(/\s+/g, ' ').trim();
  if (cleaned.length === 0) {
    return undefined;
  }
  const withoutWeekdays = cleaned
    .replace(WEEKDAY_PATTERN, ' ')
    .replace(CHINESE_WEEKDAY_PATTERN, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (withoutWeekdays.length === 0) {
    return undefined;
  }

  const dayFirstRange =
    /(?<![\dA-Za-z])(\d{1,2})(?:st|nd|rd|th)?\s*[-–—~至]\s*(\d{1,2})(?:st|nd|rd|th)?\s+([A-Za-z]{3,})\s*,?\s+(\d{4})\b/i.exec(
      withoutWeekdays,
    );
  if (dayFirstRange !== null) {
    const month = monthNumber(dayFirstRange[3] ?? '');
    if (month !== undefined) {
      const year = Number(dayFirstRange[4]);
      const startDate = buildIsoDate(year, month, Number(dayFirstRange[1]));
      const endDate = buildIsoDate(year, month, Number(dayFirstRange[2]));
      if (
        startDate !== undefined &&
        endDate !== undefined &&
        endDate >= startDate
      ) {
        return endDate === startDate ? { startDate } : { startDate, endDate };
      }
    }
  }

  const monthFirstRange =
    /(?<![\dA-Za-z])([A-Za-z]{3,})\s+(\d{1,2})(?:st|nd|rd|th)?\s*[-–—~至]\s*(\d{1,2})(?:st|nd|rd|th)?\s*,?\s+(\d{4})\b/i.exec(
      withoutWeekdays,
    );
  if (monthFirstRange !== null) {
    const month = monthNumber(monthFirstRange[1] ?? '');
    if (month !== undefined) {
      const year = Number(monthFirstRange[4]);
      const startDate = buildIsoDate(year, month, Number(monthFirstRange[2]));
      const endDate = buildIsoDate(year, month, Number(monthFirstRange[3]));
      if (
        startDate !== undefined &&
        endDate !== undefined &&
        endDate >= startDate
      ) {
        return endDate === startDate ? { startDate } : { startDate, endDate };
      }
    }
  }

  const chineseRange =
    /(?<!\d)(\d{4})\s*年\s*(\d{1,2})\s*月\s*(\d{1,2})\s*日?\s*[-–—~至]\s*(\d{1,2})\s*日/.exec(
      withoutWeekdays,
    );
  if (chineseRange !== null) {
    const year = Number(chineseRange[1]);
    const month = Number(chineseRange[2]);
    const startDate = buildIsoDate(year, month, Number(chineseRange[3]));
    const endDate = buildIsoDate(year, month, Number(chineseRange[4]));
    if (
      startDate !== undefined &&
      endDate !== undefined &&
      endDate >= startDate
    ) {
      return endDate === startDate ? { startDate } : { startDate, endDate };
    }
  }

  const tokens = findDateTokens(withoutWeekdays);
  if (tokens.length === 0) {
    return undefined;
  }
  const first = tokens[0]!;
  if (tokens.length === 1) {
    return { startDate: first.iso };
  }
  const second = tokens[1]!;
  const separator = withoutWeekdays.slice(first.end, second.index).trim();
  if (
    /^(?:[-–—~]|to|至|到)$/i.test(separator) &&
    second.iso >= first.iso
  ) {
    return second.iso === first.iso
      ? { startDate: first.iso }
      : { startDate: first.iso, endDate: second.iso };
  }
  return { startDate: first.iso };
}

function parseClosingDate(visibleText: string): string | undefined {
  const labelPatterns: ReadonlyArray<RegExp> = [
    /(?:截止報名日期|報名截止日期)\s*[:：]?\s*/g,
    /Registration\s*(?:deadline|closes?)\b\s*[:：]?\s*/gi,
  ];
  const candidates: Array<{ index: number; date: string }> = [];
  for (const pattern of labelPatterns) {
    for (const match of visibleText.matchAll(pattern)) {
      const start = (match.index ?? 0) + match[0].length;
      const slice = visibleText.slice(start, start + 60);
      const date = findDateTokens(slice)[0]?.iso;
      if (date !== undefined) {
        candidates.push({ index: match.index ?? 0, date });
      }
    }
  }
  candidates.sort((a, b) => a.index - b.index);
  return candidates[0]?.date;
}

function isRegistrationCtaHref(href: string, eventId: string): boolean {
  const trimmed = decodeHtmlEntities(href).trim();
  if (trimmed.length === 0 || trimmed.startsWith('#')) {
    return false;
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed, `${RACERESULTS_ORIGIN}/event/${eventId}`);
  } catch {
    return false;
  }
  if (parsed.protocol !== 'https:') {
    return false;
  }
  const host = parsed.hostname.toLowerCase();
  if (host !== 'raceresults.com.hk' && host !== 'www.raceresults.com.hk') {
    return false;
  }
  const match = /^\/event\/([0-9]+)\/registration\/?$/.exec(parsed.pathname);
  return match !== null && match[1] === eventId;
}

function hasActiveRegistrationCta(html: string, eventId: string): boolean {
  for (const anchor of parseAnchors(html)) {
    if (!isRegistrationCtaHref(anchor.href, eventId)) {
      continue;
    }
    if (
      /\bdisabled\b/i.test(anchor.className) ||
      /\baria-disabled\s*=\s*["']?true/i.test(anchor.attributes)
    ) {
      continue;
    }
    if (
      /\bsold[\s-]*out\b|\bfull\b|\bclosed\b|額滿|已滿額|已截止|報名截止/i.test(
        anchor.label,
      )
    ) {
      continue;
    }
    if (
      /\bbtn-success\b/i.test(anchor.className) ||
      /\bregister(?:\s+now)?\b|開始登記|立即登記|報名/i.test(anchor.label)
    ) {
      return true;
    }
  }
  return false;
}

function extractStatusCorpus(html: string): string {
  let withoutChrome = html
    .replace(/<head\b[^>]*>[\s\S]*?<\/head>/gi, ' ')
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ');

  const descriptionStart =
    /<div\b[^>]*class\s*=\s*["'][^"']*eventDescriptionText[^"']*["'][^>]*>/i.exec(
      withoutChrome,
    );
  if (descriptionStart !== null) {
    const afterStart = withoutChrome.slice(
      descriptionStart.index + descriptionStart[0].length,
    );
    const descriptionEnd =
      /<div\b[^>]*class\s*=\s*["'][^"']*\bcol-md-4\b[^"']*["'][^>]*>/i.exec(
        afterStart,
      );
    if (descriptionEnd !== null) {
      withoutChrome =
        withoutChrome.slice(0, descriptionStart.index) +
        ' ' +
        afterStart.slice(descriptionEnd.index);
    }
  }

  withoutChrome = withoutChrome.replace(
    /<h1\b[^>]*>[\s\S]*?<\/h1>/gi,
    ' ',
  );
  return stripHtmlDecoded(withoutChrome);
}

function detectExplicitStatus(statusText: string): RegistrationStatus {
  if (
    SOLD_OUT_PATTERN.test(statusText) ||
    SOLD_OUT_CJK_PATTERN.test(statusText)
  ) {
    return 'sold_out';
  }
  if (CLOSED_PATTERN.test(statusText)) {
    return 'closed';
  }
  if (UPCOMING_PATTERN.test(statusText)) {
    return 'upcoming';
  }
  return 'unknown';
}

function isAllowedOfficialUrl(candidate: string): boolean {
  const trimmed = candidate.trim();
  if (!isHttpsUrl(trimmed)) {
    return false;
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return false;
  }
  if (parsed.protocol !== 'https:') {
    return false;
  }
  const host = parsed.hostname.toLowerCase();
  if (host === 'raceresults.com.hk' || host.endsWith('.raceresults.com.hk')) {
    return false;
  }
  if (
    host === 'racetimingsolutions.com' ||
    host.endsWith('.racetimingsolutions.com')
  ) {
    return false;
  }
  const bareHost = host.replace(/^www\./, '');
  return !SOCIAL_MEDIA_DOMAINS.some(
    (domain) => bareHost === domain || bareHost.endsWith(`.${domain}`),
  );
}

function extractOfficialUrl(html: string): string | undefined {
  for (const anchor of parseAnchors(html)) {
    if (
      !/\b(?:official|event)\s+web(?:site|iste)\b/i.test(anchor.label) &&
      !/(?:官方網站|官方網頁|活動官網|賽事官網)/.test(anchor.label)
    ) {
      continue;
    }
    if (isAllowedOfficialUrl(anchor.href)) {
      return anchor.href;
    }
  }

  const labelAnchorPattern =
    /(?:活動官網|官方網站|官方網頁)\s*[:：]?\s*(?:<[^>]*>\s*)*<a\b([^>]*)>/gi;
  for (const match of html.matchAll(labelAnchorPattern)) {
    const href = getAttribute(match[1] ?? '', 'href').trim();
    if (isAllowedOfficialUrl(href)) {
      return href;
    }
  }

  const visible = htmlToVisibleText(html);
  const plainTextPattern =
    /(?:活動官網|官方網站|官方網頁)\s*[:：]\s*(https:\/\/[^\s<>"'，。；;）)]+)/i;
  const plainMatch = plainTextPattern.exec(visible);
  if (plainMatch !== null) {
    const candidate = (plainMatch[1] ?? '').replace(/[.,，。；;）)]+$/g, '');
    if (isAllowedOfficialUrl(candidate)) {
      return candidate;
    }
  }
  return undefined;
}

function isGenericHongKongLocation(value: string): boolean {
  const normalized = value
    .toLowerCase()
    .replace(/[.,，。]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (normalized.length === 0) {
    return true;
  }
  if (GENERIC_HONG_KONG_LOCATIONS.has(normalized)) {
    return true;
  }
  return (
    /^hong kong(?: sar)?(?: china)?$/.test(normalized) ||
    /^(?:hk|hksar|香港|香港特別行政區)$/.test(normalized)
  );
}

function cleanBilingualSegment(parts: readonly string[]): string {
  return parts
    .join(' ')
    .replace(/\s+/g, ' ')
    .replace(/^[\s\-–—:：/|,，.·;；]+|[\s\-–—:：/|,，.·;；]+$/g, '')
    .trim();
}

function splitBilingualText(raw: string): LocalizedText {
  const cleaned = raw.replace(/\s+/g, ' ').trim();
  if (!HAN_PATTERN.test(cleaned)) {
    return { en: cleaned };
  }

  const enParts: string[] = [];
  const zhParts: string[] = [];
  const tokens = cleaned.split(/\s+/).filter((token) => token.length > 0);

  for (const token of tokens) {
    const hasHan = HAN_PATTERN.test(token);
    const hasLatin = LATIN_PATTERN.test(token);
    if (hasHan && hasLatin) {
      const runs = token.match(/[\p{Script=Han}]+(?:[0-9０-９]+)?|[^\p{Script=Han}]+/gu) ?? [
        token,
      ];
      for (const run of runs) {
        if (HAN_PATTERN.test(run)) {
          zhParts.push(run);
        } else if (LATIN_PATTERN.test(run) || /[0-9０-９]/.test(run)) {
          enParts.push(run);
        }
      }
      continue;
    }
    if (hasHan) {
      zhParts.push(token);
      continue;
    }
    if (hasLatin) {
      enParts.push(token);
      continue;
    }
    if (YEAR_LIKE_TOKEN.test(token)) {
      enParts.push(token);
      zhParts.push(token);
    } else if (/[0-9０-９]/.test(token)) {
      enParts.push(token);
    }
  }

  const enCandidate = cleanBilingualSegment(enParts);
  const zhCandidate = cleanBilingualSegment(zhParts);
  const en =
    LATIN_PATTERN.test(enCandidate) && enCandidate.length > 0
      ? enCandidate
      : cleaned;
  const zhHk = zhCandidate.length > 0 ? zhCandidate : cleaned;
  return { en, 'zh-HK': zhHk };
}

function extractVenue(html: string): LocalizedText | undefined {
  const cellHtml = extractHeaderCellHtml(html, 'map-marker');
  if (cellHtml === undefined) {
    return undefined;
  }
  const lines = htmlFragmentToLines(cellHtml).filter(
    (line) => !isGenericHongKongLocation(line),
  );
  let combined = lines.join(' ').trim();
  combined = combined.replace(/\s+(?:Hong Kong|香港)$/i, '').trim();
  if (combined.length === 0 || isGenericHongKongLocation(combined)) {
    return undefined;
  }
  return splitBilingualText(combined);
}

function parseCategories(html: string): Category[] {
  const cellHtml = extractHeaderCellHtml(html, 'road');
  if (cellHtml === undefined) {
    return [];
  }
  const text = cleanHtmlText(cellHtml);
  if (text.length === 0) {
    return [];
  }
  const categories: Category[] = [];
  const seen = new Set<number>();
  const distancePattern = /(\d+(?:\.\d+)?)\s*(?:km|公里|k)(?![A-Za-z])/gi;
  for (const match of text.matchAll(distancePattern)) {
    const rawNumber = match[1];
    if (rawNumber === undefined) {
      continue;
    }
    const distanceKm = Number(rawNumber);
    if (
      !Number.isFinite(distanceKm) ||
      distanceKm <= 0 ||
      seen.has(distanceKm)
    ) {
      continue;
    }
    seen.add(distanceKm);
    categories.push({
      name: { en: `${String(distanceKm)}K` },
      distanceKm,
    });
  }
  categories.sort(
    (a, b) =>
      (a.distanceKm ?? 0) - (b.distanceKm ?? 0) ||
      a.name.en.localeCompare(b.name.en),
  );
  return categories;
}

function inferDiscipline(text: string): Discipline {
  return TRAIL_PATTERNS.some((pattern) => pattern.test(text))
    ? 'trail'
    : 'road';
}

function buildFallbackBaseId(eventId: string): string {
  const safeSlug = slugify(`rts raceresults ${eventId}`);
  return safeSlug.length > 0 ? safeSlug : `rts-raceresults-${eventId}`;
}

/**
 * Parses a public RaceResults HK event overview page into a validated source
 * race record. Returns `null` for non-running sports, undated events, and
 * events outside the past-event grace window.
 */
export function parseRaceresultsEventHtml(
  html: string,
  eventUrl: string,
  verifiedAt: string,
  options: RtsParseOptions = {},
): SourceRaceRecord | null {
  const canonicalEventUrl = normalizeRaceresultsEventUrl(eventUrl);
  if (canonicalEventUrl === undefined) {
    throw new SourceParseError(
      RTS_SOURCE_ID,
      `Invalid RaceResults HK event URL: ${eventUrl}`,
    );
  }
  const eventIdMatch = /\/event\/([0-9]+)$/.exec(canonicalEventUrl);
  const eventId = eventIdMatch?.[1];
  if (eventId === undefined) {
    throw new SourceParseError(
      RTS_SOURCE_ID,
      `Invalid RaceResults HK event URL: ${eventUrl}`,
    );
  }

  const minDate =
    options.minDate ??
    (isValidIsoDate(verifiedAt)
      ? shiftIsoDate(verifiedAt, -RTS_PAST_EVENT_GRACE_DAYS)
      : undefined);
  if (minDate === undefined || !isValidIsoDate(minDate)) {
    throw new SourceParseError(
      RTS_SOURCE_ID,
      `Invalid minDate option or verifiedAt date: ${String(
        options.minDate ?? verifiedAt,
      )}`,
    );
  }

  const rawTitle = extractTitle(html);
  const pageText = htmlToVisibleText(html);
  const scopeText = `${rawTitle}\n${pageText}`;
  if (NON_RUNNING_PATTERNS.some((pattern) => pattern.test(scopeText))) {
    return null;
  }

  const dateCellHtml = extractHeaderCellHtml(html, 'calendar');
  if (dateCellHtml === undefined) {
    return null;
  }
  const dateRange = parseDateRangeText(cleanHtmlText(dateCellHtml));
  if (dateRange === undefined) {
    return null;
  }
  const effectiveEnd = dateRange.endDate ?? dateRange.startDate;
  if (effectiveEnd < minDate) {
    return null;
  }

  const name = splitBilingualText(rawTitle);
  const venue = extractVenue(html);
  const categories = parseCategories(html);
  const discipline = inferDiscipline(
    `${scopeText}\n${venue?.en ?? ''}\n${venue?.['zh-HK'] ?? ''}`,
  );
  const officialUrl = extractOfficialUrl(html) ?? canonicalEventUrl;

  const activeCta = hasActiveRegistrationCta(html, eventId);
  const closesAt = parseClosingDate(pageText);
  let status: RegistrationStatus;
  if (activeCta) {
    status = 'open';
  } else {
    status = detectExplicitStatus(extractStatusCorpus(html));
    if (closesAt !== undefined && closesAt < verifiedAt) {
      status = 'closed';
    }
  }
  const registration: RegistrationWindow = {
    status,
    ...(closesAt !== undefined ? { closesAt } : {}),
    ...(activeCta ? { url: canonicalEventUrl } : {}),
  };

  const baseId = buildRaceId(name.en, dateRange.startDate);
  const safeBaseId = SAFE_RACE_ID_PATTERN.test(baseId)
    ? baseId
    : buildFallbackBaseId(eventId);
  const usedIds = options.usedIds ?? new Set<string>();
  const id = makeUniqueId(safeBaseId, usedIds);

  const record: SourceRaceRecord = {
    id,
    name,
    discipline,
    region: 'hk',
    countryCode: 'HK',
    city: { en: 'Hong Kong', 'zh-HK': '香港' },
    ...(venue !== undefined ? { venue } : {}),
    startDate: dateRange.startDate,
    ...(dateRange.endDate !== undefined &&
    dateRange.endDate > dateRange.startDate
      ? { endDate: dateRange.endDate }
      : {}),
    series: [],
    categories,
    registration,
    officialUrl,
    provenance: {
      sources: [RTS_SOURCE_ID],
      lastVerifiedAt: verifiedAt,
      hasManualOverride: false,
    },
  };
  return sourceRaceRecordSchema.parse(record);
}

export async function fetchRtsRaceresultsRaces(
  context: ConnectorContext,
  options: RtsFetchOptions = {},
): Promise<SourceRaceRecord[]> {
  const verifiedAt = verificationDate(context);
  const maxEvents = options.maxEvents ?? DEFAULT_RTS_MAX_EVENTS;
  if (!Number.isInteger(maxEvents) || maxEvents <= 0) {
    throw new Error('RTS RaceResults maxEvents must be a positive integer');
  }
  const minDate =
    options.minDate ??
    shiftIsoDate(verifiedAt, -RTS_PAST_EVENT_GRACE_DAYS);
  if (!isValidIsoDate(minDate)) {
    throw new Error('RTS RaceResults minDate must be a valid ISO date (YYYY-MM-DD)');
  }
  const warn = options.warn ?? ((message: string) => console.warn(message));

  const discoveryResponse = await context.client.get(RTS_DISCOVERY_URL);
  const eventUrls = parseRtsDiscoveryHtml(discoveryResponse.body);
  const selectedUrls = eventUrls.slice(0, maxEvents);
  const records: SourceRaceRecord[] = [];
  const usedIds = new Set<string>();

  for (const url of selectedUrls) {
    try {
      const response = await context.client.get(url);
      const record = parseRaceresultsEventHtml(
        response.body,
        url,
        verifiedAt,
        { minDate, usedIds },
      );
      if (record !== null) {
        records.push(record);
      }
    } catch (error) {
      if (error instanceof ComplianceBlockedError) {
        throw error;
      }
      const detail = error instanceof Error ? error.message : String(error);
      warn(`Warning: rts-raceresults skipped event page ${url}: ${detail}`);
    }
  }

  records.sort(
    (a, b) =>
      (a.startDate < b.startDate ? -1 : a.startDate > b.startDate ? 1 : 0) ||
      (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  );
  return records.map((record) => sourceRaceRecordSchema.parse(record));
}

export const rtsRaceresultsConnector = {
  id: 'rts-raceresults' as const,
  displayName: 'Race Timing Solutions / RaceResults HK',
  fetchRaces: fetchRtsRaceresultsRaces,
};
