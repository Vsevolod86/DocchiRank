import { i18n } from './shared/i18n/i18n';
import './app/styles.css';
import { restoreLocale } from './app/locale';
import { demoSource } from './integrations/demo';
import { ImportError } from './integrations/shikimori/api-data';
import type { ListMetadataSource } from './integrations/list-source';
import { BrowserCollectionStore } from './storage/collection-store';
import { BrowserSelectionStore } from './storage/selection-store';
import { mountApp } from './app/mount-app';
import { restoreTheme } from './app/theme';
import { bindFocusVisibility } from './shared/ui/focus';

const root = document.querySelector<HTMLElement>('#app');
if (!root) throw new Error(i18n.import.applicationRootMissing);
restoreLocale(document);
restoreTheme(document);
bindFocusVisibility(document);

root.textContent = i18n.import.loadingCollections;
const store = await BrowserCollectionStore.open();
// Для демонстрации и восстановления сессии сетевой клиент не нужен.
let client: ListMetadataSource | undefined;
async function shikimoriClient(): Promise<ListMetadataSource> {
  if (client) return client;
  // Не даём браузеру закешировать отказ загрузки модуля до перезагрузки вкладки.
  if (navigator.onLine === false) throw new ImportError('network', { key: 'network' });
  const { ShikimoriSource } = await import('./integrations/shikimori/source');
  return client ??= new ShikimoriSource();
}

const shikimori: ListMetadataSource = {
  async load(...args) { return (await shikimoriClient()).load(...args); },
  async enrich(...args) { return (await shikimoriClient()).enrich(...args); },
  async loadExport(...args) { return (await shikimoriClient()).loadExport(...args); },
  async lookupProfile(...args) { return (await shikimoriClient()).lookupProfile(...args); },
};

mountApp(root, { demo: demoSource, shikimori }, store, new BrowserSelectionStore());
