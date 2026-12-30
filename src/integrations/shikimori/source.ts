import { SHIKIMORI_REQUESTS } from '../../config/shikimori';
import type { ListMedia } from '../../entities/work/model';
import type { Profile, SourceSnapshot } from '../../entities/collection/list';
import { mergeListMetadata } from '../../entities/collection/list-metadata';
import { validateSourceSnapshot } from '../../entities/collection/collection';
import type { ListMetadataSource, ImportOptions, ImportProgress, ListLoadOptions, MetadataResult } from '../list-source';
import { cancelledImport, collectShikimoriList, ImportError, invalidResponse, parseProfile, parseProfileInput, parseWorkPage, SHIKIMORI_ORIGIN, SHIKIMORI_TARGET_TYPE, shikimoriExportPath } from './api-data';

const workFields = 'id name russian url score kind poster { mainUrl } franchise airedOn { year month day } genres { id name russian kind } statusesStats { status count }';

/** Читает открытые списки напрямую из браузера и последовательно дозирует все запросы. */
export class ShikimoriSource implements ListMetadataSource {
  private tail: Promise<unknown> = Promise.resolve();
  private notBefore = 0;

  /** Использует штатный Fetch либо переданный транспорт для управляемых проверок. */
  constructor(private readonly fetcher: typeof fetch = fetch) {}

