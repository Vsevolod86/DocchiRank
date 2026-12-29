import type { BackupPreview } from '../features/backup/collection-backups';
import { backupFeedback, importView, replaceBackupFeedback, resumeControls } from '../widgets/import/import-view';
import type { ImportViewOptions } from '../widgets/import/import-view';
import type { PageView } from './page-view';

/** Обновляет сохранения отдельно от формы, чтобы не пересоздавать поле выбранного файла. */
export function importPage(options: ImportViewOptions, backup: Readonly<BackupPreview>, icon: string): PageView {
  return {
    content: importView(options, icon),
    footer: '<p>DocchiRank объединяет японский вопрос <i lang="ja-Latn">docchi?</i> («что из двух?») и английское слово <i lang="en">rank</i> («место в рейтинге»).</p>',
    details: [
      {
        kind: 'html', id: 'resume-controls', markup: resumeControls(options),
        replace(slot, markup) {
          slot.innerHTML = markup;
          slot.closest('.resume-panel')!.classList.toggle('unavailable', options.collections.length === 0);
        },
      },
      { kind: 'html', id: 'backup-feedback', markup: backupFeedback(backup, options.collections), replace: replaceBackupFeedback },
    ],
    panel: null,
  };
}
