import { expect, it } from 'vitest';
import { recentAnswers, sessionAnswers } from './checkpoint';
import type { ComparisonCheckpoint, SortingEvent } from './session';

it('учитывает свёрнутые ответы в прогнозе, но оставляет в истории только действующие недавние', () => {
  const checkpoint: ComparisonCheckpoint = {
    sequence: 1, restart: 0, comparisonCount: 1, answers: [[1, 'a', 'b', 'left']],
  };
  const event: SortingEvent = {
    id: 's:2', sequence: 2, type: 'answer', answer: 'right', leftId: 'b', rightId: 'c',
    targetEventId: null, affectedIds: [],
  };
  const answers = sessionAnswers({ sessionId: 's', checkpoint, history: [
    event,
    { ...event, id: 's:3', sequence: 3, type: 'revise', answer: 'tie', targetEventId: event.id },
    { ...event, id: 's:4', sequence: 4, type: 'answer', leftId: 'a', rightId: 'c' },
    { ...event, id: 's:5', sequence: 5, type: 'undo', answer: null, leftId: null, rightId: null, targetEventId: 's:4' },
  ] });
  expect(answers.map(event => event.answer)).toEqual(['left', 'tie']);
  expect(recentAnswers(answers, checkpoint).map(event => event.id)).toEqual(['s:2']);
});
