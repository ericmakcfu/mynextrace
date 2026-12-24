import { z } from 'zod';

export const disciplineSchema = z.enum(['road', 'trail', 'hyrox']);
export type Discipline = z.infer<typeof disciplineSchema>;

export const regionSchema = z.enum(['hk', 'global']);
export type Region = z.infer<typeof regionSchema>;

export const registrationStatusSchema = z.enum([
  'open',
  'upcoming',
  'ballot',
  'sold_out',
  'closed',
  'unknown',
]);
export type RegistrationStatus = z.infer<typeof registrationStatusSchema>;

const isoDatePattern = /^(\d{4})-(\d{2})-(\d{2})$/;
const isoDateTimePattern =
  /^(\d{4}-\d{2}-\d{2})T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,3})?)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/;

export function isValidIsoDate(value: string): boolean {
  const match = isoDatePattern.exec(value);
  if (match === null) {
    return false;
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) {
    return false;
  }
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

export function isValidTimestamp(value: string): boolean {
  if (isValidIsoDate(value)) {
    return true;
  }
  const match = isoDateTimePattern.exec(value);
  return match !== null && isValidIsoDate(match[1] ?? '');
}

export function isHttpsUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && url.hostname.length > 0;
  } catch {
    return false;
  }
}

export const raceIdSchema = z
  .string()
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Must be lowercase kebab-case (a-z, 0-9, hyphens)');

export const countryCodeSchema = z
  .string()
  .regex(
    /^[A-Z]{2}$/,
    'Must be a 2-letter uppercase ISO 3166-1 alpha-2 country code',
  );

export const isoDateSchema = z
  .string()
  .refine(isValidIsoDate, 'Must be a valid ISO date in YYYY-MM-DD format');

export const timestampSchema = z
  .string()
  .refine(
    isValidTimestamp,
    'Must be an ISO date (YYYY-MM-DD) or ISO 8601 timestamp',
  );

export const httpsUrlSchema = z
  .string()
  .refine(isHttpsUrl, 'Must be a valid https:// URL');

export const localizedTextSchema = z.strictObject({
  en: z.string().trim().min(1, 'English text is required'),
  'zh-HK': z.string().trim().min(1).optional(),
});
export type LocalizedText = z.infer<typeof localizedTextSchema>;

export const partialLocalizedTextSchema = z
  .strictObject({
    en: z.string().trim().min(1).optional(),
    'zh-HK': z.string().trim().min(1).optional(),
  })
  .refine(
    (value) => value.en !== undefined || value['zh-HK'] !== undefined,
    'At least one localized text field is required',
  );

export const categorySchema = z.strictObject({
  name: localizedTextSchema,
  distanceKm: z.number().positive().optional(),
  elevationGainM: z.number().nonnegative().optional(),
});
export type Category = z.infer<typeof categorySchema>;

export const registrationWindowSchema = z.strictObject({
  status: registrationStatusSchema,
  opensAt: timestampSchema.optional(),
  closesAt: timestampSchema.optional(),
  ballotOpensAt: timestampSchema.optional(),
  ballotClosesAt: timestampSchema.optional(),
  url: httpsUrlSchema.optional(),
});
export type RegistrationWindow = z.infer<typeof registrationWindowSchema>;

export const partialRegistrationWindowSchema = z.strictObject({
  status: registrationStatusSchema.optional(),
  opensAt: timestampSchema.optional(),
  closesAt: timestampSchema.optional(),
  ballotOpensAt: timestampSchema.optional(),
  ballotClosesAt: timestampSchema.optional(),
  url: httpsUrlSchema.optional(),
});

export const provenanceSchema = z.strictObject({
  sources: z.array(z.string().min(1)).min(1, 'At least one source is required'),
  lastVerifiedAt: timestampSchema,
  hasManualOverride: z.boolean(),
});
export type Provenance = z.infer<typeof provenanceSchema>;

export const partialProvenanceSchema = z.strictObject({
  sources: z.array(z.string().min(1)).min(1).optional(),
  lastVerifiedAt: timestampSchema.optional(),
  hasManualOverride: z.boolean().optional(),
});

const raceFields = {
  name: localizedTextSchema,
  discipline: disciplineSchema,
  region: regionSchema,
  countryCode: countryCodeSchema,
  city: localizedTextSchema,
  venue: localizedTextSchema.optional(),
  startDate: isoDateSchema,
  endDate: isoDateSchema.optional(),
  series: z.array(z.string().min(1)),
  categories: z.array(categorySchema),
  registration: registrationWindowSchema,
  officialUrl: httpsUrlSchema,
};

export const raceSchema = z
  .strictObject({
    id: raceIdSchema,
    ...raceFields,
    provenance: provenanceSchema,
  })
  .refine(
    (race) => race.endDate === undefined || race.endDate >= race.startDate,
    {
      message: 'endDate must be on or after startDate',
      path: ['endDate'],
    },
  );
export type Race = z.infer<typeof raceSchema>;

export const canonicalRacesSchema = z.array(raceSchema);
export type CanonicalDataset = z.infer<typeof canonicalRacesSchema>;

export function parseCanonicalRaces(input: unknown): Race[] {
  return canonicalRacesSchema.parse(input);
}

const inputProvenanceSchema = z.strictObject({
  sources: z.array(z.string().min(1)).min(1, 'At least one source is required'),
  lastVerifiedAt: timestampSchema,
  hasManualOverride: z.boolean().optional(),
});

export const sourceRaceRecordSchema = z.strictObject({
  id: raceIdSchema,
  ...raceFields,
  aliases: z.array(raceIdSchema).min(1).optional(),
  provenance: inputProvenanceSchema,
});
export type SourceRaceRecord = z.infer<typeof sourceRaceRecordSchema>;

export const manualRaceEntrySchema = z.strictObject({
  id: raceIdSchema,
  ...raceFields,
  aliases: z.array(raceIdSchema).min(1).optional(),
  suppressed: z.boolean().optional(),
  provenance: inputProvenanceSchema,
});
export type ManualRaceEntry = z.infer<typeof manualRaceEntrySchema>;

export const manualOverrideEntrySchema = z.strictObject({
  id: raceIdSchema,
  aliases: z.array(raceIdSchema).min(1).optional(),
  suppressed: z.boolean().optional(),
  name: partialLocalizedTextSchema.optional(),
  discipline: disciplineSchema.optional(),
  region: regionSchema.optional(),
  countryCode: countryCodeSchema.optional(),
  city: partialLocalizedTextSchema.optional(),
  venue: partialLocalizedTextSchema.optional(),
  startDate: isoDateSchema.optional(),
  endDate: isoDateSchema.optional(),
  series: z.array(z.string().min(1)).optional(),
  categories: z.array(categorySchema).optional(),
  registration: partialRegistrationWindowSchema.optional(),
  officialUrl: httpsUrlSchema.optional(),
  provenance: partialProvenanceSchema.optional(),
});
export type ManualOverrideEntry = z.infer<typeof manualOverrideEntrySchema>;

export const manualRecordSchema = z.union([
  manualRaceEntrySchema,
  manualOverrideEntrySchema,
]);
export type ManualRecord = z.infer<typeof manualRecordSchema>;
