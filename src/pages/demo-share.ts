import { indexWorks } from '../entities/work/work-index';
import { title } from '../entities/work/presentation';
import type { Collection } from '../entities/collection/model';
import { downloadBlob } from '../shared/lib/download';
import { renderButton } from '../shared/ui/button';
import { palettes } from '../features/share/collage-formats';
import { drawTop } from '../widgets/share/top-image';
import type { PageView } from './page-view';

/** Если сеть пропала до первого открытия редактора, демо позволяет скачать рейтинг списком. */
export function demoSharePage(collection: Collection, retry: string): PageView {
  return {
    content: `<section class="demo-collage">
      <h1 tabindex="-1">Поделиться</h1>
      <p role="status">Не удалось загрузить редактор. Демо-рейтинг можно скачать без сети в формате списка.</p>
      ${retry}
      <div id="demo-preview"></div>
    </section>`,
    panel: null,
    details: [{
      kind: 'html', id: 'demo-preview', markup: JSON.stringify(collection.orderedIds),
      replace(slot) {
        const works = indexWorks(collection.works);
        const items = collection.orderedIds.map((id, index) => {
          const work = works.get(id)!;
          return { rank: index + 1, title: title(work), cover: work.coverUrl, year: Number(work.releaseDate?.slice(0, 4)) };
        });
        slot.innerHTML = `${renderButton({ label: 'Скачать PNG', variant: 'secondary', disabled: true })}
          <canvas aria-label="Демонстрационный рейтинг"></canvas>`;
        const canvas = slot.querySelector('canvas')!;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          slot.textContent = 'Браузер не поддерживает создание картинки.';
          return;
        }
        const boxes = drawTop(ctx, { layout: 'list', heading: 'Мой топ аниме', tag: '', author: '', items }, palettes[0]);
        const button = slot.querySelector('button')!;
        button.onclick = () => canvas.toBlob(blob => { if (blob && button.isConnected) downloadBlob('DocchiRank.png', blob); });
        void Promise.allSettled(items.map(async (item, index) => {
          if (!item.cover) return;
          const image = new Image();
          image.src = item.cover;
          await image.decode();
          if (!canvas.isConnected) return;
          const { x, y, w, h } = boxes[index]!;
          ctx.drawImage(image, x, y, w, h);
        })).then(() => { button.disabled = false; });
      },
    }],
  };
}
