import {
  isValidIsoDate,
  type Discipline,
  type LocalizedText,
  type Region,
} from '@mynextrace/pipeline/schema';

import type { GitHubIssue, ParsedIssueDraft } from './types.ts';

interface IssueSection {
  heading: string;
  content: string;
}

function normalizeHeading(heading: string): string {
  return heading
    .toLowerCase()
    .replace(/[*_`]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseSections(body: string): IssueSection[] {
  const normalized = body.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const lines = normalized.split('\n');
  const sections: IssueSection[] = [];
  let currentHeading: string | null = null;
  let currentLines: string[] = [];

  const flush = (): void => {
    if (currentHeading !== null) {
      sections.push({
        heading: currentHeading,
        content: currentLines.join('\n').trim(),
      });
    }
  };

  for (const line of lines) {
    const match = /^###\s+(.+?)\s*$/.exec(line);
    if (match === null) {
      if (currentHeading !== null) {
        currentLines.push(line);
      }
      continue;
    }
    flush();
    currentHeading = normalizeHeading(match[1] ?? '');
    currentLines = [];
  }
  flush();
  return sections;
}

function findSection(
  sections: readonly IssueSection[],
  predicate: (heading: string) => boolean,
): string | undefined {
  for (const section of sections) {
    if (predicate(section.heading) && !isNoResponse(section.content)) {
      return section.content.trim();
    }
  }
  return undefined;
}

function isNoResponse(value: string | undefined): boolean {
  if (value === undefined) {
    return true;
  }
  const normalized = value
    .trim()
    .replace(/^[_*`]+|[_*`]+$/g, '')
    .trim()
    .toLowerCase();
  return normalized.length === 0 || normalized === 'no response';
}

function parseBilingualName(raw: string): LocalizedText {
  const trimmed = raw.trim();
  const slashIndex = trimmed.indexOf('/');
  if (slashIndex >= 0) {
    const english = trimmed.slice(0, slashIndex).trim();
    const chinese = trimmed.slice(slashIndex + 1).trim();
    if (english.length > 0 && chinese.length > 0) {
      return { en: english, 'zh-HK': chinese };
    }
    if (english.length > 0) {
      return { en: english };
    }
    if (chinese.length > 0) {
      return { en: chinese };
    }
  }
  return { en: trimmed };
}

function parseDiscipline(raw: string | undefined): Discipline | undefined {
  if (raw === undefined) {
    return undefined;
  }
  const normalized = raw
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
  if (normalized === 'road' || normalized === 'road running') {
    return 'road';
  }
  if (normalized === 'trail' || normalized === 'trail running') {
    return 'trail';
  }
  if (normalized === 'hyrox') {
    return 'hyrox';
  }
  return undefined;
}

function extractFirstValidDate(raw: string): string | undefined {
  for (const match of raw.matchAll(/\b(\d{4}-\d{2}-\d{2})\b/g)) {
    const candidate = match[1] ?? '';
    if (isValidIsoDate(candidate)) {
      return candidate;
    }
  }
  return undefined;
}

interface ParsedLocation {
  startDate?: string;
  region?: Region;
  countryCode?: string;
  city?: LocalizedText;
}

function parseDateAndLocation(raw: string | undefined): ParsedLocation {
  if (raw === undefined) {
    return {};
  }
  const startDate = extractFirstValidDate(raw);
  const remaining = raw
    .replace(/\b\d{4}-\d{2}-\d{2}\b/g, ' ')
    .replace(/^[\s,;|/:-]+|[\s,;|/:-]+$/g, '')
    .trim();

  const mentionsHongKong =
    /\bhong\s+kong\b/i.test(raw) || raw.includes('香港');
  if (mentionsHongKong) {
    return {
      ...(startDate !== undefined ? { startDate } : {}),
      region: 'hk',
      countryCode: 'HK',
      city: { en: 'Hong Kong', 'zh-HK': '香港' },
    };
  }

  const segments = remaining
    .split(/[,;\n|]/)
    .map((part) => part.trim())
    .filter((part) => part.length > 0);
  const cityName = segments[0];

  return {
    ...(startDate !== undefined ? { startDate } : {}),
    region: 'global',
    ...(cityName !== undefined && cityName.length > 0
      ? { city: { en: cityName } }
      : {}),
  };
}

function extractHttpsUrl(raw: string | undefined): string | undefined {
  if (raw === undefined) {
    return undefined;
  }
  for (const match of raw.matchAll(/https:\/\/[^\s<>"'`]+/gi)) {
    const candidate = (match[0] ?? '')
      .replace(/[.,;:!?]+$/g, '')
      .replace(/\)+$/g, '');
    if (candidate.length === 0) {
      continue;
    }
    try {
      const url = new URL(candidate);
      if (url.protocol === 'https:' && url.hostname.length > 0) {
        return candidate;
      }
    } catch {
      // Ignore malformed URL candidates and keep looking.
    }
  }
  return undefined;
}

