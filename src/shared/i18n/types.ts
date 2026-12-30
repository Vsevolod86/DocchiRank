import type ru from './locales/ru.json';

export type Locale = 'ru' | 'en';
export type PluralForms = { other: string } & Partial<Record<Intl.LDMLPluralRule, string>>;
type DictionaryShape<T> = T extends { other: string }
  ? PluralForms
  : T extends string
    ? string
    : { [K in keyof T]: DictionaryShape<T[K]> };
export type Dictionary = DictionaryShape<typeof ru>;
export type Parameters = Record<string, string | number>;
