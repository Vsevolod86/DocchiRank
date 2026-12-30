import { i18n } from '../shared/i18n/i18n';
import { createWorkIndex } from '../entities/work/work-index';
import { renderEmptyState } from '../shared/ui/status-message';
import type { WorkDisplayFields } from '../entities/work/presentation';
import type { Collection } from '../entities/collection/model';
import type { RatingEditor } from '../features/rating/rating-commands';
import { canExportShikimori, type ResultViewData } from '../features/rating/result-view-data';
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
  editor: RatingEditor;
  panel: ComparisonPanelOptions;
}

/** Раскладывает результат, таблицу и секции боковой панели по независимым участкам. */
export function resultPage(collection: Collection, { data, shareIcon, statisticsTop, displayFields, feedback, editor, panel }: ResultPageOptions): PageView {
  const index = createWorkIndex(collection);
  const { collapsedGroups } = panel.settings;
  const transition = data.transition;
  const conflict = transition?.conflict;
  const { sections } = panel;
  const ranking = [collection.works, collection.entries, data.groups, collection.ratings,
    collection.ratingTransition, data.complete, data.editable];
  const distribution = data.complete && !conflict ? () => sections.distribution.render(
    [...ranking, editor.center, editor.method, editor.error], () => ratingEditorContent(data.grades, editor),
  ) : undefined;
  const statistics = data.complete ? () => sections.statistics.render([
    ...ranking, statisticsTop, collapsedGroups.ratingChart, collapsedGroups.statisticsTop,
    collapsedGroups.moreGenres, collapsedGroups.moreThemes,
  ], () => ratingStatisticsContent(index, data, collapsedGroups, statisticsTop)) : undefined;
  const table = sections.table.render([...ranking, collection.media, ...Object.values(displayFields)], () =>
    data.groups.length > 0 ? resultTables(index, collection.media, displayFields, data)
      : renderEmptyState(i18n.result.unranked));
  const exportControl = collection.profile.source === 'demo'
    ? null : shikimoriExportButton(!feedback.comparisonConflict && canExportShikimori(collection, data));
  const shareButton = shareIcon
    ? `<button type="button" class="icon-button" data-screen="share" aria-label="${i18n.navigation.share}" title="${i18n.navigation.share}">${shareIcon}</button>`
    : '';
  return {
    content: resultView(collection, feedback, data, index.worksById),
    ...(distribution ? { mobileDistribution: distribution } : {}),
    ...(statistics ? { mobileStatistics: statistics } : {}),
    details: [
      {
        kind: 'html', id: 'result-table-section',
        markup: table,
        replace: replaceResultTables,
      },
      {
        kind: 'html', id: 'result-rating-conflict',
        markup: conflict ? ratingReevaluationDialog(index.worksById, conflict, transition.affectedIds) : '',
        replace: replaceRatingReevaluationDialog,
      },
      ...(exportControl === null ? [] : [
        { kind: 'html' as const, id: 'result-shikimori-export', markup: shareButton + exportControl },
        { kind: 'html' as const, id: 'result-shikimori-export-bottom', markup: exportControl },
      ]),
    ],
    panel: {
      className: 'filter-panel result-panel',
      label: i18n.result.resultSettings,
      sections: {
        ...(distribution ? { distribution: ratingEditor(collapsedGroups.distribution ? '' : distribution(), collapsedGroups.distribution) } : {}),
        ...(statistics ? { statistics: ratingStatistics(collapsedGroups.statistics ? '' : statistics(), collapsedGroups.statistics) } : {}),
        ...comparisonSections(collection, panel, index.worksById),
      },
    },
  };
}
