import { i18n, setLocale } from '../shared/i18n/i18n';
import type { Locale } from '../shared/i18n/types';
import { Preferences } from '../storage/preferences';

const key = 'docchirank.locale';

export function browserLocale(languages: readonly string[]): Locale {
    for (const language of languages) {
        const base = language.toLowerCase().split('-')[0];
        if (base === 'ru' || base === 'en') return base;
    }
    return 'en';
}

export function restoreLocale(doc: Document, preferences = new Preferences()): void {
    const fallback = browserLocale(doc.defaultView?.navigator.languages ?? []);
    applyLocale(doc, preferences.choice(key, ['ru', 'en'], fallback));
}

export function applyLocale(doc: Document, language: Locale, preferences?: Preferences): void {
    setLocale(language);
    preferences?.write(key, language);
    doc.documentElement.lang = language;
    doc.title = i18n.common.pageTitle;
    doc.querySelector('meta[name="description"]')?.setAttribute('content', i18n.common.description);
}
