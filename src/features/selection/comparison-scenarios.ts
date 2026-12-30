import { i18n } from '../../shared/i18n/i18n';
export const COMPARISON_SCENARIOS = [
    { key: 'resume', get title() { return i18n.selection.continueComparing; }, get description() { return i18n.selection.resumeDescription; } },
    { key: 'new', get title() { return i18n.selection.startFromScratch; }, get description() { return i18n.selection.newDescription; } },
    { key: 'tag', get title() { return i18n.selection.byGenreOrTheme; }, get description() { return i18n.selection.chooseAGenreOrThemeTo; } },
] as const;

export type ComparisonScenario = typeof COMPARISON_SCENARIOS[number]['key'];
