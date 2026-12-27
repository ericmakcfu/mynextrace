import { describe, expect, it } from 'vitest';

import {
  CONNECTORS,
  SOURCE_IDS,
  actionAsiaConnector,
  biblyHkConnector,
  duvHkConnector,
  getConnector,
  hkaaaConnector,
  hkMMarkConnector,
  hkmarathonproConnector,
  hyroxConnector,
  utmbConnector,
} from '../../src/connectors';
import type { Connector, SourceId } from '../../src/connectors/types';

const EXPECTED_SOURCE_IDS: readonly SourceId[] = [
  'utmb',
  'hk-m-mark',
  'hyrox',
  'hkaaa',
  'duv-hk',
  'bibly-hk',
  'hkmarathonpro',
  'action-asia',
];

describe('connector registry', () => {
  it('registers all 8 audited automated connectors in SOURCE_IDS and CONNECTORS', () => {
    expect([...SOURCE_IDS]).toEqual([...EXPECTED_SOURCE_IDS]);
    const expectedConnectors = {
      utmb: utmbConnector,
      'hk-m-mark': hkMMarkConnector,
      hyrox: hyroxConnector,
      hkaaa: hkaaaConnector,
      'duv-hk': duvHkConnector,
      'bibly-hk': biblyHkConnector,
      hkmarathonpro: hkmarathonproConnector,
      'action-asia': actionAsiaConnector,
    } satisfies Record<SourceId, Connector>;

    for (const id of EXPECTED_SOURCE_IDS) {
      expect(CONNECTORS[id]).toBe(expectedConnectors[id]);
      expect(getConnector(id).id).toBe(id);
      expect(getConnector(id).displayName.length).toBeGreaterThan(0);
    }
  });
});
