import { isHttpsUrl, type RegistrationStatus, type SourceRaceRecord } from '../schema';
import { countryNameToCode } from './countries';
import { parseUtmbDate } from './dates';
import { SourceParseError } from './errors';
import { buildRaceId, makeUniqueId, slugify } from './text';
import {
  verificationDate,
  type Connector,
  type ConnectorContext,
} from './types';

export const UTMB_SOURCE_ID = 'utmb';
export const UTMB_SEARCH_URL = 'https://api.utmb.world/search/races';
export const UTMB_SERIES = 'utmb-world-series';
export const DEFAULT_UTMB_PAGE_SIZE = 100;
export const DEFAULT_UTMB_MAX_PAGES = 20;

export interface UtmbFetchOptions {
  pageSize?: number;
  maxPages?: number;
}

interface UtmbPage {
  nbHits: number;
  races: unknown[];
}

interface UtmbStats {
  distanceKm?: number;
  elevationGainM?: number;
  categoryWorldSeries?: string;
}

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

function asFiniteNumber(value: unknown): number | undefined {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : undefined;
  }
  if (typeof value === 'string' && value.trim().length > 0) {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : undefined;
  }
  return undefined;
}

function mapRegistrationStatus(status: string | undefined): RegistrationStatus {
  switch (status) {
    case 'registration_open':
    case 'open':
      return 'open';
    case 'available_soon':
    case 'coming_soon':
    case 'upcoming':
      return 'upcoming';
    case 'registration_sold_out':
    case 'sold_out':
      return 'sold_out';
    case 'registration_closed':
    case 'closed':
      return 'closed';
    case 'ballot':
      return 'ballot';
    default:
      return 'unknown';
  }
}

function parseUtmbStats(rawDetails: unknown): UtmbStats {
  if (!isRecord(rawDetails) || !Array.isArray(rawDetails.statsUp)) {
    return {};
  }
  const stats: UtmbStats = {};
  for (const entry of rawDetails.statsUp) {
    if (!isRecord(entry)) {
      continue;
    }
    const name = asNonEmptyString(entry.name);
    if (name === 'distance') {
      const distance = asFiniteNumber(entry.value);
      if (distance !== undefined && distance > 0) {
        stats.distanceKm = distance;
      }
    } else if (name === 'elevationGain') {
      const elevation = asFiniteNumber(entry.value);
      if (elevation !== undefined && elevation >= 0) {
        stats.elevationGainM = elevation;
      }
    } else if (name === 'categoryWorldSeries') {
      const category = asNonEmptyString(entry.value);
      if (category !== undefined) {
        stats.categoryWorldSeries = category;
      }
    }
  }
  return stats;
}

function splitLocation(rawLocation: string): {
  venue?: string;
  city: string;
  countryName: string;
} {
  const parts = rawLocation
    .split(',')
    .map((part) => part.trim())
    .filter((part) => part.length > 0);
  if (parts.length === 0) {
    return { city: rawLocation, countryName: '' };
  }
  if (parts.length === 1) {
    return { city: parts[0]!, countryName: parts[0]! };
  }
  const countryName = parts[parts.length - 1]!;
  if (parts.length === 2) {
    return { city: parts[0]!, countryName };
  }
  return {
    venue: parts.slice(0, -1).join(', '),
    city: parts.slice(1, -1).join(', '),
    countryName,
  };
}

function parseUtmbPage(payload: unknown, url: string): UtmbPage {
  if (!isRecord(payload)) {
    throw new SourceParseError(UTMB_SOURCE_ID, `Expected a JSON object from ${url}`);
  }
  const { nbHits, races } = payload;
  if (
    !Array.isArray(races) ||
    typeof nbHits !== 'number' ||
    !Number.isFinite(nbHits) ||
    nbHits < 0
  ) {
    throw new SourceParseError(
      UTMB_SOURCE_ID,
      `Unexpected response shape from ${url}: expected "races" array and numeric "nbHits"`,
    );
  }
  return { nbHits, races };
}

