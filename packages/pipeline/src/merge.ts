import { z } from 'zod';

import {
  manualOverrideEntrySchema,
  manualRaceEntrySchema,
  raceSchema,
  sourceRaceRecordSchema,
  type Category,
  type Discipline,
  type LocalizedText,
  type Race,
  type Region,
  type RegistrationWindow,
} from './schema';

export class RaceValidationError extends Error {
  readonly issues: readonly string[];

  constructor(message: string, issues: readonly string[] = []) {
    super(message);
    this.name = 'RaceValidationError';
    this.issues = issues;
  }
}

type ParsedSource = z.infer<typeof sourceRaceRecordSchema>;
type ParsedManual = z.infer<typeof manualOverrideEntrySchema>;
type PartialLocalized = Partial<LocalizedText>;
type PartialRegistration = Partial<RegistrationWindow>;

interface RaceGroup {
  sources: ParsedSource[];
  manuals: ParsedManual[];
}

interface Accumulator {
  name?: PartialLocalized;
  discipline?: Discipline;
  region?: Region;
  countryCode?: string;
  city?: PartialLocalized;
  venue?: PartialLocalized;
  startDate?: string;
  endDate?: string;
  series?: string[];
  categories?: Category[];
  registration?: PartialRegistration;
  officialUrl?: string;
  sources: Set<string>;
  lastVerifiedAt?: string;
  hasManualOverride: boolean;
  suppressed: boolean;
}

