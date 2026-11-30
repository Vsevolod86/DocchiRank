import type { Relation } from './relations';
import type { Answer, SortingEvent } from './session';

/** Восстанавливает действующие действия, проверяя последовательность отмен. */
export function activeActions(history: readonly SortingEvent[], frozenThrough = 0): SortingEvent[] {
  const active: SortingEvent[] = [];
  for (const event of history) {
    if (event.type === 'undo') {
      if (active.at(-1)?.id === event.targetEventId) active.pop();
      else if (active.length || !frozenThrough || !event.targetEventId
        || Number(event.targetEventId.slice(event.targetEventId.lastIndexOf(':') + 1)) > frozenThrough) {
        throw new Error('Отмена не соответствует последнему действию.');
      }
    } else active.push(event);
  }
  return active;
}

/** Собирает ответы с учётом пересмотров и снятых при конфликте решений. */
export function effectiveAnswers(active: readonly SortingEvent[], base: readonly SortingEvent[] = []): Map<string, SortingEvent> {
  const effective = new Map(base.map(event => [event.id, event]));
  for (const event of active) {
    if (event.type === 'answer' || event.type === 'reuse') effective.set(event.id, { ...event });
    if (event.type === 'revise') {
      const original = effective.get(event.targetEventId!);
      if (!original || !isRelation(original.answer)) throw new Error('Не найден ответ для пересмотра.');
      effective.set(original.id, { ...original, answer: event.answer });
      event.affectedIds.forEach(id => effective.delete(id));
    }
  }
  return effective;
}

/** Считает прямые сравнения и пересмотры, включая позже отменённые действия. */
export function comparisonActionCount(history: readonly SortingEvent[]): number {
  return history.filter(event => event.type === 'revise' || (event.type === 'answer' || event.type === 'reuse') && isRelation(event.answer)).length;
}

/** Отличает отношение предпочтения от действий, не сравнивающих тайтлы. */
export function isRelation(answer: Answer | null): answer is Relation {
  return answer === 'left' || answer === 'right' || answer === 'tie';
}
