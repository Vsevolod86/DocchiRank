import { i18n, format, plural } from '../../shared/i18n/i18n';
import { COMPARISON_KEYS } from '../../config/interface';
import { cover } from '../../entities/work/cover';
import { renderWorkCard } from '../../entities/work/work-card';
import { displayTitles, title, type WorkDisplayFields } from '../../entities/work/presentation';
import type { WorkIndex } from '../../entities/work/work-index';
import { compareReleaseDates } from '../../entities/work/metadata';
import { tagName, tagOptions } from '../../entities/work/tags';
import type { Collection } from '../../entities/collection/model';
import type { ListEntry } from '../../entities/work/list-entry';
import type { Work } from '../../entities/work/model';
import type { EngineView } from '../../entities/sorting/session';
import { displayedComparison, oppositeAnswer } from '../../features/comparison/collection-commands';
import type { CollectionView } from '../../features/comparison/collection-commands';
import { comparisonFeedback, editSelectionButton, undoComparisonButton } from '../../features/comparison/comparison-controls';
import type { GroupDisplay } from '../../features/comparison/group-display';
import { escapeHtml } from '../../shared/lib/escape-html';
import { renderButton } from '../../shared/ui/button';
import { renderCard } from '../../shared/ui/card';



/** Сравниваемая пара, состояние пересмотра и настройки карточек сравнения. */
export type ComparisonOptions = Pick<CollectionView, 'sorting' | 'comparisonError' | 'comparisonRevision' | 'comparisonConflict'> & {
    displayFields: Readonly<WorkDisplayFields>;
    showCommonTags: boolean;
    groupDisplay: GroupDisplay;
    loading: boolean;
};

/** Показывает текущую пару или состояние завершённого сравнения. */
export function comparisonView(collection: Collection, state: ComparisonOptions, index: WorkIndex): string {
    const view = state.sorting;
    if (!view) return `<section><h1 tabindex="-1">${i18n.comparison.startComparing}</h1><p class="lead">${i18n.comparison.chooseScenario}</p>
      ${renderButton({ label: i18n.comparison.backToSelection, variant: 'primary', attributes: { 'data-screen': 'selection' } })}</section>`;
    const revision = state.comparisonRevision;
    const complete = !revision && view.status === 'complete';
    const { pair: current, swapped } = displayedComparison(state);
    const left = current && index.worksById.get(current.leftId);
    const right = current && index.worksById.get(current.rightId);
    const groups = revision ? null : view.currentGroups;
    const leftGroup = groups?.left;
    const rightGroup = groups?.right;
    const hasGroup = (leftGroup?.length ?? 0) > 1 || (rightGroup?.length ?? 0) > 1;
    const disabled = state.comparisonConflict !== null || state.loading;
    const heading = revision ? i18n.comparison.reviewAnswer : complete ? i18n.comparison.comparisonComplete : i18n.comparison.whichDidYouLikeMore;
    const previous = revision && (swapped ? oppositeAnswer(revision.previousAnswer) : revision.previousAnswer);
    const preferred = previous === 'left' ? left : right;
    const previousAnswer = previous === 'tie' ? i18n.comparison.tie : preferred ? title(preferred) : '—';
    const lead = revision ? format(i18n.comparison.previousAnswer, { answer: escapeHtml(previousAnswer) })
        : complete ? i18n.comparison.ready
            : hasGroup ? i18n.comparison.groupHint
                : i18n.comparison.pairHint;
    return `<section class="comparison-section" data-comparison-section>
    <div class="comparison-heading">
      <h1 tabindex="-1">${heading}</h1>
      ${!revision && (complete || view.orderedGroups.length > 0) ? `<div class="comparison-tools">${renderButton({
        label: complete ? i18n.comparison.viewResults : i18n.comparison.viewRankedTitles, variant: complete ? 'primary' : 'secondary',
        attributes: { 'data-screen': 'result' },
    })}</div>` : ''}
      <p class="lead">${lead}</p>
    </div>
    ${revision ? '' : comparisonProgress(view)}
    ${comparisonFeedback(collection, state, index.worksById)}
    ${left && right ? `<div class="comparison-pair large">
      ${comparisonSide(left, leftGroup, collection, index, state, 'left', disabled || previous === 'left')}
      ${comparisonSide(right, rightGroup, collection, index, state, 'right', disabled || previous === 'right')}
      <div class="comparison-pair-actions">${renderButton({
        label: i18n.history.tie, variant: 'secondary', disabled: disabled || previous === 'tie',
        attributes: { 'data-action': 'answer', 'data-answer': 'tie', 'aria-keyshortcuts': COMPARISON_KEYS.tie.key },
    })}
      ${revision ? '' : renderButton({
        label: i18n.comparison.skip, variant: 'secondary', disabled: disabled || !view.canSkip,
        attributes: {
            'data-action': 'answer', 'data-answer': 'skip', 'aria-keyshortcuts': COMPARISON_KEYS.skip.key,
            title: view.canSkip ? i18n.comparison.skipHint : i18n.comparison.skipUnavailable,
        },
    })}</div>
      ${state.showCommonTags ? `<div class="comparison-tags" data-comparison-tags role="group" aria-label="${i18n.comparison.sharedGenresAndThemes}">
        ${commonTags(state.groupDisplay === 'list' && hasGroup
            ? collection.works.filter(work => leftGroup?.includes(work.id) || rightGroup?.includes(work.id)
                || work === left || work === right)
            : [left, right])}
      </div>` : ''}
    </div>` : ''}
    ${revision ? (state.comparisonConflict ? '' : `<div class="comparison-actions comparison-bottom-actions">
        ${renderButton({ label: i18n.comparison.cancelReview, variant: 'secondary', attributes: { 'data-action': 'cancel-revision' } })}</div>`)
            : `<div class="comparison-actions comparison-bottom-actions">${undoComparisonButton(!view.canUndo || disabled, COMPARISON_KEYS.undo.key)}
      ${editSelectionButton(collection, 'text')}</div>`}
  </section>`;
}

