import { mountApp } from '../app/mount-app';
import { demoSource } from '../integrations/demo';
import { ShikimoriSource } from '../integrations/shikimori/source';
import { renderButton } from '../shared/ui/button';
import { bindDialogClose } from '../shared/ui/dialog';
import { MemoryCollectionStore } from '../storage/collection-store';

/** Открывает рабочие виджеты приложения с демонстрационными данными в памяти. */
export function openApplicationSample(): void {
  const dialog = document.createElement('dialog');
  dialog.className = 'catalog-app-dialog';
  dialog.setAttribute('aria-label', 'Демонстрация виджетов');
  dialog.innerHTML = `<div class="catalog-app-toolbar">
    ${renderButton({ label: 'Закрыть демонстрацию', variant: 'secondary' })}
  </div><div class="catalog-app"></div>`;
  bindDialogClose(dialog, dialog.querySelector('button')!);
  document.body.append(dialog);
  const shikimori = new ShikimoriSource();
  const dispose = mountApp(dialog.querySelector<HTMLElement>('.catalog-app')!, {
    demo: demoSource,
    shikimori: {
      async load() { return demoSource.load('demo'); },
      lookupProfile: (input, options) => shikimori.lookupProfile(input, options),
      loadExport: (nickname, media, options) => shikimori.loadExport(nickname, media, options),
      async enrich(snapshot) { return { snapshot, matched: 0, error: null }; },
    },
  }, new MemoryCollectionStore());
  dialog.addEventListener('close', async () => {
    await dispose();
    dialog.remove();
  }, { once: true });
  dialog.showModal();
}
