/** Задаёт лимит обложек в ряду тир-листа. */
export function tierOptions(): string {
    return `<div class="share-tier-options" hidden>
        <label class="share-field">
            <span>Тайтлов в ряду · <output for="tier-count">5</output></span>
            <input id="tier-count" type="range" name="tier-count" min="4" max="7" value="5">
        </label>
    </div>`;
}
