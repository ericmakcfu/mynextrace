import {
  isHttpsUrl,
  isValidIsoDate,
  sourceRaceRecordSchema,
  type Category,
  type SourceRaceRecord,
} from '../schema';
import { SourceParseError } from './errors';
import { buildRaceId, makeUniqueId } from './text';
import { verificationDate, type ConnectorContext } from './types';

export const HKAAA_SOURCE_ID = 'hkaaa';
export const HKAAA_EN_URL = 'https://hkaaa.com/en/contest/contestlist';
export const HKAAA_TC_URL = 'https://hkaaa.com/tc/contest/contestlist';
export const HKAAA_SERIES = 'hkaaa';
export const HKAAA_DEFAULT_MIN_DATE_DAYS_BACK = 30;

export interface HkaaaParseOptions {
  /** Minimum inclusive ISO start date to keep; defaults to verification date - 30 days. */
  minDate?: string;
}

interface HkaaaRawContest {
  id: string;
  code: string;
  name: string;
  type?: number;
  type_name: string;
  registration_date_from: string;
  registration_date_to: string;
  short_url: string;
}

interface HkaaaNormalizedEntry {
  code: string;
  name: string;
  discipline: 'road' | 'trail';
  startDate: string;
  endDate?: string;
  shortUrl: string;
}

const ROAD_TYPE_NAMES = new Set(['road races', '道路長跑賽']);
const TRAIL_TYPE_NAMES = new Set([
  'trail races',
  '山路賽',
  'cross country races',
  '越野賽',
]);
const EXCLUDED_TYPE_NAMES = new Set([
  'track & field',
  '田徑賽',
  'race walking',
  '競走賽',
]);

