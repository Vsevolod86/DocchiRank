import type { ListImport } from '../../features/import-list/list-import';

/** После подгрузки панель может быть заменена вместе со списком жанров. */
export function showTagStatus(root: HTMLElement, message: string, loading: boolean): void {
  const status = root.querySelector<HTMLElement>('[data-collage-tag-status]');
  if (!status) return;
  status.hidden = !message;
  status.querySelector('span')!.textContent = message;
  status.querySelector('button')!.hidden = !loading;
}

/** До стандартного раскрытия details отличает открытие группы от закрытия и восстановления черновика. */
export async function loadCollageTags(root: HTMLElement, imports: ListImport, event: MouseEvent, signal: AbortSignal): Promise<void> {
  if (imports.status.loading || !(event.target instanceof Element)) return;
  if (event.target.closest('button')) return;
  const summary = event.target.closest('[data-collage-tags]:not([open]) > summary');
  if (!summary) return;
  const request = imports.enrichCollection('ranking-tags');
  if (!imports.status.loading) return;
  summary.setAttribute('aria-busy', 'true');
  showTagStatus(root, imports.status.message, true);
  await request;
  if (signal.aborted) return;
  summary.removeAttribute('aria-busy');
  showTagStatus(root, imports.status.error?.message ?? imports.status.message, false);
}
