import { statusLabels, title } from '../../entities/anime/anime-card';
import type { AnimeDisplayFields } from '../../entities/anime/anime-card';
import { compareReleaseDates } from '../../entities/collection/anime-metadata';
import { listMedia } from '../../entities/collection/model';
import type { Collection } from '../../entities/collection/model';
import { MIN_EDITABLE_FRANCHISE_SIZE, selectedFranchiseGroups } from '../../features/collection/collection-commands';
import type { FranchiseChoice } from '../../features/collection/collection-commands';
import { escapeHtml } from '../../shared/lib/escape-html';
import { renderButton } from '../../shared/ui/button';
import { renderInput } from '../../shared/ui/input';
import { workTableCells } from '../work-table-cells';

/** Показывает флажки серий и выбор состава групп перед первым сравнением. */
export function franchiseSetupView(collection: Collection, groups: readonly FranchiseChoice[],
    { displayFields, comparisonError }: { displayFields: Readonly<AnimeDisplayFields>; comparisonError: string | null }): string {
    const works = new Map(collection.animes.map(work => [work.id, work]));
    const entries = new Map(collection.entries.map(entry => [entry.animeId, entry]));
    const statuses = statusLabels(listMedia(collection));
    const fields = { ...displayFields, russianTitle: displayFields.russianTitle || !displayFields.originalTitle };
    const orderedGroups = [...groups].sort((left, right) => left.ids.length - right.ids.length).map(group => ({
        ...group, ids: [...group.ids].sort((left, right) => compareReleaseDates(works.get(left)!, works.get(right)!)),
    }));
    const selectedGroups = selectedFranchiseGroups(groups);
    const allChecked = groups.every(group => group.checked);
    const showTitleControls = groups.some(group => group.ids.length >= MIN_EDITABLE_FRANCHISE_SIZE);
    const columnCount = 2 + Number(showTitleControls) + Number(fields.communityScore) + Number(fields.userScore);
    const totalTitles = groups.reduce((count, group) => count + group.ids.length, 0);
    const selectedTitles = selectedGroups.reduce((count, ids) => count + ids.length, 0);
    return `<section class="franchise-setup" aria-labelledby="franchise-setup-heading">
    <h1 id="franchise-setup-heading" tabindex="-1">Объединить тайтлы одной серии?</h1>
    <p class="lead">Тайтлы одной группы сравниваются вместе. В итоговом рейтинге у каждого будет своё место.${showTitleControls ? '<br>Для объединения отметь хотя бы два тайтла. Остальные будут сравниваться отдельно.' : ''}</p>
    ${comparisonError ? `<p class="import-error" role="alert">${escapeHtml(comparisonError)}</p>` : ''}
    <div class="comparison-actions franchise-setup-actions">
      ${renderButton({ label: 'Начать сравнение', variant: 'primary', attributes: { 'data-action': 'confirm-franchise-groups' } })}
      ${renderButton({ label: 'К набору', variant: 'text', attributes: { 'data-screen': 'selection' } })}
    </div>
    <div class="ordered-result">
      <div class="result-rating-group">
        <div class="franchise-setup-toolbar">
          <div class="franchise-setup-summary" aria-live="polite">
            <span>Группы <strong data-grouping-count="groups">${selectedGroups.length} из ${groups.length}</strong></span>
            <span>Тайтлы <strong data-grouping-count="titles">${selectedTitles} из ${totalTitles}</strong></span>
          </div>
          ${renderButton({
        label: allChecked ? 'Снять все отметки' : 'Отметить все', variant: 'text',
        attributes: { 'data-action': 'toggle-franchise-groups', 'aria-controls': 'franchise-groups' },
    })}
        </div>
        <div class="result-table-wrap" tabindex="0" role="region" aria-label="Тайтлы по сериям">
        <table id="franchise-groups" class="result-table franchise-group-table" aria-label="Тайтлы по сериям">
          <thead><tr>${showTitleControls ? '<th scope="col" class="franchise-title-column">Тайтл</th>' : ''}
            <th scope="col" class="result-cover-column"><span class="visually-hidden">Обложка</span></th>
            <th scope="col" class="result-title-column">Название</th>
            ${fields.communityScore ? '<th scope="col" class="result-score-column">Shikimori</th>' : ''}
            ${fields.userScore ? '<th scope="col" class="result-score-column" aria-label="Моя оценка">Моя</th>' : ''}</tr></thead>
          ${orderedGroups.map(({ key, ids, checked, excludedIds }) => {
        const first = works.get(ids[0]!)!;
        const groupCheckbox = renderInput({
            type: 'checkbox', name: 'franchise-group', value: key, checked,
            attributes: { 'aria-label': `Объединить группу «${title(first)}»` },
        });
        const selectedCount = checked ? ids.length - excludedIds.size : 0;
        return `<tbody>
          <tr><th scope="rowgroup" class="franchise-group-heading" colspan="${columnCount}">
            <label class="franchise-group-control">${groupCheckbox}<span>Объединить</span>
              <span class="franchise-group-count">${selectedCount} из ${ids.length}</span>
            </label>
          </th></tr>
          ${ids.map(id => {
            const work = works.get(id)!;
            const titleCheckbox = ids.length >= MIN_EDITABLE_FRANCHISE_SIZE ? `<label>${renderInput({
                type: 'checkbox', name: 'franchise-title', value: id, checked: !excludedIds.has(id), disabled: !checked,
                attributes: { 'aria-label': `Включить в группу «${title(work)}»` },
            })}</label>` : '';
            const titleCell = showTitleControls ? `<td class="franchise-title-toggle">${titleCheckbox}</td>` : '';
            return `<tr>${titleCell}${workTableCells(work, entries.get(id)!, fields, statuses)}</tr>`;
        }).join('')}</tbody>`;
    }).join('')}
        </table>
        </div>
      </div>
    </div>
  </section>`;
}
