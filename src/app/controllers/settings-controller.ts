import { isWorkDisplayField } from '../../entities/work/presentation';
import type { ListImport } from '../../features/import-list/list-import';
import { highlightResultLinks } from '../../widgets/result/result-table';
import type { AppRenderer } from '../rendering/app-renderer';
import type { AppNavigation } from '../navigation';
import type { ScreenPreferences } from '../state';
import type { PanelGroup } from '../../widgets/panel/group-toggle';

interface SettingsContext {
  root: HTMLElement;
  state: Pick<ScreenPreferences, 'selection' | 'shared' | 'result'>;
  navigation: Pick<AppNavigation, 'screen'>;
  imports: Pick<ListImport, 'enrichCollection'>;
  renderer: Pick<AppRenderer, 'showSettings' | 'markDistributionOpened'>;
  isMobileResult(): boolean;
  render(): void;
}

const selectionGroups: PanelGroup[] = ['status', 'kind', 'era', 'popularity', 'genre', 'theme', 'score', 'sort', 'filters'];
const resultGroups: PanelGroup[] = ['distribution', 'statistics', 'ratingChart', 'statisticsTop', 'moreGenres', 'moreThemes'];

export function settingsController({ root, state, navigation, imports, renderer, isMobileResult, render }: SettingsContext) {
  function click(target: HTMLElement): void {
    if (navigation.screen === 'import') return;
    if (target.dataset.action === 'open-settings') {
      const groups = state.shared.collapsedGroups;
      if (navigation.screen === 'selection') {
        if (state.selection.selectionSettingsCollapsed) {
          state.selection.selectionSettingsCollapsed = false;
          render();
        }
      } else if (navigation.screen !== 'share' && groups.settings) {
        groups.settings = false;
        groups.display = false;
        render();
      }
      renderer.showSettings();
      return;
    }
    if (target.dataset.action === 'toggle-panel-group') {
      const groups = state.shared.collapsedGroups;
      const group = target.dataset.panelGroup as keyof typeof groups | undefined;
      if (!group || !Object.hasOwn(groups, group) || navigation.screen === 'share') return;
      if (selectionGroups.includes(group) && navigation.screen !== 'selection') return;
      if (resultGroups.includes(group) && navigation.screen !== 'result') return;
      if (group === 'history' && navigation.screen === 'selection') return;
      if (group === 'settings' && navigation.screen === 'selection') {
        state.selection.selectionSettingsCollapsed = !state.selection.selectionSettingsCollapsed;
      } else {
        if (group === 'distribution') renderer.markDistributionOpened();
        groups[group] = !groups[group];
        if (group === 'settings' && !groups.settings && target.dataset.expandGroup === 'display') groups.display = false;
      }
      const dialog = target.closest('dialog');
      const host = dialog ?? target.closest('#app-settings-panel') ?? root;
      render();
      if (navigation.screen !== 'comparison' || dialog) {
        host.querySelector<HTMLButtonElement>(`[data-action="toggle-panel-group"][data-panel-group="${group}"]`)?.focus({ preventScroll: true });
      }
      if ((group === 'genre' || group === 'theme') && !groups[group] && navigation.screen === 'selection') void imports.enrichCollection('missing-tags');
      return;
    }
  }

  function change(input: HTMLInputElement): void {
    if (navigation.screen === 'import' || navigation.screen === 'share') return;
    if (input.name === 'display-field') {
      const field = input.value;
      if (!isWorkDisplayField(field)) return;
      const enableResultLinks = field === 'shikimoriLink' && input.checked && !state.shared.displayFields.shikimoriLink
        && navigation.screen === 'result';
      if (field === 'userScore' && isMobileResult()) state.result.mobileResultUserScore = input.checked;
      else state.shared.displayFields[field] = input.checked;
      render();
      if (enableResultLinks) highlightResultLinks(root);
      if (navigation.screen !== 'comparison' || input.closest('dialog')) {
        root.querySelector<HTMLInputElement>(`[name="display-field"][value="${field}"]`)?.focus({ preventScroll: true });
      }
      return;
    }
  }

  return { click, change };
}
