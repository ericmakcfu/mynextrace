import type {
  Category,
  Race,
  RegistrationWindow,
} from '@mynextrace/pipeline';

import { localizeText, type Dictionary, type Locale } from './index.ts';

const EN_MONTHS_SHORT = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

const EN_MONTHS_LONG = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

interface DateParts {
  year: number;
  month: number;
  day: number;
}

function parseIsoDate(isoDate: string): DateParts {
  const [year, month, day] = isoDate
    .slice(0, 10)
    .split('-')
    .map((part) => Number(part));
  return {
    year: year ?? 1970,
    month: month ?? 1,
    day: day ?? 1,
  };
}

export function formatMonthLabel(month: string, locale: Locale): string {
  const { year, month: monthNumber } = parseIsoDate(`${month}-01`);
  if (locale === 'zh-HK') {
    return `${year}年${monthNumber}月`;
  }
  return `${EN_MONTHS_LONG[monthNumber - 1] ?? monthNumber} ${year}`;
}

export function formatDateShort(isoDate: string, locale: Locale): string {
  const { year, month, day } = parseIsoDate(isoDate);
  if (locale === 'zh-HK') {
    return `${year}年${month}月${day}日`;
  }
  return `${day} ${EN_MONTHS_SHORT[month - 1] ?? month} ${year}`;
}

export function formatDateRange(
  startIso: string,
  endIso: string,
  locale: Locale,
): string {
  const start = parseIsoDate(startIso);
  const end = parseIsoDate(endIso);
  if (start.year === end.year && start.month === end.month) {
    if (locale === 'zh-HK') {
      return `${start.year}年${start.month}月${start.day}–${end.day}日`;
    }
    const monthName = EN_MONTHS_SHORT[start.month - 1] ?? start.month;
    return `${start.day}–${end.day} ${monthName} ${start.year}`;
  }
  return `${formatDateShort(startIso, locale)} – ${formatDateShort(endIso, locale)}`;
}

function formatMonthYear(isoDate: string, locale: Locale): string {
  const { year, month } = parseIsoDate(isoDate);
  if (locale === 'zh-HK') {
    return `${year}年${month}月`;
  }
  return `${EN_MONTHS_SHORT[month - 1] ?? month} ${year}`;
}

function dayOfMonth(isoDate: string): string {
  return String(parseIsoDate(isoDate).day);
}

export interface DateBlock {
  primary: string;
  secondary: string;
  iso: string;
}

export function formatDateBlock(race: Race, locale: Locale): DateBlock {
  const { startDate, endDate } = race;
  if (endDate === undefined || endDate === startDate) {
    return {
      primary: dayOfMonth(startDate),
      secondary: formatMonthYear(startDate, locale),
      iso: startDate,
    };
  }
  if (startDate.slice(0, 7) === endDate.slice(0, 7)) {
    return {
      primary: `${dayOfMonth(startDate)}–${dayOfMonth(endDate)}`,
      secondary: formatMonthYear(startDate, locale),
      iso: startDate,
    };
  }
  return {
    primary: `${formatDateShort(startDate, locale)} – ${formatDateShort(endDate, locale)}`,
    secondary: '',
    iso: startDate,
  };
}

export function formatDistance(distanceKm: number): string {
  if (Number.isInteger(distanceKm)) {
    return String(distanceKm);
  }
  return distanceKm.toFixed(1).replace(/\.0$/, '');
}

export function formatCategoriesSummary(
  categories: Category[],
  locale: Locale,
): string {
  return categories
    .map((category) => {
      if (category.distanceKm !== undefined) {
        const distance = `${formatDistance(category.distanceKm)} km`;
        if (category.elevationGainM !== undefined) {
          return `${distance} · +${category.elevationGainM} m`;
        }
        return distance;
      }
      return localizeText(category.name, locale);
    })
    .join(' / ');
}

export function formatRegistrationHint(
  registration: RegistrationWindow,
  locale: Locale,
  dictionary: Dictionary,
): string | null {
  const labels = dictionary.race;
  const ballotOpens = registration.ballotOpensAt;
  const ballotCloses = registration.ballotClosesAt;
  if (ballotOpens !== undefined && ballotCloses !== undefined) {
    return `${labels.ballot} ${formatDateRange(ballotOpens, ballotCloses, locale)}`;
  }
  if (ballotOpens !== undefined) {
    return `${labels.ballotOpens} ${formatDateShort(ballotOpens, locale)}`;
  }
  if (ballotCloses !== undefined) {
    return `${labels.ballotCloses} ${formatDateShort(ballotCloses, locale)}`;
  }

  const opens = registration.opensAt;
  const closes = registration.closesAt;
  if (opens !== undefined && closes !== undefined) {
    return `${labels.opens} ${formatDateShort(opens, locale)} · ${labels.closes} ${formatDateShort(closes, locale)}`;
  }
  if (opens !== undefined) {
    return `${labels.opens} ${formatDateShort(opens, locale)}`;
  }
  if (closes !== undefined) {
    return `${labels.closes} ${formatDateShort(closes, locale)}`;
  }
  return null;
}
