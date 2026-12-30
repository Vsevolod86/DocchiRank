import { i18n } from '../../shared/i18n/i18n';
import { screenIds, type Screen } from '../navigation';

const steps = {
    import: { get title() { return i18n.navigation.import; }, get caption() { return i18n.navigation.loadYourList; }, icon: '<path d="M12 3v12m-4-4 4 4 4-4M5 16v5h14v-5"/>' },
    selection: { get title() { return i18n.navigation.selection; }, get caption() { return i18n.navigation.chooseTitles; }, icon: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><path d="m14 17 3 3 5-6"/>' },
    comparison: { get title() { return i18n.navigation.compare; }, get caption() { return i18n.navigation.pickOneOfTwo; }, icon: '<rect x="2" y="5" width="8" height="14" rx="2"/><rect x="14" y="5" width="8" height="14" rx="2"/>' },
    result: { get title() { return i18n.navigation.results; }, get caption() { return i18n.navigation.rankingAndScores; }, icon: '<path d="M8 5h13M8 12h10M8 19h7M3 5h.01M3 12h.01M3 19h.01"/>' },
    share: { get title() { return i18n.navigation.share; }, get caption() { return i18n.navigation.downloadPNGOrJPG; }, icon: '<circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="m9 10.5 6-4m-6 7 6 4"/>' },
} satisfies Record<Screen, { title: string; caption: string; icon: string }>;

/** Формирует навигацию шагов с текущим положением и доступными действиями. */
export function navigationMarkup(screen: Screen, available: Readonly<Record<Screen, boolean>>): string {
    return screenIds.map(id => `<button class="nav-step ${screen === id ? 'active' : ''}" data-screen="${id}"
          ${screen === id ? 'aria-current="step"' : ''} ${available[id] ? '' : 'disabled'}>
          <span class="step-icon" aria-hidden="true">${stepIcon(id)}</span>
          <span><strong>${steps[id].title}</strong><small>${steps[id].caption}</small></span>
        </button>`).join('');
}

/** Возвращает значок шага для навигации и карточки импорта. */
export function stepIcon(screen: Screen): string {
    const icon = steps[screen].icon;
    return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icon}</svg>`;
}
