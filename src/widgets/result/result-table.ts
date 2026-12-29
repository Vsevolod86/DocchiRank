import { renderIcon } from '../../shared/ui/icon';
import { scoreText, title, type WorkDisplayFields } from '../../entities/work/presentation';
import { compareReleaseDates } from '../../entities/collection/anime-metadata';
import { RATING_THRESHOLDS } from '../../entities/collection/ratings';
import type { WorkIndex } from '../../entities/work/work-index';
import type { ListMedia, Score } from '../../entities/collection/model';
import type { ResultViewData } from '../../features/collection/result-view-data';
import { escapeHtml } from '../../shared/lib/escape-html';
import { renderButton } from '../../shared/ui/button';
import { resultTableCells } from './result-table-cells';

/** Раскрывает оценку и переводит фокус из статистики на строку рейтинга. */
export function showResultRow(content: HTMLElement, workId: string): void {
    const row = content.querySelector<HTMLElement>(`[data-ordered-id="${CSS.escape(workId)}"]`);
    if (!row) return;
    const group = row.closest<HTMLElement>('[data-result-body]');
    if (group?.hidden) {
        const toggle = content.querySelector<HTMLButtonElement>(`[data-result-fold="${group.dataset.resultBody}"]`);
        if (toggle) setResultSectionExpanded(content, toggle, true);
    }
    row.tabIndex = -1;
    row.focus({ preventScroll: true });
    row.scrollIntoView({ block: 'center', inline: 'nearest' });
}

const ratingDescriptions: Record<Score, string> = {
    1: 'Хуже некуда',
    2: 'Ужасно',
    3: 'Очень плохо',
    4: 'Плохо',
    5: 'Более-менее',
    6: 'Нормально',
    7: 'Хорошо',
    8: 'Отлично',
    9: 'Великолепно',
    10: 'Эпик вин!',
};

interface ResultRank {
    ids: string[];
    rank: number;
    position: number;
    score: Score | null;
}

interface ResultSection { score: Score | null; ranks: ResultRank[] }

/** Показывает рейтинг в одной таблице с отдельными строками границ оценок. */
export function resultTables(index: WorkIndex, media: ListMedia, fields: Readonly<WorkDisplayFields>, { groups, complete, editable, grades, changes }: ResultViewData): string {
    const { worksById: works, entriesByWorkId: entries } = index;
    let position = 0;
    const ranks = groups.map((ids, index) => {
        const ordered = ids.length > 1 ? [...ids].sort((left, right) => compareReleaseDates(works.get(left)!, works.get(right)!)) : ids;
        const row = { ids: ordered, rank: index + 1, position, score: grades[ids[0]!] ?? null };
        position += ids.length;
        return row;
    });
    const sections = resultSections(ranks, editable);
    const showTitles = fields.russianTitle || fields.originalTitle || fields.status;
    const columns = 4 + Number(showTitles) + Number(fields.communityScore) + Number(fields.userScore);
    let boundary = 0;
    return `<div class="ordered-result" data-ordered-result><div class="result-table-wrap" data-result-scroll tabindex="0" role="region" aria-label="Таблица рейтинга"><table class="result-table">
      <thead><tr><th scope="col" class="result-number-column">№</th><th scope="col" class="result-cover-column"><span class="visually-hidden">Обложка</span></th>${showTitles ? '<th scope="col" class="result-title-column">Название</th>' : ''}${fields.userScore ? '<th scope="col" class="result-score-column">Старая</th>' : ''}<th scope="col" class="result-new-score-column">Новая</th>${fields.communityScore ? '<th scope="col" class="result-community-column">Shikimori</th>' : ''}<th scope="col" class="result-review-column"><span class="visually-hidden">Пересмотреть место</span></th></tr></thead>
      ${sections.map(({ score, ranks }, index) => {
        const key = editable ? String(score ?? 'unrated') : `section-${index}`;
        const heading = ratingHeading(score, boundary, columns, key, ranks.length > 0, editable);
        boundary += ranks.reduce((count, row) => count + row.ids.length, 0);
        return heading + ranks.map(({ ids, rank, position }) => `<tbody class="result-rank-group" data-result-body="${key}" data-rating-position="${position}">${ids.map((id, index) => {
            const anime = works.get(id)!;
            const entry = entries.get(id)!;
            const grade = grades[id];
            const change = changes.get(id);
            const russian = escapeHtml(title(anime));
            return `<tr data-ordered-id="${escapeHtml(id)}" title="${russian}">${index === 0 ? `<th scope="rowgroup" rowspan="${ids.length}" class="result-rank">${rank}</th>` : ''}
          ${resultTableCells(anime, entry, fields, media)}
          <td><span class="result-score-badge" ${change === undefined ? '' : `data-rating-change="${change}"`}>${scoreText(grade ?? null)}</span></td>
          ${fields.communityScore ? `<td class="result-numeric" data-card-field="communityScore">${scoreText(anime.communityScore)}</td>` : ''}
          <td>${complete ? renderButton({
                label: `Пересмотреть место: ${title(anime)}`, variant: 'icon', className: 'result-review-button primary',
                iconPaths: '<path d="M8 20V4m-3 3 3-3 3 3M16 4v16m-3-3 3 3 3-3"/>',
                attributes: { 'data-action': 'reposition', 'data-review-id': id, title: 'Пересмотреть место' },
            }) : ''}</td></tr>`;
        }).join('')}</tbody>`).join('');
    }).join('')}
    </table></div></div>`;
}

