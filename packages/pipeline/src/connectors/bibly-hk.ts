import { ComplianceBlockedError } from '../http/polite-client';
import {
  isHttpsUrl,
  isValidIsoDate,
  isValidTimestamp,
  sourceRaceRecordSchema,
  type Category,
  type Discipline,
  type LocalizedText,
  type RegistrationStatus,
  type RegistrationWindow,
  type SourceRaceRecord,
} from '../schema';
import { SourceParseError } from './errors';
import {
  buildRaceId,
  decodeHtmlEntities,
  makeUniqueId,
  slugify,
  stripHtmlTags,
} from './text';
import { verificationDate, type ConnectorContext } from './types';

export const BIBLY_HK_SOURCE_ID = 'bibly-hk';
export const BIBLY_HK_URL = 'https://bibly.run/races/country/hong-kong';
export const BIBLY_HK_ORIGIN = 'https://bibly.run';
export const DEFAULT_BIBLY_HK_MAX_EVENTS = 40;
export const BIBLY_HK_PAST_EVENT_GRACE_DAYS = 30;

export interface BiblyHkFetchOptions {
  /** Maximum number of public event detail pages fetched per run. */
  maxEvents?: number;
  /** Skip events starting before this ISO date (YYYY-MM-DD). Defaults to today - 30 days. */
  minDate?: string;
  /** Warning sink for individually skipped event pages. */
  warn?: (message: string) => void;
}

export interface ParseBiblyEventOptions {
  /** Requested public event URL, used as a fallback official URL/id source. */
  sourceUrl?: string;
  /** Injectable verification date (YYYY-MM-DD) for deterministic output. */
  verifiedAt?: string;
  /** Skip events starting before this ISO date (YYYY-MM-DD). */
  minDate?: string;
  /** Shared id set used to disambiguate duplicate race slugs. */
  usedIds?: Set<string>;
}

interface EventPageMetadata {
  surface?: string;
  categories: Category[];
  officialWebsiteUrl?: string;
  organiserHandled?: boolean;
}

interface BiblyListingData {
  eventUrls: string[];
  embeddedEvents: Map<string, Record<string, unknown>>;
}

const GENERIC_HONG_KONG_LOCATIONS: ReadonlySet<string> = new Set([
  'hong kong',
  'hong kong sar',
  'hong kong, china',
  'hong kong sar, china',
  'hk',
  'hksar',
  '香港',
  '香港特別行政區',
  '中国香港',
]);

const HYROX_PATTERN = /\bhyrox\b/i;

