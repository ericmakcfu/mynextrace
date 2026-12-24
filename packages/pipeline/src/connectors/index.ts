import { hkMMarkConnector } from './hk-m-mark';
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

export const SOURCE_IDS: readonly SourceId[] = ['utmb', 'hk-m-mark', 'hyrox'];

export const CONNECTORS: Readonly<Record<SourceId, Connector>> = {
  utmb: utmbConnector,
  'hk-m-mark': hkMMarkConnector,
  hyrox: hyroxConnector,
};

export function getConnector(id: SourceId): Connector {
  return CONNECTORS[id];
}
