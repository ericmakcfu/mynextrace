import type { PoliteClient } from '../http/polite-client';
import type { SourceRaceRecord } from '../schema';

export type SourceId =
  | 'utmb'
  | 'hk-m-mark'
  | 'hyrox'
  | 'hkaaa'
  | 'duv-hk'
  | 'bibly-hk'
  | 'hkmarathonpro'
  | 'action-asia';

export interface ConnectorContext {
  client: PoliteClient;
  /** Injectable clock for deterministic verification timestamps in tests. */
  now?: () => Date;
}

export interface Connector {
  readonly id: SourceId;
  readonly displayName: string;
  fetchRaces(context: ConnectorContext): Promise<SourceRaceRecord[]>;
}

export function verificationDate(context: ConnectorContext): string {
  const date = (context.now ?? (() => new Date()))();
  return date.toISOString().slice(0, 10);
}
