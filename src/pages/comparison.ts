import { i18n } from '../shared/i18n/i18n';
import { createWorkIndex } from '../entities/work/work-index';
import type { Collection } from '../entities/collection/model';
import { comparisonShortcuts, comparisonView } from '../widgets/comparison/comparison-view';
import type { ComparisonOptions } from '../widgets/comparison/comparison-view';
import { comparisonSections } from './comparison-panel';
import type { ComparisonPanelOptions } from './comparison-panel';
import type { PageView } from './page-view';

/** Раскладывает текущую пару, настройки и историю по участкам сравнения. */
export function comparisonPage(collection: Collection, options: ComparisonOptions, panelOptions: ComparisonPanelOptions): PageView {
  const index = createWorkIndex(collection);
  const sections = comparisonSections(collection, panelOptions, index.worksById);
  return {
    content: comparisonView(collection, options, index),
    footer: comparisonShortcuts(options),
    details: [],
    panel: { className: 'filter-panel comparison-panel', label: i18n.comparison.panelLabel, sections },
  };
}
