import { afterEach, expect, it } from 'vitest';
import { dictionaries, format, i18n, plural, setLocale } from './i18n';

afterEach(() => setLocale('ru'));

it('formats Russian messages and counts', () => {
  expect(i18n.common.cancel).toBe('Отмена');
  expect(format(i18n.import.progress, { loaded: 3, total: 7 })).toContain('3 из 7');
  expect([0, 1, 2, 5, 11, 21, 22, 25].map((count) => plural(i18n.selection.selectedTitles, count))).toEqual([
    '0 тайтлов',
    '1 тайтл',
    '2 тайтла',
    '5 тайтлов',
    '11 тайтлов',
    '21 тайтл',
    '22 тайтла',
    '25 тайтлов',
  ]);
  // @ts-expect-error Unknown dictionary entries are rejected
  expect(i18n.common.noSuchKey).toBeUndefined();
});

for (const [locale, dictionary] of Object.entries(dictionaries)) {
  it(`validates keys, parameters and plural forms in ${locale}`, () => {
    const params = (text: string) => [...new Set(text.match(/\{\w+\}/g))].sort();
    function check(actual: any, reference: any, path: string) {
      if (typeof reference === 'string') {
        expect(actual.trim(), path).toBeTruthy();
        expect(params(actual), path).toEqual(params(reference));
        return;
      }
      const keys = reference.other
        ? new Intl.PluralRules(locale).resolvedOptions().pluralCategories
        : Object.keys(reference);
      expect(Object.keys(actual).sort(), path).toEqual([...keys].sort());
      for (const key of keys) check(actual[key], reference[key] ?? reference.other, path + '.' + key);
    }
    check(dictionary, dictionaries.ru, locale);
  });
}