const FLIGHT_PUSH_PATTERN =
  /self\.__next_f\.push\(\s*\[\s*\d+\s*,\s*("(?:[^"\\]|\\.)*")\s*\]\s*\)/g;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function asTrimmedString(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function unescapeEmbeddedJson(value: string): string {
  return value.replace(/\\(["\\])/g, '$1');
}

function extractFlightPayload(html: string): string {
  const chunks: string[] = [];
  for (const match of html.matchAll(FLIGHT_PUSH_PATTERN)) {
    const literal = match[1];
    if (literal === undefined) {
      continue;
    }
    try {
      const parsed: unknown = JSON.parse(literal);
      if (typeof parsed === 'string') {
        chunks.push(parsed);
      }
    } catch {
      chunks.push(unescapeEmbeddedJson(literal.slice(1, -1)));
    }
  }
  return chunks.join('');
}

function findMatchingBrace(text: string, start: number): number {
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let index = start; index < text.length; index += 1) {
    const char = text[index];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (char === '\\') {
        escaped = true;
      } else if (char === '"') {
        inString = false;
      }
      continue;
    }
    if (char === '"') {
      inString = true;
    } else if (char === '{') {
      depth += 1;
    } else if (char === '}') {
      depth -= 1;
      if (depth === 0) {
        return index;
      }
    }
  }
  return -1;
}

function toRawContest(value: Record<string, unknown>): HkaaaRawContest | undefined {
  const name = asTrimmedString(value.name);
  if (name.length === 0) {
    return undefined;
  }

  let type: number | undefined;
  if (typeof value.type === 'number' && Number.isFinite(value.type)) {
    type = value.type;
  } else if (typeof value.type === 'string' && value.type.trim().length > 0) {
    const parsed = Number(value.type.trim());
    if (Number.isFinite(parsed)) {
      type = parsed;
    }
  }

  const typeName = asTrimmedString(value.type_name);
  if (type === undefined && typeName.length === 0) {
    return undefined;
  }

  const registrationDateFrom = asTrimmedString(value.registration_date_from);
  const registrationDateTo = asTrimmedString(value.registration_date_to);
  if (registrationDateFrom.length === 0 && registrationDateTo.length === 0) {
    return undefined;
  }

  const rawId = value.id;
  const id =
    typeof rawId === 'string' || typeof rawId === 'number'
      ? String(rawId).trim()
      : '';
  const rawCode = value.code;
  const code =
    typeof rawCode === 'string' || typeof rawCode === 'number'
      ? String(rawCode).trim()
      : '';

  return {
    id,
    code,
    name,
    ...(type !== undefined ? { type } : {}),
    type_name: typeName,
    registration_date_from: registrationDateFrom,
    registration_date_to: registrationDateTo,
    short_url: asTrimmedString(value.short_url),
  };
}

function collectContestsFromText(
  text: string,
  found: HkaaaRawContest[],
  seen: Set<string>,
): void {
  for (let index = 0; index < text.length; index += 1) {
    if (text[index] !== '{') {
      continue;
    }
    const end = findMatchingBrace(text, index);
    if (end === -1) {
      continue;
    }
    const candidate = text.slice(index, end + 1);
    if (!candidate.includes('"name"')) {
      continue;
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(candidate);
    } catch {
      continue;
    }
    if (!isRecord(parsed)) {
      continue;
    }
    const contest = toRawContest(parsed);
    if (contest === undefined) {
      continue;
    }
    const key = [
      contest.id,
      contest.code,
      contest.name,
      contest.type ?? '',
      contest.type_name,
      contest.registration_date_from,
      contest.registration_date_to,
      contest.short_url,
    ].join('\u0000');
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    found.push(contest);
  }
}

function extractContestEntries(html: string): HkaaaRawContest[] {
  const found: HkaaaRawContest[] = [];
  const seen = new Set<string>();
  const payload = extractFlightPayload(html);
  collectContestsFromText(payload, found, seen);
  if (payload.includes('\\"')) {
    collectContestsFromText(unescapeEmbeddedJson(payload), found, seen);
  }
  collectContestsFromText(html, found, seen);
  return found;
}

function resolveHkaaaDiscipline(raw: HkaaaRawContest): 'road' | 'trail' | undefined {
  if (raw.type === 1) {
    return 'road';
  }
  if (raw.type === 6 || raw.type === 4) {
    return 'trail';
  }
  if (raw.type === 2 || raw.type === 3) {
    return undefined;
  }
  const typeName = raw.type_name.trim().toLowerCase().replace(/\s+/g, ' ');
  if (ROAD_TYPE_NAMES.has(typeName)) {
    return 'road';
  }
  if (TRAIL_TYPE_NAMES.has(typeName)) {
    return 'trail';
  }
  if (EXCLUDED_TYPE_NAMES.has(typeName)) {
    return undefined;
  }
  return undefined;
}

function parseHkaaaIsoDate(value: string): string | undefined {
  const trimmed = value.trim();
  if (isValidIsoDate(trimmed)) {
    return trimmed;
  }
  const match = /^(\d{4}-\d{2}-\d{2})(?:[T\s]|$)/.exec(trimmed);
  if (match === null) {
    return undefined;
  }
  const candidate = match[1] ?? '';
  return isValidIsoDate(candidate) ? candidate : undefined;
}

function shiftIsoDate(isoDate: string, days: number): string {
  const [year, month, day] = isoDate.split('-').map(Number);
  const date = new Date(Date.UTC(year ?? 0, (month ?? 1) - 1, day ?? 1));
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function normalizeHkaaaEntries(
  rawEntries: HkaaaRawContest[],
  minDate: string,
): HkaaaNormalizedEntry[] {
  const entries: HkaaaNormalizedEntry[] = [];
  for (const raw of rawEntries) {
    const discipline = resolveHkaaaDiscipline(raw);
    if (discipline === undefined) {
      continue;
    }
    const startDate = parseHkaaaIsoDate(raw.registration_date_from);
    if (startDate === undefined || startDate < minDate) {
      continue;
    }
    let endDate = parseHkaaaIsoDate(raw.registration_date_to);
    if (endDate !== undefined && (endDate < startDate || endDate === startDate)) {
      endDate = undefined;
    }
    entries.push({
      code: raw.code.trim(),
      name: raw.name.trim(),
      discipline,
      startDate,
      ...(endDate !== undefined ? { endDate } : {}),
      shortUrl: raw.short_url.trim(),
    });
  }
  return entries;
}

function addToIndex(map: Map<string, number[]>, key: string, index: number): void {
  const existing = map.get(key);
  if (existing === undefined) {
    map.set(key, [index]);
  } else {
    existing.push(index);
  }
}

function resolveHkaaaOfficialUrl(
  enEntry: HkaaaNormalizedEntry,
  tcEntry: HkaaaNormalizedEntry | undefined,
): string {
  const candidates = [enEntry.shortUrl, tcEntry?.shortUrl ?? ''];
  for (const candidate of candidates) {
    if (candidate.length > 0 && isHttpsUrl(candidate)) {
      return candidate;
    }
  }
  return HKAAA_EN_URL;
}

function inferHkaaaCategories(nameEn: string, nameZh?: string): Category[] {
  const combined = `${nameEn}\n${nameZh ?? ''}`;
  if (/\bhalf[-\s]?marathon\b/i.test(combined) || /半馬|半程馬拉松/.test(combined)) {
    return [{ name: { en: 'Half-Marathon' }, distanceKm: 21.1 }];
  }
  if (/\b(?:full[-\s]?)?marathon\b/i.test(combined) || /馬拉松/.test(combined)) {
    return [{ name: { en: 'Marathon' }, distanceKm: 42.195 }];
  }
  if (/\b10\s*(?:km|k)\b/i.test(combined) || /(?:10|十)\s*公里/.test(combined)) {
    return [{ name: { en: '10K' }, distanceKm: 10 }];
  }
  return [];
}

function compareRaceRecords(a: SourceRaceRecord, b: SourceRaceRecord): number {
  return (
    (a.startDate < b.startDate ? -1 : a.startDate > b.startDate ? 1 : 0) ||
    (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
  );
}

export function parseHkaaaContestPages(
  enHtml: string,
  tcHtml: string,
  verifiedAt: string,
  options: HkaaaParseOptions = {},
): SourceRaceRecord[] {
  const enRaw = extractContestEntries(enHtml);
  if (enRaw.length === 0) {
    throw new SourceParseError(
      HKAAA_SOURCE_ID,
      'No embedded competition data found in HKAAA English page',
    );
  }
  const tcRaw = extractContestEntries(tcHtml);
  if (tcRaw.length === 0) {
    throw new SourceParseError(
      HKAAA_SOURCE_ID,
      'No embedded competition data found in HKAAA Chinese page',
    );
  }

  const baseDate = parseHkaaaIsoDate(verifiedAt);
  if (baseDate === undefined) {
    throw new SourceParseError(
      HKAAA_SOURCE_ID,
      `Invalid verification date "${verifiedAt}"`,
    );
  }
  const minDate =
    options.minDate ?? shiftIsoDate(baseDate, -HKAAA_DEFAULT_MIN_DATE_DAYS_BACK);
  if (!isValidIsoDate(minDate)) {
    throw new SourceParseError(
      HKAAA_SOURCE_ID,
      `Invalid minDate option "${minDate}"`,
    );
  }

  const enEntries = normalizeHkaaaEntries(enRaw, minDate).sort(
    (a, b) =>
      (a.startDate < b.startDate ? -1 : a.startDate > b.startDate ? 1 : 0) ||
      (a.name < b.name ? -1 : a.name > b.name ? 1 : 0) ||
      (a.code < b.code ? -1 : a.code > b.code ? 1 : 0),
  );
  const tcEntries = normalizeHkaaaEntries(tcRaw, minDate);

  const tcByCode = new Map<string, number[]>();
  const tcByDateDiscipline = new Map<string, number[]>();
  for (const [index, entry] of tcEntries.entries()) {
    if (entry.code.length > 0) {
      addToIndex(tcByCode, entry.code.toUpperCase(), index);
    }
    addToIndex(tcByDateDiscipline, `${entry.startDate}\u0000${entry.discipline}`, index);
  }

  const usedTc = new Set<number>();
  const takeTc = (candidates: readonly number[] | undefined): number | undefined => {
    if (candidates === undefined) {
      return undefined;
    }
    for (const index of candidates) {
      if (!usedTc.has(index)) {
        usedTc.add(index);
        return index;
      }
    }
    return undefined;
  };

  const records: SourceRaceRecord[] = [];
  const usedIds = new Set<string>();
  for (const enEntry of enEntries) {
    let tcIndex: number | undefined;
    if (enEntry.code.length > 0) {
      tcIndex = takeTc(tcByCode.get(enEntry.code.toUpperCase()));
    }
    if (tcIndex === undefined) {
      tcIndex = takeTc(
        tcByDateDiscipline.get(`${enEntry.startDate}\u0000${enEntry.discipline}`),
      );
    }
    const tcEntry = tcIndex === undefined ? undefined : tcEntries[tcIndex];
    const zhName = tcEntry?.name;
    const rawId = buildRaceId(enEntry.name, enEntry.startDate);
    const baseId = rawId.startsWith('-') ? `hkaaa-${enEntry.startDate}` : rawId;
    const id = makeUniqueId(baseId, usedIds);

    const record: SourceRaceRecord = {
      id,
      name: {
        en: enEntry.name,
        ...(zhName !== undefined && zhName.length > 0 ? { 'zh-HK': zhName } : {}),
      },
      discipline: enEntry.discipline,
      region: 'hk',
      countryCode: 'HK',
      city: { en: 'Hong Kong', 'zh-HK': '香港' },
      startDate: enEntry.startDate,
      ...(enEntry.endDate !== undefined ? { endDate: enEntry.endDate } : {}),
      series: [HKAAA_SERIES],
      categories: inferHkaaaCategories(enEntry.name, zhName),
      registration: { status: 'unknown' },
      officialUrl: resolveHkaaaOfficialUrl(enEntry, tcEntry),
      provenance: {
        sources: [HKAAA_SOURCE_ID],
        lastVerifiedAt: verifiedAt,
        hasManualOverride: false,
      },
    };
    records.push(sourceRaceRecordSchema.parse(record));
  }

  if (records.length === 0) {
    throw new SourceParseError(
      HKAAA_SOURCE_ID,
      'HKAAA contest pages contained no supported upcoming road or trail competitions',
    );
  }

  records.sort(compareRaceRecords);
  return records;
}

export async function fetchHkaaaRaces(
  context: ConnectorContext,
): Promise<SourceRaceRecord[]> {
  const verifiedAt = verificationDate(context);
  const enResponse = await context.client.get(HKAAA_EN_URL);
  const tcResponse = await context.client.get(HKAAA_TC_URL);
  return parseHkaaaContestPages(enResponse.body, tcResponse.body, verifiedAt);
}

export const hkaaaConnector = {
  id: 'hkaaa' as const,
  displayName: 'HKAAA Official Calendar',
  fetchRaces: fetchHkaaaRaces,
};
