import { ERAS, ERA_LABELS, matchesEra, POPULARITY_LABELS } from '../entities/collection/popularity';
import { presetGroup, type ClassifiedTitle, type CollagePreset } from '../features/collection/collage-presets';

interface FilterableTitle extends ClassifiedTitle {
    year: number;
}

/** Формирует общие фильтры, оставляя доступными только шкалы с данными в рейтинге. */
export function collageFilters(ranked: readonly FilterableTitle[], canRefresh: boolean): string {
    const dated = ranked.some(item => item.year > 0);
    const counted = ranked.some(item => item.popularity);
    const coverageHint = canRefresh ? 'Нет данных об охвате. Обнови список на странице «Набор».'
        : 'В рейтинге нет данных об охвате Shikimori.';
    return `<details class="share-filters" open>
        <summary>Фильтры <span aria-live="polite"></span></summary>
        <details class="share-eras">
            <summary>Эпоха выпуска</summary>
            ${Object.entries(ERA_LABELS).map(([value, label]) =>
                `<label><input type="checkbox" name="share-era" value="${value}" ${dated ? '' : 'disabled'}>${label}</label>`).join('')}
        </details>
        ${dated ? '' : '<p class="small muted">Годы выпуска неизвестны.</p>'}
        <details class="share-popularity">
            <summary>Популярность</summary>
            ${counted ? Object.entries(POPULARITY_LABELS).map(([value, label]) =>
                `<label><input type="checkbox" name="share-popularity" value="${value}">${label}<span></span></label>`
            ).join('') : `<p class="small muted">${coverageHint}</p>`}
        </details>
    </details>`;
}

/** Сохраняет порядок рейтинга и считает популярность с учётом эпох и формата. */
export function filterCollageTitles<T extends FilterableTitle>(
    settings: HTMLFormElement, ranked: readonly T[], preset?: CollagePreset,
) {
    const eras = ERAS.filter(key => settings.querySelector(`[name="share-era"][value="${key}"]:checked`));
    const all = !eras.length || eras.length === ERAS.length;
    const period = all ? '' : eras.map(key => ERA_LABELS[key]).join(', ');
    const group = settings.querySelector<HTMLElement>('.share-popularity')!;
    group.hidden = preset === 'taste';
    const fields = [...group.querySelectorAll<HTMLInputElement>('input')];
    const popularity = fields.filter(input => input.checked && !group.hidden).map(input => input.value);
    const counts = new Map<string, number>();
    const filtered = ranked.filter(item => {
        if (!matchesEra(item.year, eras)) return false;
        if (preset && !presetGroup(preset, item)) return false;
        if (item.popularity) counts.set(item.popularity, (counts.get(item.popularity) ?? 0) + 1);
        return !popularity.length || !!item.popularity && popularity.includes(item.popularity);
    });

    for (const input of fields) {
        input.nextElementSibling!.textContent = String(counts.get(input.value) ?? 0);
    }
    settings.querySelector('.share-filters summary span')!.textContent = `${filtered.length} из ${ranked.length}`;
    return { filtered, period, selectionKey: `${all ? 'all' : eras.join(',')}:${popularity.join(',')}` };
}
