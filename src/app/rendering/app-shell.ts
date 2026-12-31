import { i18n, locale, format } from '../../shared/i18n/i18n';
import { exportCollectionButton } from '../../features/backup/export-button';
import { renderButton } from '../../shared/ui/button';
import { renderDialog } from '../../shared/ui/dialog';
import { renderIcon } from '../../shared/ui/icon';
import type { Preferences } from '../../storage/preferences';

/** Панель настроек перемещается при открытии, у двух остальных окон собственные контейнеры. */
function mobileDialog(key: string, title: string, closeLabel: string, bodyClass?: string): string {
    return renderDialog({
        id: `mobile-${key}-dialog`, className: 'settings-dialog',
        headingId: `mobile-${key}-heading`, headerClass: 'settings-dialog-heading',
        title, closeLabel, closeAttributes: { 'data-close-settings': 'true' },
        bodyMarkup: bodyClass ? `<div class="${bodyClass}"></div>` : '',
    });
}

export function appShell(): string {
    return `<div class="app-shell">
      <aside class="sidebar" id="app-navigation-panel">
        <div class="sidebar-heading">
          <a class="brand" href="#" data-screen="import" aria-label="${i18n.navigation.docchirankHome}">
            <img class="brand-mark" src="${import.meta.env.BASE_URL}docchirank.svg" width="26" height="26" alt="">DocchiRank
          </a>
          <div class="sidebar-actions">
          <select class="language-picker" data-locale aria-label="${i18n.common.language}">
            <option lang="ru" aria-label="Русский" value="ru" ${locale === 'ru' ? 'selected' : ''}>Ru</option>
            <option lang="en" aria-label="English" value="en" ${locale === 'en' ? 'selected' : ''}>En</option>
          </select>
          ${renderButton({
            label: i18n.navigation.darkTheme, variant: 'icon', className: 'theme-toggle',
            attributes: { title: i18n.navigation.darkTheme, 'data-theme-toggle': '' },
            iconPaths: '<path class="theme-moon" d="M20.5 14.5A8.5 8.5 0 0 1 9.5 3.5a8.5 8.5 0 1 0 11 11Z"/><g class="theme-sun"><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5"/></g>',
        })}
          ${renderButton({
            label: i18n.navigation.statistics, variant: 'icon', className: 'mobile-statistics-toggle', hidden: true,
            attributes: { title: i18n.navigation.statistics, 'data-action': 'open-statistics',
                'aria-haspopup': 'dialog', 'aria-expanded': 'false', 'aria-controls': 'mobile-statistics-dialog' },
            iconPaths: '<path d="M4 4v16h16M8 16v-4m5 4V8m5 8V5"/>',
          })}
          ${renderButton({
            label: i18n.navigation.scoreDistribution, variant: 'icon', className: 'mobile-distribution-toggle primary', hidden: true,
            attributes: { id: 'mobile-distribution-toggle', title: i18n.navigation.scoreDistribution, 'data-action': 'open-rating-distribution',
                'aria-haspopup': 'dialog', 'aria-expanded': 'false', 'aria-controls': 'mobile-distribution-dialog' },
            iconPaths: '<path d="M3 19h18M4 16c3 0 4-9 8-9s5 9 8 9"/>',
          })}
          ${renderButton({
            label: i18n.navigation.settings, variant: 'icon', className: 'mobile-settings-toggle', hidden: true,
            attributes: { title: i18n.navigation.settings, 'data-action': 'open-settings',
                'aria-haspopup': 'dialog', 'aria-expanded': 'false', 'aria-controls': 'mobile-settings-dialog' },
            iconPaths: '<path d="M10 3h4l.6 2.5 1 .6 2.5-.7 2 3.5-1.8 1.8v1.2l1.8 1.8-2 3.5-2.5-.7-1 .6L14 20h-4l-.6-2.9-1-.6-2.5.7-2-3.5 1.8-1.8v-1.2L3.9 8.9l2-3.5 2.5.7 1-.6z"/><circle cx="12" cy="11.3" r="2.8"/>',
          })}
          </div>
        </div>
        <nav aria-label="${i18n.navigation.applicationScreens}"></nav>
        <span class="sidebar-footer">© 2026–${import.meta.env.BUILD_YEAR} DocchiRank.</span>
      </aside>
      <div class="workspace">
        <main id="main-content">
          <div class="screen-content"></div>
          <p id="selection-save-error" class="import-error small" role="alert" hidden></p>
          ${exportCollectionButton(true)}
        </main>
        <footer class="page-footer"></footer>
      </div>
      ${sidebarHandle('navigation', 'app-navigation-panel', i18n.navigation.menu)}
      ${sidebarHandle('settings', 'app-settings-panel', i18n.navigation.sidePanel)}
      ${mobileDialog('settings', i18n.navigation.settings, i18n.navigation.closeSettings)}
      ${mobileDialog('statistics', i18n.navigation.statistics, i18n.navigation.closeStatistics, 'statistics-dialog-body')}
      ${mobileDialog('distribution', i18n.navigation.scoreDistribution, i18n.navigation.closeScoreDistribution, 'rating-editor distribution-dialog-body')}
    </div>`;
}

