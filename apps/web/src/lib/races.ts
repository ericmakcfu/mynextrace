import { canonicalRacesSchema, type Race } from '@mynextrace/pipeline';

import rawRaces from '../../../../data/canonical/races.json';

export function loadRaces(): Race[] {
  return canonicalRacesSchema.parse(rawRaces);
}
