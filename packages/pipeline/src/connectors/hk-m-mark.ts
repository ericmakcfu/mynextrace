import { isHttpsUrl, type SourceRaceRecord } from '../schema';
import { parseCsv } from './csv';
import { parseMmarkDateRange } from './dates';
import { SourceParseError } from './errors';
import { buildRaceId, makeUniqueId } from './text';
import {
  verificationDate,
  type Connector,
  type ConnectorContext,
} from './types';

export const HK_M_MARK_SOURCE_ID = 'hk-m-mark';
export const HK_M_MARK_CSV_URL =
  'https://www.cstb.gov.hk/datagovhk/cstbdiv011/resource.csv';
export const HK_M_MARK_SERIES = 'hk-m-mark';

const REQUIRED_COLUMNS = [
  'date_en',
  'event_name_en',
  'event_name_tc',
  'venue_en',
  'venue_tc',
  'website',
] as const;

const EXCLUSION_PATTERNS: ReadonlyArray<RegExp> = [
  /\btennis\b/i,
  /\bsnooker\b/i,
  /\bbilliards?\b/i,
  /\bgolf\b/i,
  /\bequestrian\b/i,
  /\bhorse\s+(?:show|racing)\b/i,
  /\bbadminton\b/i,
  /\besports?\b/i,
  /\brugby\b/i,
  /\bsevens\b/i,
  /\bsquash\b/i,
  /\bcycling\b/i,
  /\buci\b/i,
  /\bfootball\b/i,
  /\bsoccer\b/i,
  /\bfifa\b/i,
  /\bvolleyball\b/i,
  /\bfencing\b/i,
  /\bchess\b/i,
  /\bdragon\s+boat\b/i,
  /\bbasketball\b/i,
  /\bbaseball\b/i,
  /\bsoftball\b/i,
  /\bswimming\b/i,
  /\btriathlon\b/i,
  /\bduathlon\b/i,
  /\bcricket\b/i,
  /\bhockey\b/i,
  /\bnetball\b/i,
  /\bhandball\b/i,
  /\blacrosse\b/i,
  /\bgymnastics\b/i,
  /\barchery\b/i,
  /\bsailing\b/i,
  /\browing\b/i,
  /\bkarate\b/i,
  /\bjudo\b/i,
  /\btaekwondo\b/i,
  /\bboxing\b/i,
  /\bwrestling\b/i,
  /\bweightlifting\b/i,
  /\bbowling\b/i,
  /\bdarts\b/i,
  /網球/,
  /桌球/,
  /高爾夫/,
  /馬術/,
  /羽毛球/,
  /電競/,
  /欖球/,
  /壁球/,
  /單車/,
  /足球/,
  /排球/,
  /劍擊/,
  /象棋/,
  /龍舟/,
  /籃球/,
  /棒球/,
  /壘球/,
  /游泳/,
  /三項鐵人/,
];

const HYROX_PATTERN = /\bhyrox\b/i;

const TRAIL_PATTERNS: ReadonlyArray<RegExp> = [
  /\b(?:trail|ultra(?:-?trail)?|skyrunning|fell\s+running|mountain\s+running)\b/i,
  /越野/,
  /山徑/,
  /山跑/,
];

const ROAD_PATTERNS: ReadonlyArray<RegExp> = [
  /\b(?:marathon|half\s+marathon|road\s+(?:race|running)|running|run)\b/i,
  /\b\d+(?:\.\d+)?\s?k(?:m)?\b/i,
  /馬拉松/,
  /半馬/,
  /全馬/,
  /長跑/,
  /路跑/,
  /跑步/,
  /十公里/,
  /公里賽/,
];

type TargetDiscipline = 'road' | 'trail' | 'hyrox';

function classifyEvent(nameEn: string, nameTc: string): TargetDiscipline | undefined {
  const combined = `${nameEn}\n${nameTc}`;
  if (EXCLUSION_PATTERNS.some((pattern) => pattern.test(combined))) {
    return undefined;
  }
  if (HYROX_PATTERN.test(combined)) {
    return 'hyrox';
  }
  if (TRAIL_PATTERNS.some((pattern) => pattern.test(combined))) {
    return 'trail';
  }
  if (ROAD_PATTERNS.some((pattern) => pattern.test(combined))) {
    return 'road';
  }
  return undefined;
}