  /** Загружает все страницы списка вместе с публичными метаданными произведений. */
  async load(profileInput: string, options: ListLoadOptions = {}): Promise<SourceSnapshot> {
    const media = options.media ?? 'anime';
    const profile = await this.lookupProfile(profileInput, options);
    options.onProfileVerified?.(profile);
    const access = await this.request(`/api/users/${profile.id}/${media}_rates?limit=1&page=1`, {}, options, { stage: 'access', loaded: 0 });
    if (access !== null && !Array.isArray(access)) throw invalidResponse();

    return collectShikimoriList(async (page, loaded) => {
      const query = `{ userRates(userId: "${profile.id}", targetType: ${SHIKIMORI_TARGET_TYPE[media]}, limit: ${SHIKIMORI_REQUESTS.listPageSize}, page: ${page}) {
        id score status text ${media} { ${workFields} }
      } }`;
      const result = await this.request('/api/graphql', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ query }),
      }, options, { stage: 'entries', loaded });
      return { profile, result };
    }, options, media);
  }

  /** Проверяет ник через публичный API, не запрашивая список профиля. */
  async lookupProfile(profileInput: string, options: ImportOptions = {}): Promise<Profile> {
    const nickname = parseProfileInput(profileInput);
    const rawProfile = await this.request(`/api/users/${encodeURIComponent(nickname)}?is_nickname=1`, {}, options, { stage: 'profile', loaded: 0 });
    return parseProfile(rawProfile);
  }

  /** Читает штатную выгрузку как текст для локального обновления оценок. */
  loadExport(nickname: string, media: ListMedia, options: ImportOptions = {}): Promise<string> {
    return this.request(shikimoriExportPath(nickname, media), { cache: 'no-store' }, options,
      { stage: 'entries', loaded: 0 }, response => response.text());
  }

  /** Читает публичные метаданные пакетами, сохраняя завершённые пакеты при отказе. */
  async enrich(source: SourceSnapshot, options: ImportOptions = {}): Promise<MetadataResult> {
    validateSourceSnapshot(source);
    const media = source.media;
    if (source.works.some(work => !/^[1-9]\d*$/.test(work.id))) throw new ImportError('input', 'Для подгрузки нужны ID тайтлов Shikimori.');
    let snapshot = structuredClone(source);
    let matched = 0;
    try {
      const { metadataBatchSize } = SHIKIMORI_REQUESTS;
      if (!Number.isSafeInteger(metadataBatchSize) || metadataBatchSize < 1) {
        throw new ImportError('input', 'Размер пакета метаданных в настройках должен быть положительным целым числом.');
      }
      for (let offset = 0; offset < source.works.length; offset += metadataBatchSize) {
        const ids = source.works.slice(offset, offset + metadataBatchSize).map(anime => anime.id);
        const query = `query($ids: String!) { ${media}s(ids: $ids, limit: ${metadataBatchSize}) { ${workFields} } }`;
        const response = await this.request('/api/graphql', {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ query, variables: { ids: ids.join(',') } }),
        }, options, { stage: 'metadata', loaded: offset, total: source.works.length });
        const metadata = parseWorkPage(response, media);
        if (new Set(metadata.map(anime => anime.id)).size !== metadata.length || metadata.some(anime => !ids.includes(anime.id))) throw invalidResponse();
        snapshot = mergeListMetadata(snapshot, metadata);
        matched += metadata.length;
        options.onProgress?.({ stage: 'metadata', loaded: offset + ids.length, total: source.works.length });
      }
      if (options.signal?.aborted) throw cancelledImport();
      return { snapshot, matched, error: null };
    } catch (error) {
      if (!(error instanceof ImportError)) throw error;
      const metadataError = error.code === 'forbidden' || error.code === 'not-found'
        ? new ImportError(error.code, 'Shikimori не предоставил публичные сведения о тайтлах. Попробуй позже.') : error;
      return { snapshot, matched, error: metadataError };
    }
  }

  /** Сериализует обращения одного адаптера, включая повторные импорты и неудачные запросы. */
  private request<T = unknown>(path: string, init: RequestInit, options: ImportOptions, progress: ImportProgress,
    read: (response: Response) => Promise<T> = response => response.json()): Promise<T> {
    const response = this.tail.then(() => this.fetchContent(path, init, options, progress, read));
    this.tail = response.catch(() => {});
    return response;
  }

  /** Выполняет запрос без cookies и токена с тайм-аутом и обработкой охлаждения после 429. */
  private async fetchContent<T>(path: string, init: RequestInit, options: ImportOptions, progress: ImportProgress,
    read: (response: Response) => Promise<T>): Promise<T> {
    const delay = this.notBefore - Date.now();
    if (delay > SHIKIMORI_REQUESTS.reportWaitAfterMs) options.onProgress?.({ stage: 'waiting', loaded: progress.loaded, waitSeconds: Math.ceil(delay / 1000) });
    await wait(delay, options.signal);
    options.onProgress?.(progress);
    const timeout = new AbortController();
    const timer = setTimeout(() => timeout.abort(), SHIKIMORI_REQUESTS.timeoutMs);
    const signal = options.signal ? AbortSignal.any([options.signal, timeout.signal]) : timeout.signal;
    try {
      // Браузерный Fetch нельзя вызывать с экземпляром адаптера в качестве this.
      const fetcher = this.fetcher;
      const response = await fetcher(new URL(path, SHIKIMORI_ORIGIN), {
        ...init, credentials: 'omit', signal, headers: { Accept: 'application/json', ...init.headers },
      });
      if (response.status === 429) {
        const retryAfter = response.headers.get('Retry-After');
        const seconds = retryAfter === null ? NaN : Number(retryAfter);
        const retryAt = Number.isFinite(seconds) && seconds >= 0 ? Date.now() + seconds * 1000 : Date.parse(retryAfter ?? '');
        this.notBefore = Math.max(Date.now() + SHIKIMORI_REQUESTS.intervalMs,
          Number.isFinite(retryAt) && retryAt > Date.now() ? retryAt : Date.now() + SHIKIMORI_REQUESTS.retryFallbackMs);
        throw new ImportError('rate-limit', 'Shikimori ограничил частоту запросов. Подожди немного и повтори загрузку.');
      }
      if (response.status === 404) throw new ImportError('not-found', 'Профиль не найден или недоступен.\nПроверь ник.');
      if (response.status === 401 || response.status === 403) {
        throw new ImportError('forbidden', progress.stage === 'profile'
          ? 'Не удалось проверить профиль Shikimori. Попробуй позже.'
          : 'Список закрыт или недоступен без авторизации. Можно загрузить только открытый список.');
      }
      if (!response.ok) throw new ImportError('server', `Shikimori временно недоступен (HTTP ${response.status}). Повтори загрузку позже.`);
      try {
        return await read(response);
      } catch (error) {
        if (signal.aborted || !(error instanceof SyntaxError)) throw error;
        throw invalidResponse();
      }
    } catch (error) {
      if (options.signal?.aborted) throw cancelledImport();
      if (timeout.signal.aborted) throw new ImportError('timeout', `Shikimori не ответил за ${SHIKIMORI_REQUESTS.timeoutMs / 1000} секунд. Повтори загрузку.`);
      if (error instanceof ImportError) throw error;
      throw new ImportError('network', 'Не удалось связаться с Shikimori. Проверь соединение и повтори загрузку.');
    } finally {
      clearTimeout(timer);
      this.notBefore = Math.max(this.notBefore, Date.now() + SHIKIMORI_REQUESTS.intervalMs);
    }
  }
}

/** Ожидает разрешённого времени запроса с немедленной отменой по сигналу. */
function wait(milliseconds: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) return Promise.reject(cancelledImport());
  if (milliseconds <= 0) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { signal?.removeEventListener('abort', abort); resolve(); }, milliseconds);
    /** Освобождает таймер и обработчик при отмене загрузки. */
    function abort(): void {
      clearTimeout(timer);
      signal?.removeEventListener('abort', abort);
      reject(cancelledImport());
    }
    signal?.addEventListener('abort', abort, { once: true });
  });
}
