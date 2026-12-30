import { dictionaries } from './dictionaries';
import type { Locale, Parameters, PluralForms } from './types';

export { dictionaries };
export let locale: Locale = 'ru';
export let i18n = dictionaries[locale];
let rules = new Intl.PluralRules(locale);
let numbers = new Intl.NumberFormat(locale);

export function setLocale(next: Locale): void {
  locale = next;
  i18n = dictionaries[next];
  rules = new Intl.PluralRules(next);
  numbers = new Intl.NumberFormat(next);
}

export function formatNumber(value: number): string {
  return numbers.format(value);
}

export function format(template: string, values: Parameters): string {
  return template.replace(/\{(\w+)\}/g, (token, key: string) => {
    const value = values[key];
    return typeof value === 'number' ? numbers.format(value) : (value ?? token);
  });
}

export function plural(forms: PluralForms, count: number): string {
  return format(forms[rules.select(count)] ?? forms.other, { count });
}

/** Сообщение можно заново прочитать после смены языка. */
export class LocalizedError extends Error {
  constructor(readonly describe: () => string) {
    super();
  }

  override get message(): string {
    return this.describe();
  }
}

export function userMessage(error: unknown, fallback: () => string): () => string {
  if (error instanceof LocalizedError) return error.describe;
  console.error(error);
  return fallback;
}