function compareStrings(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

const TITLE_STOPWORDS: ReadonlySet<string> = new Set([
  'the',
  'by',
  'of',
  'in',
  'and',
]);
const TITLE_FILLERS: ReadonlySet<string> = new Set([
  'race',
  'run',
  'ultra',
  'marathon',
]);
const TITLE_SPONSORS: ReadonlySet<string> = new Set([
  'msig',
  'salomon',
  'vibram',
  'cbre',
  'aia',
  'asics',
  'puma',
  'gammon',
  'altra',
  'protrek',
  'standard',
  'chartered',
  'byd',
  'creapure',
  'muscleblaze',
  'maybelline',
  'gillette',
  'zhongan',
]);
const GENERIC_LOCATION_TOKENS: ReadonlySet<string> = new Set([
  'hong',
  'kong',
  'hk',
]);
const BARE_DISTANCE_TOKEN = /^\d+(?:\.\d+)?(?:k|km|mi)$/;
const AGGREGATOR_HOSTS: ReadonlySet<string> = new Set([
  'statistik.d-u-v.org',
  'bibly.run',
  'www.bibly.run',
]);
const HK_PLACE_PHRASES: ReadonlyArray<readonly string[]> = [
  ['tsuen', 'wan'],
  ['sha', 'tin'],
  ['tai', 'po'],
  ['sai', 'kung'],
  ['lantau'],
  ['tai', 'mo', 'shan'],
  ['tuen', 'mun'],
  ['yuen', 'long'],
  ['ma', 'on', 'shan'],
  ['clear', 'water', 'bay'],
];
const ONE_DAY_MS = 86_400_000;

interface NormalizedTitle {
  tokens: string[];
  tokenSet: Set<string>;
  allTokens: string[];
  allTokenSet: Set<string>;
  years: Set<string>;
  places: Set<string>;
}

interface GroupProfile {
  root: number;
  countryCode?: string;
  discipline?: Discipline;
  startDate?: string;
  hasManual: boolean;
  sourceSignature: string;
  titles: NormalizedTitle[];
}

function tokensIncludePhrase(
  tokens: readonly string[],
  phrase: readonly string[],
): boolean {
  if (phrase.length === 0 || tokens.length < phrase.length) {
    return false;
  }
  for (let index = 0; index <= tokens.length - phrase.length; index += 1) {
    let matched = true;
    for (let offset = 0; offset < phrase.length; offset += 1) {
      if (tokens[index + offset] !== phrase[offset]) {
        matched = false;
        break;
      }
    }
    if (matched) {
      return true;
    }
  }
  return false;
}

function normalizeTitle(raw: string): NormalizedTitle {
  const lowered = raw
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
  const years = new Set<string>();
  for (const match of lowered.matchAll(/\b(?:19|20)\d{2}\b/g)) {
    years.add(match[0]);
  }
  const cleaned = lowered
    .replace(/\b\d+(?:\.\d+)?(?:st|nd|rd|th)\b/g, ' ')
    .replace(/\b(?:19|20)\d{2}\b/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
  const rawTokens = cleaned.length === 0 ? [] : cleaned.split(/\s+/);
  const withoutStopwords = rawTokens.filter(
    (token) => !TITLE_STOPWORDS.has(token),
  );
  const allTokens =
    withoutStopwords.length > 0 ? withoutStopwords : rawTokens;
  const withoutFillers = rawTokens.filter(
    (token) => !TITLE_STOPWORDS.has(token) && !TITLE_FILLERS.has(token),
  );
  const withoutSponsorsAndFillers = withoutFillers.filter(
    (token) => !TITLE_SPONSORS.has(token),
  );
  const sponsorStrippedHasDistinguishingToken =
    withoutSponsorsAndFillers.some(
      (token) =>
        !GENERIC_LOCATION_TOKENS.has(token) &&
        !BARE_DISTANCE_TOKEN.test(token),
    );
  const tokens = sponsorStrippedHasDistinguishingToken
    ? withoutSponsorsAndFillers
    : withoutFillers.length > 0
      ? withoutFillers
      : allTokens;
  const places = new Set<string>();
  for (const phrase of HK_PLACE_PHRASES) {
    if (tokensIncludePhrase(tokens, phrase)) {
      places.add(phrase.join(' '));
    }
  }
  return {
    tokens,
    tokenSet: new Set(tokens),
    allTokens,
    allTokenSet: new Set(allTokens),
    years,
    places,
  };
}

function isDistinguishingToken(token: string): boolean {
  return (
    !GENERIC_LOCATION_TOKENS.has(token) && !BARE_DISTANCE_TOKEN.test(token)
  );
}

function hasDistinguishingCore(tokens: readonly string[]): boolean {
  return tokens.some(isDistinguishingToken);
}

function measureTokenOverlap(
  setA: ReadonlySet<string>,
  setB: ReadonlySet<string>,
): { overlap: number; includesNonGeneric: boolean } {
  let overlap = 0;
  let includesNonGeneric = false;
  for (const token of setA) {
    if (setB.has(token)) {
      overlap += 1;
      if (!GENERIC_LOCATION_TOKENS.has(token)) {
        includesNonGeneric = true;
      }
    }
  }
  return { overlap, includesNonGeneric };
}

function titlesFuzzyMatch(a: NormalizedTitle, b: NormalizedTitle): boolean {
  if (a.tokens.length === 0 || b.tokens.length === 0) {
    return false;
  }
  if (a.years.size > 0 && b.years.size > 0) {
    let sharesYear = false;
    for (const year of a.years) {
      if (b.years.has(year)) {
        sharesYear = true;
        break;
      }
    }
    if (!sharesYear) {
      return false;
    }
  }
  if (a.places.size > 0 && b.places.size > 0) {
    let sharesPlace = false;
    for (const place of a.places) {
      if (b.places.has(place)) {
        sharesPlace = true;
        break;
      }
    }
    if (!sharesPlace) {
      return false;
    }
  }
  const bothHaveDistinguishingCore =
    hasDistinguishingCore(a.tokens) && hasDistinguishingCore(b.tokens);
  if (bothHaveDistinguishingCore) {
    const sharesDistinguishingToken = a.tokens.some(
      (token) => isDistinguishingToken(token) && b.tokenSet.has(token),
    );
    if (!sharesDistinguishingToken) {
      return false;
    }
    const { overlap, includesNonGeneric } = measureTokenOverlap(
      a.tokenSet,
      b.tokenSet,
    );
    if (overlap < 2 || !includesNonGeneric) {
      return false;
    }
    if (a.tokens.join(' ') === b.tokens.join(' ')) {
      return true;
    }
    const unionSize = new Set([...a.tokenSet, ...b.tokenSet]).size;
    const jaccard = overlap / unionSize;
    const shorterSize = Math.min(a.tokenSet.size, b.tokenSet.size);
    const containment = shorterSize === 0 ? 0 : overlap / shorterSize;
    return jaccard >= 0.55 || containment >= 0.75;
  }
  // At least one side has only generic location tokens left after filler
  // stripping (e.g. "Hong Kong Marathon" -> tokens ['hong', 'kong']), so fall
  // back to full tokens and require complete containment of the shorter title.
  const { overlap, includesNonGeneric } = measureTokenOverlap(
    a.allTokenSet,
    b.allTokenSet,
  );
  if (overlap < 2 || !includesNonGeneric) {
    return false;
  }
  const shorterSize = Math.min(a.allTokenSet.size, b.allTokenSet.size);
  const containment = shorterSize === 0 ? 0 : overlap / shorterSize;
  return containment === 1;
}

function datesWithinOneDay(a: string, b: string): boolean {
  const first = Date.parse(`${a}T00:00:00.000Z`);
  const second = Date.parse(`${b}T00:00:00.000Z`);
  if (!Number.isFinite(first) || !Number.isFinite(second)) {
    return false;
  }
  return Math.abs(first - second) <= ONE_DAY_MS;
}

function buildGroupProfile(root: number, group: RaceGroup): GroupProfile {
  const sortedSources = [...group.sources].sort(compareSourceRecords);
  const orderedManuals = orderManualRecords(group.manuals);
  const patches: Array<ParsedSource | ParsedManual> = [
    ...sortedSources,
    ...orderedManuals,
  ];
  let countryCode: string | undefined;
  let discipline: Discipline | undefined;
  let startDate: string | undefined;
  const sourceLabels = new Set<string>();
  const titles: NormalizedTitle[] = [];
  const seenTitleText = new Set<string>();
  for (const patch of patches) {
    if (patch.countryCode !== undefined) {
      countryCode = patch.countryCode;
    }
    if (patch.discipline !== undefined) {
      discipline = patch.discipline;
    }
    if (patch.startDate !== undefined) {
      startDate = patch.startDate;
    }
    if (patch.provenance !== undefined) {
      for (const source of patch.provenance.sources ?? []) {
        sourceLabels.add(source);
      }
    }
    const titleText = patch.name?.en?.trim();
    if (titleText !== undefined && titleText.length > 0 && !seenTitleText.has(titleText)) {
      seenTitleText.add(titleText);
      titles.push(normalizeTitle(titleText));
    }
  }
  return {
    root,
    countryCode,
    discipline,
    startDate,
    hasManual: group.manuals.length > 0,
    sourceSignature: [...sourceLabels].sort(compareStrings).join('\u0000'),
    titles,
  };
}

function groupProfilesFuzzyMatch(a: GroupProfile, b: GroupProfile): boolean {
  if (a.hasManual && b.hasManual) {
    return false;
  }
  if (!a.hasManual && !b.hasManual && a.sourceSignature === b.sourceSignature) {
    return false;
  }
  if (a.countryCode === undefined || b.countryCode === undefined) {
    return false;
  }
  if (a.countryCode !== b.countryCode) {
    return false;
  }
  if (
    a.discipline !== undefined &&
    b.discipline !== undefined &&
    a.discipline !== b.discipline
  ) {
    return false;
  }
  if (a.startDate === undefined || b.startDate === undefined) {
    return false;
  }
  if (!datesWithinOneDay(a.startDate, b.startDate)) {
    return false;
  }
  for (const titleA of a.titles) {
    for (const titleB of b.titles) {
      if (titlesFuzzyMatch(titleA, titleB)) {
        return true;
      }
    }
  }
  return false;
}

function formatZodIssues(error: z.ZodError): string[] {
  return error.issues.map((issue) => {
    const path = issue.path.length > 0 ? issue.path.join('.') : '(root)';
    return `${path}: ${issue.message}`;
  });
}

function getRecordId(input: unknown): string | undefined {
  if (typeof input === 'object' && input !== null && 'id' in input) {
    const value = (input as { id?: unknown }).id;
    if (typeof value === 'string') {
      return value;
    }
  }
  return undefined;
}

function parseSourceRecord(input: unknown, index: number): ParsedSource {
  const parsed = sourceRaceRecordSchema.safeParse(input);
  if (!parsed.success) {
    const id = getRecordId(input);
    const details = formatZodIssues(parsed.error);
    throw new RaceValidationError(
      `Invalid source race record at index ${index}${id !== undefined ? ` (id: "${id}")` : ''}: ${details.join('; ')}`,
      details,
    );
  }
  return parsed.data;
}

function parseManualRecord(input: unknown, index: number): ParsedManual {
  const parsed = manualOverrideEntrySchema.safeParse(input);
  if (!parsed.success) {
    const id = getRecordId(input);
    const details = formatZodIssues(parsed.error);
    throw new RaceValidationError(
      `Invalid manual race record at index ${index}${id !== undefined ? ` (id: "${id}")` : ''}: ${details.join('; ')}`,
      details,
    );
  }
  return parsed.data;
}

function groupRecords(
  sources: readonly ParsedSource[],
  manuals: readonly ParsedManual[],
): RaceGroup[] {
  const nodeCount = sources.length + manuals.length;
  const parent = Array.from({ length: nodeCount }, (_, index) => index);

  const find = (node: number): number => {
    let current = node;
    while (parent[current] !== current) {
      parent[current] = parent[parent[current]]!;
      current = parent[current]!;
    }
    return current;
  };

  const union = (a: number, b: number): void => {
    const rootA = find(a);
    const rootB = find(b);
    if (rootA === rootB) {
      return;
    }
    if (rootA < rootB) {
      parent[rootB] = rootA;
    } else {
      parent[rootA] = rootB;
    }
  };

  const firstByKey = new Map<string, number>();
  const register = (node: number, keys: readonly string[]): void => {
    for (const key of keys) {
      const existing = firstByKey.get(key);
      if (existing === undefined) {
        firstByKey.set(key, node);
      } else {
        union(existing, node);
      }
    }
  };

  sources.forEach((record, index) => {
    register(index, [record.id, ...(record.aliases ?? [])]);
  });
  manuals.forEach((record, index) => {
    register(sources.length + index, [record.id, ...(record.aliases ?? [])]);
  });

  const initialGroups = new Map<number, RaceGroup>();
  const ensureInitialGroup = (root: number): RaceGroup => {
    let group = initialGroups.get(root);
    if (group === undefined) {
      group = { sources: [], manuals: [] };
      initialGroups.set(root, group);
    }
    return group;
  };

  sources.forEach((record, index) => {
    ensureInitialGroup(find(index)).sources.push(record);
  });
  manuals.forEach((record, index) => {
    ensureInitialGroup(find(sources.length + index)).manuals.push(record);
  });

  const profiles = [...initialGroups.entries()].map(([root, group]) =>
    buildGroupProfile(root, group),
  );
  const manualProfiles = profiles.filter((profile) => profile.hasManual);
  const automatedProfiles = profiles.filter((profile) => !profile.hasManual);

  // Phase 2: fuzzy-cluster automated-only profiles.
  for (
    let firstIndex = 0;
    firstIndex < automatedProfiles.length;
    firstIndex += 1
  ) {
    const first = automatedProfiles[firstIndex]!;
    for (
      let secondIndex = firstIndex + 1;
      secondIndex < automatedProfiles.length;
      secondIndex += 1
    ) {
      const second = automatedProfiles[secondIndex]!;
      if (find(first.root) === find(second.root)) {
        continue;
      }
      if (groupProfilesFuzzyMatch(first, second)) {
        union(first.root, second.root);
      }
    }
  }

  // Phase 3: attach each automated cluster to at most one manual group.
  // Clusters that fuzzy-match two or more distinct manual groups are ambiguous
  // and stay standalone so they can never bridge two curated manual races.
  const automatedClusters = new Map<number, GroupProfile[]>();
  for (const profile of automatedProfiles) {
    const clusterRoot = find(profile.root);
    const cluster = automatedClusters.get(clusterRoot);
    if (cluster === undefined) {
      automatedClusters.set(clusterRoot, [profile]);
    } else {
      cluster.push(profile);
    }
  }
  for (const [clusterRoot, clusterProfiles] of automatedClusters) {
    const matchingManualRoots = new Set<number>();
    for (const manualProfile of manualProfiles) {
      const matchesCluster = clusterProfiles.some((automatedProfile) =>
        groupProfilesFuzzyMatch(automatedProfile, manualProfile),
      );
      if (matchesCluster) {
        matchingManualRoots.add(manualProfile.root);
      }
    }
    if (matchingManualRoots.size === 1) {
      const [manualRoot] = matchingManualRoots;
      union(clusterRoot, manualRoot!);
    }
  }

  const groups = new Map<number, RaceGroup>();
  const ensureGroup = (root: number): RaceGroup => {
    let group = groups.get(root);
    if (group === undefined) {
      group = { sources: [], manuals: [] };
      groups.set(root, group);
    }
    return group;
  };

  sources.forEach((record, index) => {
    ensureGroup(find(index)).sources.push(record);
  });
  manuals.forEach((record, index) => {
    ensureGroup(find(sources.length + index)).manuals.push(record);
  });

  return [...groups.values()];
}

function mergeLocalized(
  base: PartialLocalized | undefined,
  patch: PartialLocalized,
): PartialLocalized {
  const en = patch.en ?? base?.en;
  const zhHK = patch['zh-HK'] ?? base?.['zh-HK'];
  return {
    ...(en !== undefined ? { en } : {}),
    ...(zhHK !== undefined ? { 'zh-HK': zhHK } : {}),
  };
}

function mergeRegistration(
  base: PartialRegistration | undefined,
  patch: PartialRegistration,
  preferKnownStatus = false,
): PartialRegistration {
  let status = patch.status ?? base?.status;
  if (
    preferKnownStatus &&
    status === 'unknown' &&
    base?.status !== undefined &&
    base.status !== 'unknown'
  ) {
    status = base.status;
  }
  const opensAt = patch.opensAt ?? base?.opensAt;
  const closesAt = patch.closesAt ?? base?.closesAt;
  const ballotOpensAt = patch.ballotOpensAt ?? base?.ballotOpensAt;
  const ballotClosesAt = patch.ballotClosesAt ?? base?.ballotClosesAt;
  const url = patch.url ?? base?.url;
  return {
    ...(status !== undefined ? { status } : {}),
    ...(opensAt !== undefined ? { opensAt } : {}),
    ...(closesAt !== undefined ? { closesAt } : {}),
    ...(ballotOpensAt !== undefined ? { ballotOpensAt } : {}),
    ...(ballotClosesAt !== undefined ? { ballotClosesAt } : {}),
    ...(url !== undefined ? { url } : {}),
  };
}

function timestampToMs(value: string): number {
  return Date.parse(value.length === 10 ? `${value}T00:00:00.000Z` : value);
}

function pickLatestTimestamp(current: string | undefined, candidate: string): string {
  if (current === undefined) {
    return candidate;
  }
  const currentMs = timestampToMs(current);
  const candidateMs = timestampToMs(candidate);
  if (candidateMs > currentMs) {
    return candidate;
  }
  if (candidateMs < currentMs) {
    return current;
  }
  return candidate > current ? candidate : current;
}

function isAggregatorUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return AGGREGATOR_HOSTS.has(parsed.hostname.toLowerCase());
  } catch {
    return false;
  }
}

