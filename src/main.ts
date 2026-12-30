import './app/styles.css';
import { demoSource } from './integrations/demo';
import { ShikimoriSource } from './integrations/shikimori/source';
import { BrowserCollectionStore } from './storage/collection-store';
import { BrowserSelectionStore } from './storage/selection-store';
import { mountApp } from './app/mount-app';
import { restoreTheme } from './app/theme';
import { bindFocusVisibility } from './shared/ui/focus';

const root = document.querySelector<HTMLElement>('#app');
if (!root) throw new Error('Не найден корневой элемент приложения.');
restoreTheme(document);
bindFocusVisibility(document);

root.textContent = 'Загружаю коллекции…';
const store = await BrowserCollectionStore.open();
mountApp(root, { demo: demoSource, shikimori: new ShikimoriSource() }, store, new BrowserSelectionStore());
