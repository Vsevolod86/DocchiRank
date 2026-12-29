import type { ResultSections } from './result-sections';
import type { WorksById } from '../entities/work/work-index';
import type { Collection } from '../entities/collection/model';
import { historyPanel } from '../widgets/comparison-history/history-view';
import type { HistoryPanelOptions } from '../widgets/comparison-history/history-view';
import { settingsPanel } from '../widgets/settings/settings-panel';
import type { SettingsOptions } from '../widgets/settings/settings-panel';
import type { SidePanelView } from './page-view';

/** Данные общей боковой панели сравнения и результата. */
export interface ComparisonPanelOptions {
  sections: ResultSections;
  settings: SettingsOptions;
  history: HistoryPanelOptions;
}

/** Собирает общую боковую панель сравнения и результата. */
export function comparisonSections(collection: Collection, { settings, history, sections }: ComparisonPanelOptions, works: WorksById): SidePanelView['sections'] {
  return {
    settings: settingsPanel(settings),
    history: sections.history.render([
      collection.works, collection.archivedSessions, history.answers, history.revisionOpen, history.collapsed,
    ], () => historyPanel(collection, history, works)),
  };
}