/** Добавляет пустые оценки на завершённом рейтинге и сохраняет порядок промежуточных строк. */
function resultSections(ranks: ResultRank[], editable: boolean): ResultSection[] {
    const sections: ResultSection[] = editable ? [...RATING_THRESHOLDS, 1 as const].map(score => ({ score, ranks: [] })) : [];
    for (const rank of ranks) {
        const section = editable ? sections.find(item => item.score === rank.score) : sections.at(-1);
        if (section?.score === rank.score) section.ranks.push(rank);
        else sections.push({ score: rank.score, ranks: [rank] });
    }
    return sections;
}

/** Показывает ручку границы и отдельное управление сворачиванием занятых оценок. */
function ratingHeading(score: Score | null, position: number, columns: number, key: string, populated: boolean, editable: boolean): string {
    const label = score === null ? '<strong>Без оценки</strong>' : `<strong>${score} / 10</strong><span>${ratingDescriptions[score]}</span>`;
    const grip = editable && score !== null && score < 10
        ? `<button type="button" class="result-rating-grip" data-rating-divider="${score}" data-rating-position="${position}" aria-label="Переместить границу оценки ${score}" aria-keyshortcuts="ArrowUp ArrowDown" title="Переместить границу оценки ${score}"><svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="9" cy="5" r="1.6"/><circle cx="15" cy="5" r="1.6"/><circle cx="9" cy="12" r="1.6"/><circle cx="15" cy="12" r="1.6"/><circle cx="9" cy="19" r="1.6"/><circle cx="15" cy="19" r="1.6"/></svg></button>` : editable && score === 10 ? '<span class="result-rating-anchor" aria-hidden="true"></span>' : '';
    const heading = populated
        ? `<button type="button" class="result-rating-label result-rating-toggle" data-result-fold="${key}" aria-expanded="true">${label}${renderIcon('chevronDown')}</button>`
        : `<div class="result-rating-label">${label}</div>`;
    return `<tbody class="result-rating-divider"><tr class="result-rating-heading${populated ? '' : ' is-empty'}" data-result-score="${score ?? 'unrated'}"><th colspan="${columns}"><div class="result-rating-bar">${grip}${heading}</div></th></tr></tbody>`;
}

/** Однократно подсвечивает ссылки в таблице после включения их отображения. */
export function highlightResultLinks(container: ParentNode): void {
    container.querySelector('[data-ordered-result]')?.classList.add('highlight-result-links');
}

/** При обновлении восстанавливает раскрытие секций и общую горизонтальную прокрутку. */
export function replaceResultTables(slot: HTMLElement, markup: string): void {
    const restore = rememberResultTable(slot);
    slot.innerHTML = markup;
    restore(slot);
}

/** Запоминает свёрнутые оценки и смещение таблицы без сохранения самих строк. */
export function rememberResultTable(slot: HTMLElement): (target: HTMLElement) => void {
    const collapsed = new Set(Array.from(slot.querySelectorAll<HTMLButtonElement>('[data-result-fold][aria-expanded="false"]'),
        button => button.dataset.resultFold));
    const previousScroll = slot.querySelector('[data-result-scroll]')?.scrollLeft ?? 0;
    return target => {
        const wrap = target.querySelector<HTMLElement>('[data-result-scroll]');
        if (!wrap) return;
        wrap.scrollLeft = previousScroll;
        for (const toggle of wrap.querySelectorAll<HTMLButtonElement>('[data-result-fold]')) {
            if (collapsed.has(toggle.dataset.resultFold)) setResultSectionExpanded(wrap, toggle, false);
        }
    };
}

/** Показывает или скрывает строки одной оценки, сохраняя заголовок в таблице. */
export function setResultSectionExpanded(table: ParentNode, button: HTMLButtonElement, expanded: boolean): void {
    button.setAttribute('aria-expanded', String(expanded));
    for (const body of table.querySelectorAll<HTMLElement>(`[data-result-body="${button.dataset.resultFold}"]`)) body.hidden = !expanded;
}

/** Подбирает общую ширину названий при изменении размеров; вызывающий отключает наблюдатель перед заменой DOM. */
export function observeResultTitles(results: HTMLElement): ResizeObserver {
    const observer = new ResizeObserver(() => fitTitleColumn(results));
    fitTitleColumn(results);
    observer.observe(results);
    return observer;
}

/** Подбирает минимальную ширину по названиям, сохраняя прежний верхний предел текста. */
function fitTitleColumn(results: HTMLElement): void {
    results.classList.remove('has-sized-titles');
    results.style.removeProperty('--result-title-width');
    results.style.removeProperty('--result-table-width');
    const table = results.querySelector<HTMLElement>('.result-table');
    const column = table?.querySelector<HTMLElement>('.result-title-column');
    if (!table || !column) return;

    const tableWidth = table.getBoundingClientRect().width;
    const maximum = column.getBoundingClientRect().width;
    if (maximum <= 0) return;
    const columnStyle = getComputedStyle(column);
    const minimum = Number.parseFloat(columnStyle.minWidth);
    const padding = Number.parseFloat(columnStyle.paddingLeft) + Number.parseFloat(columnStyle.paddingRight);
    const titles = Array.from(results.querySelectorAll<HTMLElement>('.result-primary-title, .result-secondary-title'));
    const previousWidths = titles.map(title => title.style.width);
    titles.forEach(title => { title.style.width = 'max-content'; });
    const longest = Math.max(0, ...titles.map(title => title.getBoundingClientRect().width));
    titles.forEach((title, index) => { title.style.width = previousWidths[index]!; });

    const width = Math.max(minimum, Math.min(maximum, Math.ceil(longest + padding)));
    const naturalWidth = tableWidth - maximum + width;
    results.style.setProperty('--result-title-width', `${width}px`);
    results.style.setProperty('--result-table-width', `${naturalWidth}px`);
    results.classList.add('has-sized-titles');
}
