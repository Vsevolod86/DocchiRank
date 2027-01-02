import { SHIKIMORI_REQUESTS } from '../../config/shikimori';
import type { ListEntry } from '../../entities/work/list-entry';
import type { Profile, SourceSnapshot } from '../../entities/collection/list';
import { isWorkKind, type ListMedia, type Work, type WorkTag } from '../../entities/work/model';
import type { ListLoadOptions } from '../list-source';
import { ImportError, readRank, isListStatus, SHIKIMORI_ORIGIN } from './api-data';

/** Проверяет обязательные поля профиля на публичной границе API. */
export function parseProfile(value: unknown): Profile {
  const profile = record(value);
  return {
    id: identifier(profile.id), nickname: text(profile.nickname),
    url: httpsUrl(profile.url), source: 'shikimori',
  };
}

/** Собирает страницы одного профиля и публикует снимок только после загрузки всего списка. */
export async function collectShikimoriList(
  readPage: (page: number, loaded: number) => Promise<{ profile: Profile; result: unknown }>,
  options: ListLoadOptions,
  media: ListMedia = 'anime',
): Promise<SourceSnapshot> {
  const byWork = new Map<string, ParsedRate>();
  const skipped = new Set<string>();
  const rateOwners = new Map<string, string>();
  const importedAt = new Date().toISOString();
  let profile: Profile | undefined;
  for (let page = 1; ; page += 1) {
    const response = await readPage(page, byWork.size);
    if (profile && profile.id !== response.profile.id) throw invalidResponse();
    profile = response.profile;
    const { rates, skippedIds, rawCount } = parseRatesPage(response.result, importedAt, media);
    const previousSize = byWork.size;
    const previousSkipped = skipped.size;
    for (const id of skippedIds) {
      if (!rateOwners.has(id)) skipped.add(id);
    }
    for (const rate of rates) {
      skipped.delete(rate.entry.id);
      const owner = rateOwners.get(rate.entry.id);
      if (owner && owner !== rate.anime.id) throw invalidResponse();
      rateOwners.set(rate.entry.id, rate.anime.id);
      byWork.set(rate.anime.id, rate);
    }
    options.onProgress?.({ stage: 'entries', loaded: byWork.size });
    if (rawCount < SHIKIMORI_REQUESTS.listPageSize) break;
    if (byWork.size === previousSize && skipped.size <= previousSkipped) {
      throw new ImportError('response', { key: 'repeatedPage' });
    }
  }
  if (options.signal?.aborted) throw cancelledImport();
  if (skipped.size) options.onSkippedWorks?.(skipped.size);
  return { profile, media,
    works: Array.from(byWork.values(), rate => rate.anime), entries: Array.from(byWork.values(), rate => rate.entry) };
}

/** Создаёт отличимую от сетевого сбоя ошибку пользовательской отмены. */
export function cancelledImport(): ImportError {
  return new ImportError('cancelled', { key: 'cancelled' });
}

interface ParsedRate { anime: Work; entry: ListEntry }

/** Сохраняет исходный размер страницы для пагинации даже при недоступных тайтлах. */
export function parseRatesPage(value: unknown, importedAt: string, media: ListMedia = 'anime') {
  const response = record(value);
  if (response.errors !== undefined && (!Array.isArray(response.errors) || response.errors.length > 0)) {
    throw new ImportError('response', { key: 'incompleteList' });
  }
  const rates = record(response.data).userRates;
  if (!Array.isArray(rates) || rates.length > SHIKIMORI_REQUESTS.listPageSize) throw invalidResponse();
  const skippedIds: string[] = [];
  const parsed: ParsedRate[] = [];
  for (const value of rates) {
    const rate = record(value);
    const score = rate.score;
    if (typeof score !== 'number' || !Number.isInteger(score) || score < 0 || score > 10 || !isListStatus(rate.status)) {
      throw invalidResponse();
    }
    const id = identifier(rate.id);
    if (rate[media] === null) {
      skippedIds.push(id);
      continue;
    }
    const anime = parseWork(rate[media], media);
    parsed.push({
      anime,
      entry: {
        id, workId: anime.id, status: rate.status,
        ...readRank(rate.text),
        originalScore: score === 0 ? null : score as ListEntry['originalScore'], importedAt,
      },
    });
  }
  return { rates: parsed, skippedIds, rawCount: rates.length };
}

/** Проверяет публичный пакет произведений, отклоняя частичный ответ GraphQL и неверную форму. */
export function parseWorkPage(value: unknown, media: ListMedia): Work[] {
  const response = record(value);
  if (response.errors !== undefined && (!Array.isArray(response.errors) || response.errors.length > 0)) throw invalidResponse();
  const works = record(response.data)[`${media}s`];
  if (!Array.isArray(works) || works.length > SHIKIMORI_REQUESTS.metadataBatchSize) throw invalidResponse();
  return works.map(work => parseWork(work, media));
}

