import type { ResultSections } from '../../pages/result-sections';
import type { Collection } from '../../entities/collection/model';
import { resultViewData } from '../../features/rating/result-view-data';
import { comparisonPage } from '../../pages/comparison';
import type { ComparisonPanelOptions } from '../../pages/comparison-panel';
import { importPage } from '../../pages/import';
import type { PageView } from '../../pages/page-view';
import { resultPage } from '../../pages/result';
import { selectionPage } from '../../pages/selection';
import type { RatingEditorControls } from '../../widgets/result/result-widgets';
import { navigationAvailability, type Screen } from '../navigation';
import { navigationMarkup, stepIcon } from './navigation-view';
import type { ViewState } from '../state';

/** Подготовленные данные страницы и постоянной оболочки приложения. */
export interface AppView extends PageView {
  screen: Screen;
  comparisonWorks: Collection['works'];
  collectionId: string | null;
  navigation: string;
  saveError: string | null;
  offerExport: boolean;
  ratingEditor: RatingEditorControls | null;
}

/** Соединяет выбранную страницу с актуальным состоянием оболочки. */
export function prepareAppView(screen: Screen, collection: Collection | null, state: ViewState, sections: ResultSections): AppView {
  const availability = navigationAvailability(screen, collection, state.scenario, state.import.loading, state);
  const page = preparePage(screen, collection, state, availability, sections);
  return {
    ...page,
    screen,
    comparisonWorks: screen === 'comparison' && collection && state.showCommonTags ? collection.works : [],
    collectionId: collection?.id ?? null,
    navigation: navigationMarkup(screen, availability.screens),
    saveError: state.saveError,
    offerExport: collection !== null && !page.panel?.sections.history,
    ratingEditor: page.panel?.sections.distribution ? state.ratingEditor : null,
  };
}

/** Передаёт страницам нужные им данные от приложения и сценариев. */
function preparePage(screen: Screen, collection: Collection | null, state: ViewState,
  { canCompare, screens }: ReturnType<typeof navigationAvailability>, sections: ResultSections): PageView {
  const { displayFields, filters, listSort, collapsedGroups, sorting, comparisonError, comparisonConflict, comparisonRevision } = state;
  const settings = { displayFields, filters, listSort, collapsedGroups, loading: state.import.loading };
  if (screen === 'selection') {
    return selectionPage(collection, {
      cardLayout: state.cardLayout, displayFields, filters, listSort, popularity: state.popularity,
      scenario: state.scenario, tagPickerOpen: state.tagPickerOpen, selectedTag: state.selectedTag,
      canResumeSelection: state.canResumeSelection, remainingEstimate: sorting?.remainingEstimate,
      import: state.import, comparisonError, comparisonComplete: sorting?.status === 'complete',
    }, {
      ...settings,
      collapsedGroups: { ...collapsedGroups, settings: state.selectionSettingsCollapsed },
    }, canCompare);
  }
  if (screen === 'import' || !collection) {
    return importPage({
      ...state.resumeOptions(),
      importMode: state.importMode, import: state.import,
    }, state.backup, stepIcon('import'));
  }

  if (screen === 'share') return state.share.page(collection, resultViewData(collection, sorting), state.popularity);

  const panel: ComparisonPanelOptions = {
    settings, sections,
    history: { collapsed: collapsedGroups.history, answers: sorting?.activeAnswers ?? [], revisionOpen: comparisonRevision !== null },
  };
  if (screen === 'comparison') {
    const comparisonDisplay = { groupDisplay: state.groupDisplay, showCommonTags: state.showCommonTags };
    return comparisonPage(collection, {
      sorting, comparisonError, comparisonRevision, comparisonConflict, displayFields,
      ...comparisonDisplay, loading: state.import.loading,
    }, {
      ...panel, settings: { ...settings, ...comparisonDisplay },
    });
  }
  return resultPage(collection, {
    shareIcon: screens.share ? stepIcon('share') : '',
    data: resultViewData(collection, sorting), statisticsTop: state.statisticsTop, displayFields, feedback: { sorting, comparisonError, comparisonConflict },
    editor: state.ratingEditor, panel,
  });
}
