import { COMPARISON_KEYS } from '../../config/interface';
import { canStartComparison } from '../../entities/collection/comparison';
import type { CollectionCommands } from '../../features/comparison/collection-commands';
import type { CommandResult } from '../../features/command-result';
import { GROUP_DISPLAYS } from '../../features/comparison/group-display';
import type { Answer } from '../../entities/sorting/session';
import type { AppNavigation, Screen } from '../navigation';
import type { ScreenPreferences } from '../state';

interface ComparisonContext {
  root: HTMLElement;
  state: ScreenPreferences['selection'];
  display: ScreenPreferences['comparison'];
  commands: Pick<CollectionCommands, 'collection' | 'view' | 'startComparison' | 'resumeComparison' | 'answer' | 'undo' | 'confirmRevision'>;
  navigation: AppNavigation;
  changeScreen(destination: Screen): boolean;
  navigate(destination: Screen): void;
  initializeResult(): boolean;
  saveSelection(): Promise<void>;
  render(focusHeading?: boolean): void;
}

export function comparisonController({ root, state, display, commands, navigation, changeScreen, navigate,
  initializeResult, saveSelection, render }: ComparisonContext) {
  const pressedAnswers = new Map<string, Element>();
  function click(target: HTMLElement): void {
    if (navigation.screen === 'selection') {
      if (target.dataset.action === 'start-comparison') startComparison();
      return;
    }
    if (target.dataset.action === 'revise-pair' && target.dataset.eventId) {
      if (navigation.openRevision(target.dataset.eventId)) render(true);
      return;
    }
    if (navigation.screen === 'result') {
      if (target.dataset.action === 'resume-comparison' && commands.view.sorting?.status !== 'complete') resumeComparison();
      if (target.dataset.action === 'reposition' && target.dataset.reviewId) startComparison(target.dataset.reviewId);
      return;
    }
    if (navigation.screen !== 'comparison') return;
    if (target.dataset.action === 'answer') {
      const answer = target.dataset.answer;
      if (isAnswer(answer) && (commands.view.comparisonRevision || commands.view.sorting?.current)) {
        runComparisonCommand(() => commands.answer(answer));
      }
      return;
    }
    if (target.dataset.action === 'undo-comparison' && !commands.view.comparisonRevision && commands.view.sorting?.canUndo) {
      runComparisonCommand(() => commands.undo());
      return;
    }
    if (target.dataset.action === 'cancel-revision' && commands.view.comparisonRevision) {
      navigation.cancelRevision();
      if (initializeResult()) void saveSelection();
      render(true);
      return;
    }
    if (target.dataset.action === 'confirm-revision' && commands.view.comparisonRevision && commands.view.comparisonConflict) {
      runComparisonCommand(() => commands.confirmRevision());
      return;
    }
  }

  function change(input: HTMLInputElement | HTMLSelectElement): void {
    if (input instanceof HTMLSelectElement) {
      const select = input;
      if (select.name === 'comparison-group-display' && navigation.screen === 'comparison') {
        if (!select.closest('dialog')) select.blur();
        const option = GROUP_DISPLAYS.find(item => item.key === select.value);
        if (option && option.key !== display.groupDisplay) {
          display.groupDisplay = option.key;
          render();
        }
      }
      return;
    }
    if (input.name === 'show-common-tags' && navigation.screen === 'comparison') {
      display.showCommonTags = input.checked;
      const inDialog = input.closest('dialog');
      render();
      inDialog?.querySelector<HTMLInputElement>('[name="show-common-tags"]')?.focus({ preventScroll: true });
      return;
    }
  }

  /** Открывает выбранный сценарий, сохраняя сессию и стартовые оценки вместе. */
  function startComparison(reviewId?: string): void {
    const collection = commands.collection;
    if (!collection || !reviewId && !canStartComparison(collection, state.scenario)) return;
    if (!reviewId && (state.scenario === 'resume' || state.scenario === 'tag' && collection.session?.progress.current)) {
      resumeComparison();
      return;
    }

    state.tagPickerOpen = false;
    const result = commands.startComparison(reviewId);
    if (result === 'none') return;
    if (result === 'data') {
      changeScreen(navigation.comparisonProgressScreen);
      void saveSelection();
    }
    render(true);
  }

  /** Возвращает к сравнению и применяет правки, сделанные на экране набора. */
  function resumeComparison(): void {
    const updated = navigation.screen === 'selection' ? commands.resumeComparison() : 'none';
    if (updated === 'data') {
      changeScreen(navigation.comparisonProgressScreen);
      void saveSelection();
    } else if (updated === 'none') navigate(navigation.screen === 'selection' ? navigation.comparisonProgressScreen : 'comparison');
    render(true);
  }

  /** Запоминает нажатие клавиши ответа и подтверждает выбор при отпускании. */
  function handleComparisonShortcut(event: Event): void {
    if (!root.isConnected) return;
    if (!(event instanceof KeyboardEvent)) return;

    const key = event.code || event.key;
    const released = event.type === 'keyup';
    const pressed = pressedAnswers.get(key);
    if (released) {
      pressedAnswers.delete(key);
      if (!pressed?.isConnected) return;
    }
    if (navigation.screen !== 'comparison' || event.defaultPrevented || event.isComposing
      || event.altKey || event.metaKey || event.shiftKey) return;

    const target = event.target;
    if (!(target instanceof Element) || (!root.contains(target) && target !== root.ownerDocument.body)) return;
    if (root.querySelector('.settings-dialog[open]') || target.closest('input:not([type="checkbox"]), textarea')
      || (target instanceof HTMLElement && target.isContentEditable)) return;
    const select = target.closest('select');
    if (select?.matches('[data-locale]')) return;
    if (select && globalThis.CSS?.supports('selector(select:open)') && select.matches(':open')) return;

    let shortcut = event.key === ' ' ? 'Space' : event.key;
    if (event.ctrlKey) {
      const undo = COMPARISON_KEYS.undo;
      shortcut = event.code === undo.code ? undo.key : `Control+${event.key.toUpperCase()}`;
      if (shortcut !== undo.key) return;
    }
    const button = Array.from(root.querySelectorAll<HTMLButtonElement>('button[data-action][aria-keyshortcuts]:not(:disabled)'))
      .find(button => button.getAttribute('aria-keyshortcuts') === shortcut && !button.closest('[hidden]'));
    if (!button) return;

    const answerScope = button.closest('[data-comparison-section]');
    if (released && answerScope !== pressed) return;
    event.preventDefault();
    if (event.repeat) return;
    select?.blur();
    if (!released && button.dataset.action === 'answer' && answerScope) {
      pressedAnswers.set(key, answerScope);
      return;
    }
    button.click();
  }

  /** Переводит фокус при переходе между сравнением, пересмотром и результатом. */
  function runComparisonCommand(command: () => CommandResult): void {
    const previousScreen = navigation.screen;
    const revision = commands.view.comparisonRevision;
    const result = command();
    if (result === 'none') return;
    if (result === 'data') {
      changeScreen(navigation.comparisonProgressScreen);
      void saveSelection();
    }
    render(previousScreen !== navigation.screen || revision !== commands.view.comparisonRevision);
    if (commands.view.comparisonConflict) root.querySelector<HTMLElement>('#conflict-heading')?.focus();
  }
  return { click, change, startComparison, shortcut: handleComparisonShortcut };
}

/** Допускает только ответы, поддерживаемые контрактом движка. */
function isAnswer(value: string | undefined): value is Answer {
  return value === 'left' || value === 'right' || value === 'tie' || value === 'skip';
}
