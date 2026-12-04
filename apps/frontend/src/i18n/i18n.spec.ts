import { createI18n } from './i18n';
import { en, pl } from './messages';

describe('i18n', () => {
  it('has a non-empty Polish translation for every English key', () => {
    for (const key of Object.keys(en) as (keyof typeof en)[]) expect(pl[key].trim(), key).not.toBe('');
  });

  it('keeps the same placeholders in both languages', () => {
    const placeholders = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
    for (const key of Object.keys(en) as (keyof typeof en)[]) expect(placeholders(pl[key]), key).toEqual(placeholders(en[key]));
  });

  it('interpolates parameters and formats numbers per locale', () => {
    expect(createI18n('en').t('common.hours', { count: 3 })).toBe('3 h');
    expect(createI18n('en').formatPercent(54.25)).toBe('54.3%');
    expect(createI18n('pl').formatPercent(54.25)).toMatch(/^54,3\s?%$/);
  });
});
