import { SCREEN_DEFAULTS } from '../config/interface';
import type { StatisticsTop } from '../widgets/result/rating-statistics';
import type { WorkDisplayFields } from '../entities/work/presentation';
import type { TagRanking } from '../entities/collection/genres';
import type { BackupPreview } from '../features/backup/collection-backups';
import type { CollectionView } from '../features/collection/collection-commands';
import type { ResumeOptions } from '../features/selection/selection-persistence';
import type { ImportMethod, ImportStatus } from '../features/import-list/list-import';
import { createDisplayFilters, type DisplayFilters } from '../features/selection/filters';
import type { ListSort } from '../features/selection/list-order';
import type { ComparisonScenario } from '../features/collection/comparison-scenarios';
import type { GroupDisplay } from '../features/collection/group-display';
import type { PanelGroup } from '../widgets/panel-group-toggle';
import type { ShareScreen } from './share-screen';

/** Настройки отображения, которыми владеет оболочка приложения. */
interface ScreenFields {
  cardLayout: 'compact' | 'large' | 'list';
  displayFields: WorkDisplayFields;
  mobileResultUserScore: boolean;
  showCommonTags: boolean;
  groupDisplay: GroupDisplay;
  filters: DisplayFilters;
  listSort: ListSort;
  statisticsTop: StatisticsTop;
  collapsedGroups: Record<PanelGroup, boolean>;
  selectionSettingsCollapsed: boolean;
  scenario: ComparisonScenario;
  tagPickerOpen: boolean;
  importMode: ImportMethod;
}

export interface ScreenPreferences {
  selection: Pick<ScreenFields, 'cardLayout' | 'filters' | 'listSort' | 'selectionSettingsCollapsed' | 'scenario' | 'tagPickerOpen'>;
  comparison: Pick<ScreenFields, 'showCommonTags' | 'groupDisplay'>;
  result: Pick<ScreenFields, 'mobileResultUserScore' | 'statisticsTop'>;
  shared: Pick<ScreenFields, 'displayFields' | 'collapsedGroups'>;
  importMode: ImportMethod;
}

export function screenPreferences(): ScreenPreferences {
  const { cardLayout, listSort, selectionSettingsCollapsed, scenario, tagPickerOpen, showCommonTags, groupDisplay,
    mobileResultUserScore, statisticsTop, displayFields, collapsedGroups, importMode } = structuredClone(SCREEN_DEFAULTS);
  return {
    selection: { cardLayout, listSort, selectionSettingsCollapsed, scenario, tagPickerOpen, filters: createDisplayFilters() },
    comparison: { showCommonTags, groupDisplay },
    result: { mobileResultUserScore, statisticsTop },
    shared: { displayFields, collapsedGroups },
    importMode,
  };
}

/** Состояние, подготовленное для отображения одного экрана. */
export interface ViewState extends ScreenFields, CollectionView {
  share: ShareScreen;
  selectedTag: Pick<TagRanking, 'kind' | 'tag'> | null;
  canResumeSelection: boolean;
  saveError: string | null;
  backup: Readonly<BackupPreview>;
  resumeOptions(): ResumeOptions;
  import: Readonly<ImportStatus>;
}
