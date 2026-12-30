import { activeActions, comparisonActionCount, effectiveAnswers, isRelation } from './journal';
import type { Answer, ComparisonCheckpoint, SortingEvent, SortingSession } from './session';

/** Сворачивает старые действия в действующие отношения и последнюю точку перезапуска поиска. */
export function checkpointHistory(sessionId: string, previous: ComparisonCheckpoint | undefined, history: SortingEvent[], limit: number): {
  checkpoint: ComparisonCheckpoint;
  recent: SortingEvent[];
} {
  const dropped = history.slice(0, history.length - limit);
  const sequence = dropped.at(-1)!.sequence;
  const frozen = activeActions(history, previous?.sequence).filter(event => event.sequence <= sequence);
  const restart = frozen.filter(event => event.type === 'reuse' || event.type === 'revise').at(-1)?.sequence ?? previous?.restart ?? 0;
  const relations = effectiveAnswers(frozen, checkpointAnswers(sessionId, previous));
  return {
    checkpoint: {
      sequence, restart, comparisonCount: (previous?.comparisonCount ?? 0) + comparisonActionCount(dropped),
      answers: Array.from(relations.values(), event => [event.sequence, event.leftId!, event.rightId!, event.answer!]),
    },
    recent: history.slice(dropped.length),
  };
}

/** Восстанавливает отношения контрольного состояния без публичных записей журнала. */
export function checkpointAnswers(sessionId: string, checkpoint?: ComparisonCheckpoint): SortingEvent[] {
  return checkpoint?.answers.map(([sequence, leftId, rightId, answer]) => ({
    id: `${sessionId}:${sequence}`, sequence, type: 'answer', leftId, rightId, answer, targetEventId: null, affectedIds: [],
  })) ?? [];
}

/** Принимает контрольное состояние только с упорядоченными ссылками на известные тайтлы. */
export function readCheckpoint(value: ComparisonCheckpoint, ids: Set<string>): ComparisonCheckpoint {
  if (!value || !Number.isSafeInteger(value.sequence) || value.sequence < 1
    || !Number.isSafeInteger(value.restart) || value.restart < 0 || value.restart > value.sequence
    || !Number.isSafeInteger(value.comparisonCount) || value.comparisonCount < 0 || value.comparisonCount > value.sequence
    || !Array.isArray(value.answers)) throw new Error('Неверное контрольное состояние сравнения.');
  let last = 0;
  const answers: ComparisonCheckpoint['answers'] = [];
  for (const item of value.answers) {
    if (!Array.isArray(item) || item.length !== 4) throw new Error('Неверное отношение в контрольном состоянии.');
    const [sequence, left, right, answer] = item;
    if (!Number.isSafeInteger(sequence) || sequence <= last || sequence > value.sequence
      || !ids.has(left) || !ids.has(right) || left === right || !validAnswer(answer)) {
      throw new Error('Неверное отношение в контрольном состоянии.');
    }
    last = sequence;
    answers.push([sequence, left, right, answer]);
  }
  return { sequence: value.sequence, restart: value.restart, comparisonCount: value.comparisonCount, answers };
}

/** Проверяет последовательность и ссылки сохранённых действий после контрольного состояния. */
export function readRecentHistory(history: SortingEvent[], frozenThrough: number, sessionId: string, ids: Set<string>): SortingEvent[] {
  return history.map((event, index) => {
    const sequence = frozenThrough + index + 1;
    if (!event || !Number.isSafeInteger(sequence) || event.sequence !== sequence || event.id !== `${sessionId}:${sequence}`
      || !Array.isArray(event.affectedIds)) throw new Error('Нарушена нумерация журнала.');
    const { type, leftId, rightId, answer, targetEventId, affectedIds } = event;
    const priorId = (id: string | null): boolean => {
      if (typeof id !== 'string' || !id.startsWith(`${sessionId}:`)) return false;
      const number = Number(id.slice(sessionId.length + 1));
      return Number.isSafeInteger(number) && number > 0 && number < sequence && id === `${sessionId}:${number}`;
    };
    const pair = typeof leftId === 'string' && typeof rightId === 'string' && leftId !== rightId && ids.has(leftId) && ids.has(rightId);
    const valid = type === 'undo'
      ? leftId === null && rightId === null && answer === null && priorId(targetEventId) && !affectedIds.length
      : type === 'revise'
        ? pair && isRelation(answer) && priorId(targetEventId) && affectedIds.every(priorId)
          && new Set(affectedIds).size === affectedIds.length && !affectedIds.includes(targetEventId!)
        : (type === 'answer' || type === 'reuse') && pair && (isRelation(answer) || type === 'answer' && answer === 'skip')
          && targetEventId === null && !affectedIds.length;
    if (!valid) throw new Error('Некорректное событие журнала.');
    return { id: event.id, sequence, type, leftId, rightId, answer, targetEventId, affectedIds: [...affectedIds] };
  });
}

/** Включает решения из контрольной точки. История дополнительно ограничивает их через recentAnswers. */
export function sessionAnswers({ sessionId, history, checkpoint }: Pick<SortingSession, 'sessionId' | 'history' | 'checkpoint'>): SortingEvent[] {
  const active = activeActions(history, checkpoint?.sequence);
  return [...effectiveAnswers(active, checkpointAnswers(sessionId, checkpoint)).values()];
}

/** Отбирает только ответы, чей номер ещё входит в видимую часть журнала. */
export function recentAnswers(events: readonly SortingEvent[], checkpoint?: ComparisonCheckpoint): SortingEvent[] {
  return events.filter(event => event.sequence > (checkpoint?.sequence ?? 0));
}

/** Допускает отношения предпочтения и запомненные пропуски. */
function validAnswer(answer: Answer): boolean { return isRelation(answer) || answer === 'skip'; }
