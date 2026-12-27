import { ComplianceBlockedError } from '../http/polite-client';
import {
  isHttpsUrl,
  isValidIsoDate,
  sourceRaceRecordSchema,
  type Category,
  type Discipline,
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
  stripHtmlTags,
} from './text';
import { verificationDate, type ConnectorContext } from './types';

export const AVOHK_SOURCE_ID = 'avohk';
export const AVOHK_RACES_URL =
  'https://avohk.org/index.php/category/avohk-races/';
export const AVOHK_SERIES = 'avohk';
export const DEFAULT_AVOHK_MAX_POSTS = 10;
export const AVOHK_PAST_RACE_GRACE_DAYS = 30;

export interface AvohkListingEntry {
  url: string;
  title: string;
}

export interface AvohkParseOptions {
  /** Inclusive ISO date cutoff; defaults to verifiedAt - 30 days. */
  minDate?: string;
}

export interface AvohkFetchOptions {
  /** Maximum number of non-result candidate posts fetched per run. */
  maxPosts?: number;
  /** Inclusive ISO date cutoff; defaults to today - 30 days. */
  minDate?: string;
  /** Warning sink for individually skipped post pages. */
  warn?: (message: string) => void;
}

interface ParsedDateRange {
  startDate: string;
  endDate?: string;
}

interface DateToken {
  index: number;
  end: number;
  startDate: string;
  endDate?: string;
}

interface AnchorLink {
  href: string;
  label: string;
  context: string;
}

const MONTH_LOOKUP: Readonly<Record<string, number>> = {
  jan: 1,
  january: 1,
  feb: 2,
  february: 2,
  mar: 3,
  march: 3,
  apr: 4,
  april: 4,
  may: 5,
  jun: 6,
  june: 6,
  jul: 7,
  july: 7,
  aug: 8,
  august: 8,
  sep: 9,
  sept: 9,
  september: 9,
  oct: 10,
  october: 10,
  nov: 11,
  november: 11,
  dec: 12,
  december: 12,
};

const MONTH_PATTERN =
  '(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';
const WEEKDAY_PATTERN =
  '(?:sun(?:day)?|mon(?:day)?|tue(?:sday)?|wed(?:nesday)?|thu(?:rsday)?|fri(?:day)?|sat(?:urday)?)';
const ORDINAL_PATTERN = '(?:st|nd|rd|th)?';
const WEEKDAY_PREFIX = `(?:${WEEKDAY_PATTERN}\\.?,?\\s+)?`;

const EXCLUDED_POST_PATTERNS: ReadonlyArray<RegExp> = [
  /\bresults?\b/i,
  /\bpictures?\b/i,
  /\bphotos?\b/i,
  /\bgallery\b/i,
  /\brace[-_\s]?reports?\b/i,
  /\brecap\b/i,
  /\bagm\b/i,
  /\bannual\s+general\s+meeting\b/i,
  /\bcommittee\b/i,
  /\bswimming\b/i,
  /\b(?:triathlon|aquathlon)\b/i,
];

const OVERSEAS_PATTERNS: ReadonlyArray<RegExp> = [
  /\basia\s+masters\b/i,
  /\bhuangshan\b/i,
  /\btaiwan\b/i,
  /\btaipei\b/i,
  /\bjapan\b/i,
  /\btokyo\b/i,
  /\bosaka\b/i,
  /\bkyoto\b/i,
  /\bkorea\b/i,
  /\bseoul\b/i,
  /\bsingapore\b/i,
  /\bmalaysia\b/i,
  /\bthailand\b/i,
  /\bbangkok\b/i,
  /\bvietnam\b/i,
  /\bphilippines\b/i,
  /\bnepal\b/i,
  /\baustralia\b/i,
  /\bnew\s+zealand\b/i,
  /台灣|台北|日本|東京|韓國|首爾|新加坡|馬來西亞|泰國|菲律賓|越南|澳洲|紐西蘭/,
];