/** Выводит только теги, которые есть у каждого показанного тайтла. */
export function commonTags(works: Work[]): string {
    return (['genre', 'theme'] as const).flatMap(kind => tagOptions(works, kind)
        .filter(tag => tag.count === works.length)
        .map(tag => `<span class="comparison-tag ${kind}">${escapeHtml(tagName(tag))}</span>`)).join('');
}

/** Показывает подсказку для текущей пары с учётом режима сравнения. */
export function comparisonShortcuts({ sorting, comparisonRevision, comparisonConflict, loading }: ComparisonOptions): string {
    if (loading || comparisonConflict || !(comparisonRevision || sorting?.current)) return '';
    const { left, right, tie, undo } = COMPARISON_KEYS;
    return `<p class="comparison-shortcuts"><kbd>${escapeHtml(left.label)}</kbd> / <kbd>${escapeHtml(right.label)}</kbd> ${i18n.comparison.pickACard} <kbd>${escapeHtml(tie.label)}</kbd> ${i18n.comparison.tieShortcut}${comparisonRevision ? '' :
        ` · <kbd>${i18n.comparison.space}</kbd> ${i18n.comparison.skipPair} <kbd>${escapeHtml(undo.label)}</kbd> ${i18n.comparison.undo}`}</p>`;
}

/** Показывает сторону сравнения в выбранном режиме, сохраняя действие для всей группы. */
function comparisonSide(anime: Work, members: string[] | undefined, collection: Collection, index: WorkIndex, { displayFields, groupDisplay }: ComparisonOptions, side: 'left' | 'right', disabled: boolean): string {
    if (!members || members.length < 2) {
        const entry = index.entriesByWorkId.get(anime.id)!;
        return comparisonCard(anime, entry, collection, displayFields, side, disabled);
    }

    const ids = new Set(members);
    const works = collection.works.filter(work => ids.has(work.id)).sort(compareReleaseDates);
    if (groupDisplay === 'list') return comparisonGroup(anime.id, works, displayFields, side, disabled);

    const entries = index.entriesByWorkId;
    const startIndex = works.findIndex(work => work.id === anime.id);
    const slides = works.map((work, index) =>
        `<div data-carousel-slide ${index === startIndex ? '' : 'hidden'}>${comparisonCard(work, entries.get(work.id)!, collection, displayFields, side, disabled, true)}</div>`);
    return renderCard({
        tag: 'article', padded: false, className: 'comparison-carousel',
        attributes: { [`data-comparison-${side}`]: anime.id, 'data-comparison-carousel': '', 'aria-label': groupLabel(slides.length) },
        contentMarkup: `${slides.join('')}
          <div class="comparison-carousel-controls">
            <span class="icon-button comparison-carousel-counter" aria-hidden="true">
              <span class="comparison-carousel-position" data-carousel-position>${startIndex + 1}</span><span class="comparison-carousel-divider">/</span><strong>${slides.length}</strong>
            </span>
            ${groupDisplay === 'carousel' ? renderButton({
                label: side === 'left' ? i18n.comparison.pauseLeftCarousel : i18n.comparison.pauseRightCarousel,
                variant: 'icon', className: 'comparison-carousel-pause', attributes: { 'data-carousel-pause': '', 'aria-pressed': 'false' },
                iconPaths: '<path class="carousel-pause-icon" d="M9 5v14m6-14v14"/><path class="carousel-resume-icon" d="m8 5 12 7-12 7Z"/>',
            }) : ''}
          </div>`,
    });
}