function normalizeUtmbRace(
  raw: unknown,
  verifiedAt: string,
  usedIds: Set<string>,
): SourceRaceRecord {
  if (!isRecord(raw)) {
    throw new SourceParseError(UTMB_SOURCE_ID, 'Race entry was not an object');
  }

  const rawId = raw.id;
  const name = asNonEmptyString(raw.name);
  if (name === undefined) {
    throw new SourceParseError(
      UTMB_SOURCE_ID,
      `Race entry ${String(rawId ?? '(unknown)')} is missing a name`,
    );
  }

  const rawStartDate = asNonEmptyString(raw.startDate);
  const startDate = rawStartDate === undefined ? undefined : parseUtmbDate(rawStartDate);
  if (startDate === undefined) {
    throw new SourceParseError(
      UTMB_SOURCE_ID,
      `Race "${name}" has an unsupported startDate: ${String(raw.startDate)}`,
    );
  }

  const rawLocation = asNonEmptyString(raw.startLocation);
  if (rawLocation === undefined) {
    throw new SourceParseError(
      UTMB_SOURCE_ID,
      `Race "${name}" is missing startLocation`,
    );
  }
  const { venue, city, countryName } = splitLocation(rawLocation);
  const countryCode = countryNameToCode(countryName);
  if (countryCode === undefined) {
    throw new SourceParseError(
      UTMB_SOURCE_ID,
      `Race "${name}" has an unmapped country: "${countryName}"`,
    );
  }

  const officialUrlCandidate =
    asNonEmptyString(raw.slug) ?? asNonEmptyString(raw.raceLink);
  if (officialUrlCandidate === undefined || !isHttpsUrl(officialUrlCandidate)) {
    throw new SourceParseError(
      UTMB_SOURCE_ID,
      `Race "${name}" is missing a valid https URL`,
    );
  }

  const stats = parseUtmbStats(raw.details);
  const categoryLabel =
    stats.categoryWorldSeries !== undefined
      ? stats.categoryWorldSeries.toUpperCase()
      : stats.distanceKm !== undefined
        ? `${stats.distanceKm} km`
        : name;
  const category = {
    name: { en: categoryLabel },
    ...(stats.distanceKm !== undefined ? { distanceKm: stats.distanceKm } : {}),
    ...(stats.elevationGainM !== undefined
      ? { elevationGainM: stats.elevationGainM }
      : {}),
  };

  const rawStatus =
    isRecord(raw.raceStatus) ? asNonEmptyString(raw.raceStatus.status) : undefined;
  const registrationStatus = mapRegistrationStatus(rawStatus);

  const rawGeneratedId = buildRaceId(name, startDate);
  let baseId: string;
  if (!rawGeneratedId.startsWith('-')) {
    baseId = rawGeneratedId;
  } else if (rawId !== undefined && slugify(String(rawId)).length > 0) {
    baseId = `utmb-race-${slugify(String(rawId))}-${startDate.slice(0, 4)}`;
  } else {
    throw new SourceParseError(
      UTMB_SOURCE_ID,
      `Race "${name}" cannot produce a stable id`,
    );
  }
  const id = makeUniqueId(baseId, usedIds);

  return {
    id,
    name: { en: name },
    discipline: 'trail',
    region: countryCode === 'HK' ? 'hk' : 'global',
    countryCode,
    city: { en: city },
    ...(venue !== undefined && venue.length > 0 ? { venue: { en: venue } } : {}),
    startDate,
    series: [UTMB_SERIES],
    categories: [category],
    registration: { status: registrationStatus },
    officialUrl: officialUrlCandidate,
    provenance: {
      sources: [UTMB_SOURCE_ID],
      lastVerifiedAt: verifiedAt,
      hasManualOverride: false,
    },
  };
}

export async function fetchUtmbRaces(
  context: ConnectorContext,
  options: UtmbFetchOptions = {},
): Promise<SourceRaceRecord[]> {
  const pageSize = options.pageSize ?? DEFAULT_UTMB_PAGE_SIZE;
  const maxPages = options.maxPages ?? DEFAULT_UTMB_MAX_PAGES;
  if (!Number.isInteger(pageSize) || pageSize <= 0) {
    throw new Error('UTMB pageSize must be a positive integer');
  }
  if (!Number.isInteger(maxPages) || maxPages <= 0) {
    throw new Error('UTMB maxPages must be a positive integer');
  }

  const verifiedAt = verificationDate(context);
  const records: SourceRaceRecord[] = [];
  const usedIds = new Set<string>();
  let offset = 0;
  let pages = 0;

  while (true) {
    if (pages >= maxPages) {
      throw new SourceParseError(
        UTMB_SOURCE_ID,
        `Exceeded maxPages (${maxPages}) while paginating UTMB search results`,
      );
    }
    const url = new URL(UTMB_SEARCH_URL);
    url.searchParams.set('limit', String(pageSize));
    url.searchParams.set('offset', String(offset));

    const payload = await context.client.getJson<unknown>(url.toString());
    const page = parseUtmbPage(payload, url.toString());
    pages += 1;

    for (const rawRace of page.races) {
      records.push(normalizeUtmbRace(rawRace, verifiedAt, usedIds));
    }

    offset += page.races.length;
    if (page.races.length === 0 || offset >= page.nbHits) {
      break;
    }
  }

  if (records.length === 0) {
    throw new SourceParseError(UTMB_SOURCE_ID, 'UTMB search returned no races');
  }

  records.sort(
    (a, b) =>
      (a.startDate < b.startDate ? -1 : a.startDate > b.startDate ? 1 : 0) ||
      (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  );
  return records;
}

export const utmbConnector: Connector = {
  id: UTMB_SOURCE_ID,
  displayName: 'UTMB World Series',
  fetchRaces: (context: ConnectorContext) => fetchUtmbRaces(context),
};
