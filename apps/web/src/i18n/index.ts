import type { LocalizedText } from '@mynextrace/pipeline';

import { en } from './en.ts';
import type { Dictionary, SeriesInfo } from './types.ts';
import { zhHK } from './zh-HK.ts';

export type Locale = 'en' | 'zh-HK';

export type { Dictionary, SeriesInfo };

const dictionaries: Record<Locale, Dictionary> = {
  en,
  'zh-HK': zhHK,
};

export function isLocale(value: string | undefined): value is Locale {
  return value === 'en' || value === 'zh-HK';
}

export function getDictionary(locale: Locale): Dictionary {
  return dictionaries[locale];
}

export function localizeText(text: LocalizedText, locale: Locale): string {
  if (locale === 'zh-HK') {
    return text['zh-HK'] ?? text.en;
  }
  return text.en;
}

export function localePath(locale: Locale, path = '/'): string {
  const normalized = path.startsWith('/') ? path : `/${path}`;
  if (locale === 'en') {
    return normalized;
  }
  if (normalized === '/') {
    return '/zh-hk/';
  }
  return `/zh-hk${normalized}`;
}

export function otherLocale(locale: Locale): Locale {
  return locale === 'en' ? 'zh-HK' : 'en';
}

export function getSeriesInfo(
  dictionary: Dictionary,
  seriesId: string,
): SeriesInfo {
  return dictionary.series[seriesId] ?? { label: seriesId, full: seriesId };
}

export function formatResultCount(
  dictionary: Dictionary,
  shown: number,
  total: number,
): string {
  return dictionary.results.count
    .replace('{shown}', String(shown))
    .replace('{total}', String(total));
}

export function formatChipLabel(
  locale: Locale,
  fieldLabel: string,
  value: string,
): string {
  return locale === 'zh-HK' ? `${fieldLabel}：${value}` : `${fieldLabel}: ${value}`;
}

export function formatRemoveFilterLabel(
  locale: Locale,
  chipLabel: string,
): string {
  return locale === 'zh-HK'
    ? `移除篩選：${chipLabel}`
    : `Remove filter: ${chipLabel}`;
}
