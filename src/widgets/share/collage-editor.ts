import { collageFormats, layouts, palettes } from '../../features/share/collage-formats';
import { buildCollage } from '../../features/share/collage-model';
import type { ShareDraft } from '../../features/share/share-drafts';
import type { ShareViewData } from '../../features/share/share-view-data';
import { PreviewCovers } from '../../integrations/cover-loader';
import { renderEmptyState } from '../../shared/ui/status-message';
import { bindCollageFilters, updateCollageFilters } from './collage-filters';
import { paletteOptions, readSettings, restoreSettings } from './collage-options';
import { mountPreview } from './collage-preview';
import type { SharePreferences } from './share-preferences';

/** Подключает форму на время показа страницы. Черновики не держат ссылки на элементы. */
export function mountCollageEditor(slot: HTMLElement, panel: HTMLElement, data: ShareViewData,
    draft: ShareDraft, preferences: SharePreferences): () => void {
    const settings = panel.querySelector<HTMLFormElement>('.collage-options')!;
    const field = settings.querySelector<HTMLInputElement>('[name="collage-heading"]')!;
    const resolution = settings.querySelector<HTMLSelectElement>('[name="export-scale"]')!;
    const resetHeading = settings.querySelector<HTMLButtonElement>('.collage-heading-reset')!;
    const layoutField = slot.closest('.collage-page')!.querySelector<HTMLSelectElement>('[name="collage-layout"]')!;
    const listOptions = settings.querySelector<HTMLElement>('.collage-list-options')!;
    const paletteField = settings.querySelector<HTMLElement>('.collage-palettes')!;
    const tagPanel = settings.querySelector<HTMLElement>('.collage-tags')!;
    const tierPanel = settings.querySelector<HTMLElement>('.collage-tier-options')!;
    const presetPanel = settings.querySelector<HTMLElement>('.collage-preset-options')!;
    const groups = new Map([...settings.querySelectorAll<HTMLDetailsElement>('[data-share-group]')]
        .map(group => [group.dataset.shareGroup!, group]));
    for (const group of groups.values()) group.dataset.initialOpen ??= String(group.open);
    const covers = new PreviewCovers();
    let preview: ReturnType<typeof mountPreview>;
    let automaticHeading = '';
    resetHeading.onclick = () => {
        delete field.dataset.edited;
        field.value = automaticHeading;
        resetHeading.disabled = true;
        preview?.heading(field.value);
    };
    settings.onsubmit = event => event.preventDefault();
    bindCollageFilters(settings, update);
    layoutField.oninput = () => {
        saveFormat();
        draft.layout = layouts.find(value => value === layoutField.value) ?? 'wide';
        restoreFormat();
    };
    settings.oninput = event => {
        if (event.target === resolution || event.target instanceof HTMLInputElement && event.target.name === 'export-format') {
            preferences.downloads.remember(settings);
            if (event.target === resolution) preview?.refreshDownload();
            return;
        }
        if (event.target instanceof HTMLInputElement && event.target.name === 'tier-count') draft.tierCounts.clear();
        if (event.target === field) {
            field.dataset.edited = 'true';
            resetHeading.disabled = false;
            preview?.heading(field.value);
            return;
        }
        if (event.target instanceof HTMLInputElement && event.target.name === 'palette') {
            const palette = palettes[Number(event.target.value)]!;
            preferences.rememberPalette(draft.layout, palette);
            preview?.recolor(palette);
            return;
        }
        update();
    };
    restoreFormat();
    return () => {
        saveFormat();
        tagPanel.querySelectorAll('.collage-tag-list').forEach(list => list.replaceChildren());
        preview?.dispose();
        covers.retain(new Set());
    };

    /** Запоминает форму и положение коллажа до переключения формата или вкладки. */
    function saveFormat(): void {
        const stage = slot.querySelector<HTMLElement>('.collage-stage');
        draft.formats.set(draft.layout, {
            ...readSettings(settings, field),
            expanded: new Map([...groups].map(([key, group]) => [key, group.open])),
            zoom: slot.style.getPropertyValue('--zoom'),
            left: stage?.scrollLeft ?? 0, top: stage?.scrollTop ?? 0,
        });
    }

    /** При первом открытии формата использует его собственные исходные настройки. */
    function restoreFormat(): void {
        const saved = draft.formats.get(draft.layout);
        layoutField.value = draft.layout;
        layoutField.nextElementSibling!.textContent = layoutField.selectedOptions[0]!.textContent;
        settings.reset();
        preferences.downloads.apply(settings);
        paletteField.innerHTML = paletteOptions(preferences.paletteFor(draft.layout));
        if (saved) restoreSettings(settings, saved);
        automaticHeading = collageFormats[draft.layout].heading ?? data.heading;
        const edited = saved?.heading != null;
        resetHeading.disabled = !edited;
        if (edited) field.dataset.edited = 'true';
        else delete field.dataset.edited;
        field.value = saved?.heading ?? automaticHeading;
        for (const [key, group] of groups) {
            group.open = saved?.expanded.get(key) ?? (group.dataset.initialOpen === 'true');
        }
        preview?.dispose();
        preview = undefined;
        slot.replaceChildren();
        slot.style.setProperty('--zoom', saved?.zoom ?? '');
        update();
        const stage = slot.querySelector<HTMLElement>('.collage-stage');
        if (saved && stage) {
            stage.scrollLeft = saved.left;
            stage.scrollTop = saved.top;
        }
    }

    /** Формирует коллаж и списки ручных замен из одной выборки в порядке рейтинга. */
    function update(): void {
        const { layout } = draft;
        const options = readSettings(settings, field);
        const { controls } = collageFormats[layout];
        tierPanel.hidden = controls !== 'tiers';
        listOptions.hidden = controls !== 'titles';
        tagPanel.hidden = controls !== 'categories';
        presetPanel.hidden = controls !== 'columns';
        const { selection, collage } = buildCollage(data, draft, options);
        updateCollageFilters(settings, selection);
        tierPanel.querySelector('output')!.value = String(options.tierLimit);
        if (!collage) {
            preview?.dispose();
            covers.retain(new Set());
            resolution.closest('details')!.hidden = true;
            tagPanel.hidden = true;
            preview = undefined;
            const message = layout === 'genres' && selection.filtered.length ? 'В выборке нет тайтлов с жанрами или темами.'
                : layout === 'opinion' ? 'Нет тайтлов с противоположными оценками у тебя и Shikimori.'
                : layout === 'taste' ? 'Нет популярных или нишевых фаворитов и тайтлов из группы «Люблю вопреки».'
                : 'Нет подходящих тайтлов. Измени фильтры в настройках коллажа.';
            slot.innerHTML = renderEmptyState(message, true);
            return;
        }
        if (preview?.updateItems(collage.top.items)) return;
        preview?.dispose();
        const palette = palettes[Number(paletteField.querySelector<HTMLInputElement>('input:checked')!.value)]!;
        preview = mountPreview(slot, covers, resolution, collage, palette, tagPanel, (letter, count) => {
            draft.tierCounts.set(letter, count);
            update();
        });
    }
}
