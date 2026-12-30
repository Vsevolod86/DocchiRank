import '../../src/app/styles.css';
import { mountApp } from '../../src/app/mount-app.ts';
import { demoSource } from '../../src/integrations/demo.ts';
import { MemoryCollectionStore } from '../../src/storage/collection-store.ts';
import { parseCollectionBackup } from '../../src/storage/collection-backup.ts';

export async function openPreview() {
  const store = new MemoryCollectionStore();
  const response = await fetch('/e2e/fixtures/result.json');
  const data = (await response.text()).replaceAll('http://127.0.0.1:4173/', location.origin + '/');
  await store.set(parseCollectionBackup(data));
  const root = document.querySelector('#app');
  mountApp(root, { demo: demoSource }, store);
  root.querySelector('[data-action="resume-selection"]').click();
  root.querySelector('nav [data-screen="share"]').click();
  while (root.querySelector('[data-share-loading]')) await new Promise(requestAnimationFrame);
  if (!root.querySelector('.collage-page')) throw new Error('Не удалось открыть редактор коллажей');
  const layout = root.querySelector('[name="collage-layout"]');
  layout.value = 'list';
  layout.dispatchEvent(new Event('input', { bubbles: true }));
}
