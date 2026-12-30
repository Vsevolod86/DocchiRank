import type { Preferences } from '../../storage/preferences';
import { statisticsTops } from '../../widgets/result/rating-statistics';
import type { CollectionCommands } from '../../features/comparison/collection-commands';
import type { RatingChange } from '../../features/rating/rating-commands';
import { canExportShikimori, resultViewData } from '../../features/rating/result-view-data';
import type { ImportSources } from '../../features/import-list/list-import';
import { bindResultRatingControls } from '../../widgets/result/rating-divider-drag';
import { openShikimoriExportDialog } from '../../widgets/result/shikimori-export-dialog';
import type { AppRenderer } from '../rendering/app-renderer';
import type { AppNavigation } from '../navigation';
import type { ScreenPreferences } from '../state';

interface ResultContext {
  root: HTMLElement;
  commands: Pick<CollectionCommands, 'collection' | 'view' | 'changeRating' | 'moveRatingBoundary' | 'reevaluateRatings'>;
  navigation: Pick<AppNavigation, 'screen'>;
  source: ImportSources['shikimori'];
  state: ScreenPreferences['result'];
  renderer: Pick<AppRenderer, 'showStatistics' | 'showDistribution' | 'showResultRow'>;
  saveSelection(): Promise<void>;
  render(focusHeading?: boolean): void;
  signal: AbortSignal;
  preferences: Preferences;
}

export function resultController({ root, commands, navigation, source, state, renderer, saveSelection, render, signal, preferences }: ResultContext) {
  function click(target: HTMLElement): void {
    const collection = commands.collection;
    if (!collection) return;
    if (target.dataset.action === 'open-statistics') {
      renderer.showStatistics();
      return;
    }
    if (target.dataset.action === 'show-result-row' && target.dataset.workId && collection.orderedIds.includes(target.dataset.workId)) {
      renderer.showResultRow(target.dataset.workId);
      return;
    }
    if (target.dataset.action === 'open-rating-distribution') {
      renderer.showDistribution();
      return;
    }
    if (navigation.screen === 'result' && target.dataset.action === 'export-shikimori-json') {
      const data = resultViewData(collection, commands.view.sorting);
      if (!commands.view.comparisonConflict && canExportShikimori(collection, data)) {
        openShikimoriExportDialog(collection, data.exportGrades, source, signal, preferences);
      }
      return;
    }
    if (target.dataset.action === 'open-rating-reevaluation') {
      root.querySelector<HTMLDialogElement>('#rating-reevaluation')?.showModal();
      return;
    }
    if (target.dataset.action !== 'reevaluate-ratings') return;
    if (commands.reevaluateRatings() === 'data') {
      void saveSelection();
      render(true);
    }
  }

  function change(input: HTMLSelectElement | HTMLInputElement): void {
    if (!(input instanceof HTMLSelectElement)) return;
    if (input.name === 'statistics-top') {
      const option = statisticsTops.find(item => item.value === input.value);
      if (!option) return;
      const host = input.closest('dialog') ?? root;
      state.statisticsTop = option.value;
      render();
      host.querySelector<HTMLSelectElement>('[name="statistics-top"]')?.focus({ preventScroll: true });
      return;
    }
    const value = input.value;
    let change: RatingChange;
    if (input.name === 'rating-method' && (value === 'manual' || value === 'uniform' || value === 'bell')) {
      change = { type: 'method', method: value };
    } else if (input.name === 'rating-center' && commands.view.ratingEditor.method === 'bell') {
      const center = Number(value);
      if (!Number.isInteger(2 * center) || center < 1 || center > 10) return;
      change = { type: 'center', center };
    } else return;
    const result = commands.changeRating(change);
    if (result === 'none') return;
    if (result === 'data') void saveSelection();
    const selector = '[name="' + input.name + '"]';
    const container = input.closest('dialog[open]') ?? root;
    render();
    container.querySelector<HTMLElement>(selector)?.focus({ preventScroll: true });
  }

  bindResultRatingControls(root, (score, position) => {
    if (navigation.screen !== 'result') return;
    const result = commands.moveRatingBoundary(score, position);
    if (result === 'none') return;
    if (result === 'data') void saveSelection();
    render();
    const grip = root.querySelector<HTMLElement>(`[data-rating-divider="${score}"]`);
    grip?.focus({ preventScroll: true });
    grip?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  }, signal);
  return { click, change };
}