const KNOWN_HK_VENUES: ReadonlyArray<{ pattern: RegExp; name: string }> = [
  { pattern: /\bsai\s+kung\s+country\s+park\b/i, name: 'Sai Kung Country Park' },
  { pattern: /\bsai\s+kung\b/i, name: 'Sai Kung' },
  { pattern: /\bbowen\s+road\b/i, name: 'Bowen Road' },
  { pattern: /\bshing\s+mun\s+reservoir\b/i, name: 'Shing Mun Reservoir' },
  { pattern: /\btai\s+tam\s+tuk\s+reservoir\b/i, name: 'Tai Tam Tuk Reservoir' },
  { pattern: /\btai\s+tam\s+reservoir\b/i, name: 'Tai Tam Reservoir' },
  { pattern: /\baberdeen\s+reservoir\b/i, name: 'Aberdeen Reservoir' },
  { pattern: /\bpok\s+fu\s+lam\s+reservoir\b/i, name: 'Pok Fu Lam Reservoir' },
  {
    pattern: /\bwong\s+nai\s+chung\s+reservoir\b/i,
    name: 'Wong Nai Chung Reservoir',
  },
  { pattern: /black['’]?s\s+link\b/i, name: "Black's Link" },
  { pattern: /\bsouth\s+bay\b/i, name: 'South Bay' },
  { pattern: /\bwan\s+chai\s+gap\b/i, name: 'Wan Chai Gap' },
  { pattern: /\btai\s+tam\s+country\s+park\b/i, name: 'Tai Tam Country Park' },
  { pattern: /\btai\s+mo\s+shan\b/i, name: 'Tai Mo Shan' },
  { pattern: /\bhappy\s+valley\b/i, name: 'Happy Valley' },
];

const STATUS_SUFFIX_PATTERNS: ReadonlyArray<RegExp> = [
  /\s*[–—-]\s*(?:online\s+entr(?:y|ies)\s+(?:is\s+|are\s+)?(?:now\s+)?(?:live|open|closed|full)|online\s+registration\s+(?:is\s+)?(?:now\s+)?(?:live|open|closed)|entry\s+(?:is\s+)?(?:now\s+)?(?:open|closed|full)|entries\s+(?:are\s+)?(?:now\s+)?(?:open|closed|full)|registration\s+(?:is\s+)?(?:now\s+)?(?:open|closed)|sign\s*up\s+now|register\s+now|entry\s+list\s+available|sold\s*out|quota\s+full|opening\s+soon|coming\s+soon|\d+\s*year\s+masters\s+age\s+groups|masters\s+age\s+groups)\s*[.!?]?\s*$/i,
  /\s*:\s*(?:\d+\s*year\s+masters\s+age\s+groups|masters\s+age\s+groups|entry\s+list(?:\s+available)?|online\s+entry(?:\s+is\s+(?:live|open))?|sign\s*up\s+now)\s*[.!?]?\s*$/i,
];

const SOLD_OUT_CUE =
  /\b(?:sold\s*out|entries\s+(?:are\s+)?(?:now\s+)?full|entry\s+(?:is\s+)?(?:now\s+)?full|quota\s+(?:is\s+)?(?:now\s+)?full|fully\s+subscribed)\b/i;
const CLOSED_CUE =
  /\b(?:entry\s+(?:(?:is|has)\s+)?(?:now\s+)?closed|entries\s+(?:(?:are|have)\s+)?(?:now\s+)?closed|registration\s+(?:(?:is|has)\s+)?(?:now\s+)?closed)\b/i;
const OPEN_CUE =
  /\b(?:online\s+entr(?:y|ies)\s+(?:is\s+|are\s+)?(?:now\s+)?(?:live|open)|online\s+registration\s+(?:is\s+)?(?:now\s+)?(?:live|open)|entry\s+(?:is\s+)?(?:now\s+)?open|entries\s+(?:are\s+)?(?:now\s+)?open|registration\s+(?:is\s+)?(?:now\s+)?open|sign\s*up\s+now|register\s+now)\b(?!\s+soon)/i;
const UPCOMING_CUE =
  /\b(?:opening\s+soon|coming\s+soon|entries\s+open\s+soon|registration\s+opens?\s+soon|entry\s+opens?\s+soon)\b/i;

const REGISTRATION_LABEL_PATTERN =
  /\b(?:online\s+registration|registration|register|entry|entries|sign\s*up)\b/i;
const GENERIC_LINK_LABEL_PATTERN = /^(?:click\s+here|here)$/i;
const EXCLUDED_LINK_LABEL_PATTERN =
  /\b(?:results?|photos?|pictures?|gallery|entry\s+list|list|map|information|details|read|more)\b/i;
const REGISTRATION_CONTEXT_PATTERN =
  /\b(?:online\s+registration|online\s+entry|registration|register|sign\s*up|enter\s+now|entries|entry)\b/i;
const NON_REGISTRATION_CONTEXT_PATTERN =
  /\b(?:map|route|course|results?|entry\s+list|information|photos?|pictures?|schedule|rules)\b/i;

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
    .replace(/&lsquo;/gi, '‘')
    .replace(/&rsquo;|&apos;/gi, '’')
    .replace(/&ldquo;/gi, '“')
    .replace(/&rdquo;/gi, '”')
    .replace(/&middot;/gi, '·')
    .replace(/&nbsp;/gi, ' ');
}

function cleanText(value: string): string {
  return decodeAdditionalEntities(stripHtmlTags(value))
    .replace(/\s+/g, ' ')
    .trim();
}

function decodeUrlForMatching(url: string): string {
  let decoded: string;
  try {
    decoded = decodeURIComponent(url);
  } catch {
    decoded = url;
  }
  return decoded.replace(/[-_/]+/g, ' ');
}

function hasClass(openTag: string, className: string): boolean {
  const match =
    /\bclass\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(openTag);
  if (match === null) {
    return false;
  }
  const classes = (match[1] ?? match[2] ?? match[3] ?? '').split(/\s+/);
  return classes.includes(className);
}

function hasId(openTag: string, id: string): boolean {
  const match =
    /\bid\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(openTag);
  if (match === null) {
    return false;
  }
  return (match[1] ?? match[2] ?? match[3] ?? '') === id;
}

interface BalancedElementRange {
  start: number;
  end: number;
  inner: string;
}

function findBalancedElement(
  html: string,
  tagName: string,
  predicate: (openTag: string) => boolean,
): BalancedElementRange | undefined {
  const openPattern = new RegExp(`<${tagName}\\b[^>]*>`, 'gi');
  let opening: RegExpExecArray | null;
  while ((opening = openPattern.exec(html)) !== null) {
    if (!predicate(opening[0])) {
      continue;
    }
    const contentStart = opening.index + opening[0].length;
    const tokenPattern = new RegExp(
      `<${tagName}\\b[^>]*>|<\\/${tagName}\\s*>`,
      'gi',
    );
    tokenPattern.lastIndex = contentStart;
    let depth = 1;
    let token: RegExpExecArray | null;
    while ((token = tokenPattern.exec(html)) !== null) {
      if (token[0].startsWith('</')) {
        depth -= 1;
        if (depth === 0) {
          return {
            start: opening.index,
            end: token.index + token[0].length,
            inner: html.slice(contentStart, token.index),
          };
        }
      } else {
        depth += 1;
      }
    }
    return {
      start: opening.index,
      end: html.length,
      inner: html.slice(contentStart),
    };
  }
  return undefined;
}

function extractBalancedElement(
  html: string,
  tagName: string,
  predicate: (openTag: string) => boolean,
): string | undefined {
  return findBalancedElement(html, tagName, predicate)?.inner;
}

function removeBalancedElements(
  html: string,
  tagName: string,
  predicate: (openTag: string) => boolean,
): string {
  let result = html;
  let range = findBalancedElement(result, tagName, predicate);
  while (range !== undefined) {
    result = `${result.slice(0, range.start)} ${result.slice(range.end)}`;
    range = findBalancedElement(result, tagName, predicate);
  }
  return result;
}

/**
 * Validates and normalizes a public AVOHK post URL.
 * Only https avohk.org / www.avohk.org post paths are allowed; uploads, PDFs,
 * login/wp-admin paths, archives, and off-site links are rejected.
 */
export function normalizeAvohkPostUrl(raw: string): string | undefined {
  const decoded = decodeHtmlEntities(raw).trim();
  if (decoded.length === 0) {
    return undefined;
  }
  let parsed: URL;
  try {
    parsed = new URL(decoded);
  } catch {
    return undefined;
  }
  if (
    parsed.protocol !== 'https:' ||
    parsed.port !== '' ||
    parsed.username !== '' ||
    parsed.password !== ''
  ) {
    return undefined;
  }
  const hostname = parsed.hostname.toLowerCase();
  if (hostname !== 'avohk.org' && hostname !== 'www.avohk.org') {
    return undefined;
  }
  const rawPathname = parsed.pathname;
  let decodedPathname: string;
  try {
    decodedPathname = decodeURIComponent(rawPathname);
  } catch {
    decodedPathname = rawPathname;
  }
  const lower = decodedPathname.toLowerCase();
  if (rawPathname.length === 0 || rawPathname === '/') {
    return undefined;
  }
  if (/^\/index\.php\/?$/i.test(lower)) {
    return undefined;
  }
  if (
    /\.(?:pdf|jpe?g|png|gif|webp|svg|zip|rar|7z|docx?|xlsx?|pptx?|csv|txt)$/i.test(
      lower,
    )
  ) {
    return undefined;
  }
  if (
    /(?:^|\/)wp-admin(?:\/|$)/.test(lower) ||
    /(?:^|\/)wp-login(?:\.php)?(?:\/|$)/.test(lower) ||
    /(?:^|\/)wp-content(?:\/|$)/.test(lower) ||
    /(?:^|\/)wp-includes(?:\/|$)/.test(lower) ||
    /(?:^|\/)wp-json(?:\/|$)/.test(lower) ||
    /(?:^|\/)uploads(?:\/|$)/.test(lower) ||
    /(?:^|\/)(?:login|signin)(?:\/|$)/.test(lower) ||
    /(?:^|\/)(?:category|tag|tagged|author|feed|search)(?:\/|$)/.test(lower)
  ) {
    return undefined;
  }
  return `https://avohk.org${rawPathname}`;
}

function hasOverseasCue(text: string): boolean {
  const stripped = text
    .replace(/\bchina\s+coast\b/gi, ' ')
    .replace(/\bhong\s+kong,?\s+china\b/gi, ' hong kong ');
  if (OVERSEAS_PATTERNS.some((pattern) => pattern.test(stripped))) {
    return true;
  }
  if (/\bchina\b/i.test(stripped)) {
    return true;
  }
  return /中國(?!海岸)/.test(stripped);
}

function hasHongKongCue(text: string): boolean {
  if (
    /\bhong[\s-]+kong\b/i.test(text) ||
    /\bchina\s+coast\b/i.test(text) ||
    /\bavohk\b/i.test(text) ||
    /香港/.test(text)
  ) {
    return true;
  }
  return KNOWN_HK_VENUES.some((venue) => venue.pattern.test(text));
}

function isExcludedPost(
  title: string,
  url: string,
  bodyText?: string,
): boolean {
  const urlText = decodeUrlForMatching(url);
  const titleUrl = `${title}\n${urlText}`;
  if (EXCLUDED_POST_PATTERNS.some((pattern) => pattern.test(titleUrl))) {
    return true;
  }
  if (hasOverseasCue(titleUrl)) {
    return true;
  }
  if (bodyText !== undefined) {
    const hasHkCue =
      hasHongKongCue(title) ||
      extractAvohkVenue(`${title}\n${bodyText}`) !== undefined;
    if (!hasHkCue && hasOverseasCue(bodyText)) {
      return true;
    }
    if (/\bswimming\b/i.test(bodyText) || /\b(?:triathlon|aquathlon)\b/i.test(bodyText)) {
      return true;
    }
  }
  return false;
}

interface HeadingAnchor {
  href: string;
  text: string;
  titleAttr: string;
}

function extractHeadingAnchors(scopeHtml: string): HeadingAnchor[] {
  const anchors: HeadingAnchor[] = [];
  const headingPattern = /<h[1-4]\b[^>]*>([\s\S]*?)<\/h[1-4]\s*>/gi;
  for (const headingMatch of scopeHtml.matchAll(headingPattern)) {
    const inner = headingMatch[1] ?? '';
    const anchorPattern = /<a\b([^>]*)>([\s\S]*?)<\/a\s*>/gi;
    for (const anchorMatch of inner.matchAll(anchorPattern)) {
      const attrs = anchorMatch[1] ?? '';
      const hrefMatch =
        /\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/i.exec(attrs);
      const href = decodeHtmlEntities(
        hrefMatch?.[1] ?? hrefMatch?.[2] ?? hrefMatch?.[3] ?? '',
      ).trim();
      if (href.length === 0) {
        continue;
      }
      const titleMatch =
        /\btitle\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(attrs);
      const titleAttr = cleanText(titleMatch?.[1] ?? titleMatch?.[2] ?? '');
      const text = cleanText(anchorMatch[2] ?? '');
      anchors.push({ href, text, titleAttr });
    }
  }
  return anchors;
}

export function parseAvohkCategoryHtml(html: string): AvohkListingEntry[] {
  const withoutNoise = stripHtmlNoise(html);

  const articleScopes: string[] = [];
  const articlePattern = /<article\b[^>]*>[\s\S]*?<\/article\s*>/gi;
  for (const match of withoutNoise.matchAll(articlePattern)) {
    articleScopes.push(match[0]);
  }
  let scopes: string[];
  if (articleScopes.length > 0) {
    scopes = articleScopes;
  } else {
    const mainInner = extractBalancedElement(withoutNoise, 'main', () => true);
    scopes = [mainInner ?? withoutNoise];
  }

  const entries: AvohkListingEntry[] = [];
  const seenUrls = new Set<string>();
  let recognizedPostLinks = 0;

  for (const scope of scopes) {
    for (const anchor of extractHeadingAnchors(scope)) {
      const url = normalizeAvohkPostUrl(anchor.href);
      if (url === undefined) {
        continue;
      }
      const title = anchor.text.length > 0 ? anchor.text : anchor.titleAttr;
      if (title.length === 0) {
        continue;
      }
      recognizedPostLinks += 1;
      if (seenUrls.has(url)) {
        continue;
      }
      seenUrls.add(url);
      if (isExcludedPost(title, url)) {
        continue;
      }
      entries.push({ url, title });
    }
  }

  if (recognizedPostLinks === 0) {
    throw new SourceParseError(
      AVOHK_SOURCE_ID,
      'Unexpected AVOHK category markup: no recognizable race post links found',
    );
  }
  return entries;
}

function extractRawPostTitle(html: string): string | undefined {
  const scope = extractPrimaryArticleScope(html);
  const headingPattern = /<h[1-4]\b[^>]*>[\s\S]*?<\/h[1-4]\s*>/gi;
  const headings = [...scope.matchAll(headingPattern)].map((match) => match[0]);
  const entryTitle = headings.find((heading) => {
    const openingEnd = heading.indexOf('>');
    const opening = openingEnd === -1 ? heading : heading.slice(0, openingEnd + 1);
    return /\bentry-title\b/i.test(opening);
  });
  if (entryTitle !== undefined) {
    const text = cleanText(entryTitle);
    if (text.length > 0) {
      return text;
    }
  }
  const firstHeading = headings.find((heading) => /^<h1\b/i.test(heading));
  if (firstHeading !== undefined) {
    const text = cleanText(firstHeading);
    if (text.length > 0) {
      return text;
    }
  }
  const titleMatch = /<title\b[^>]*>([\s\S]*?)<\/title\s*>/i.exec(html);
  if (titleMatch !== null) {
    const text = cleanText(titleMatch[1] ?? '').replace(
      /\s*[-–—|]\s*AVOHK.*$/i,
      '',
    );
    if (text.length > 0) {
      return text;
    }
  }
  return undefined;
}

function stripHtmlNoise(html: string): string {
  return html
    .replace(/<script\b[\s\S]*?<\/script\s*>/gi, ' ')
    .replace(/<style\b[\s\S]*?<\/style\s*>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ');
}

function stripNonContentRegions(html: string): string {
  let result = removeBalancedElements(html, 'aside', () => true);
  result = removeBalancedElements(result, 'nav', () => true);
  result = removeBalancedElements(result, 'footer', () => true);
  for (const tagName of ['div', 'section', 'ol']) {
    result = removeBalancedElements(result, tagName, (tag) =>
      hasId(tag, 'comments'),
    );
  }
  return result;
}

function extractPrimaryArticleScope(html: string): string {
  const withoutRegions = stripNonContentRegions(html);
  const primary =
    extractBalancedElement(withoutRegions, 'main', () => true) ??
    extractBalancedElement(withoutRegions, 'div', (tag) =>
      hasId(tag, 'cm-primary'),
    ) ??
    withoutRegions;
  return extractBalancedElement(primary, 'article', () => true) ?? primary;
}

function stripTimeElements(html: string): string {
  return html.replace(/<time\b[\s\S]*?<\/time\s*>/gi, ' ');
}

function extractPostBodyHtml(html: string): string {
  const articleScope = extractPrimaryArticleScope(html);
  const summary = extractBalancedElement(articleScope, 'div', (tag) =>
    hasClass(tag, 'cm-entry-summary'),
  );
  if (summary !== undefined) {
    return stripTimeElements(stripHtmlNoise(summary));
  }
  const entryContent = extractBalancedElement(articleScope, 'div', (tag) =>
    hasClass(tag, 'entry-content'),
  );
  if (entryContent !== undefined) {
    return stripTimeElements(stripHtmlNoise(entryContent));
  }
  const cleanedScope = stripTimeElements(stripHtmlNoise(articleScope))
    .replace(/<(?:header|nav|footer)\b[\s\S]*?<\/(?:header|nav|footer)\s*>/gi, ' ')
    .replace(/<h[1-6]\b[\s\S]*?<\/h[1-6]\s*>/gi, ' ')
    .replace(
      /<div\b[^>]*class\s*=\s*(?:"[^"]*(?:meta|byline|post-date|author)[^"]*"|'[^']*(?:meta|byline|post-date|author)[^']*')[^>]*>[\s\S]*?<\/div\s*>/gi,
      ' ',
    );
  const paragraphs = [
    ...cleanedScope.matchAll(/<p\b[^>]*>[\s\S]*?<\/p\s*>/gi),
  ]
    .map((match) => match[0])
    .filter(
      (paragraph) =>
        !/\bclass\s*=\s*["'][^"']*(?:entry-meta|post-meta|byline|posted-on)[^"']*["']/i.test(
          paragraph,
        ),
    );
  if (paragraphs.length > 0) {
    return paragraphs.join('\n');
  }
  return cleanedScope;
}

function extractPrecedingContext(html: string, anchorIndex: number): string {
  const before = html.slice(0, anchorIndex);
  const boundaryPattern =
    /<\/(?:p|li|div|h[1-6]|tr|td|th|section|article|blockquote)\s*>|<(?:p|li|div|h[1-6]|br|tr|td|th|section|article|blockquote)\b[^>]*>/gi;
  let boundaryEnd = 0;
  for (const match of before.matchAll(boundaryPattern)) {
    boundaryEnd = (match.index ?? 0) + match[0].length;
  }
  return cleanText(before.slice(boundaryEnd)).slice(-80);
}

function extractAnchors(html: string): AnchorLink[] {
  const anchors: AnchorLink[] = [];
  const anchorPattern = /<a\b([^>]*)>([\s\S]*?)<\/a\s*>/gi;
  for (const match of html.matchAll(anchorPattern)) {
    const attrs = match[1] ?? '';
    const hrefMatch =
      /\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/i.exec(attrs);
    const href = decodeHtmlEntities(
      hrefMatch?.[1] ?? hrefMatch?.[2] ?? hrefMatch?.[3] ?? '',
    ).trim();
    if (href.length === 0) {
      continue;
    }
    anchors.push({
      href,
      label: cleanText(match[2] ?? ''),
      context: extractPrecedingContext(html, match.index ?? 0),
    });
  }
  return anchors;
}

function parseMonthName(raw: string): number | undefined {
  return MONTH_LOOKUP[raw.trim().toLowerCase().replace(/\.$/, '')];
}

function buildDateToken(
  index: number,
  end: number,
  year: number,
  month: number,
  day: number,
  endParts?: { year: number; month: number; day: number },
): DateToken | undefined {
  const startDate = buildIsoDate(year, month, day);
  if (startDate === undefined) {
    return undefined;
  }
  let endDate: string | undefined;
  if (endParts !== undefined) {
    const candidate = buildIsoDate(endParts.year, endParts.month, endParts.day);
    if (candidate !== undefined && candidate > startDate) {
      endDate = candidate;
    }
  }
  return {
    index,
    end,
    startDate,
    ...(endDate !== undefined ? { endDate } : {}),
  };
}

function findDateTokens(text: string): DateToken[] {
  const tokens: DateToken[] = [];

  for (const match of text.matchAll(/\b(\d{4})-(\d{1,2})-(\d{1,2})\b/g)) {
    const index = match.index ?? 0;
    const token = buildDateToken(
      index,
      index + match[0].length,
      Number(match[1]),
      Number(match[2]),
      Number(match[3]),
    );
    if (token !== undefined) {
      tokens.push(token);
    }
  }

  const dayFirstCrossPattern = new RegExp(
    `\\b${WEEKDAY_PREFIX}(\\d{1,2})${ORDINAL_PATTERN}\\s+${MONTH_PATTERN}\\.?\\s*(?:-|to)\\s*${WEEKDAY_PREFIX}(\\d{1,2})${ORDINAL_PATTERN}\\s+${MONTH_PATTERN}\\.?,?\\s+(\\d{4})\\b`,
    'gi',
  );
  for (const match of text.matchAll(dayFirstCrossPattern)) {
    const month1 = parseMonthName(match[2] ?? '');
    const month2 = parseMonthName(match[4] ?? '');
    if (month1 === undefined || month2 === undefined) {
      continue;
    }
    const year = Number(match[5]);
    const startYear = month1 > month2 ? year - 1 : year;
    const index = match.index ?? 0;
    const token = buildDateToken(
      index,
      index + match[0].length,
      startYear,
      month1,
      Number(match[1]),
      { year, month: month2, day: Number(match[3]) },
    );
    if (token !== undefined) {
      tokens.push(token);
    }
  }

  const dayFirstRangePattern = new RegExp(
    `\\b${WEEKDAY_PREFIX}(\\d{1,2})${ORDINAL_PATTERN}\\s*(?:-|to|&|and)\\s*(\\d{1,2})${ORDINAL_PATTERN}\\s+${MONTH_PATTERN}\\.?,?\\s+(\\d{4})\\b`,
    'gi',
  );
  for (const match of text.matchAll(dayFirstRangePattern)) {
    const month = parseMonthName(match[3] ?? '');
    if (month === undefined) {
      continue;
    }
    const year = Number(match[4]);
    const index = match.index ?? 0;
    const token = buildDateToken(
      index,
      index + match[0].length,
      year,
      month,
      Number(match[1]),
      { year, month, day: Number(match[2]) },
    );
    if (token !== undefined) {
      tokens.push(token);
    }
  }

  const dayFirstSinglePattern = new RegExp(
    `\\b${WEEKDAY_PREFIX}(\\d{1,2})${ORDINAL_PATTERN}\\s+(?:of\\s+)?${MONTH_PATTERN}\\.?,?\\s+(\\d{4})\\b`,
    'gi',
  );
  for (const match of text.matchAll(dayFirstSinglePattern)) {
    const month = parseMonthName(match[2] ?? '');
    if (month === undefined) {
      continue;
    }
    const index = match.index ?? 0;
    const token = buildDateToken(
      index,
      index + match[0].length,
      Number(match[3]),
      month,
      Number(match[1]),
    );
    if (token !== undefined) {
      tokens.push(token);
    }
  }

  const monthFirstCrossPattern = new RegExp(
    `\\b${WEEKDAY_PREFIX}${MONTH_PATTERN}\\.?\\s+(\\d{1,2})${ORDINAL_PATTERN}\\s*(?:-|to)\\s*${MONTH_PATTERN}\\.?\\s+(\\d{1,2})${ORDINAL_PATTERN},?\\s+(\\d{4})\\b`,
    'gi',
  );
  for (const match of text.matchAll(monthFirstCrossPattern)) {
    const month1 = parseMonthName(match[1] ?? '');
    const month2 = parseMonthName(match[3] ?? '');
    if (month1 === undefined || month2 === undefined) {
      continue;
    }
    const year = Number(match[5]);
    const startYear = month1 > month2 ? year - 1 : year;
    const index = match.index ?? 0;
    const token = buildDateToken(
      index,
      index + match[0].length,
      startYear,
      month1,
      Number(match[2]),
      { year, month: month2, day: Number(match[4]) },
    );
    if (token !== undefined) {
      tokens.push(token);
    }
  }

  const monthFirstRangePattern = new RegExp(
    `\\b${WEEKDAY_PREFIX}${MONTH_PATTERN}\\.?\\s+(\\d{1,2})${ORDINAL_PATTERN}\\s*(?:-|to|&|and)\\s*(\\d{1,2})${ORDINAL_PATTERN},?\\s+(\\d{4})\\b`,
    'gi',
  );
  for (const match of text.matchAll(monthFirstRangePattern)) {
    const month = parseMonthName(match[1] ?? '');
    if (month === undefined) {
      continue;
    }
    const year = Number(match[4]);
    const index = match.index ?? 0;
    const token = buildDateToken(
      index,
      index + match[0].length,
      year,
      month,
      Number(match[2]),
      { year, month, day: Number(match[3]) },
    );
    if (token !== undefined) {
      tokens.push(token);
    }
  }

  const monthFirstSinglePattern = new RegExp(
    `\\b${WEEKDAY_PREFIX}${MONTH_PATTERN}\\.?\\s+(\\d{1,2})${ORDINAL_PATTERN},?\\s+(\\d{4})\\b`,
    'gi',
  );
  for (const match of text.matchAll(monthFirstSinglePattern)) {
    const month = parseMonthName(match[1] ?? '');
    if (month === undefined) {
      continue;
    }
    const index = match.index ?? 0;
    const token = buildDateToken(
      index,
      index + match[0].length,
      Number(match[3]),
      month,
      Number(match[2]),
    );
    if (token !== undefined) {
      tokens.push(token);
    }
  }

  tokens.sort(
    (a, b) =>
      a.index - b.index ||
      b.end - b.index - (a.end - a.index),
  );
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

function isAnnotatedNonRaceDate(text: string, token: DateToken): boolean {
  const before = text.slice(Math.max(0, token.index - 60), token.index);
  const clause = before.split(/[.;!?\n,]/).pop() ?? before;
  return /\b(?:close|closes|closing|closed|deadline|updated)\b/i.test(
    clause,
  );
}

function hasExplicitRaceDateCue(text: string, token: DateToken): boolean {
  const before = text.slice(Math.max(0, token.index - 60), token.index);
  return /\b(?:held\s+on|takes?\s+place(?:\s+on)?|race\s+date(?:\s*:)?)\s*$/i.test(
    before,
  );
}

function parseAvohkDateRange(text: string): ParsedDateRange | undefined {
  const normalized = text
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\u00a0/g, ' ');
  const tokens = findDateTokens(normalized);
  if (tokens.length === 0) {
    return undefined;
  }
  const annotated = tokens.map((token) =>
    isAnnotatedNonRaceDate(normalized, token),
  );
  const explicitCueIndex = tokens.findIndex(
    (token, index) =>
      !annotated[index] && hasExplicitRaceDateCue(normalized, token),
  );
  let selectedIndex = 0;
  if (explicitCueIndex !== -1) {
    selectedIndex = explicitCueIndex;
  } else if (annotated[0]) {
    const laterIndex = tokens.findIndex(
      (_, index) => index > 0 && !annotated[index],
    );
    if (laterIndex !== -1) {
      selectedIndex = laterIndex;
    }
  }
  const first = tokens[selectedIndex]!;
  let endDate = first.endDate;
  const second = tokens[selectedIndex + 1];
  if (endDate === undefined && second !== undefined) {
    const between = normalized.slice(first.end, second.index).trim();
    if (
      /^(?:-|to|until|&|and)$/i.test(between) &&
      second.startDate > first.startDate
    ) {
      endDate = second.endDate ?? second.startDate;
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

function cleanAvohkTitle(rawTitle: string): string {
  let title = rawTitle.replace(/\s+/g, ' ').trim();
  let changed = true;
  for (let pass = 0; pass < 10 && changed; pass += 1) {
    changed = false;
    for (const pattern of STATUS_SUFFIX_PATTERNS) {
      const next = title.replace(pattern, '').trim();
      if (next !== title) {
        title = next;
        changed = true;
      }
    }
  }
  const trimmed = title.replace(/\s+/g, ' ').replace(/[\s:–—-]+$/g, '').trim();
  return trimmed.length > 0 ? trimmed : rawTitle.trim();
}

function formatDistanceLabel(value: number): string {
  return String(Number(value.toFixed(3)));
}

function extractAvohkCategories(text: string): Category[] {
  const categories: Category[] = [];
  const seenDistances = new Set<number>();
  const addCategory = (name: string, distanceKm: number): void => {
    if (!Number.isFinite(distanceKm) || distanceKm <= 0) {
      return;
    }
    const key = Math.round(distanceKm * 1000) / 1000;
    if (seenDistances.has(key)) {
      return;
    }
    seenDistances.add(key);
    categories.push({ name: { en: name }, distanceKm });
  };

  const hasHalfMarathon = /\bhalf[\s-]*marathon\b/i.test(text);
  const withoutHalf = text.replace(/\bhalf[\s-]*marathon\b/gi, ' ');
  const hasFullMarathon = /\b(?:full[\s-]*)?marathon\b/i.test(withoutHalf);
  if (hasHalfMarathon) {
    addCategory('Half Marathon', 21.0975);
  }
  if (hasFullMarathon) {
    addCategory('Marathon', 42.195);
  }

  const distancePattern =
    /(?<![A-Za-z0-9.])(\d{1,3}(?:\.\d+)?)\s*(?:km|k)(?![A-Za-z0-9])/gi;
  for (const match of text.matchAll(distancePattern)) {
    const rawNumber = match[1];
    if (rawNumber === undefined) {
      continue;
    }
    const distanceKm = Number(rawNumber);
    if (!Number.isFinite(distanceKm) || distanceKm <= 0 || distanceKm > 500) {
      continue;
    }
    const closeToExisting = categories.some(
      (category) =>
        category.distanceKm !== undefined &&
        Math.abs(category.distanceKm - distanceKm) < 0.5,
    );
    if (closeToExisting) {
      continue;
    }
    addCategory(`${formatDistanceLabel(distanceKm)}K`, distanceKm);
  }

  categories.sort(
    (a, b) =>
      (a.distanceKm ?? Number.MAX_SAFE_INTEGER) -
        (b.distanceKm ?? Number.MAX_SAFE_INTEGER) ||
      a.name.en.localeCompare(b.name.en),
  );
  return categories;
}

function inferAvohkDiscipline(text: string): Discipline {
  const hasRoadMarathon = /\b(?:half[\s-]*)?marathon\b/i.test(text);
  const hasTrailCue =
    /\breservoir\s+(?:series|trail)\b/i.test(text) ||
    /\btrail\b/i.test(text) ||
    /\bcountry\s+park\s+trail\b/i.test(text);
  if (hasTrailCue && !hasRoadMarathon) {
    return 'trail';
  }
  return 'road';
}

function extractAvohkVenue(text: string): string | undefined {
  let best:
    | { index: number; length: number; name: string }
    | undefined;
  for (const venue of KNOWN_HK_VENUES) {
    const match = venue.pattern.exec(text);
    if (match === null) {
      continue;
    }
    const index = match.index;
    const length = match[0].length;
    if (
      best === undefined ||
      index < best.index ||
      (index === best.index && length > best.length)
    ) {
      best = { index, length, name: venue.name };
    }
  }
  return best?.name;
}

function isGenericLinkLabel(label: string): boolean {
  const normalized = label
    .toLowerCase()
    .replace(/[^a-z\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return GENERIC_LINK_LABEL_PATTERN.test(normalized);
}

function isNonRegistrationHost(host: string, pathLower: string): boolean {
  if (/^results\./i.test(host)) {
    return true;
  }
  if (
    host === 'strava.com' ||
    host.endsWith('.strava.com') ||
    host === 'maps.app.goo.gl' ||
    host === 'docs.google.com' ||
    host.endsWith('.docs.google.com') ||
    host === 'dropbox.com' ||
    host.endsWith('.dropbox.com') ||
    host === 'dropboxusercontent.com' ||
    host.endsWith('.dropboxusercontent.com')
  ) {
    return true;
  }
  const isGoogleHost =
    host === 'google.com' || host.endsWith('.google.com');
  if (
    isGoogleHost &&
    (host === 'maps.google.com' || /^\/maps(?:\/|$)/.test(pathLower))
  ) {
    return true;
  }
  if (host === 'goo.gl' && /^\/maps(?:\/|$)/.test(pathLower)) {
    return true;
  }
  return false;
}

function isKnownRegistrationPortal(host: string, pathLower: string): boolean {
  if (
    /(?:^|\.)(?:njuko\.com|active\.com|raceroster\.com|run2gather\.com|itsyourrace\.com|regonline\.com)$/i.test(
      host,
    )
  ) {
    return true;
  }
  if (
    (host === 'raceresults.com.hk' ||
      host.endsWith('.raceresults.com.hk')) &&
    /^\/event\//.test(pathLower)
  ) {
    return true;
  }
  const hostWithoutWww = host.replace(/^www\./, '');
  if (/^eventbrite\./i.test(hostWithoutWww)) {
    return true;
  }
  if (
    pathLower.includes('/register') ||
    pathLower.includes('/registration') ||
    pathLower.includes('/entry')
  ) {
    return true;
  }
  return false;
}

function resolveRegistrationLink(
  bodyHtml: string,
  postUrl: string,
): string | undefined {
  let best: { url: string; score: number } | undefined;
  for (const anchor of extractAnchors(bodyHtml)) {
    if (anchor.label.length === 0) {
      continue;
    }
    const genericLabel = isGenericLinkLabel(anchor.label);
    if (!genericLabel) {
      if (!REGISTRATION_LABEL_PATTERN.test(anchor.label)) {
        continue;
      }
      if (EXCLUDED_LINK_LABEL_PATTERN.test(anchor.label)) {
        continue;
      }
    }
    if (/^(?:#|javascript:|mailto:|tel:)/i.test(anchor.href)) {
      continue;
    }
    let parsed: URL;
    try {
      parsed = new URL(anchor.href, postUrl);
    } catch {
      continue;
    }
    if (
      parsed.protocol !== 'https:' ||
      parsed.username !== '' ||
      parsed.password !== ''
    ) {
      continue;
    }
    const host = parsed.hostname.toLowerCase();
    if (
      /^(?:www\.)?(?:facebook|instagram|twitter|x|youtube|flickr)\.com$/.test(
        host,
      )
    ) {
      continue;
    }
    const isAvohk = host === 'avohk.org' || host === 'www.avohk.org';
    let decodedPath: string;
    try {
      decodedPath = decodeURIComponent(parsed.pathname);
    } catch {
      decodedPath = parsed.pathname;
    }
    const pathLower = decodedPath.toLowerCase();
    if (isNonRegistrationHost(host, pathLower)) {
      continue;
    }
    if (
      /\.(?:pdf|jpe?g|png|gif|webp|svg|zip|docx?|xlsx?|pptx?|csv|txt)$/i.test(
        pathLower,
      )
    ) {
      continue;
    }
    if (
      pathLower.includes('/wp-content/uploads') ||
      pathLower.includes('/wp-admin') ||
      pathLower.includes('/wp-login') ||
      pathLower.includes('/login')
    ) {
      continue;
    }
    const pathWords = pathLower.replace(/[-_/]+/g, ' ');
    if (/\b(?:results?|photos?|pictures?|gallery|uploads?)\b/.test(pathWords)) {
      continue;
    }
    const urlLooksRegistration =
      /\b(?:register|registration|entry|entries|signup|enrol|apply)\b/i.test(
        `${pathWords} ${parsed.search}`,
      );
    if (isAvohk && !urlLooksRegistration) {
      continue;
    }
    if (!isHttpsUrl(parsed.toString())) {
      continue;
    }
    const knownPortal = isKnownRegistrationPortal(host, pathLower);
    if (genericLabel) {
      const contextHasRegistration =
        REGISTRATION_CONTEXT_PATTERN.test(anchor.context) &&
        !NON_REGISTRATION_CONTEXT_PATTERN.test(anchor.context);
      if (!contextHasRegistration && !knownPortal) {
        continue;
      }
    }
    const label = anchor.label.toLowerCase();
    let score = 0;
    if (/\b(?:online\s+registration|register|registration|sign\s*up)\b/.test(label)) {
      score += 10;
    }
    if (/\b(?:entry|entries)\b/.test(label)) {
      score += 6;
    }
    if (/\bclick\s+here\b/.test(label)) {
      score += 4;
    }
    if (urlLooksRegistration) {
      score += 5;
    }
    if (knownPortal) {
      score += 5;
    }
    if (isAvohk) {
      score -= 1;
    }
    const url = parsed.toString();
    if (best === undefined || score > best.score) {
      best = { url, score };
    }
  }
  return best?.url;
}

function normalizeCueText(value: string): string {
  return value
    .replace(/[’‘]/g, "'")
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\s+/g, ' ');
}

function inferAvohkRegistration(
  rawTitle: string,
  bodyText: string,
  bodyHtml: string,
  postUrl: string,
): RegistrationWindow {
  const cues = normalizeCueText(`${rawTitle}\n${bodyText}`);
  const link = resolveRegistrationLink(bodyHtml, postUrl);
  let status: RegistrationStatus;
  if (SOLD_OUT_CUE.test(cues)) {
    status = 'sold_out';
  } else if (CLOSED_CUE.test(cues)) {
    status = 'closed';
  } else if (OPEN_CUE.test(cues) || link !== undefined) {
    status = 'open';
  } else if (UPCOMING_CUE.test(cues)) {
    status = 'upcoming';
  } else {
    status = 'unknown';
  }
  if (status === 'open') {
    return { status, url: link ?? postUrl };
  }
  return { status };
}

/**
 * Parses a single AVOHK race announcement post into a validated source record.
 * Returns `null` for excluded result/recap/overseas/swimming posts, undated
 * posts, and races outside the grace window.
 */
export function parseAvohkPostHtml(
  html: string,
  postUrl: string,
  verifiedAt: string,
  options: AvohkParseOptions = {},
): SourceRaceRecord | null {
  const normalizedPostUrl = normalizeAvohkPostUrl(postUrl);
  if (normalizedPostUrl === undefined) {
    throw new SourceParseError(
      AVOHK_SOURCE_ID,
      `Invalid AVOHK post URL "${postUrl}"`,
    );
  }
  if (!isValidIsoDate(verifiedAt)) {
    throw new SourceParseError(
      AVOHK_SOURCE_ID,
      `Invalid verification date "${verifiedAt}"`,
    );
  }
  const minDate =
    options.minDate ??
    shiftIsoDate(verifiedAt, -AVOHK_PAST_RACE_GRACE_DAYS);
  if (!isValidIsoDate(minDate)) {
    throw new SourceParseError(
      AVOHK_SOURCE_ID,
      `Invalid minDate option "${minDate}"`,
    );
  }

  const sanitizedHtml = stripHtmlNoise(html);
  const rawTitle = extractRawPostTitle(sanitizedHtml);
  if (rawTitle === undefined || rawTitle.length === 0) {
    throw new SourceParseError(
      AVOHK_SOURCE_ID,
      'Unexpected AVOHK post markup: missing post title',
    );
  }
  const bodyHtml = extractPostBodyHtml(sanitizedHtml);
  const bodyText = cleanText(bodyHtml);
  if (isExcludedPost(rawTitle, normalizedPostUrl, bodyText)) {
    return null;
  }

  const dateRange = parseAvohkDateRange(bodyText);
  if (dateRange === undefined) {
    return null;
  }
  if ((dateRange.endDate ?? dateRange.startDate) < minDate) {
    return null;
  }

  const cleanedTitle = cleanAvohkTitle(rawTitle);
  const combinedText = `${cleanedTitle}\n${bodyText}`;
  const categories = extractAvohkCategories(combinedText);
  const discipline = inferAvohkDiscipline(combinedText);
  const venue = extractAvohkVenue(combinedText);
  const registration = inferAvohkRegistration(
    rawTitle,
    bodyText,
    bodyHtml,
    normalizedPostUrl,
  );
  const baseId = buildRaceId(cleanedTitle, dateRange.startDate);
  const id = baseId.startsWith('-')
    ? `${AVOHK_SOURCE_ID}-${dateRange.startDate}`
    : baseId;

  const record: SourceRaceRecord = {
    id,
    name: { en: cleanedTitle },
    discipline,
    region: 'hk',
    countryCode: 'HK',
    city: { en: 'Hong Kong', 'zh-HK': '香港' },
    ...(venue !== undefined ? { venue: { en: venue } } : {}),
    startDate: dateRange.startDate,
    ...(dateRange.endDate !== undefined
      ? { endDate: dateRange.endDate }
      : {}),
    series: [AVOHK_SERIES],
    categories,
    registration,
    officialUrl: normalizedPostUrl,
    provenance: {
      sources: [AVOHK_SOURCE_ID],
      lastVerifiedAt: verifiedAt,
      hasManualOverride: false,
    },
  };
  return sourceRaceRecordSchema.parse(record);
}

export async function fetchAvohkRaces(
  context: ConnectorContext,
  options: AvohkFetchOptions = {},
): Promise<SourceRaceRecord[]> {
  const verifiedAt = verificationDate(context);
  const maxPosts = options.maxPosts ?? DEFAULT_AVOHK_MAX_POSTS;
  if (!Number.isInteger(maxPosts) || maxPosts <= 0) {
    throw new Error('AVOHK maxPosts must be a positive integer');
  }
  const minDate =
    options.minDate ??
    shiftIsoDate(verifiedAt, -AVOHK_PAST_RACE_GRACE_DAYS);
  if (!isValidIsoDate(minDate)) {
    throw new Error('AVOHK minDate must be a valid ISO date (YYYY-MM-DD)');
  }
  const warn =
    options.warn ?? ((message: string) => console.warn(message));

  const response = await context.client.get(AVOHK_RACES_URL);
  const entries = parseAvohkCategoryHtml(response.body);
  const selectedEntries = entries.slice(0, maxPosts);

  const records: SourceRaceRecord[] = [];
  const usedIds = new Set<string>();
  for (const entry of selectedEntries) {
    try {
      const postResponse = await context.client.get(entry.url);
      const record = parseAvohkPostHtml(
        postResponse.body,
        entry.url,
        verifiedAt,
        { minDate },
      );
      if (record !== null) {
        const uniqueId = makeUniqueId(record.id, usedIds);
        records.push(sourceRaceRecordSchema.parse({ ...record, id: uniqueId }));
      }
    } catch (error) {
      if (error instanceof ComplianceBlockedError) {
        throw error;
      }
      const detail = error instanceof Error ? error.message : String(error);
      warn(`Warning: avohk skipped post ${entry.url}: ${detail}`);
    }
  }

  records.sort(
    (a, b) =>
      (a.startDate < b.startDate ? -1 : a.startDate > b.startDate ? 1 : 0) ||
      (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  );
  return records.map((record) => sourceRaceRecordSchema.parse(record));
}

export const avohkConnector = {
  id: 'avohk' as const,
  displayName: 'AVOHK',
  fetchRaces: fetchAvohkRaces,
};