/** Использует обычную карточку и подписывает действие по его области применения. */
function comparisonCard(anime: Work, entry: ListEntry, collection: Collection, fields: Readonly<WorkDisplayFields>, side: 'left' | 'right', disabled: boolean, carousel = false): string {
    const sideLabel = side === 'left' ? i18n.comparison.left : i18n.comparison.right;
    const label = carousel ? format(i18n.comparison.chooseTheGroup, { side: sideLabel }) : format(i18n.comparison.iPreferTheSide, { side: sideLabel, title: title(anime) });
    return renderWorkCard(anime, entry, {
        tag: 'article', fields, media: collection.media, comparison: true,
        attributes: carousel ? { 'data-carousel-work': anime.id } : { [`data-comparison-${side}`]: anime.id },
        action: `<button type="button" class="comparison-choice-button" data-action="answer" data-answer="${side}"
          aria-keyshortcuts="${escapeHtml(COMPARISON_KEYS[side].key)}"
          aria-label="${escapeHtml(label)}" ${disabled ? 'disabled' : ''}></button>`,
    });
}

/** Показывает все тайтлы группы и действие для выбора всей стороны. */
function comparisonGroup(id: string, works: Work[], fields: Readonly<WorkDisplayFields>, side: 'left' | 'right', disabled: boolean): string {
    const label = groupLabel(works.length);
    const titleAttributes = fields.russianTitle || fields.originalTitle ? '' : ' class="visually-hidden"';
    const rows = works.map(work => `<li>
      <div class="comparison-group-cover" aria-hidden="true">${cover(work)}</div>
      <span${titleAttributes}>${escapeHtml(displayTitles(work, fields).primary ?? title(work))}</span>
    </li>`).join('');
    return renderCard({
        tag: 'article', padded: false, className: 'comparison-group',
        attributes: { [`data-comparison-${side}`]: id, 'aria-label': label },
        contentMarkup: `<p class="comparison-group-heading">${label}</p>
          <div class="comparison-group-scroll" role="region" aria-label="${i18n.comparison.groupMembers}" tabindex="0">
            <ul class="comparison-group-list" role="list">${rows}</ul>
          </div>
          ${renderButton({
            label: i18n.comparison.chooseGroup, variant: 'secondary', disabled,
            attributes: { 'data-action': 'answer', 'data-answer': side,
                'aria-label': format(i18n.comparison.chooseTheGroup, { side: side === 'left' ? i18n.comparison.left : i18n.comparison.right }),
                'aria-keyshortcuts': COMPARISON_KEYS[side].key },
        })}`,
    });
}

/** Подписывает группу количеством тайтлов на одном месте. */
function groupLabel(count: number): string {
    return format(i18n.comparison.tied, { titles: plural(i18n.selection.selectedTitles, count) });
}

/** Показывает, сколько прямых ответов дано и сколько их ориентировочно понадобится. */
function comparisonProgress(view: EngineView): string {
    const answered = view.directComparisonCount;
    const total = answered + view.remainingEstimate;
    const complete = view.status === 'complete';
    const label = format(complete ? i18n.comparison.ofComparisons : i18n.comparison.ofAboutComparisons,
        { answered, total: plural(i18n.selection.comparisons, total) });
    const displayedTotal = complete ? total : `~${total}`;
    const width = complete ? 100 : 100 * answered / total;
    const percent = `${view.progressPercent}%`;
    return `<div class="comparison-progress">
      <div class="comparison-progress-track" role="progressbar" aria-label="${i18n.comparison.comparisonProgress}"
        aria-valuemin="0" aria-valuemax="${Math.max(1, total)}" aria-valuenow="${total === 0 ? 1 : answered}"
        aria-valuetext="${label}, ${percent}" data-progress-percent="${percent}">
        <span class="comparison-progress-line" style="--comparison-fill:${width}%"></span>
      </div>
      <p class="comparison-progress-label" aria-hidden="true"><strong>${answered}</strong> ${format(i18n.comparison.of, { total: displayedTotal })}</p>
    </div>`;
}