function stripTitlePrefix(title: string): string {
  return title
    .trim()
    .replace(/^\[race\]\s*:?\s*/i, '')
    .trim();
}

/**
 * Produces a lowercase kebab-case race id compatible with `raceIdSchema`.
 * Appends the start-date year when the slug does not already end with it.
 */
export function slugifyRaceId(
  englishName: string,
  startDate?: string,
): string {
  let slug = englishName
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .replace(/-{2,}/g, '-');

  if (slug.length === 0) {
    slug = 'race';
  }

  if (startDate !== undefined) {
    const yearMatch = /^(\d{4})-\d{2}-\d{2}$/.exec(startDate);
    if (yearMatch !== null) {
      const year = yearMatch[1]!;
      if (!slug.endsWith(year)) {
        slug = `${slug}-${year}`;
      }
    }
  }

  return slug;
}

export function parseRaceSubmissionIssue(
  issue: Pick<GitHubIssue, 'number' | 'title' | 'body'>,
): ParsedIssueDraft {
  const body = typeof issue.body === 'string' ? issue.body : '';
  const sections = parseSections(body);

  const rawName = findSection(sections, (heading) =>
    heading.startsWith('race name'),
  );
  const titleFallback = stripTitlePrefix(issue.title ?? '');
  const nameSource =
    rawName !== undefined && rawName.trim().length > 0
      ? rawName
      : titleFallback;
  const name = parseBilingualName(nameSource);

  const discipline = parseDiscipline(
    findSection(sections, (heading) => heading.startsWith('discipline')),
  );

  const location = parseDateAndLocation(
    findSection(
      sections,
      (heading) =>
        (heading.startsWith('date') && heading.includes('location')) ||
        heading === 'date & location',
    ),
  );

  const officialUrl = extractHttpsUrl(
    findSection(
      sections,
      (heading) =>
        (heading.startsWith('official') && heading.includes('url')) ||
        heading.startsWith('official event url'),
    ),
  );

  const rawDetails = findSection(sections, (heading) =>
    heading.startsWith('categories'),
  );
  const detailsNote =
    rawDetails !== undefined && !isNoResponse(rawDetails)
      ? rawDetails.trim()
      : undefined;

  return {
    issueNumber: issue.number,
    suggestedId: slugifyRaceId(name.en, location.startDate),
    name,
    ...(discipline !== undefined ? { discipline } : {}),
    ...(location.startDate !== undefined
      ? { startDate: location.startDate }
      : {}),
    ...(location.region !== undefined ? { region: location.region } : {}),
    ...(location.countryCode !== undefined
      ? { countryCode: location.countryCode }
      : {}),
    ...(location.city !== undefined ? { city: location.city } : {}),
    ...(officialUrl !== undefined ? { officialUrl } : {}),
    ...(detailsNote !== undefined ? { detailsNote } : {}),
  };
}
