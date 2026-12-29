import type { WorksById } from '../../entities/work/work-index';
import { tagRanking } from '../../entities/collection/genres';
import type { Collection } from '../../entities/collection/model';
import type { CollectionView } from '../../features/collection/collection-commands';
import { comparisonFeedback, editSelectionButton } from '../../features/collection/comparison-controls';
import type { ResultViewData } from '../../features/collection/result-view-data';
import { renderButton } from '../../shared/ui/button';
import { escapeHtml } from '../../shared/lib/escape-html';

/** Показывает результат, общую таблицу рейтинга и переход к сравнению. */
export function resultView(collection: Collection, state: Pick<CollectionView, 'sorting' | 'comparisonError' | 'comparisonConflict'>,
    { complete, changes }: Pick<ResultViewData, 'complete' | 'changes'>, works: WorksById): string {
    const showShikimoriExport = collection.profile.source !== 'demo';
    const ranking = tagRanking(collection);
    const previousScores = complete && [...changes.values()].some(change => change !== 'new');
    const comparison = previousScores ? 'Посмотри, насколько новые оценки отличаются от прежних. ' : '';
    const lead = complete
        ? comparison + 'Если с чем-то не согласен, можешь скорректировать оценки, сохранив порядок тайтлов.'
        : 'Некоторые тайтлы ещё предстоит сравнить.';
    return `<section><div class="section-heading"><div><h1 tabindex="-1">${complete ? 'Твой личный рейтинг' : 'Промежуточный рейтинг'}</h1>
    ${ranking ? `<p class="small muted">${ranking.kind === 'theme' ? 'Тема' : 'Жанр'}: ${escapeHtml(ranking.tag.name)}</p>` : ''}
    <p class="lead">${lead}</p></div></div>
    ${showShikimoriExport ? '<div id="result-shikimori-export"></div>' : ''}
    ${comparisonFeedback(collection, state, works)}
    <div id="result-rating-conflict"></div>
    <div id="result-table-section"></div>
    <div class="comparison-actions result-actions">${editSelectionButton(collection, 'secondary')}
      ${!complete ? renderButton({ label: 'Вернуться к сравнению', variant: 'secondary', attributes: { 'data-action': 'resume-comparison' } }) : ''}
      ${showShikimoriExport ? '<div id="result-shikimori-export-bottom"></div>' : ''}</div>
  </section>`;
}

/** Показывает отдельную загрузку JSON для импорта оценок в Shikimori. */
export function shikimoriExportButton(enabled: boolean): string {
    return renderButton({
        label: 'Сохранить оценки в Shikimori', variant: 'primary', disabled: !enabled,
        attributes: { 'data-action': 'export-shikimori-json', title: enabled ? undefined : 'Заверши сравнение и назначь оценки' },
    });
}