const TRAIL_PATTERNS: ReadonlyArray<RegExp> = [
  /\btrails?\b/i,
  /\btrailrunning\b/i,
  /\bmountains?\b/i,
  /\bhills?\b/i,
  /\bhik(?:e|es|ing)\b/i,
  /\bultras?(?:-trail|-marathon)?\b/i,
  /\bpeaks?\b/i,
  /\blantau\s*50\b/i,
  /\bhk\s*100\b/i,
  /\bhk\s*50\b/i,
  /\bmaclehose\b/i,
  /山野/,
  /越野/,
  /行山/,
];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function asNonEmptyString(value: unknown): string | undefined {
  if (typeof value !== 'string') {
    return undefined;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function cleanJsonText(value: unknown): string | undefined {
  const raw = asNonEmptyString(value);
  if (raw === undefined) {
    return undefined;
  }
  const cleaned = decodeHtmlEntities(raw).replace(/\s+/g, ' ').trim();
  return cleaned.length > 0 ? cleaned : undefined;
}

function schemaTypeName(value: unknown): string | undefined {
  if (typeof value !== 'string') {
    return undefined;
  }
  const trimmed = value.trim();
  if (trimmed.length === 0) {
    return undefined;
  }
  const parts = trimmed.split(/[/#:]/);
  return (parts[parts.length - 1] ?? trimmed).toLowerCase();
}

function hasSchemaType(node: Record<string, unknown>, typeName: string): boolean {
  const expected = typeName.toLowerCase();
  const rawType = node['@type'];
  if (typeof rawType === 'string') {
    return schemaTypeName(rawType) === expected;
  }
  if (Array.isArray(rawType)) {
    return rawType.some((entry) => schemaTypeName(entry) === expected);
  }
  return false;
}

function parseJsonLdValues(html: string): unknown[] {
  const values: unknown[] = [];
  const scriptPattern =
    /<script\b[^>]*\btype\s*=\s*(?:"application\/ld\+json"|'application\/ld\+json'|application\/ld\+json)[^>]*>([\s\S]*?)<\/script>/gi;
  for (const match of html.matchAll(scriptPattern)) {
    const raw = (match[1] ?? '').trim();
    if (raw.length === 0) {
      continue;
    }
    try {
      values.push(JSON.parse(raw) as unknown);
    } catch {
      // Ignore malformed JSON-LD blocks; callers fail closed if no usable data remains.
    }
  }
  return values;
}

function walkJsonLd(
  value: unknown,
  visit: (node: Record<string, unknown>) => void,
  seen: Set<object> = new Set(),
): void {
  if (Array.isArray(value)) {
    for (const entry of value) {
      walkJsonLd(entry, visit, seen);
    }
    return;
  }
  if (!isRecord(value) || seen.has(value)) {
    return;
  }
  seen.add(value);
  visit(value);
  if (value['@graph'] !== undefined) {
    walkJsonLd(value['@graph'], visit, seen);
  }
  if (value.itemListElement !== undefined) {
    walkJsonLd(value.itemListElement, visit, seen);
  }
  if (value.item !== undefined) {
    walkJsonLd(value.item, visit, seen);
  }
}

/**
 * Strictly validates and normalizes a public Bibly event URL.
 * Only `https://bibly.run/events/<slug>` is allowed; robots-disallowed paths
 * (`/api/`, `/account`, `/auth/`, `/organiser/`, `/receipt/`, etc.) are rejected.
 */
export function normalizeBiblyEventUrl(
  raw: string,
  base = BIBLY_HK_URL,
): string | undefined {
  const decoded = decodeHtmlEntities(raw).trim();
  if (decoded.length === 0) {
    return undefined;
  }
  let parsed: URL;
  try {
    parsed = new URL(decoded, base);
  } catch {
    return undefined;
  }
  if (
    parsed.protocol !== 'https:' ||
    parsed.hostname.toLowerCase() !== 'bibly.run' ||
    parsed.port !== '' ||
    parsed.username !== '' ||
    parsed.password !== ''
  ) {
    return undefined;
  }
  const pathname = parsed.pathname.replace(/\/+$/g, '');
  if (!/^\/events\/[A-Za-z0-9][A-Za-z0-9._~%-]*$/.test(pathname)) {
    return undefined;
  }
  if (pathname.toLowerCase().includes('%2f')) {
    return undefined;
  }
  return `${BIBLY_HK_ORIGIN}${pathname}`;
}

function extractListingEntryUrl(entry: unknown): string | undefined {
  if (typeof entry === 'string') {
    return normalizeBiblyEventUrl(entry);
  }
  if (!isRecord(entry)) {
    return undefined;
  }
  const item = entry.item;
  if (typeof item === 'string') {
    const normalized = normalizeBiblyEventUrl(item);
    if (normalized !== undefined) {
      return normalized;
    }
  } else if (isRecord(item)) {
    const itemUrl =
      asNonEmptyString(item.url) ?? asNonEmptyString(item['@id']);
    if (itemUrl !== undefined) {
      const normalized = normalizeBiblyEventUrl(itemUrl);
      if (normalized !== undefined) {
        return normalized;
      }
    }
  }
  const url = asNonEmptyString(entry.url) ?? asNonEmptyString(entry['@id']);
  return url === undefined ? undefined : normalizeBiblyEventUrl(url);
}

function extractEmbeddedEventUrl(
  node: Record<string, unknown>,
): string | undefined {
  const raw =
    asNonEmptyString(node.url) ?? asNonEmptyString(node['@id']);
  return raw === undefined ? undefined : normalizeBiblyEventUrl(raw);
}

function extractBiblyHkListingData(html: string): BiblyListingData {
  const eventUrls: string[] = [];
  const seenUrls = new Set<string>();
  const embeddedEvents = new Map<string, Record<string, unknown>>();

  const addUrl = (url: string | undefined): void => {
    if (url === undefined || seenUrls.has(url)) {
      return;
    }
    seenUrls.add(url);
    eventUrls.push(url);
  };

  const addEmbeddedEvent = (
    url: string | undefined,
    node: Record<string, unknown>,
  ): void => {
    if (url === undefined) {
      return;
    }
    addUrl(url);
    if (!embeddedEvents.has(url)) {
      embeddedEvents.set(url, node);
    }
  };

  for (const value of parseJsonLdValues(html)) {
    walkJsonLd(value, (node) => {
      if (hasSchemaType(node, 'ItemList')) {
        const entries = Array.isArray(node.itemListElement)
          ? node.itemListElement
          : node.itemListElement !== undefined
            ? [node.itemListElement]
            : [];
        for (const entry of entries) {
          if (!isRecord(entry)) {
            addUrl(extractListingEntryUrl(entry));
            continue;
          }
          const item = entry.item;
          const embeddedNode =
            isRecord(item) && hasSchemaType(item, 'SportsEvent')
              ? item
              : hasSchemaType(entry, 'SportsEvent')
                ? entry
                : undefined;
          const entryUrl =
            extractListingEntryUrl(entry) ??
            (embeddedNode !== undefined
              ? extractEmbeddedEventUrl(embeddedNode)
              : undefined);
          if (entryUrl === undefined) {
            continue;
          }
          addUrl(entryUrl);
          if (embeddedNode !== undefined) {
            addEmbeddedEvent(entryUrl, embeddedNode);
          }
        }
      }
      if (hasSchemaType(node, 'SportsEvent')) {
        addEmbeddedEvent(extractEmbeddedEventUrl(node), node);
      }
    });
  }

  // Fallback/supplement: discover public event links in the rendered cards.
  const htmlWithoutScripts = html
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ');
  const anchorPattern =
    /<a\b[^>]*\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))[^>]*>/gi;
  for (const match of htmlWithoutScripts.matchAll(anchorPattern)) {
    const href = decodeHtmlEntities(match[1] ?? match[2] ?? match[3] ?? '').trim();
    if (href.length === 0) {
      continue;
    }
    addUrl(normalizeBiblyEventUrl(href));
  }

  return { eventUrls, embeddedEvents };
}

/**
 * Extracts strictly validated public `https://bibly.run/events/<slug>` URLs
 * from the Hong Kong listing page's ItemList JSON-LD and event card anchors.
 */
export function parseBiblyHkListingHtml(html: string): string[] {
  const { eventUrls } = extractBiblyHkListingData(html);
  if (eventUrls.length === 0) {
    throw new SourceParseError(
      BIBLY_HK_SOURCE_ID,
      'Unexpected Bibly HK listing markup: no valid public event links found',
    );
  }
  return eventUrls;
}

function findSportsEventNode(
  html: string,
): Record<string, unknown> | undefined {
  let found: Record<string, unknown> | undefined;
  for (const value of parseJsonLdValues(html)) {
    walkJsonLd(value, (node) => {
      if (found === undefined && hasSchemaType(node, 'SportsEvent')) {
        found = node;
      }
    });
    if (found !== undefined) {
      break;
    }
  }
  return found;
}

function parseEventDate(value: unknown): string | undefined {
  if (typeof value !== 'string') {
    return undefined;
  }
  const match = /^(\d{4}-\d{2}-\d{2})(?:$|[T\s])/.exec(value.trim());
  if (match === null) {
    return undefined;
  }
  const date = match[1]!;
  return isValidIsoDate(date) ? date : undefined;
}

function isEventCancelled(value: unknown): boolean {
  if (typeof value === 'string') {
    return value.toLowerCase().includes('eventcancelled');
  }
  if (Array.isArray(value)) {
    return value.some((entry) => isEventCancelled(entry));
  }
  if (isRecord(value)) {
    return isEventCancelled(
      value['@id'] ?? value.url ?? value.name ?? value['@type'],
    );
  }
  return false;
}

function splitBilingualName(rawName: string): LocalizedText {
  const cleaned = (cleanJsonText(rawName) ?? rawName.trim())
    .replace(/\s+/g, ' ')
    .trim();
  if (!/\p{Script=Han}/u.test(cleaned)) {
    return { en: cleaned };
  }
  let zhHk = cleaned
    .replace(/[A-Za-z][A-Za-z0-9'’&./-]*/g, ' ')
    .replace(/^[\s\-–—:：/|,，.·]+|[\s\-–—:：/|,，.·]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (zhHk.length === 0) {
    zhHk = cleaned;
  }
  return { en: cleaned, 'zh-HK': zhHk };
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
    /^(?:hk|hksar|香港)$/.test(normalized)
  );
}

function extractLocationName(location: unknown): string | undefined {
  let entry: unknown = location;
  if (Array.isArray(entry)) {
    entry = entry[0];
  }
  if (typeof entry === 'string') {
    return cleanJsonText(entry);
  }
  if (!isRecord(entry)) {
    return undefined;
  }
  const name = cleanJsonText(entry.name);
  if (name !== undefined) {
    return name;
  }
  const address = Array.isArray(entry.address)
    ? entry.address.find((candidate) => isRecord(candidate))
    : entry.address;
  if (isRecord(address)) {
    return (
      cleanJsonText(address.addressLocality) ??
      cleanJsonText(address.name)
    );
  }
  return undefined;
}

function parseNamedDistance(
  label: string,
): { label: string; distanceKm: number } | undefined {
  const normalized = label
    .trim()
    .toLowerCase()
    .replace(/[.。]+$/g, '')
    .replace(/[\s-]+/g, ' ');
  if (normalized === 'half marathon' || normalized === 'half') {
    return {
      label: normalized === 'half' ? 'Half' : 'Half Marathon',
      distanceKm: 21.0975,
    };
  }
  if (normalized === 'marathon' || normalized === 'full marathon') {
    return {
      label: normalized === 'full marathon' ? 'Full Marathon' : 'Marathon',
      distanceKm: 42.195,
    };
  }
  return undefined;
}

function parseDistanceFromLabel(label: string): number | undefined {
  const numeric = /(\d+(?:\.\d+)?)\s*(?:km|k)\b/i.exec(label);
  if (numeric !== null) {
    const distanceKm = Number(numeric[1]);
    if (Number.isFinite(distanceKm) && distanceKm > 0) {
      return distanceKm;
    }
  }
  return parseNamedDistance(label)?.distanceKm;
}

function normalizeCategoryLabel(label: string, distanceKm: number): string {
  const trimmed = label.trim();
  const numericOnly = /^(\d+(?:\.\d+)?)\s*(?:km|k)$/i.exec(trimmed);
  if (numericOnly !== null) {
    return `${numericOnly[1]}K`;
  }
  const named = parseNamedDistance(trimmed);
  if (named !== undefined) {
    return named.label;
  }
  if (trimmed.length > 0) {
    return trimmed;
  }
  return `${Number.isInteger(distanceKm) ? distanceKm : String(Number(distanceKm.toFixed(3)))}K`;
}

function parseCategoriesFromDistanceText(text: string): Category[] {
  const categories: Category[] = [];
  const seen = new Set<string>();
  const addCategory = (label: string, distanceKm: number): void => {
    if (!Number.isFinite(distanceKm) || distanceKm <= 0) {
      return;
    }
    const cleanLabel = label.trim();
    if (cleanLabel.length === 0) {
      return;
    }
    const key = `${cleanLabel.toLowerCase()}:${distanceKm}`;
    if (seen.has(key)) {
      return;
    }
    seen.add(key);
    categories.push({ name: { en: cleanLabel }, distanceKm });
  };

  for (const rawToken of text.split(/[,;、|\n]+/)) {
    const token = rawToken.trim();
    if (token.length === 0) {
      continue;
    }
    const numericPattern =
      /(?:^|[^0-9A-Za-z])(\d+(?:\.\d+)?)\s*(?:km|k)(?![A-Za-z0-9])/gi;
    let numericFound = false;
    for (const match of token.matchAll(numericPattern)) {
      const rawNumber = match[1];
      if (rawNumber === undefined) {
        continue;
      }
      const distanceKm = Number(rawNumber);
      if (!Number.isFinite(distanceKm) || distanceKm <= 0) {
        continue;
      }
      numericFound = true;
      addCategory(`${rawNumber}K`, distanceKm);
    }
    if (numericFound) {
      continue;
    }
    const named = parseNamedDistance(token);
    if (named !== undefined) {
      addCategory(named.label, named.distanceKm);
    }
  }
  return categories;
}

function extractDistancesSection(html: string): string | undefined {
  const heading = /<h[23]\b[^>]*>\s*Distances\s*<\/h[23]>/i.exec(html);
  if (heading === null) {
    return undefined;
  }
  const start = (heading.index ?? 0) + heading[0].length;
  const rest = html.slice(start);
  const sectionEnd = /<\/section>/i.exec(rest);
  return sectionEnd !== null
    ? rest.slice(0, sectionEnd.index)
    : rest.slice(0, 6000);
}

function extractCategoriesFromPageHtml(html: string): Category[] {
  const section = extractDistancesSection(html);
  if (section === undefined) {
    return [];
  }
  const categories: Category[] = [];
  const seen = new Set<string>();
  const addCategory = (category: Category): void => {
    const key = `${category.name.en.toLowerCase()}:${category.distanceKm ?? ''}`;
    if (seen.has(key)) {
      return;
    }
    seen.add(key);
    categories.push(category);
  };

  const h3Pattern = /<h3\b[^>]*>([\s\S]*?)<\/h3>/gi;
  const headingMatches = [...section.matchAll(h3Pattern)];
  for (let index = 0; index < headingMatches.length; index += 1) {
    const match = headingMatches[index]!;
    const rawLabel = stripHtmlTags(match[1] ?? '');
    if (rawLabel.length === 0) {
      continue;
    }
    const nextMatch = headingMatches[index + 1];
    const chunkStart = (match.index ?? 0) + match[0].length;
    const chunkEnd = nextMatch?.index ?? section.length;
    const chunk = section.slice(chunkStart, chunkEnd);
    const kmMatch = /(\d+(?:\.\d+)?)\s*km\b/i.exec(chunk);
    let distanceKm: number | undefined;
    if (kmMatch !== null) {
      const parsed = Number(kmMatch[1]);
      if (Number.isFinite(parsed) && parsed > 0) {
        distanceKm = parsed;
      }
    }
    if (distanceKm === undefined) {
      distanceKm = parseDistanceFromLabel(rawLabel);
    }
    if (distanceKm === undefined) {
      continue;
    }
    addCategory({
      name: { en: normalizeCategoryLabel(rawLabel, distanceKm) },
      distanceKm,
    });
  }
  if (categories.length > 0) {
    return categories;
  }
  return parseCategoriesFromDistanceText(stripHtmlTags(section));
}

function extractSurfaceFromPageHtml(html: string): string | undefined {
  const detailsMatch =
    /<dt\b[^>]*>\s*Surface\s*<\/dt>\s*<dd\b[^>]*>([\s\S]*?)<\/dd>/i.exec(
      html,
    );
  let raw: string | undefined;
  if (detailsMatch !== null) {
    raw = stripHtmlTags(detailsMatch[1] ?? '').toLowerCase();
  } else {
    const badgeMatch =
      /<span\b[^>]*class\s*=\s*["'][^"']*\bbg-accent\b[^"']*["'][^>]*>\s*([A-Za-z-]+)\s*<\/span>/i.exec(
        html,
      );
    if (badgeMatch !== null) {
      raw = (badgeMatch[1] ?? '').toLowerCase();
    }
  }
  if (raw === undefined) {
    return undefined;
  }
  if (raw.includes('hyrox')) {
    return 'hyrox';
  }
  if (raw.includes('trail')) {
    return 'trail';
  }
  if (raw.includes('road')) {
    return 'road';
  }
  return undefined;
}

const VISIT_WEBSITE_TEXT_PATTERN =
  /visit\s+(?:official\s+)?(?:race|event)\s+website|official\s+website/i;
const EXCLUDED_ORGANIZER_HOSTS: ReadonlyArray<string> = [
  'bibly.run',
  'facebook.com',
  'instagram.com',
  'linkedin.com',
  'twitter.com',
  'x.com',
  'wa.me',
  'whatsapp.com',
  'stripe.com',
  'wixstatic.com',
  'supabase.co',
  'googleapis.com',
  'gstatic.com',
  'website-files.com',
  'cloudflare.com',
];
const ASSET_FILE_EXTENSION_PATTERN =
  /\.(?:png|jpe?g|gif|webp|svg|ico|bmp|tiff?|avif|heic|pdf)$/i;

interface HtmlAnchor {
  href: string;
  text: string;
}

function extractHtmlAnchors(html: string): HtmlAnchor[] {
  const anchors: HtmlAnchor[] = [];
  const anchorPattern = /<a\b([^>]*)>([\s\S]*?)<\/a>/gi;
  for (const match of html.matchAll(anchorPattern)) {
    const attrs = match[1] ?? '';
    const hrefMatch =
      /\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/i.exec(attrs);
    if (hrefMatch === null) {
      continue;
    }
    anchors.push({
      href: (hrefMatch[1] ?? hrefMatch[2] ?? hrefMatch[3] ?? '').trim(),
      text: stripHtmlTags(match[2] ?? ''),
    });
  }
  return anchors;
}

function normalizeOrganizerWebsiteUrl(rawHref: string): string | undefined {
  const trimmed = decodeHtmlEntities(rawHref).trim();
  if (!isHttpsUrl(trimmed)) {
    return undefined;
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return undefined;
  }
  const host = parsed.hostname.toLowerCase();
  if (
    EXCLUDED_ORGANIZER_HOSTS.some(
      (domain) => host === domain || host.endsWith(`.${domain}`),
    )
  ) {
    return undefined;
  }
  let pathname = parsed.pathname;
  try {
    pathname = decodeURIComponent(pathname);
  } catch {
    // Keep the raw pathname if percent-decoding fails.
  }
  if (ASSET_FILE_EXTENSION_PATTERN.test(pathname)) {
    return undefined;
  }
  return trimmed;
}

function stripScriptAndStyleBlocks(html: string): string {
  return html
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ');
}

export function extractOfficialWebsiteUrl(html: string): string | undefined {
  const sanitizedHtml = stripScriptAndStyleBlocks(html);
  const metadataRowPattern =
    /<dt\b[^>]*>([\s\S]*?)<\/dt>\s*<dd\b[^>]*>([\s\S]*?)<\/dd>/gi;
  for (const match of sanitizedHtml.matchAll(metadataRowPattern)) {
    const label = stripHtmlTags(match[1] ?? '');
    if (!/\bwebsite\b/i.test(label)) {
      continue;
    }
    for (const anchor of extractHtmlAnchors(match[2] ?? '')) {
      const normalized = normalizeOrganizerWebsiteUrl(anchor.href);
      if (normalized !== undefined) {
        return normalized;
      }
    }
  }
  for (const anchor of extractHtmlAnchors(sanitizedHtml)) {
    if (!VISIT_WEBSITE_TEXT_PATTERN.test(anchor.text)) {
      continue;
    }
    const normalized = normalizeOrganizerWebsiteUrl(anchor.href);
    if (normalized !== undefined) {
      return normalized;
    }
  }
  return undefined;
}

function isOrganiserHandledHtml(html: string): boolean {
  const text = stripHtmlTags(stripScriptAndStyleBlocks(html)).toLowerCase();
  return (
    /handled\s+by\s+the\s+organi[sz]er\s*,?\s*not\s+on\s+bibly/.test(text) ||
    /online\s+registration\s+on\s+bibly\s+will\s+be\s+enabled\s+once\s+the\s+organi[sz]er\s+joins/.test(
      text,
    )
  );
}

function extractEventPageMetadata(html: string): EventPageMetadata {
  const surface = extractSurfaceFromPageHtml(html);
  const officialWebsiteUrl = extractOfficialWebsiteUrl(html);
  return {
    ...(surface !== undefined ? { surface } : {}),
    categories: extractCategoriesFromPageHtml(html),
    ...(officialWebsiteUrl !== undefined ? { officialWebsiteUrl } : {}),
    ...(isOrganiserHandledHtml(html) ? { organiserHandled: true } : {}),
  };
}

function extractCategoriesFromDescription(
  description: string,
): Category[] {
  const withoutBoilerplate = description
    .replace(/\s*Race details and entry information on Bibly\.?\s*$/i, '')
    .trim();
  if (withoutBoilerplate.length === 0) {
    return [];
  }
  const afterLocation = /^[^.]*\.\s*([\s\S]*)$/.exec(withoutBoilerplate);
  return parseCategoriesFromDistanceText(
    afterLocation?.[1] ?? withoutBoilerplate,
  );
}

function inferDiscipline(
  title: string,
  description: string,
  surface?: string,
): Discipline {
  if (
    HYROX_PATTERN.test(title) ||
    HYROX_PATTERN.test(description) ||
    surface === 'hyrox'
  ) {
    return 'hyrox';
  }
  if (
    surface === 'trail' ||
    TRAIL_PATTERNS.some(
      (pattern) => pattern.test(title) || pattern.test(description),
    )
  ) {
    return 'trail';
  }
  return 'road';
}

function tokenizeAvailability(value: string): string {
  const parts = value.trim().toLowerCase().split(/[/#:]+/);
  const last = parts[parts.length - 1] ?? value;
  return last.replace(/[^a-z]/g, '');
}

function mapAvailability(value: string): RegistrationStatus | undefined {
  const token = tokenizeAvailability(value);
  if (token === 'instock') {
    return 'open';
  }
  if (token === 'soldout') {
    return 'sold_out';
  }
  if (token === 'outofstock' || token === 'discontinued') {
    return 'closed';
  }
  return undefined;
}

function collectOfferAvailability(offers: unknown, out: string[]): void {
  if (Array.isArray(offers)) {
    for (const entry of offers) {
      collectOfferAvailability(entry, out);
    }
    return;
  }
  if (!isRecord(offers)) {
    return;
  }
  const availability = offers.availability;
  if (typeof availability === 'string') {
    out.push(availability);
  } else if (Array.isArray(availability)) {
    for (const entry of availability) {
      if (typeof entry === 'string') {
        out.push(entry);
      }
    }
  }
  if (offers.offers !== undefined) {
    collectOfferAvailability(offers.offers, out);
  }
}

function collectOfferNodes(
  offers: unknown,
  out: Array<Record<string, unknown>>,
): void {
  if (Array.isArray(offers)) {
    for (const entry of offers) {
      collectOfferNodes(entry, out);
    }
    return;
  }
  if (!isRecord(offers)) {
    return;
  }
  out.push(offers);
  if (offers.offers !== undefined) {
    collectOfferNodes(offers.offers, out);
  }
}

function parseRegistrationWindow(offers: unknown): RegistrationWindow {
  const availabilityValues: string[] = [];
  collectOfferAvailability(offers, availabilityValues);
  let status: RegistrationStatus = 'unknown';
  for (const availability of availabilityValues) {
    const mapped = mapAvailability(availability);
    if (mapped !== undefined) {
      status = mapped;
      break;
    }
  }

  const nodes: Array<Record<string, unknown>> = [];
  collectOfferNodes(offers, nodes);
  let url: string | undefined;
  let opensAt: string | undefined;
  let closesAt: string | undefined;
  for (const node of nodes) {
    if (url === undefined) {
      const candidate = asNonEmptyString(node.url);
      if (candidate !== undefined && isHttpsUrl(candidate)) {
        url = candidate;
      }
    }
    if (opensAt === undefined) {
      const candidate = asNonEmptyString(node.validFrom);
      if (candidate !== undefined && isValidTimestamp(candidate)) {
        opensAt = candidate;
      }
    }
    if (closesAt === undefined) {
      const candidate = asNonEmptyString(node.validThrough);
      if (candidate !== undefined && isValidTimestamp(candidate)) {
        closesAt = candidate;
      }
    }
  }

  return {
    status,
    ...(url !== undefined ? { url } : {}),
    ...(opensAt !== undefined ? { opensAt } : {}),
    ...(closesAt !== undefined ? { closesAt } : {}),
  };
}

function resolveOfficialUrl(
  rawUrl: string | undefined,
  fallbackUrl: string | undefined,
): string | undefined {
  for (const candidate of [rawUrl, fallbackUrl]) {
    if (candidate === undefined) {
      continue;
    }
    const trimmed = candidate.trim();
    if (trimmed.length === 0) {
      continue;
    }
    try {
      const resolved = new URL(trimmed, BIBLY_HK_URL).toString();
      if (isHttpsUrl(resolved)) {
        return resolved;
      }
    } catch {
      // Ignore invalid candidates and keep looking.
    }
  }
  return undefined;
}

function buildBiblyBaseId(
  name: string,
  startDate: string,
  sourceUrl: string | undefined,
): string {
  const generated = buildRaceId(name, startDate);
  if (!generated.startsWith('-')) {
    return generated;
  }
  if (sourceUrl !== undefined) {
    try {
      const url = new URL(sourceUrl);
      const segments = url.pathname.split('/').filter((part) => part.length > 0);
      const slug = segments[segments.length - 1];
      if (slug !== undefined) {
        const normalizedSlug = slugify(slug);
        if (normalizedSlug.length > 0) {
          const year = startDate.slice(0, 4);
          const withoutTrailingYear = normalizedSlug.replace(
            new RegExp(`-${year}$`),
            '',
          );
          if (withoutTrailingYear.length > 0) {
            return `${withoutTrailingYear}-${year}`;
          }
        }
      }
    } catch {
      // Fall through to the deterministic prefix fallback.
    }
  }
  return `bibly-hk-${startDate}`;
}

function subtractDays(isoDate: string, days: number): string {
  const [year, month, day] = isoDate.split('-').map((value) => Number(value));
  const date = new Date(Date.UTC(year!, month! - 1, day!));
  date.setUTCDate(date.getUTCDate() - days);
  return date.toISOString().slice(0, 10);
}

function buildBiblyRaceRecord(
  sportsEvent: Record<string, unknown>,
  options: ParseBiblyEventOptions & { metadata?: EventPageMetadata } = {},
): SourceRaceRecord | null {
  if (isEventCancelled(sportsEvent.eventStatus)) {
    return null;
  }

  const rawName = asNonEmptyString(sportsEvent.name);
  if (rawName === undefined) {
    throw new SourceParseError(
      BIBLY_HK_SOURCE_ID,
      'Bibly SportsEvent JSON-LD is missing a name',
    );
  }
  const name = splitBilingualName(rawName);
  if (name.en.length === 0) {
    throw new SourceParseError(
      BIBLY_HK_SOURCE_ID,
      'Bibly SportsEvent JSON-LD has an empty name',
    );
  }

  const startDate = parseEventDate(sportsEvent.startDate);
  if (startDate === undefined) {
    throw new SourceParseError(
      BIBLY_HK_SOURCE_ID,
      `Bibly event "${name.en}" has an invalid or missing startDate: ${String(
        sportsEvent.startDate,
      )}`,
    );
  }

  const verifiedAt =
    options.verifiedAt !== undefined && isValidIsoDate(options.verifiedAt)
      ? options.verifiedAt
      : new Date().toISOString().slice(0, 10);
  const minDate =
    options.minDate ?? subtractDays(verifiedAt, BIBLY_HK_PAST_EVENT_GRACE_DAYS);
  if (!isValidIsoDate(minDate)) {
    throw new SourceParseError(
      BIBLY_HK_SOURCE_ID,
      `Invalid minDate for Bibly fetch: ${minDate}`,
    );
  }
  if (startDate < minDate) {
    return null;
  }

  const rawEndDate = parseEventDate(sportsEvent.endDate);
  const endDate =
    rawEndDate !== undefined && rawEndDate > startDate
      ? rawEndDate
      : undefined;

  const description = cleanJsonText(sportsEvent.description) ?? '';
  const locationName = extractLocationName(sportsEvent.location);
  const venue =
    locationName !== undefined && !isGenericHongKongLocation(locationName)
      ? { en: locationName }
      : undefined;

  const metadataCategories = options.metadata?.categories ?? [];
  const categories =
    metadataCategories.length > 0
      ? metadataCategories.map((category) => ({
          name: { ...category.name },
          ...(category.distanceKm !== undefined
            ? { distanceKm: category.distanceKm }
            : {}),
          ...(category.elevationGainM !== undefined
            ? { elevationGainM: category.elevationGainM }
            : {}),
        }))
      : extractCategoriesFromDescription(description);

  const discipline = inferDiscipline(
    name.en,
    description,
    options.metadata?.surface,
  );

  const rawEventUrl =
    asNonEmptyString(sportsEvent.url) ?? asNonEmptyString(sportsEvent['@id']);
  const fallbackOfficialUrl = resolveOfficialUrl(rawEventUrl, options.sourceUrl);
  const officialUrl = resolveOfficialUrl(
    options.metadata?.officialWebsiteUrl,
    fallbackOfficialUrl,
  );
  if (officialUrl === undefined) {
    throw new SourceParseError(
      BIBLY_HK_SOURCE_ID,
      `Bibly event "${name.en}" is missing a valid https official URL`,
    );
  }

  const biblyEventUrl =
    (rawEventUrl !== undefined ? normalizeBiblyEventUrl(rawEventUrl) : undefined) ??
    (options.sourceUrl !== undefined
      ? normalizeBiblyEventUrl(options.sourceUrl)
      : undefined);
  const sourceUrl = biblyEventUrl;
  const baseId = buildBiblyBaseId(name.en, startDate, sourceUrl);
  const usedIds = options.usedIds ?? new Set<string>();
  const id = makeUniqueId(baseId, usedIds);

  const registration = parseRegistrationWindow(sportsEvent.offers);
  if (
    registration.status !== 'unknown' &&
    options.metadata?.organiserHandled !== true &&
    registration.url === undefined &&
    biblyEventUrl !== undefined
  ) {
    registration.url = biblyEventUrl;
  }

  const record: SourceRaceRecord = {
    id,
    name,
    discipline,
    region: 'hk',
    countryCode: 'HK',
    city: { en: 'Hong Kong', 'zh-HK': '香港' },
    ...(venue !== undefined ? { venue } : {}),
    startDate,
    ...(endDate !== undefined ? { endDate } : {}),
    series: [],
    categories,
    registration,
    officialUrl,
    provenance: {
      sources: [BIBLY_HK_SOURCE_ID],
      lastVerifiedAt: verifiedAt,
      hasManualOverride: false,
    },
  };

  return sourceRaceRecordSchema.parse(record);
}

/**
 * Parses a public Bibly event page's `schema.org/SportsEvent` JSON-LD and
 * structured page metadata into a validated source race record. Returns `null`
 * for cancelled or too-old (before `minDate`) events.
 */
export function parseBiblyEventPageHtml(
  html: string,
  options: ParseBiblyEventOptions = {},
): SourceRaceRecord | null {
  const sportsEvent = findSportsEventNode(html);
  if (sportsEvent === undefined) {
    throw new SourceParseError(
      BIBLY_HK_SOURCE_ID,
      'Unexpected Bibly event markup: missing SportsEvent JSON-LD',
    );
  }
  return buildBiblyRaceRecord(sportsEvent, {
    ...options,
    metadata: extractEventPageMetadata(html),
  });
}

export async function fetchBiblyHkRaces(
  context: ConnectorContext,
  options: BiblyHkFetchOptions = {},
): Promise<SourceRaceRecord[]> {
  const verifiedAt = verificationDate(context);
  const maxEvents = options.maxEvents ?? DEFAULT_BIBLY_HK_MAX_EVENTS;
  if (!Number.isInteger(maxEvents) || maxEvents <= 0) {
    throw new Error('Bibly HK maxEvents must be a positive integer');
  }
  const minDate =
    options.minDate ??
    subtractDays(verifiedAt, BIBLY_HK_PAST_EVENT_GRACE_DAYS);
  if (!isValidIsoDate(minDate)) {
    throw new Error('Bibly HK minDate must be a valid ISO date (YYYY-MM-DD)');
  }
  const warn =
    options.warn ?? ((message: string) => console.warn(message));

  const response = await context.client.get(BIBLY_HK_URL);
  const { eventUrls, embeddedEvents } = extractBiblyHkListingData(response.body);
  if (eventUrls.length === 0) {
    throw new SourceParseError(
      BIBLY_HK_SOURCE_ID,
      'Unexpected Bibly HK listing markup: no valid public event links found',
    );
  }

  const selectedUrls = eventUrls.slice(0, maxEvents);
  const records: SourceRaceRecord[] = [];
  const usedIds = new Set<string>();

  for (const url of selectedUrls) {
    try {
      const embeddedEvent = embeddedEvents.get(url);
      let record: SourceRaceRecord | null;
      if (embeddedEvent !== undefined) {
        record = buildBiblyRaceRecord(embeddedEvent, {
          sourceUrl: url,
          verifiedAt,
          minDate,
          usedIds,
        });
      } else {
        const eventResponse = await context.client.get(url);
        record = parseBiblyEventPageHtml(eventResponse.body, {
          sourceUrl: url,
          verifiedAt,
          minDate,
          usedIds,
        });
      }
      if (record !== null) {
        records.push(record);
      }
    } catch (error) {
      if (error instanceof ComplianceBlockedError) {
        throw error;
      }
      const detail = error instanceof Error ? error.message : String(error);
      warn(`Warning: bibly-hk skipped event page ${url}: ${detail}`);
    }
  }

  records.sort(
    (a, b) =>
      (a.startDate < b.startDate ? -1 : a.startDate > b.startDate ? 1 : 0) ||
      (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  );
  return records.map((record) => sourceRaceRecordSchema.parse(record));
}

export const biblyHkConnector = {
  id: 'bibly-hk' as const,
  displayName: 'Bibly Hong Kong',
  fetchRaces: fetchBiblyHkRaces,
};
