import {
  isHttpsUrl,
  isValidIsoDate,
  sourceRaceRecordSchema,
  type Category,
  type LocalizedText,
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

export const HKMP_SOURCE_ID = 'hkmarathonpro';
export const HKMP_URL = 'https://www.hkmarathonpro.com/';
export const HKMP_SERIES = 'hkmp';

export interface HkmpParseOptions {
  /** Inclusive ISO date cutoff; defaults to 30 days before verifiedAt. */
  minDate?: string;
}

const MIN_DATE_GRACE_DAYS = 30;

const DATE_ANCHOR_PATTERN =
  /\b(\d{1,2})\s*[-/]\s*(\d{1,2})\s*[-/]\s*(\d{4})\b/g;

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

function extractSpansByClass(html: string, className: string): string[] {
  const results: string[] = [];
  const openingPattern = /<span\b[^>]*>/gi;
  let opening: RegExpExecArray | null;
  while ((opening = openingPattern.exec(html)) !== null) {
    const openTag = opening[0];
    const classMatch = /\bclass\s*=\s*["']([^"']*)["']/i.exec(openTag);
    if (classMatch === null) {
      continue;
    }
    const classes = (classMatch[1] ?? '').split(/\s+/);
    if (!classes.includes(className)) {
      continue;
    }
    const innerStart = opening.index + openTag.length;
    const tokenPattern = /<span\b[^>]*>|<\/span\s*>/gi;
    tokenPattern.lastIndex = innerStart;
    let depth = 1;
    let innerEnd = html.length;
    let token: RegExpExecArray | null;
    while ((token = tokenPattern.exec(html)) !== null) {
      if (token[0].startsWith('</')) {
        depth -= 1;
        if (depth === 0) {
          innerEnd = token.index;
          break;
        }
      } else {
        depth += 1;
      }
    }
    results.push(html.slice(innerStart, innerEnd));
  }
  return results;
}

function extractBilingualNameLines(html: string): {
  en: string[];
  zh: string[];
} {
  const en: string[] = [];
  const zh: string[] = [];
  for (const className of ['Black_ENG_Name', 'Black_CHI_Race']) {
    for (const inner of extractSpansByClass(html, className)) {
      const lines = inner.split(/<br\s*\/?>/i);
      for (const rawLine of lines) {
        const line = cleanText(rawLine);
        if (line.length === 0) {
          continue;
        }
        if (/[\u3400-\u9fff]/.test(line)) {
          zh.push(line);
        } else if (/[A-Za-z]/.test(line)) {
          en.push(line);
        }
      }
    }
  }
  return { en: [...new Set(en)], zh: [...new Set(zh)] };
}

function formatDistanceLabel(value: number): string {
  return String(Number(value.toFixed(3)));
}

function extractCategories(cueText: string): Category[] {
  const seen = new Map<number, { en: boolean; zh: boolean }>();
  const distancePattern = /(\d{1,3}(?:\.\d+)?)\s*(km|k|公里)(?![A-Za-z])/gi;
  for (const match of cueText.matchAll(distancePattern)) {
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

  const hasHalfMarathonCue =
    /half[\s-]*marathon/i.test(cueText) || /半馬/.test(cueText);
  if (hasHalfMarathonCue) {
    const alreadyHasHalf = [...seen.keys()].some(
      (value) =>
        Math.abs(value - 21.0975) < 0.2 || Math.abs(value - 21.1) < 0.05,
    );
    if (!alreadyHasHalf) {
      const hasZhHalf = /半馬/.test(cueText);
      categories.push({
        name: {
          en: 'Half Marathon',
          ...(hasZhHalf ? { 'zh-HK': '半馬' } : {}),
        },
        distanceKm: 21.0975,
      });
    }
  }

  categories.sort(
    (a, b) =>
      (a.distanceKm ?? Number.MAX_SAFE_INTEGER) -
        (b.distanceKm ?? Number.MAX_SAFE_INTEGER) ||
      a.name.en.localeCompare(b.name.en),
  );
  return categories;
}

interface LinkCandidate {
  url: string;
  label: string;
}

function extractLinkCandidates(blockHtml: string): LinkCandidate[] {
  const candidates: LinkCandidate[] = [];
  const anchorPattern = /<a\b([^>]*)>([\s\S]*?)<\/a>/gi;
  for (const match of blockHtml.matchAll(anchorPattern)) {
    const attrs = match[1] ?? '';
    const hrefMatch = /\bhref\s*=\s*["']([^"']+)["']/i.exec(attrs);
    if (hrefMatch === null) {
      continue;
    }
    const rawHref = decodeHtmlEntities(hrefMatch[1] ?? '').trim();
    if (
      rawHref.length === 0 ||
      rawHref.startsWith('#') ||
      /^(?:javascript|mailto|tel):/i.test(rawHref)
    ) {
      continue;
    }
    let url: URL;
    try {
      url = new URL(rawHref, HKMP_URL);
    } catch {
      continue;
    }
    if (url.protocol === 'http:') {
      url.protocol = 'https:';
    }
    if (url.protocol !== 'https:') {
      continue;
    }
    const normalized = url.toString();
    if (!isHttpsUrl(normalized)) {
      continue;
    }
    candidates.push({
      url: normalized,
      label: cleanText(match[2] ?? ''),
    });
  }
  return candidates;
}

const EXCLUDED_LINK_LABEL =
  /\b(?:winner|winners|results?|leaderboards?|rankings?|receipts?|donations?|certificates?|measurement|photos?|videos?|post|news)\b|得獎|成績|收據|資助|丈量|證書|相片|影片|報導/i;

const DETAIL_LINK_LABEL =
  /\b(?:entry|entries|register|registration|sign\s*up|race\s+details|details|event\s+info|event\s+page|official|website)\b|報名|比賽詳情|詳情|賽事資料|章程|官方網站|官方/i;

function isExcludedLink(candidate: LinkCandidate): boolean {
  if (EXCLUDED_LINK_LABEL.test(candidate.label)) {
    return true;
  }
  let parsed: URL;
  try {
    parsed = new URL(candidate.url);
  } catch {
    return true;
  }
  const host = parsed.hostname.toLowerCase();
  let decodedPathname: string;
  try {
    decodedPathname = decodeURIComponent(parsed.pathname);
  } catch {
    decodedPathname = parsed.pathname;
  }
  const path = `${decodedPathname}${parsed.search}`.toLowerCase();

  if (
    host === 'werun.hk' ||
    host.endsWith('.werun.hk')
  ) {
    return true;
  }
  if (
    host === 'fitz.hk' ||
    host === 'www.fitz.hk' ||
    host === 'facebook.com' ||
    host.endsWith('.facebook.com') ||
    host === 'fb.com' ||
    host === 'flickr.com' ||
    host.endsWith('.flickr.com') ||
    host === 'run-pic.com' ||
    host.endsWith('.run-pic.com') ||
    host === 'sportsoho.com' ||
    host.endsWith('.sportsoho.com') ||
    host === 'soonnet.org' ||
    host.endsWith('.soonnet.org') ||
    host === 'hitwebcounter.com' ||
    host.endsWith('.hitwebcounter.com')
  ) {
    return true;
  }
  if (
    /^\/(?:images|race\s+result)/i.test(path) ||
    /\/(?:report|results?|leaderboards?|rankings?|receipts?|donations?|certificates?)(?:[/?#]|$)/i.test(
      path,
    ) ||
    /race[-_ ]?results?/i.test(path) ||
    /\.(?:pdf|xlt|xls|xlsx)$/i.test(decodedPathname)
  ) {
    return true;
  }
  return false;
}

const HKMP_SOLD_OUT_PATTERN =
  /已滿額|名額已滿|額滿|滿額|\b(?:sold\s*out|quota\s*full|entries?\s*full)\b/i;
const HKMP_CLOSED_PATTERN =
  /已截止|截止報名(?!日期)|報名截止(?!日期)|\bregistration\s*closed\b|\bentr(?:y|ies)\s*closed\b/i;
const HKMP_UPCOMING_PATTERN =
  /即將接受報名|即將開放報名|\bcoming\s*soon\b|\bopening\s*soon\b/i;
const HKMP_REGISTRATION_LINK_LABEL =
  /網上報名|線上報名|立即報名|\bonline\s*entry\b|\bregister\b/i;

function findHkmpRegistrationUrl(blockHtml: string): string | undefined {
  const anchorPattern = /<a\b([^>]*)>([\s\S]*?)<\/a>/gi;
  for (const match of blockHtml.matchAll(anchorPattern)) {
    const attrs = match[1] ?? '';
    const hrefMatch =
      /\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/i.exec(attrs);
    if (hrefMatch === null) {
      continue;
    }
    const rawHref = decodeHtmlEntities(
      hrefMatch[1] ?? hrefMatch[2] ?? hrefMatch[3] ?? '',
    ).trim();
    if (!isHttpsUrl(rawHref)) {
      continue;
    }
    const candidate: LinkCandidate = {
      url: rawHref,
      label: cleanText(match[2] ?? ''),
    };
    if (!HKMP_REGISTRATION_LINK_LABEL.test(candidate.label)) {
      continue;
    }
    if (isExcludedLink(candidate)) {
      continue;
    }
    return candidate.url;
  }
  return undefined;
}

export function extractHkmpRegistration(rowHtml: string): RegistrationWindow {
  const rowText = cleanText(rowHtml);
  if (HKMP_SOLD_OUT_PATTERN.test(rowText)) {
    return { status: 'sold_out' };
  }
  if (HKMP_CLOSED_PATTERN.test(rowText)) {
    return { status: 'closed' };
  }
  const entryUrl = findHkmpRegistrationUrl(rowHtml);
  if (entryUrl !== undefined) {
    return { status: 'open', url: entryUrl };
  }
  if (HKMP_UPCOMING_PATTERN.test(rowText)) {
    return { status: 'upcoming' };
  }
  return { status: 'unknown' };
}

function resolveOfficialUrl(blocks: readonly string[]): string {
  const candidates = blocks.flatMap(extractLinkCandidates);
  let best: { url: string; score: number } | undefined;

  for (const candidate of candidates) {
    if (isExcludedLink(candidate)) {
      continue;
    }
    const labelMatches = DETAIL_LINK_LABEL.test(candidate.label);
    const urlHint = /(?:entry|entries|register|registration|signup|sign-up)/i.test(
      candidate.url,
    );
    if (!labelMatches && !urlHint) {
      continue;
    }
    let parsed: URL;
    try {
      parsed = new URL(candidate.url);
    } catch {
      continue;
    }
    const path = parsed.pathname.toLowerCase();
    let score = 0;
    if (labelMatches) {
      score += 10;
    }
    if (urlHint) {
      score += 5;
    }
    if (path.endsWith('.pdf')) {
      score -= 10;
    }
    if (
      parsed.hostname === 'www.hkmarathonpro.com' ||
      parsed.hostname === 'hkmarathonpro.com'
    ) {
      score += 1;
    }
    if (best === undefined || score > best.score) {
      best = { url: candidate.url, score };
    }
  }

  return best?.url ?? HKMP_URL;
}

function buildName(
  enLines: readonly string[],
  zhLines: readonly string[],
  alts: readonly string[],
): LocalizedText | undefined {
  let en = enLines[0];
  const zh = zhLines[0];
  if (en === undefined && zh === undefined) {
    const alt = alts[0];
    if (alt === undefined) {
      return undefined;
    }
    en = alt;
  }
  if (en === undefined && zh !== undefined) {
    return { en: zh, 'zh-HK': zh };
  }
  if (en === undefined) {
    return undefined;
  }
  if (zh === undefined) {
    return { en };
  }
  return { en, 'zh-HK': zh };
}

export function parseHkmpScheduleHtml(
  html: string,
  verifiedAt: string,
  options: HkmpParseOptions = {},
): SourceRaceRecord[] {
  const minDate =
    options.minDate ??
    (isValidIsoDate(verifiedAt)
      ? shiftIsoDate(verifiedAt, -MIN_DATE_GRACE_DAYS)
      : undefined);
  if (minDate === undefined || !isValidIsoDate(minDate)) {
    throw new SourceParseError(
      HKMP_SOURCE_ID,
      `Invalid minDate option or verifiedAt date: ${String(options.minDate ?? verifiedAt)}`,
    );
  }

  const anchors: Array<{ index: number; isoDate: string }> = [];
  for (const match of html.matchAll(DATE_ANCHOR_PATTERN)) {
    const day = Number(match[1]);
    const month = Number(match[2]);
    const year = Number(match[3]);
    const isoDate = buildIsoDate(year, month, day);
    if (isoDate !== undefined) {
      anchors.push({ index: match.index ?? 0, isoDate });
    }
  }
  if (anchors.length === 0) {
    throw new SourceParseError(
      HKMP_SOURCE_ID,
      'Unexpected HKMP markup: no race schedule dates found',
    );
  }

  const blocksByDate = new Map<string, string[]>();
  for (const [index, anchor] of anchors.entries()) {
    const nextAnchor = anchors[index + 1];
    let chunk = html.slice(
      anchor.index,
      nextAnchor === undefined ? html.length : nextAnchor.index,
    );
    const rowEnd = /<\/tr\s*>/i.exec(chunk);
    if (rowEnd !== null) {
      chunk = chunk.slice(0, rowEnd.index);
    }
    const existing = blocksByDate.get(anchor.isoDate);
    if (existing === undefined) {
      blocksByDate.set(anchor.isoDate, [chunk]);
    } else {
      existing.push(chunk);
    }
  }

  const records: SourceRaceRecord[] = [];
  const usedIds = new Set<string>();

  for (const [startDate, blocks] of blocksByDate) {
    if (startDate < minDate) {
      continue;
    }
    const combined = blocks.join('\n');
    const alts = [
      ...combined.matchAll(
        /<img\b[^>]*\balt\s*=\s*["']([^"']*)["'][^>]*>/gi,
      ),
    ]
      .map((match) => cleanText(match[1] ?? ''))
      .filter((alt) => alt.length > 0);

    const { en, zh } = extractBilingualNameLines(combined);
    const name = buildName(en, zh, alts);
    if (name === undefined) {
      continue;
    }

    const cueText = [cleanText(combined), ...alts].join(' ');
    const categories = extractCategories(cueText);
    const officialUrl = resolveOfficialUrl(blocks);

    const rawId = buildRaceId(name.en, startDate);
    const baseId = rawId.startsWith('-')
      ? `${HKMP_SOURCE_ID}-${startDate}`
      : rawId;
    const id = makeUniqueId(baseId, usedIds);

    const record: SourceRaceRecord = {
      id,
      name,
      discipline: 'road',
      region: 'hk',
      countryCode: 'HK',
      city: { en: 'Hong Kong', 'zh-HK': '香港' },
      startDate,
      series: [HKMP_SERIES],
      categories,
      registration: extractHkmpRegistration(combined),
      officialUrl,
      provenance: {
        sources: [HKMP_SOURCE_ID],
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

export async function fetchHkmpRaces(
  context: ConnectorContext,
): Promise<SourceRaceRecord[]> {
  const verifiedAt = verificationDate(context);
  const response = await context.client.get(HKMP_URL, { encoding: 'big5' });
  return parseHkmpScheduleHtml(response.body, verifiedAt);
}

export const hkmarathonproConnector = {
  id: 'hkmarathonpro' as const,
  displayName: 'HK Marathon Promotion Society',
  fetchRaces: fetchHkmpRaces,
};