function normalizeOfficialUrl(raw: string): string | undefined {
  let value = raw.trim();
  if (value.length === 0) {
    return undefined;
  }
  if (value.startsWith('//')) {
    value = `https:${value}`;
  } else if (/^http:\/\//i.test(value)) {
    value = value.replace(/^http:\/\//i, 'https://');
  } else if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(value)) {
    value = `https://${value}`;
  }
  if (!isHttpsUrl(value)) {
    return undefined;
  }
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    return undefined;
  }
  const labels = parsed.hostname.split('.');
  const tld = labels[labels.length - 1] ?? '';
  if (
    labels.length < 2 ||
    labels.some((label) => label.length === 0) ||
    tld.length < 2
  ) {
    return undefined;
  }
  return value;
}

export async function fetchHkMMarkRaces(
  context: ConnectorContext,
): Promise<SourceRaceRecord[]> {
  const verifiedAt = verificationDate(context);
  const response = await context.client.get(HK_M_MARK_CSV_URL);
  const rows = parseCsv(response.body);

  let headerIndex = 0;
  while (
    headerIndex < rows.length &&
    rows[headerIndex]!.every((cell) => cell.trim().length === 0)
  ) {
    headerIndex += 1;
  }
  if (headerIndex >= rows.length) {
    throw new SourceParseError(HK_M_MARK_SOURCE_ID, 'CSV is empty');
  }

  const header = rows[headerIndex]!.map((cell) => cell.trim());
  const columnIndex = new Map<string, number>();
  for (const [index, name] of header.entries()) {
    if (name.length > 0 && !columnIndex.has(name)) {
      columnIndex.set(name, index);
    }
  }
  const missingColumns = REQUIRED_COLUMNS.filter((name) => !columnIndex.has(name));
  if (missingColumns.length > 0) {
    throw new SourceParseError(
      HK_M_MARK_SOURCE_ID,
      `CSV is missing required columns: ${missingColumns.join(', ')}`,
    );
  }

  const records: SourceRaceRecord[] = [];
  const usedIds = new Set<string>();

  for (const row of rows.slice(headerIndex + 1)) {
    if (row.every((cell) => cell.trim().length === 0)) {
      continue;
    }
    const getValue = (column: string): string => {
      const index = columnIndex.get(column);
      return index === undefined ? '' : (row[index] ?? '').trim();
    };

    const nameEn = getValue('event_name_en');
    const nameTc = getValue('event_name_tc');
    if (nameEn.length === 0) {
      continue;
    }
    const discipline = classifyEvent(nameEn, nameTc);
    if (discipline === undefined) {
      continue;
    }

    const rawDate = getValue('date_en');
    const dateRange = parseMmarkDateRange(rawDate);
    if (dateRange === undefined) {
      throw new SourceParseError(
        HK_M_MARK_SOURCE_ID,
        `Unsupported date "${rawDate}" for event "${nameEn}"`,
      );
    }

    const officialUrl = normalizeOfficialUrl(getValue('website'));
    if (officialUrl === undefined) {
      continue;
    }

    const venueEn = getValue('venue_en');
    const venueTc = getValue('venue_tc');
    const rawId = buildRaceId(nameEn, dateRange.startDate);
    const baseId = rawId.startsWith('-')
      ? `hk-m-mark-${dateRange.startDate}`
      : rawId;
    const id = makeUniqueId(baseId, usedIds);

    records.push({
      id,
      name: {
        en: nameEn,
        ...(nameTc.length > 0 ? { 'zh-HK': nameTc } : {}),
      },
      discipline,
      region: 'hk',
      countryCode: 'HK',
      city: { en: 'Hong Kong', 'zh-HK': '香港' },
      ...(venueEn.length > 0
        ? {
            venue: {
              en: venueEn,
              ...(venueTc.length > 0 ? { 'zh-HK': venueTc } : {}),
            },
          }
        : {}),
      startDate: dateRange.startDate,
      ...(dateRange.endDate !== undefined ? { endDate: dateRange.endDate } : {}),
      series: [HK_M_MARK_SERIES],
      categories: [],
      registration: { status: 'unknown' },
      officialUrl,
      provenance: {
        sources: [HK_M_MARK_SOURCE_ID],
        lastVerifiedAt: verifiedAt,
        hasManualOverride: false,
      },
    });
  }

  if (records.length === 0) {
    throw new SourceParseError(
      HK_M_MARK_SOURCE_ID,
      'CSV contained no supported road, trail, or HYROX events',
    );
  }

  records.sort(
    (a, b) =>
      (a.startDate < b.startDate ? -1 : a.startDate > b.startDate ? 1 : 0) ||
      (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  );
  return records;
}

export const hkMMarkConnector: Connector = {
  id: HK_M_MARK_SOURCE_ID,
  displayName: 'DATA.GOV.HK "M" Mark Events',
  fetchRaces: (context: ConnectorContext) => fetchHkMMarkRaces(context),
};
