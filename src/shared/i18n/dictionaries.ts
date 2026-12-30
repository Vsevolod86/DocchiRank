import ru from './locales/ru.json';
import en from './locales/en.json';
import type { Dictionary, Locale } from './types';

export const dictionaries: Record<Locale, Dictionary> = { ru, en };
