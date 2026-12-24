import { isValidIsoDate } from '../schema';

const ENGLISH_MONTHS: Readonly<Record<string, number>> = {
  january: 1,
  february: 2,
  march: 3,
  april: 4,
  may: 5,
  june: 6,
  july: 7,
  august: 8,
  september: 9,
  october: 10,
  november: 11,
  december: 12,
};

export function formatIsoDate(date: Date): string {
  const year = String(date.getUTCFullYear()).padStart(4, '0');
  const month = String(date.getUTCMonth() + 1).padStart(2, '0');
  const day = String(date.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function buildIsoDate(year: number, month: number, day: number): string | undefined {
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) {
    return undefined;
  }
  const iso = `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  return isValidIsoDate(iso) ? iso : undefined;
}

/**
 * Parses UTMB date strings such as "9th January 2027" (also accepts ISO dates).
 */
export function parseUtmbDate(value: string): string | undefined {
  const trimmed = value.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return isValidIsoDate(trimmed) ? trimmed : undefined;
  }
  const match = /^(\d{1,2})(?:st|nd|rd|th)?\s+([A-Za-z]+)\s+(\d{4})$/.exec(trimmed);
  if (match === null) {
    return undefined;
  }
  const day = Number(match[1]);
  const month = ENGLISH_MONTHS[(match[2] ?? '').toLowerCase()];
  const year = Number(match[3]);
  if (month === undefined) {
    return undefined;
  }
  return buildIsoDate(year, month, day);
}

const HYROX_MONTHS: Readonly<Record<string, number>> = {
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

/**
 * Parses HYROX event card dates such as "7. Jan. 2027".
 */
export function parseHyroxDateValue(value: string): string | undefined {
  const match = /^(\d{1,2})\.\s*([A-Za-z]{3,})\.?\s+(\d{4})$/.exec(value.trim());
  if (match === null) {
    return undefined;
  }
  const day = Number(match[1]);
  const month = HYROX_MONTHS[(match[2] ?? '').slice(0, 3).toLowerCase()];
  const year = Number(match[3]);
  if (month === undefined) {
    return undefined;
  }
  return buildIsoDate(year, month, day);
}

export interface ParsedDateRange {
  startDate: string;
  endDate?: string;
}

/**
 * Parses DATA.GOV.HK "M" Mark date strings:
 * - single dates: "18/1/2026"
 * - same-month ranges: "4-11/1/2026"
 * - cross-month ranges: "30/1-1/2/2026" or "24/9-6/10/2026"
 */
export function parseMmarkDateRange(value: string): ParsedDateRange | undefined {
  const compact = value.replace(/[\u2013\u2014]/g, '-').replace(/\s+/g, '');
  if (compact.length === 0) {
    return undefined;
  }

  const single = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(compact);
  if (single !== null) {
    const startDate = buildIsoDate(
      Number(single[3]),
      Number(single[2]),
      Number(single[1]),
    );
    return startDate === undefined ? undefined : { startDate };
  }

  const rangeParts = compact.split('-');
  if (rangeParts.length !== 2) {
    return undefined;
  }
  const [rawStart, rawEnd] = rangeParts as [string, string];
  const endMatch = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(rawEnd);
  if (endMatch === null) {
    return undefined;
  }
  const endDay = Number(endMatch[1]);
  const endMonth = Number(endMatch[2]);
  const endYear = Number(endMatch[3]);
  const endDate = buildIsoDate(endYear, endMonth, endDay);
  if (endDate === undefined) {
    return undefined;
  }

  let startDay: number;
  let startMonth: number;
  let startYear: number;

  const startFull = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(rawStart);
  const startMonthDay = /^(\d{1,2})\/(\d{1,2})$/.exec(rawStart);
  const startDayOnly = /^(\d{1,2})$/.exec(rawStart);

  if (startFull !== null) {
    startDay = Number(startFull[1]);
    startMonth = Number(startFull[2]);
    startYear = Number(startFull[3]);
  } else if (startMonthDay !== null) {
    startDay = Number(startMonthDay[1]);
    startMonth = Number(startMonthDay[2]);
    startYear = startMonth > endMonth ? endYear - 1 : endYear;
  } else if (startDayOnly !== null) {
    startDay = Number(startDayOnly[1]);
    startMonth = endMonth;
    startYear = endYear;
    if (startDay > endDay) {
      return undefined;
    }
  } else {
    return undefined;
  }

  const startDate = buildIsoDate(startYear, startMonth, startDay);
  if (startDate === undefined || endDate < startDate) {
    return undefined;
  }
  return { startDate, endDate };
}
