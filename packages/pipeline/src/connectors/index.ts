import { actionAsiaConnector } from './action-asia';
import { biblyHkConnector } from './bibly-hk';
import { duvHkConnector } from './duv-hk';
import { hkMMarkConnector } from './hk-m-mark';
import { hkaaaConnector } from './hkaaa';
import { hkmarathonproConnector } from './hkmarathonpro';
import { hyroxConnector } from './hyrox';
import type { Connector, SourceId } from './types';
import { utmbConnector } from './utmb';

export * from './errors';
export * from './types';

export {
  DEFAULT_UTMB_MAX_PAGES,
  DEFAULT_UTMB_PAGE_SIZE,
  UTMB_SEARCH_URL,
  UTMB_SERIES,
  UTMB_SOURCE_ID,
  fetchUtmbRaces,
  utmbConnector,
  type UtmbFetchOptions,
} from './utmb';

export {
  HK_M_MARK_CSV_URL,
  HK_M_MARK_SERIES,
  HK_M_MARK_SOURCE_ID,
  fetchHkMMarkRaces,
  hkMMarkConnector,
} from './hk-m-mark';

export {
  HYROX_DEFAULT_CATEGORIES,
  HYROX_FIND_MY_RACE_URL,
  HYROX_SERIES,
  HYROX_SOURCE_ID,
  fetchHyroxRaces,
  hyroxConnector,
} from './hyrox';

export {
  HKAAA_DEFAULT_MIN_DATE_DAYS_BACK,
  HKAAA_EN_URL,
  HKAAA_SERIES,
  HKAAA_SOURCE_ID,
  HKAAA_TC_URL,
  fetchHkaaaRaces,
  hkaaaConnector,
  parseHkaaaContestPages,
  type HkaaaParseOptions,
} from './hkaaa';

export {
  DUV_HK_CALENDAR_URL,
  DUV_HK_EVENT_DETAIL_BASE_URL,
  DUV_HK_MIN_DELAY_MS,
  DUV_HK_SERIES,
  DUV_HK_SOURCE_ID,
  duvHkConnector,
  fetchDuvHkRaces,
  parseDuvHkCalendarHtml,
} from './duv-hk';

export {
  BIBLY_HK_ORIGIN,
  BIBLY_HK_PAST_EVENT_GRACE_DAYS,
  BIBLY_HK_SOURCE_ID,
  BIBLY_HK_URL,
  DEFAULT_BIBLY_HK_MAX_EVENTS,
  biblyHkConnector,
  fetchBiblyHkRaces,
  normalizeBiblyEventUrl,
  parseBiblyEventPageHtml,
  parseBiblyHkListingHtml,
  type BiblyHkFetchOptions,
  type ParseBiblyEventOptions,
} from './bibly-hk';

export {
  HKMP_SERIES,
  HKMP_SOURCE_ID,
  HKMP_URL,
  fetchHkmpRaces,
  hkmarathonproConnector,
  parseHkmpScheduleHtml,
  type HkmpParseOptions,
} from './hkmarathonpro';

export {
  ACTION_ASIA_POSTS_URL,
  ACTION_ASIA_SERIES,
  ACTION_ASIA_SOURCE_ID,
  actionAsiaConnector,
  fetchActionAsiaRaces,
  parseActionAsiaPosts,
  type ActionAsiaParseOptions,
} from './action-asia';

export const SOURCE_IDS: readonly SourceId[] = [
  'utmb',
  'hk-m-mark',
  'hyrox',
  'hkaaa',
  'duv-hk',
  'bibly-hk',
  'hkmarathonpro',
  'action-asia',
];

export const CONNECTORS: Readonly<Record<SourceId, Connector>> = {
  utmb: utmbConnector,
  'hk-m-mark': hkMMarkConnector,
  hyrox: hyroxConnector,
  hkaaa: hkaaaConnector,
  'duv-hk': duvHkConnector,
  'bibly-hk': biblyHkConnector,
  hkmarathonpro: hkmarathonproConnector,
  'action-asia': actionAsiaConnector,
};

export function getConnector(id: SourceId): Connector {
  return CONNECTORS[id];
}
