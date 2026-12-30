import { tagName } from '../../entities/work/tags';
import { i18n } from '../../shared/i18n/i18n';
import type { WorksById } from '../../entities/work/work-index';
import { tagRanking } from '../../entities/collection/genres';
import type { Collection } from '../../entities/collection/model';
import type { CollectionView } from '../../features/comparison/collection-commands';
import { comparisonFeedback, editSelectionButton } from '../../features/comparison/comparison-controls';
import type { ResultViewData } from '../../features/rating/result-view-data';
import { renderButton } from '../../shared/ui/button';
import { escapeHtml } from '../../shared/lib/escape-html';

/** Показывает результат, общую таблицу рейтинга и переход к сравнению. */
export function resultView(collection: Collection, state: Pick<CollectionView, 'sorting' | 'comparisonError' | 'comparisonConflict'>,
    { complete, changes }: Pick<ResultViewData, 'complete' | 'changes'>, works: WorksById): string {
    const showShikimoriExport = collection.profile.source !== 'demo';
    const ranking = tagRanking(collection);
    const previousScores = complete && [...changes.values()].some(change => change !== 'new');
    const comparison = previousScores ? i18n.result.compareScores : '';
    const lead = complete
        ? comparison + i18n.result.adjustHint
        : i18n.result.incomplete;
    return `<section><div class="section-heading"><div><h1 tabindex="-1">${complete ? i18n.result.yourPersonalRanking : i18n.result.rankingSoFar}</h1>
    ${ranking ? `<p class="small muted">${ranking.kind === 'theme' ? i18n.result.theme : i18n.result.genre}: ${escapeHtml(tagName(ranking.tag))}</p>` : ''}
    <p class="lead">${lead}</p></div></div>
    ${showShikimoriExport ? '<div id="result-shikimori-export"></div>' : ''}
    ${comparisonFeedback(collection, state, works)}
    <div id="result-rating-conflict"></div>
    <div id="result-table-section"></div>
    <div class="comparison-actions result-actions">${editSelectionButton(collection, 'secondary')}
      ${!complete ? renderButton({ label: i18n.result.returnToComparison, variant: 'secondary', attributes: { 'data-action': 'resume-comparison' } }) : ''}
      ${showShikimoriExport ? '<div id="result-shikimori-export-bottom"></div>' : ''}</div>
  </section>`;
}

/** Показывает отдельную загрузку JSON для импорта оценок в Shikimori. */
export function shikimoriExportButton(enabled: boolean): string {
    return renderButton({
        label: i18n.result.saveScoresToShikimori, variant: 'primary', disabled: !enabled,
        attributes: { 'data-action': 'export-shikimori-json', title: enabled ? undefined : i18n.result.exportDisabled },
    });
}
