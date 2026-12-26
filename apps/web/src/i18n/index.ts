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

export function normalizeBasePath(basePath = '/'): string {
  if (basePath === '' || basePath === '/') {
    return '/';
  }
  const prefixed = basePath.startsWith('/') ? basePath : `/${basePath}`;
  return prefixed.replace(/\/+$/, '') || '/';
}

export function stripBasePath(pathname: string, basePath = '/'): string {
  const base = normalizeBasePath(basePath);
  if (base === '/') {
    return pathname;
  }
  if (pathname === base) {
    return '/';
  }
  if (pathname.startsWith(`${base}/`)) {
    return pathname.slice(base.length);
  }
  return pathname;
}

export function localePath(
  locale: Locale,
  path = '/',
  basePath = '/',
): string {
  const normalized = path.startsWith('/') ? path : `/${path}`;
  let localized: string;
  if (locale === 'en') {
    localized = normalized;
  } else if (normalized === '/') {
    localized = '/zh-hk/';
  } else {
    localized = `/zh-hk${normalized}`;
  }
  const base = normalizeBasePath(basePath);
  if (base === '/') {
    return localized;
  }
  return `${base}${localized}`;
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
