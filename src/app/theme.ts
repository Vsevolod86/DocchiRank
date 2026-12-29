import { Preferences } from '../storage/preferences';
import { DEFAULT_THEME } from '../config/interface';

// Ключ сохраняет выбранную тему между версиями приложения.
const themeKey = 'docchirank.theme';

/** Применяет сохранённую тему к документу перед отрисовкой приложения. */
export function restoreTheme(document: Document, preferences = new Preferences()): void {
  document.documentElement.dataset.theme = preferences.choice(themeKey, ['dark', 'light'], DEFAULT_THEME);
}

/** Переключает тему и сохраняет выбор для следующего посещения. */
export function bindThemeToggle(button: HTMLButtonElement, preferences = new Preferences()): void {
  const document = button.ownerDocument;
  const root = document.documentElement;
  button.setAttribute('aria-pressed', String(root.dataset.theme === 'dark'));
  button.addEventListener('click', () => {
    const theme = root.dataset.theme === 'dark' ? 'light' : 'dark';
    root.dataset.theme = theme;
    button.setAttribute('aria-pressed', String(theme === 'dark'));
    preferences.write(themeKey, theme);
  });
}