export function bindHints(shell: HTMLElement, content: HTMLElement, preferences: Preferences): () => void {
    const markDistributionOpened = trackFirstInteraction(shell, preferences, 'distribution-unseen', 'docchirank.rating-distribution-opened');
    const markCenterUsed = trackFirstInteraction(shell, preferences, 'rating-center-unseen', 'docchirank.rating-center-used');
    const handleCenterInteraction = (event: Event): void => {
        if (event.target instanceof Element && event.target.closest('[data-rating-center]')) markCenterUsed();
    };
    shell.addEventListener('click', handleCenterInteraction);
    shell.addEventListener('focusin', handleCenterInteraction);
    const markFormatOpened = trackFirstInteraction(shell, preferences, 'collage-format-unseen', 'docchirank.share-format-opened');
    const handleFormatInteraction = (event: Event): void => {
        if (event.target instanceof Element && event.target.closest('[data-collage-format]')) markFormatOpened();
    };
    content.addEventListener('pointerdown', handleFormatInteraction);
    content.addEventListener('click', handleFormatInteraction);
    content.addEventListener('input', handleFormatInteraction);
    content.addEventListener('keydown', event => {
        if (['Enter', ' ', 'ArrowDown', 'ArrowUp', 'F4'].includes(event.key)) handleFormatInteraction(event);
    });
    return markDistributionOpened;
}

/** Сворачивает панель на широком экране, сохраняя её содержимое и позицию прокрутки. */
export function bindSidebarHandle(shell: HTMLElement, handle: HTMLButtonElement, panel: HTMLElement, side: 'navigation' | 'settings'): void {
    let scrollTop = 0;
    handle.addEventListener('click', () => {
        const expanded = handle.getAttribute('aria-expanded') === 'true';
        if (expanded) scrollTop = panel.scrollTop;
        shell.classList.toggle(`${side}-collapsed`, expanded);
        handle.setAttribute('aria-expanded', String(!expanded));
        const name = side === 'navigation' ? i18n.navigation.menu : i18n.navigation.sidePanel;
        const label = `${expanded ? i18n.navigation.show : i18n.navigation.hide} ${name}`;
        handle.setAttribute('aria-label', label);
        handle.title = label;
        if (!expanded) panel.scrollTop = scrollTop;
    });
}

/** Показывает подсветку до первого взаимодействия и запоминает его в браузере. */
function trackFirstInteraction(shell: HTMLElement, preferences: Preferences, unseenClass: string, storageKey: string): () => void {
    let seen = preferences.seen(storageKey);
    shell.classList.toggle(unseenClass, !seen);

    return () => {
        if (seen) return;
        seen = true;
        shell.classList.remove(unseenClass);
        preferences.write(storageKey, '1');
    };
}


/** Создаёт ручку сворачивания с отдельным указанием управляемой панели. */
function sidebarHandle(side: 'navigation' | 'settings', controls: string, name: string): string {
    return `<div class="sidebar-handle-zone sidebar-handle-zone--${side}">
    <button type="button" class="sidebar-handle sidebar-handle--${side}" aria-controls="${controls}"
      aria-expanded="true" aria-label="${format(i18n.navigation.hidePanel, { panel: name })}" title="${format(i18n.navigation.hidePanel, { panel: name })}">
      ${renderIcon('chevronRight')}
    </button>
  </div>`;
}