function compareSourceRecords(a: ParsedSource, b: ParsedSource): number {
  return (
    timestampToMs(a.provenance.lastVerifiedAt) -
      timestampToMs(b.provenance.lastVerifiedAt) ||
    compareStrings(a.id, b.id) ||
    compareStrings(JSON.stringify(a), JSON.stringify(b))
  );
}

function orderManualRecords(records: readonly ParsedManual[]): ParsedManual[] {
  return records
    .map((record, index) => ({
      record,
      index,
      isFullEntry: manualRaceEntrySchema.safeParse(record).success,
    }))
    .sort((a, b) => {
      if (a.isFullEntry !== b.isFullEntry) {
        return a.isFullEntry ? -1 : 1;
      }
      return a.index - b.index;
    })
    .map((entry) => entry.record);
}

function applyPatch(
  accumulator: Accumulator,
  patch: ParsedSource | ParsedManual,
  fromManual: boolean,
): void {
  if (patch.name !== undefined) {
    accumulator.name = mergeLocalized(accumulator.name, patch.name);
  }
  if (patch.discipline !== undefined) {
    accumulator.discipline = patch.discipline;
  }
  if (patch.region !== undefined) {
    accumulator.region = patch.region;
  }
  if (patch.countryCode !== undefined) {
    accumulator.countryCode = patch.countryCode;
  }
  if (patch.city !== undefined) {
    accumulator.city = mergeLocalized(accumulator.city, patch.city);
  }
  if (patch.venue !== undefined) {
    accumulator.venue = mergeLocalized(accumulator.venue, patch.venue);
  }
  if (patch.startDate !== undefined) {
    accumulator.startDate = patch.startDate;
    if (
      patch.endDate === undefined &&
      accumulator.endDate !== undefined &&
      accumulator.endDate < patch.startDate
    ) {
      accumulator.endDate = undefined;
    }
  }
  if (patch.endDate !== undefined) {
    accumulator.endDate = patch.endDate;
  }
  if (patch.series !== undefined) {
    if (fromManual) {
      accumulator.series = [...patch.series];
    } else {
      const mergedSeries = new Set(accumulator.series ?? []);
      for (const series of patch.series) {
        mergedSeries.add(series);
      }
      accumulator.series = [...mergedSeries].sort(compareStrings);
    }
  }
  if (patch.categories !== undefined) {
    if (fromManual) {
      accumulator.categories = patch.categories;
    } else if (
      patch.categories.length > 0 ||
      (accumulator.categories?.length ?? 0) === 0
    ) {
      accumulator.categories = patch.categories;
    }
  }
  if (patch.registration !== undefined) {
    accumulator.registration = mergeRegistration(
      accumulator.registration,
      patch.registration,
      !fromManual,
    );
  }
  if (patch.officialUrl !== undefined) {
    const keepExistingNonAggregator =
      !fromManual &&
      accumulator.officialUrl !== undefined &&
      !isAggregatorUrl(accumulator.officialUrl) &&
      isAggregatorUrl(patch.officialUrl);
    if (!keepExistingNonAggregator) {
      accumulator.officialUrl = patch.officialUrl;
    }
  }

  if (patch.provenance !== undefined) {
    if (patch.provenance.sources !== undefined) {
      for (const source of patch.provenance.sources) {
        accumulator.sources.add(source);
      }
    }
    if (patch.provenance.lastVerifiedAt !== undefined) {
      accumulator.lastVerifiedAt = pickLatestTimestamp(
        accumulator.lastVerifiedAt,
        patch.provenance.lastVerifiedAt,
      );
    }
  }

  if (fromManual) {
    accumulator.hasManualOverride = true;
    const manual = patch as ParsedManual;
    if (manual.suppressed !== undefined) {
      accumulator.suppressed = manual.suppressed;
    }
  }
}