/** Создаёт ошибку неполного или неожиданного ответа без раскрытия его содержимого. */
export function invalidResponse(): ImportError {
  return new ImportError('response', { key: 'unexpectedResponse' });
}

/** Проверяет общие поля произведения в списке профиля и публичном каталоге. */
function parseWork(value: unknown, media: ListMedia): Work {
  const work = record(value);
  const { score: communityScore, kind = null } = work;
  if (kind !== null && !isWorkKind(kind, media)) throw invalidResponse();
  if (communityScore !== null && communityScore !== undefined
    && (typeof communityScore !== 'number' || !Number.isFinite(communityScore) || communityScore < 0 || communityScore > 10)) {
    throw invalidResponse();
  }
  const completedCount = parseCompletedCount(work.statusesStats);
  const releaseDate = parseReleaseDate(work.airedOn);
  const tags = parseWorkTags(work.genres);
  const poster = work.poster === null || work.poster === undefined ? null : record(work.poster);
  return {
    id: identifier(work.id), name: text(work.name), russian: optionalText(work.russian),
    url: httpsUrl(work.url), coverUrl: poster?.mainUrl ? httpsUrl(poster.mainUrl) : null,
    communityScore: communityScore === undefined || communityScore === null || communityScore === 0 ? null : communityScore as number,
    kind,
    ...(work.franchise !== undefined ? { franchise: optionalText(work.franchise) } : {}),
    ...(completedCount !== undefined ? { completedCount } : {}),
    ...(releaseDate !== undefined ? { releaseDate } : {}),
    ...tags,
  };
}

/** Shikimori пропускает статусы с нулевым числом пользователей. */
function parseCompletedCount(value: unknown): number | undefined {
  if (value === undefined || value === null) return undefined;
  if (!Array.isArray(value)) throw invalidResponse();
  for (const raw of value) {
    const { status, count } = record(raw);
    if (!isListStatus(status) || typeof count !== 'number' || !Number.isSafeInteger(count) || count < 0) throw invalidResponse();
    if (status === 'completed') return count;
  }
  return 0;
}

/** Читает жанры и темы из общего поля каталога. */
function parseWorkTags(value: unknown): Pick<Work, 'genres' | 'themes'> {
  if (value === undefined || value === null) return {};
  if (!Array.isArray(value)) throw invalidResponse();
  const byKind = { genre: new Map<string, WorkTag>(), theme: new Map<string, WorkTag>() };
  for (const raw of value) {
    const tag = record(raw);
    if (tag.kind !== 'genre' && tag.kind !== 'theme') continue;
    const id = identifier(tag.id);
    byKind[tag.kind].set(id, { id, name: text(tag.name), russian: optionalText(tag.russian) });
  }
  return { genres: [...byKind.genre.values()], themes: [...byKind.theme.values()] };
}

/** Сохраняет только известные части даты из каталога. */
function parseReleaseDate(value: unknown): string | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const { year, month, day } = value as Record<string, unknown>;
  if (typeof year !== 'number' || !Number.isInteger(year) || year < 1 || year > 9999) return undefined;
  const yearText = String(year).padStart(4, '0');
  if (typeof month !== 'number' || !Number.isInteger(month) || month < 1 || month > 12) return yearText;
  const monthText = `${yearText}-${String(month).padStart(2, '0')}`;
  if (typeof day !== 'number' || !Number.isInteger(day) || day < 1 || day > 31) return monthText;
  return `${monthText}-${String(day).padStart(2, '0')}`;
}

/** Проверяет объект JSON перед чтением его полей. */
function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw invalidResponse();
  return value as Record<string, unknown>;
}

/** Нормализует положительный ID, не округляя строковые значения GraphQL. */
function identifier(value: unknown): string {
  if (typeof value === 'number' && Number.isSafeInteger(value) && value > 0) return String(value);
  if (typeof value === 'string' && /^[1-9]\d*$/.test(value)) return value;
  throw invalidResponse();
}

/** Проверяет непустую строку обязательного поля. */
function text(value: unknown): string {
  if (typeof value !== 'string' || !value.trim()) throw invalidResponse();
  return value.trim();
}

/** Преобразует отсутствие перевода или пустую строку в null. */
function optionalText(value: unknown): string | null {
  if (value === null || value === undefined || (typeof value === 'string' && !value.trim())) return null;
  return text(value);
}

/** Разрешает относительный URL и запрещает исполняемые или незащищённые схемы. */
function httpsUrl(value: unknown): string {
  try {
    const url = new URL(text(value), SHIKIMORI_ORIGIN);
    if (url.protocol !== 'https:' || url.username || url.password) throw new Error();
    return url.href;
  } catch {
    throw invalidResponse();
  }
}
