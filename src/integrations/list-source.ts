import type { ListMedia } from '../entities/work/model';
import type { Profile, SourceSnapshot } from '../entities/collection/list';

/** Наблюдаемый прогресс чтения профиля, проверки доступа и загрузки списка. */
export interface ImportProgress {
  stage: 'profile' | 'access' | 'entries' | 'metadata' | 'waiting';
  loaded: number;
  total?: number;
  waitSeconds?: number;
}

/** Отмена и уведомления о прогрессе без зависимости от компонентов интерфейса. */
export interface ImportOptions {
  signal?: AbortSignal;
  onProgress?: (progress: ImportProgress) => void;
}

/** Категория списка для источников с несколькими каталогами. */
export interface ListLoadOptions extends ImportOptions {
  media?: ListMedia;
  /** Уведомляет об успешной проверке профиля перед обращением к списку. */
  onProfileVerified?: (profile: Profile) => void;
  /** Число записей без доступного произведения после загрузки всех страниц. */
  onSkippedWorks?: (count: number) => void;
}

/** Источник списка, изолированный от выбора произведений, сортировки и хранения. */
export interface ListSource {
  /** Загружает снимок списка для указанного профиля или демонстрационного источника. */
  load(profileInput: string, options?: ListLoadOptions): Promise<SourceSnapshot>;
}

/** Результат подгрузки, включающий завершённые пакеты даже при отказе или отмене. */
export interface MetadataResult {
  snapshot: SourceSnapshot;
  matched: number;
  error: Error | null;
}

/** Источник списка с чтением профиля, исходной выгрузки и метаданных. */
export interface ListMetadataSource extends ListSource {
  /** Проверяет существование профиля без чтения его списка. */
  lookupProfile(profileInput: string, options?: ImportOptions): Promise<Profile>;

  /** Загружает штатный файл выбранной категории целиком. */
  loadExport(nickname: string, media: ListMedia, options?: ImportOptions): Promise<string>;

  /** Дополняет метаданные, не запрашивая профиль и не меняя исходные пользовательские записи. */
  enrich(source: SourceSnapshot, options?: ImportOptions): Promise<MetadataResult>;
}
