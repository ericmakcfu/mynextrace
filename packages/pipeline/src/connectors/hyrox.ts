import {
  isHttpsUrl,
  type Category,
  type LocalizedText,
  type RegistrationWindow,
  type SourceRaceRecord,
} from '../schema';
import { parseHyroxDateValue } from './dates';
import { SourceParseError } from './errors';
import { buildRaceId, makeUniqueId, stripHtmlTags } from './text';
import {
  verificationDate,
  type Connector,
  type ConnectorContext,
} from './types';

export const HYROX_SOURCE_ID = 'hyrox';
export const HYROX_FIND_MY_RACE_URL = 'https://hyrox.com/find-my-race/';
export const HYROX_SERIES = 'hyrox';

export const HYROX_DEFAULT_CATEGORIES: ReadonlyArray<Category> = [
  { name: { en: 'HYROX Singles' } },
  { name: { en: 'HYROX Pro Singles' } },
  { name: { en: 'HYROX Doubles' } },
  { name: { en: 'HYROX Pro Doubles' } },
];

interface HyroxCity {
  name: string;
  countryCode: string;
}

function normalizeForMatch(value: string): string {
  return value
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

const HYROX_CITY_ENTRIES: ReadonlyArray<readonly [string, string, string]> = [
  ['abu dhabi', 'Abu Dhabi', 'AE'],
  ['adelaide', 'Adelaide', 'AU'],
  ['amsterdam', 'Amsterdam', 'NL'],
  ['atlanta', 'Atlanta', 'US'],
  ['auckland', 'Auckland', 'NZ'],
  ['bangkok', 'Bangkok', 'TH'],
  ['barcelona', 'Barcelona', 'ES'],
  ['bari', 'Bari', 'IT'],
  ['basel', 'Basel', 'CH'],
  ['beijing', 'Beijing', 'CN'],
  ['belgrade', 'Belgrade', 'RS'],
  ['bengaluru', 'Bengaluru', 'IN'],
  ['berlin', 'Berlin', 'DE'],
  ['bilbao', 'Bilbao', 'ES'],
  ['birmingham', 'Birmingham', 'GB'],
  ['bogota', 'Bogotá', 'CO'],
  ['boston', 'Boston', 'US'],
  ['bratislava', 'Bratislava', 'SK'],
  ['brisbane', 'Brisbane', 'AU'],
  ['brussels', 'Brussels', 'BE'],
  ['bucharest', 'Bucharest', 'RO'],
  ['budapest', 'Budapest', 'HU'],
  ['buenos aires', 'Buenos Aires', 'AR'],
  ['busan', 'Busan', 'KR'],
  ['cairo', 'Cairo', 'EG'],
  ['canberra', 'Canberra', 'AU'],
  ['cancun', 'Cancún', 'MX'],
  ['cape town', 'Cape Town', 'ZA'],
  ['cardiff', 'Cardiff', 'GB'],
  ['casablanca', 'Casablanca', 'MA'],
  ['charlotte', 'Charlotte', 'US'],
  ['chengdu', 'Chengdu', 'CN'],
  ['chennai', 'Chennai', 'IN'],
  ['chicago', 'Chicago', 'US'],
  ['christchurch', 'Christchurch', 'NZ'],
  ['cologne', 'Cologne', 'DE'],
  ['copenhagen', 'Copenhagen', 'DK'],
  ['dallas', 'Dallas', 'US'],
  ['delhi', 'Delhi', 'IN'],
  ['denver', 'Denver', 'US'],
  ['detroit', 'Detroit', 'US'],
  ['doha', 'Doha', 'QA'],
  ['dubai', 'Dubai', 'AE'],
  ['dublin', 'Dublin', 'IE'],
  ['durban', 'Durban', 'ZA'],
  ['edinburgh', 'Edinburgh', 'GB'],
  ['frankfurt', 'Frankfurt', 'DE'],
  ['fukuoka', 'Fukuoka', 'JP'],
  ['gdansk', 'Gdańsk', 'PL'],
  ['geneva', 'Geneva', 'CH'],
  ['glasgow', 'Glasgow', 'GB'],
  ['gold coast', 'Gold Coast', 'AU'],
  ['gothenburg', 'Gothenburg', 'SE'],
  ['guadalajara', 'Guadalajara', 'MX'],
  ['guangzhou', 'Guangzhou', 'CN'],
  ['hamburg', 'Hamburg', 'DE'],
  ['hanoi', 'Hanoi', 'VN'],
  ['hangzhou', 'Hangzhou', 'CN'],
  ['helsinki', 'Helsinki', 'FI'],
  ['ho chi minh', 'Ho Chi Minh City', 'VN'],
  ['hong kong', 'Hong Kong', 'HK'],
  ['houston', 'Houston', 'US'],
  ['hyderabad', 'Hyderabad', 'IN'],
  ['incheon', 'Incheon', 'KR'],
  ['istanbul', 'Istanbul', 'TR'],
  ['jakarta', 'Jakarta', 'ID'],
  ['johannesburg', 'Johannesburg', 'ZA'],
  ['katowice', 'Katowice', 'PL'],
  ['kolkata', 'Kolkata', 'IN'],
  ['krakow', 'Kraków', 'PL'],
  ['kuala lumpur', 'Kuala Lumpur', 'MY'],
  ['kyiv', 'Kyiv', 'UA'],
  ['las vegas', 'Las Vegas', 'US'],
  ['leeds', 'Leeds', 'GB'],
  ['leipzig', 'Leipzig', 'DE'],
  ['leon', 'León', 'MX'],
  ['lima', 'Lima', 'PE'],
  ['lisbon', 'Lisbon', 'PT'],
  ['liverpool', 'Liverpool', 'GB'],
  ['ljubljana', 'Ljubljana', 'SI'],
  ['london', 'London', 'GB'],
  ['los angeles', 'Los Angeles', 'US'],
  ['lyon', 'Lyon', 'FR'],
  ['macau', 'Macau', 'MO'],
  ['macao', 'Macao', 'MO'],
  ['madrid', 'Madrid', 'ES'],
  ['malaga', 'Málaga', 'ES'],
  ['mallorca', 'Mallorca', 'ES'],
  ['manchester', 'Manchester', 'GB'],
  ['manila', 'Manila', 'PH'],
  ['marseille', 'Marseille', 'FR'],
  ['mechelen', 'Mechelen', 'BE'],
  ['melbourne', 'Melbourne', 'AU'],
  ['mexico city', 'Mexico City', 'MX'],
  ['miami', 'Miami', 'US'],
  ['miami beach', 'Miami Beach', 'US'],
  ['milan', 'Milan', 'IT'],
  ['minneapolis', 'Minneapolis', 'US'],
  ['monterrey', 'Monterrey', 'MX'],
  ['montreal', 'Montreal', 'CA'],
  ['mumbai', 'Mumbai', 'IN'],
  ['munich', 'Munich', 'DE'],
  ['nagoya', 'Nagoya', 'JP'],
  ['nairobi', 'Nairobi', 'KE'],
  ['nashville', 'Nashville', 'US'],
  ['new york', 'New York', 'US'],
  ['nice', 'Nice', 'FR'],
  ['noida', 'Noida', 'IN'],
  ['orlando', 'Orlando', 'US'],
  ['osaka', 'Osaka', 'JP'],
  ['oslo', 'Oslo', 'NO'],
  ['ottawa', 'Ottawa', 'CA'],
  ['palma', 'Palma', 'ES'],
  ['paris', 'Paris', 'FR'],
  ['perth', 'Perth', 'AU'],
  ['philadelphia', 'Philadelphia', 'US'],
  ['phoenix', 'Phoenix', 'US'],
  ['portland', 'Portland', 'US'],
  ['porto', 'Porto', 'PT'],
  ['prague', 'Prague', 'CZ'],
  ['riga', 'Riga', 'LV'],
  ['rimini', 'Rimini', 'IT'],
  ['rio de janeiro', 'Rio de Janeiro', 'BR'],
  ['rome', 'Rome', 'IT'],
  ['rotterdam', 'Rotterdam', 'NL'],
  ['san diego', 'San Diego', 'US'],
  ['san francisco', 'San Francisco', 'US'],
  ['san jose', 'San Jose', 'US'],
  ['santiago', 'Santiago', 'CL'],
  ['sao paulo', 'São Paulo', 'BR'],
  ['sapporo', 'Sapporo', 'JP'],
  ['seattle', 'Seattle', 'US'],
  ['seoul', 'Seoul', 'KR'],
  ['seville', 'Seville', 'ES'],
  ['shanghai', 'Shanghai', 'CN'],
  ['shenzhen', 'Shenzhen', 'CN'],
  ['singapore', 'Singapore', 'SG'],
  ['sofia', 'Sofia', 'BG'],
  ['stockholm', 'Stockholm', 'SE'],
  ['sydney', 'Sydney', 'AU'],
  ['taipei', 'Taipei', 'TW'],
  ['tallinn', 'Tallinn', 'EE'],
  ['tokyo', 'Tokyo', 'JP'],
  ['toronto', 'Toronto', 'CA'],
  ['toulouse', 'Toulouse', 'FR'],
  ['valencia', 'Valencia', 'ES'],
  ['vancouver', 'Vancouver', 'CA'],
  ['verona', 'Verona', 'IT'],
  ['vienna', 'Vienna', 'AT'],
  ['vilnius', 'Vilnius', 'LT'],
  ['warsaw', 'Warsaw', 'PL'],
  ['washington', 'Washington', 'US'],
  ['wellington', 'Wellington', 'NZ'],
  ['wroclaw', 'Wrocław', 'PL'],
  ['zagreb', 'Zagreb', 'HR'],
  ['zurich', 'Zurich', 'CH'],
];

const HYROX_CITIES = new Map<string, HyroxCity>();
for (const [key, name, countryCode] of HYROX_CITY_ENTRIES) {
  HYROX_CITIES.set(normalizeForMatch(key), { name, countryCode });
}
const HYROX_CITY_KEYS = [...HYROX_CITIES.keys()].sort((a, b) => b.length - a.length);

function resolveHyroxCity(title: string): HyroxCity | undefined {
  const normalizedTitle = ` ${normalizeForMatch(title)} `;
  for (const key of HYROX_CITY_KEYS) {
    if (normalizedTitle.includes(` ${key} `)) {
      return HYROX_CITIES.get(key);
    }
  }
  return undefined;
}

function mapDefaultCategories(): Category[] {
  return HYROX_DEFAULT_CATEGORIES.map((category) => ({
    name: { ...category.name } as LocalizedText,
  }));
}

interface HyroxCard {
  articleHtml: string;
}

function extractEventCards(html: string): HyroxCard[] {
  const cards: HyroxCard[] = [];
  const articlePattern = /<article\b([^>]*)>([\s\S]*?)<\/article>/gi;
  for (const match of html.matchAll(articlePattern)) {
    const attributes = match[1] ?? '';
    const body = match[2] ?? '';
    const classMatch = /class\s*=\s*["']([^"']*)["']/i.exec(attributes);
    const articleClass = classMatch?.[1] ?? '';
    const tokens = articleClass.split(/\s+/).filter((token) => token.length > 0);
    if (!tokens.includes('event') || !tokens.includes('type-event')) {
      continue;
    }
    cards.push({ articleHtml: body });
  }
  return cards;
}

const HYROX_SOLD_OUT_PATTERN = /\bsold\s*out\b|\bwaitlist\b/i;
const HYROX_CTA_CLOSED_PATTERN =
  /\b(?:registration|entries|tickets?)\s*(?:is|are)?\s*closed\b|^closed$/i;
const HYROX_BODY_CLOSED_PATTERN =
  /\b(?:registration|entries|tickets?)\s*(?:is|are)?\s*closed\b/i;
const HYROX_OPEN_PATTERN =
  /\bbuy\s*tickets?\b|\bregister\s*now\b|\btickets?\s*available\b|\bget\s*tickets?\b/i;
const HYROX_UPCOMING_PATTERN =
  /\bfind\s*out\s*more\b|\bcoming\s*soon\b|\bpre[-\s]?register\b|\bnotify\s*me\b|\bticket\s*sales\s*start\s*soon\b/i;

const HYROX_BADGE_PATTERN =
  /<span\b[^>]*class\s*=\s*["'][^"']*\bbadge\b[^"']*["'][^>]*>([\s\S]*?)<\/span>/gi;

export function extractHyroxRegistration(
  articleHtml: string,
  officialUrl: string,
): RegistrationWindow {
  const withoutHeadings = articleHtml.replace(/<h2\b[\s\S]*?<\/h2>/gi, ' ');
  const ctaTexts: string[] = [];
  for (const match of withoutHeadings.matchAll(
    /<a\b[^>]*>([\s\S]*?)<\/a>/gi,
  )) {
    const text = stripHtmlTags(match[1] ?? '');
    if (text.length > 0) {
      ctaTexts.push(text);
    }
  }
  for (const match of withoutHeadings.matchAll(HYROX_BADGE_PATTERN)) {
    const text = stripHtmlTags(match[1] ?? '');
    if (text.length > 0) {
      ctaTexts.push(text);
    }
  }
  const bodyText = stripHtmlTags(
    withoutHeadings
      .replace(/<a\b[^>]*>[\s\S]*?<\/a>/gi, ' ')
      .replace(HYROX_BADGE_PATTERN, ' '),
  );
  const ctaMatches = (pattern: RegExp): boolean =>
    ctaTexts.some((text) => pattern.test(text));

  if (
    ctaMatches(HYROX_SOLD_OUT_PATTERN) ||
    HYROX_SOLD_OUT_PATTERN.test(bodyText)
  ) {
    return { status: 'sold_out', url: officialUrl };
  }
  if (
    ctaMatches(HYROX_CTA_CLOSED_PATTERN) ||
    HYROX_BODY_CLOSED_PATTERN.test(bodyText)
  ) {
    return { status: 'closed' };
  }
  if (
    ctaMatches(HYROX_OPEN_PATTERN) ||
    HYROX_OPEN_PATTERN.test(bodyText)
  ) {
    return { status: 'open', url: officialUrl };
  }
  if (
    ctaMatches(HYROX_UPCOMING_PATTERN) ||
    HYROX_UPCOMING_PATTERN.test(bodyText)
  ) {
    return { status: 'upcoming', url: officialUrl };
  }
  return { status: 'unknown' };
}

function parseHyroxCard(
  card: HyroxCard,
  verifiedAt: string,
  usedIds: Set<string>,
): SourceRaceRecord | null {
  const article = card.articleHtml;

  const linkMatch =
    /<h2\b[^>]*>[\s\S]*?<a\b[^>]*href\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/i.exec(
      article,
    );
  if (linkMatch === null) {
    throw new SourceParseError(
      HYROX_SOURCE_ID,
      'HYROX event card is missing its title link',
    );
  }
  const title = stripHtmlTags(linkMatch[2] ?? '');
  const officialUrl = (linkMatch[1] ?? '').trim();
  if (title.length === 0 || !isHttpsUrl(officialUrl)) {
    throw new SourceParseError(
      HYROX_SOURCE_ID,
      'HYROX event card has an empty title or invalid https event URL',
    );
  }

  const codeMatch =
    /event_city_letter_code[^>]*>[\s\S]*?<span\b[^>]*class\s*=\s*["']w-post-elm-value["'][^>]*>([^<]*)<\/span>/i.exec(
      article,
    );
  if (codeMatch === null) {
    throw new SourceParseError(
      HYROX_SOURCE_ID,
      `HYROX event card "${title}" is missing its city code markup`,
    );
  }

  const valueMatches = [
    ...article.matchAll(
      /<span\b[^>]*class\s*=\s*["']w-post-elm-value["'][^>]*>([^<]*)<\/span>/gi,
    ),
  ];
  const rawDates = valueMatches
    .map((match) => stripHtmlTags(match[1] ?? ''))
    .slice(1)
    .filter((value) => value.length > 0);
  if (rawDates.length === 0) {
    // Events announced without dates yet (e.g. TBA cards) are not upcoming
    // dated races and are skipped rather than fabricated.
    return null;
  }

  const startDate = parseHyroxDateValue(rawDates[0]!);
  if (startDate === undefined) {
    throw new SourceParseError(
      HYROX_SOURCE_ID,
      `HYROX event "${title}" has an unsupported start date: "${rawDates[0]}"`,
    );
  }

  let endDate: string | undefined;
  if (rawDates.length > 1) {
    endDate = parseHyroxDateValue(rawDates[1]!);
    if (endDate === undefined) {
      throw new SourceParseError(
        HYROX_SOURCE_ID,
        `HYROX event "${title}" has an unsupported end date: "${rawDates[1]}"`,
      );
    }
    if (endDate < startDate) {
      throw new SourceParseError(
        HYROX_SOURCE_ID,
        `HYROX event "${title}" has an end date before its start date`,
      );
    }
  }

  const city = resolveHyroxCity(title);
  if (city === undefined) {
    throw new SourceParseError(
      HYROX_SOURCE_ID,
      `HYROX event "${title}" does not match a known host city`,
    );
  }

  const rawId = buildRaceId(title, startDate);
  const baseId = rawId.startsWith('-') ? `hyrox-${startDate}` : rawId;
  const id = makeUniqueId(baseId, usedIds);

  return {
    id,
    name: { en: title },
    discipline: 'hyrox',
    region: city.countryCode === 'HK' ? 'hk' : 'global',
    countryCode: city.countryCode,
    city: { en: city.name },
    startDate,
    ...(endDate !== undefined ? { endDate } : {}),
    series: [HYROX_SERIES],
    categories: mapDefaultCategories(),
    registration: extractHyroxRegistration(article, officialUrl),
    officialUrl,
    provenance: {
      sources: [HYROX_SOURCE_ID],
      lastVerifiedAt: verifiedAt,
      hasManualOverride: false,
    },
  };
}

export async function fetchHyroxRaces(
  context: ConnectorContext,
): Promise<SourceRaceRecord[]> {
  const verifiedAt = verificationDate(context);
  const response = await context.client.get(HYROX_FIND_MY_RACE_URL);
  const html = response.body;

  const cards = extractEventCards(html);
  if (cards.length === 0) {
    throw new SourceParseError(
      HYROX_SOURCE_ID,
      'Unexpected HYROX find-my-race markup: no event cards found',
    );
  }

  const records: SourceRaceRecord[] = [];
  const usedIds = new Set<string>();
  for (const card of cards) {
    const record = parseHyroxCard(card, verifiedAt, usedIds);
    if (record !== null) {
      records.push(record);
    }
  }

  if (records.length === 0) {
    throw new SourceParseError(
      HYROX_SOURCE_ID,
      'HYROX find-my-race markup contained no dated events',
    );
  }

  records.sort(
    (a, b) =>
      (a.startDate < b.startDate ? -1 : a.startDate > b.startDate ? 1 : 0) ||
      (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  );
  return records;
}

export const hyroxConnector: Connector = {
  id: HYROX_SOURCE_ID,
  displayName: 'HYROX Official',
  fetchRaces: (context: ConnectorContext) => fetchHyroxRaces(context),
};
