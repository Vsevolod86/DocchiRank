import { canStartComparison } from '../entities/collection/comparison';
import type { Collection } from '../entities/collection/model';
import type { CollectionCommands } from '../features/comparison/collection-commands';
import type { ComparisonScenario } from '../features/selection/comparison-scenarios';

export const screenIds = ['import', 'selection', 'comparison', 'result', 'share'] as const;
export type Screen = typeof screenIds[number];

/** Выбирает экран приложения и запоминает, куда вернуться при отмене пересмотра. */
export class AppNavigation {
    private current: Screen = 'import';
    private revisionOrigin: 'comparison' | 'result' | null = null;

    /** Использует только состояние и команды пересмотра активной коллекции. */
    constructor(private readonly commands: Pick<CollectionCommands, 'view' | 'openRevision' | 'cancelRevision'>) { }

    /** Возвращает текущий шаг приложения. */
    get screen(): Screen { return this.current; }

    /** Определяет экран по ходу сессии после ответа, запуска или восстановления. */
    get comparisonProgressScreen(): 'comparison' | 'result' {
        const { sorting, comparisonRevision } = this.commands.view;
        return sorting?.status === 'complete' && !comparisonRevision ? 'result' : 'comparison';
    }

    /** Открывает запрошенный экран, завершая пересмотр при выходе из сравнения. */
    show(destination: Screen): void {
        if (destination !== 'comparison') this.commands.cancelRevision();
        if (!this.commands.view.comparisonRevision) this.revisionOrigin = null;
        this.current = destination;
    }

    /** Открывает пересмотр из сравнения или результата и запоминает предыдущий шаг. */
    openRevision(eventId: string): boolean {
        if (this.current !== 'comparison' && this.current !== 'result') return false;
        if (!this.commands.openRevision(eventId)) return false;
        this.revisionOrigin = this.current;
        this.show('comparison');
        return true;
    }

    /** Закрывает пересмотр и возвращает шаг, который был открыт до него. */
    cancelRevision(): void {
        this.commands.cancelRevision();
        this.show(this.revisionOrigin ?? 'comparison');
    }
}

/** Сопоставляет атрибут элемента с допустимым шагом приложения. */
export function screenFromAttribute(value: string | undefined): Screen | undefined {
    return screenIds.find(id => id === value);
}

/** Вычисляет доступность переходов с текущего экрана и готовность выбранного сценария. */
export function navigationAvailability(screen: Screen, collection: Collection | null, scenario: ComparisonScenario, loading: boolean,
    view: Pick<CollectionCommands['view'], 'sorting' | 'comparisonConflict'>) {
    const ready = !loading;
    const hasSession = Boolean(collection?.session);
    const canCompare = collection !== null && canStartComparison(collection, scenario);
    return {
        canCompare,
        screens: {
            import: ready,
            selection: ready && collection !== null,
            comparison: ready && (canCompare || screen !== 'selection' && hasSession),
            result: ready && hasSession,
            share: ready && hasSession && view.sorting?.status === 'complete' && !view.comparisonConflict && !collection?.ratingTransition,
        },
    };
}
