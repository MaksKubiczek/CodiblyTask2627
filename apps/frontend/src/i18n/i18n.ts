import { createContext, useContext } from 'react';
import { dictionaries, type Locale, type MessageKey } from './messages';

export type { Locale } from './messages';

type Params = Record<string, string | number>;

export interface I18n {
  locale: Locale;
  setLocale: (locale: Locale) => void;
  t: (key: MessageKey, params?: Params) => string;
  /** True when the key exists, for keys built at runtime (e.g. error codes). */
  has: (key: string) => key is MessageKey;
  formatTime: (date: Date | string) => string;
  formatDateTime: (date: Date | string) => string;
  formatDay: (date: Date | string) => string;
  formatShortDay: (date: Date | string) => string;
  formatPercent: (value: number) => string;
}

export const STORAGE_KEY = 'codibly.locale';
const INTL_LOCALE: Record<Locale, string> = { en: 'en-GB', pl: 'pl-PL' };

export function detectLocale(): Locale {
  const stored = localStorage.getItem(STORAGE_KEY);
  if (stored === 'en' || stored === 'pl') return stored;
  return navigator.language.toLowerCase().startsWith('pl') ? 'pl' : 'en';
}

export function createI18n(locale: Locale, setLocale: (locale: Locale) => void = () => {}): I18n {
  const dictionary = dictionaries[locale];
  const intl = INTL_LOCALE[locale];
  const time = new Intl.DateTimeFormat(intl, { hour: '2-digit', minute: '2-digit' });
  const dateTime = new Intl.DateTimeFormat(intl, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  const day = new Intl.DateTimeFormat(intl, { weekday: 'long', day: 'numeric', month: 'long' });
  const shortDay = new Intl.DateTimeFormat(intl, { weekday: 'short', day: 'numeric', month: 'short' });
  const percent = new Intl.NumberFormat(intl, { style: 'percent', maximumFractionDigits: 1 });
  const toDate = (value: Date | string) => (typeof value === 'string' ? new Date(value) : value);

  return {
    locale,
    setLocale,
    t: (key, params) =>
      dictionary[key].replace(/\{(\w+)\}/g, (match, name: string) => (params && name in params ? String(params[name]) : match)),
    has: (key): key is MessageKey => key in dictionary,
    formatTime: (value) => time.format(toDate(value)),
    formatDateTime: (value) => dateTime.format(toDate(value)),
    formatDay: (value) => day.format(toDate(value)),
    formatShortDay: (value) => shortDay.format(toDate(value)),
    formatPercent: (value) => percent.format(value / 100),
  };
}

export const I18nContext = createContext<I18n>(createI18n('en'));

export function useI18n(): I18n {
  return useContext(I18nContext);
}