function mergeGroup(group: RaceGroup): Race | null {
  const manualIds = [...new Set(group.manuals.map((record) => record.id))].sort(
    compareStrings,
  );
  const primarySource = [...group.sources].sort(
    (a, b) =>
      compareStrings(a.startDate, b.startDate) || compareStrings(a.id, b.id),
  )[0];
  const canonicalId = manualIds[0] ?? primarySource?.id;
  if (canonicalId === undefined) {
    return null;
  }

  const accumulator: Accumulator = {
    sources: new Set<string>(),
    hasManualOverride: false,
    suppressed: false,
  };

  const sortedSources = [...group.sources].sort(compareSourceRecords);
  for (const source of sortedSources) {
    applyPatch(accumulator, source, false);
  }
  for (const manual of orderManualRecords(group.manuals)) {
    applyPatch(accumulator, manual, true);
  }

  if (accumulator.suppressed) {
    return null;
  }

  const candidate = {
    id: canonicalId,
    name: accumulator.name,
    discipline: accumulator.discipline,
    region: accumulator.region,
    countryCode: accumulator.countryCode,
    city: accumulator.city,
    ...(accumulator.venue !== undefined ? { venue: accumulator.venue } : {}),
    startDate: accumulator.startDate,
    ...(accumulator.endDate !== undefined ? { endDate: accumulator.endDate } : {}),
    series: accumulator.series,
    categories: accumulator.categories,
    registration: accumulator.registration,
    officialUrl: accumulator.officialUrl,
    provenance: {
      sources: [...accumulator.sources].sort(compareStrings),
      lastVerifiedAt: accumulator.lastVerifiedAt,
      hasManualOverride: accumulator.hasManualOverride,
    },
  };

  const parsed = raceSchema.safeParse(candidate);
  if (!parsed.success) {
    const details = formatZodIssues(parsed.error);
    throw new RaceValidationError(
      `Invalid merged race "${canonicalId}": ${details.join('; ')}`,
      details,
    );
  }
  return parsed.data;
}

/**
 * Merges normalized Source Layer records with Manual Layer records.
 *
 * - Records are grouped by `id` or declared `aliases[]`.
 * - Source records are folded deterministically (oldest verification first),
 *   unioning `series` tags across sources.
 * - Manual records are applied last with strict precedence, deep-merging
 *   localized text and registration windows; full curated entries are applied
 *   before partial field-level overrides, preserving input order within each
 *   tier so later entries win deterministically.
 * - `suppressed: true` removes the resulting race from canonical output.
 * - Every resulting race is validated against the canonical `Race` schema.
 */
export function mergeRaces(
  sourceRecords: readonly unknown[],
  manualRecords: readonly unknown[],
): Race[] {
  const parsedSources = sourceRecords.map((record, index) =>
    parseSourceRecord(record, index),
  );
  const parsedManuals = manualRecords.map((record, index) =>
    parseManualRecord(record, index),
  );

  const races: Race[] = [];
  for (const group of groupRecords(parsedSources, parsedManuals)) {
    const race = mergeGroup(group);
    if (race !== null) {
      races.push(race);
    }
  }

  races.sort(
    (a, b) => compareStrings(a.startDate, b.startDate) || compareStrings(a.id, b.id),
  );
  return races;
}
