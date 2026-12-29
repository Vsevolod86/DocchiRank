import { createWorkIndex } from '../entities/work/work-index';
import { renderEmptyState } from '../shared/ui/status-message';
import type { WorkDisplayFields } from '../entities/work/presentation';
import type { Collection } from '../entities/collection/model';
import type { CollectionView } from '../features/collection/collection-commands';
import { canExportShikimori, type ResultViewData } from '../features/collection/result-view-data';
import { ratingEditor, ratingEditorContent, ratingReevaluationDialog, replaceRatingReevaluationDialog } from '../widgets/result/rating-editor';
import { ratingStatisticsContent, ratingStatistics, type StatisticsTop } from '../widgets/result/rating-statistics';
import { replaceResultTables, resultTables } from '../widgets/result/result-table';
import { resultView, shikimoriExportButton } from '../widgets/result/result-view';
import { comparisonSections } from './comparison-panel';
import type { ComparisonPanelOptions } from './comparison-panel';
import type { PageView } from './page-view';

/** Подготовленные данные виджетов результата и общей панели. */
interface ResultPageOptions {
  data: ResultViewData;
  shareIcon: string;
  statisticsTop: StatisticsTop;
  displayFields: Readonly<WorkDisplayFields>;
  feedback: Parameters<typeof resultView>[1];
  editor: CollectionView['ratingEditor'];
  panel: ComparisonPanelOptions;
}

/** Раскладывает результат, таблицу и секции боковой панели по независимым участкам. */
export function resultPage(collection: Collection, { data, shareIcon, statisticsTop, displayFields, feedback, editor, panel }: ResultPageOptions): PageView {
  const index = createWorkIndex(collection);
  const { collapsedGroups } = panel.settings;
  const transition = data.transition;
  const conflict = transition?.conflict;
  const distribution = data.complete && !conflict ? ratingEditorContent(data.grades, editor) : undefined;
  const statistics = data.complete ? ratingStatisticsContent(index, data, collapsedGroups, statisticsTop) : undefined;
  const table = data.groups.length > 0 ? resultTables(index, collection.media, displayFields, data) : renderEmptyState('Размещённых произведений пока нет.');
  const exportControl = collection.profile.source === 'demo'
    ? null : shikimoriExportButton(!feedback.comparisonConflict && canExportShikimori(collection, data));
  const shareButton = shareIcon
    ? `<button type="button" class="icon-button" data-screen="share" aria-label="Поделиться" title="Поделиться">${shareIcon}</button>`
    : '';
  return {
    content: resultView(collection, feedback, data, index.worksById),
    ...(distribution ? { mobileDistribution: distribution } : {}),
    ...(statistics ? { mobileStatistics: statistics } : {}),
    details: [
      {
        id: 'result-table-section',
        markup: table,
        replace: replaceResultTables,
      },
      {
        id: 'result-rating-conflict',
        markup: conflict ? ratingReevaluationDialog(index.worksById, conflict, transition.affectedIds) : '',
        replace: replaceRatingReevaluationDialog,
      },
      ...(exportControl === null ? [] : [
        { id: 'result-shikimori-export', markup: shareButton + exportControl },
        { id: 'result-shikimori-export-bottom', markup: exportControl },
      ]),
    ],
    panel: {
      className: 'filter-panel result-panel',
      label: 'Настройки результата',
      sections: {
        ...(distribution ? { distribution: ratingEditor(distribution, collapsedGroups.distribution) } : {}),
        ...(statistics ? { statistics: ratingStatistics(statistics, collapsedGroups.statistics) } : {}),
        ...comparisonSections(collection, panel, index.worksById),
      },
    },
  };
}
