import type { Parameters } from '../../shared/i18n/types';
import { i18n, format } from '../../shared/i18n/i18n';
import { LIST_STATUSES, type ListEntry, type ListStatus } from '../../entities/work/list-entry';
import type { ListMedia } from '../../entities/work/model';

export const SHIKIMORI_ORIGIN = 'https://shikimori.io';
export const SHIKIMORI_TARGET_TYPE = { anime: 'Anime', manga: 'Manga' } as const;
const profileHost = new URL(SHIKIMORI_ORIGIN).hostname;

export type ImportErrorCode = 'input' | 'not-found' | 'forbidden' | 'rate-limit' | 'network' | 'timeout' | 'response' | 'cancelled' | 'server';

/** Ошибка импорта с понятным сообщением и кодом для обработки без анализа текста. */
type ErrorDetails = { key: keyof typeof i18n.errors; params?: Parameters };

export class ImportError extends Error {
  /** Сохраняет машинный код ошибки отдельно от отображаемого пользователю сообщения. */
  constructor(public readonly code: ImportErrorCode, public readonly details: ErrorDetails) {
    super();
    this.name = 'ImportError';
  }

  override get message(): string {
    return format(i18n.errors[this.details.key], this.details.params ?? {});
  }
}

/** Извлекает ник из строки или адреса страницы профиля на shikimori.io. */
export function parseProfileInput(input: string): string {
  let nickname = input.trim();
  if (nickname.toLowerCase().startsWith(profileHost + '/')) nickname = `https://${nickname}`;
  if (/^https?:\/\//i.test(nickname)) {
    try {
      const url = new URL(nickname);
      if (url.hostname !== profileHost || url.port || url.username || url.password || !/^\/[^/]+\/?$/.test(url.pathname)) {
        throw new Error();
      }
      nickname = decodeURIComponent(url.pathname.replace(/^\/|\/$/g, '')).replaceAll('+', ' ');
    } catch {
      throw new ImportError('input', { key: 'invalidLink' });
    }
  }
  if (!nickname || /[/?#\\\u0000-\u001f\u007f]/.test(nickname)) {
    throw new ImportError('input', { key: 'invalidProfile' });
  }
  return nickname;
}

/** Строит путь к штатной выгрузке одного профиля и категории. */
export function shikimoriExportPath(nickname: string, media: ListMedia): string {
  return `/${encodeURIComponent(parseProfileInput(nickname))}/list_export/${media}s.json`;
}

/** Распознаёт только последнюю отдельную строку, оставляя личный комментарий вне коллекции. */
export function readRank(text: unknown): Pick<ListEntry, 'originalRank'> {
  if (typeof text !== 'string') return {};
  const rank = Number(text.trimEnd().match(/(?:^|\n)DocchiRank: ([1-9]\d*);$/)?.[1]);
  return Number.isSafeInteger(rank) ? { originalRank: rank } : {};
}

/** Проверяет принадлежность значения согласованным статусам списка. */
export function isListStatus(value: unknown): value is ListStatus {
  return LIST_STATUSES.some(status => value === status);
}
