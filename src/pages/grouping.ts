import type { AnimeDisplayFields } from '../entities/anime/anime-card';
import type { Collection } from '../entities/collection/model';
import type { FranchiseChoice } from '../features/collection/collection-commands';
import { franchiseSetupView } from '../widgets/comparison/franchise-setup';
import { settingsPanel } from '../widgets/settings/settings-panel';
import type { SettingsOptions } from '../widgets/settings/settings-panel';
import type { PageView } from './page-view';

/** Показывает выбор серий и настройки отображения таблицы. */
export function groupingPage(collection: Collection, groups: readonly FranchiseChoice[],
  options: { displayFields: Readonly<AnimeDisplayFields>; comparisonError: string | null }, settings: SettingsOptions): PageView {
  return {
    content: franchiseSetupView(collection, groups, options),
    details: [],
    panel: {
      className: 'filter-panel comparison-panel', label: 'Настройки отображения',
      sections: { settings: settingsPanel(settings, false) },
    },
  };
}
