import { describe, expect, it, vi } from 'vitest';
import { SORTING_SETTINGS } from '../../config/sorting';
import { PairwiseSorterEngine } from './engine';
import { insertionQueue, insertionUpperBound, priorOrder } from './contracts';
import { Relations } from './relations';
import { storedSortingSession } from './session';
import type { Answer, EngineInput, Item } from './session';

/** Создаёт независимый пример без зависимости от предметных обложек и API. */
function item(value: number, score: number | null = null): Item {
  return { id: String(value), title: `Title ${value}`, userScore: score, communityScore: null };
}

/** Сравнивает числовые ранги; одинаковая корзина образует отдельную проверяемую ничью. */
function response(engine: PairwiseSorterEngine, tieSize = 1): Answer {
  const pair = engine.getView().current!;
  const a = Math.floor(Number(pair.leftId) / tieSize), b = Math.floor(Number(pair.rightId) / tieSize);
  return a === b ? 'tie' : a < b ? 'left' : 'right';
}

/** Завершает согласованную сессию с защитой теста от зацикливания. */
function complete(engine: PairwiseSorterEngine, tieSize = 1): void {
  for (let step = 0; engine.getView().current && step < 10000; step++) expect(engine.answer(response(engine, tieSize)).ok).toBe(true);
  expect(engine.getView().status).toBe('complete');
  const completed = engine.getView();
  expect(completed.directComparisonCount + completed.inferredComparisonCount).toBe(completed.comparisonTotal);
}

/** Перемешивает пример воспроизводимым генератором, а не Math.random. */
function shuffled(size: number, seed: number): number[] {
  const values = Array.from({ length: size }, (_, index) => index + 1);
  for (let i = size - 1; i > 0; i--) { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; const j = seed % (i + 1); [values[i], values[j]] = [values[j]!, values[i]!]; }
  return values;
}

describe('контракты и оценки вопросов', () => {
  it('не создаёт предпочтений из оценок, сохраняет стабильный априорный порядок и проверяет границы', () => {
    const a = { ...item(1, 7), communityScore: 9 };
    const b = { ...item(2, 7), communityScore: 8 };
    const c = { ...item(3, 7), communityScore: 9 };
    expect(priorOrder([b, a, c]).map(x => x.id)).toEqual(['1', '3', '2']);
    expect(new PairwiseSorterEngine({ known: [], pending: [a, c] }).getView().current).not.toBeNull();
    expect(() => new PairwiseSorterEngine({ known: [[item(1)]], pending: [item(1)] })).toThrow();
    expect(() => new PairwiseSorterEngine({ known: [], pending: [{ ...a, communityScore: NaN }] })).toThrow();
    expect(() => new PairwiseSorterEngine({ known: [[]], pending: [] })).toThrow();
    for (const pending of [[], [item(1)]]) expect(new PairwiseSorterEngine({ known: [], pending }).getView().status).toBe('complete');
    for (const knownSize of [0, 20]) {
      const engine = new PairwiseSorterEngine({ known: Array.from({ length: knownSize }, (_, i) => [item(i + 1)]), pending: shuffled(25, 17).filter(id => id > knownSize).map(id => item(id)) });
      complete(engine);
      expect(engine.getView().orderedGroups.flat()).toEqual(Array.from({ length: 25 }, (_, i) => String(i + 1)));
      const estimate = insertionUpperBound(knownSize, 25 - knownSize);
      expect(engine.getView().comparisonCount).toBeLessThanOrEqual(estimate);
    }
  });

  it('перемешивает малые наборы и сначала извлекает пять опор из очереди от 21 тайтла', () => {
    const works = Array.from({ length: 22 }, (_, index) => ({ ...item(index + 1), communityScore: 10 - index / 10 }));
    const shuffle = () => 0;

    expect(insertionQueue(works.slice(0, 20), shuffle)).toEqual([...works.slice(1, 20), works[0]!].map(work => work.id));
    expect(insertionQueue(works.slice(0, 21), shuffle).slice(0, 5)).toEqual(['3', '6', '9', '12', '15']);
    const queue = insertionQueue(works, shuffle);
    expect(queue.slice(0, 5)).toEqual(['4', '7', '10', '13', '16']);
    expect(queue.slice(5)).toEqual(['2', '3', '5', '6', '8', '9', '11', '12', '14', '15', '17', '18', '19', '20', '21', '22', '1']);

    const mixed = works.slice(0, 21);
    mixed[20] = { ...mixed[20]!, userScore: 10 };
    expect(insertionQueue(mixed, shuffle).slice(0, 5)).toEqual(['3', '21', '8', '11', '14']);
  });

  it('восстанавливает стартовые группы сохранённой сессии и сохраняет их при правке набора', () => {
    const pending = [1, 2, 3, 4, 5].map(id => item(id));
    const ids = pending.map(work => work.id);
    const engine = new PairwiseSorterEngine({ known: [], pending: ids, queue: ids, pendingGroups: [['2', '1'], ['4', '3']] });
    expect(engine.getState().history).toEqual([]);
    expect(engine.getView().comparisonTotal).toBe(8);
    expect(engine.getView().remainingEstimate).toBeLessThan(
      new PairwiseSorterEngine({ known: [], pending }).getView().remainingEstimate,
    );
    const adjusted = engine.withPending([item(1), item(3), item(4), item(5)]);
    expect(adjusted.getState().input.pendingGroups).toEqual([['4', '3']]);

    complete(engine);
    expect(engine.getView().orderedGroups).toEqual([['1', '2'], ['3', '4'], ['5']]);
    const restored = PairwiseSorterEngine.restore(engine.getState());
    expect(restored.getView()).toEqual(engine.getView());
  });

  it('выводит транзитивность, отделяет прямые ответы и отклоняет ничью через строгий путь', () => {
    const graph = new Relations({ known: [], pending: ['1', '2', '3'] });
    graph.add({ leftId: '1', rightId: '2', answer: 'left', eventId: 'a' });
    graph.add({ leftId: '2', rightId: '3', answer: 'left', eventId: 'b' });
    expect(graph.compare('1', '3')).toBe('left');
    expect(() => graph.add({ leftId: '1', rightId: '3', answer: 'tie', eventId: 'c' })).toThrow();
    expect(graph.members('1')).toEqual(['1']);
    expect(graph.compare('1', '3')).toBe('left');
  });
});

describe('сортировка вставками', () => {
  it('сразу после первой пары переходит к двоичному поиску с приоритетом франшизы', () => {
    const known = Array.from({ length: 10 }, (_, index) => [item(index + 1)]);
    known[0]!.push({ ...item(20), communityScore: 8.9, franchise: 'series' });
    known[1] = [{ ...item(2), communityScore: 9 }];
    known[5] = [{ ...item(6), communityScore: 8.4, franchise: 'series' }];
    known[7] = [{ ...item(8), communityScore: 8.1, franchise: 'series' }];
    const candidate = { ...item(90), communityScore: 9, franchise: 'series' };
    const engine = new PairwiseSorterEngine({ known, pending: [candidate] });

    expect(engine.getView().current).toEqual({ leftId: '90', rightId: '20' });
    const standalone = new PairwiseSorterEngine({ known, pending: [{ ...candidate, franchise: 'other' }] });
    expect(standalone.getView().current).toEqual({ leftId: '90', rightId: '2' });

    expect(engine.answer('right').ok).toBe(true);

    const state = engine.getState();
    expect(state.progress.position.phase).toBe('binary');
    expect(state.progress.current?.rightId).toBe('8');
    const restored = PairwiseSorterEngine.restore(storedSortingSession(state));
    expect(restored.getState()).toEqual(state);
    expect(restored.answer('left').ok).toBe(true);
    expect(restored.getView().current?.rightId).toBe('6');
    expect(restored.answer('right').ok).toBe(true);
    expect(restored.getView().current?.rightId).toBe('7');
  });
  it('использует взвешенную оценку, ограничивает первую пару и смещает только первую обычную пробу', () => {
    const known = Array.from({ length: 10 }, (_, index) => [{ ...item(index + 1), communityScore: 6 }]);
    known[4] = [{ ...item(5, 3), communityScore: 8.8 }];
    known[9] = [{ ...item(10, 8), communityScore: 8.7 }];
    const engine = new PairwiseSorterEngine({ known, pending: [{ ...item(90, 8), communityScore: 8.8 }] });

    expect(engine.getView().current?.rightId).toBe('8');
    expect(engine.answer('left').ok).toBe(true);
    expect(engine.getView().current?.rightId).toBe('5');
    expect(engine.answer('right').ok).toBe(true);
    expect(engine.getView().current?.rightId).toBe('7');
  });

  it.each([
    { size: 9, knownCount: 24, edgeId: 5, expectedId: '6' },
    { size: 10, knownCount: 27, edgeId: 6, expectedId: '6' },
    { size: 11, knownCount: 29, edgeId: 6, expectedId: '6' },
    { size: 16, knownCount: 41, edgeId: 8, expectedId: '8' },
    { size: 25, knownCount: 64, edgeId: 12, expectedId: '12' },
  ])('выбирает опору внутри симметричного окна при интервале $size', ({ size, knownCount, edgeId, expectedId }) => {
    const known = Array.from({ length: knownCount }, (_, index) => [item(index + 1)]);
    known[edgeId - 1]![0]!.genreIds = ['action', 'drama', 'other'];
    known[edgeId - 2]![0]!.genreIds = ['action', 'drama'];
    const pending = [{ ...item(90), genreIds: ['action', 'drama'] }];
    const engine = new PairwiseSorterEngine({ known, pending, initialOpponents: { '90': '1' } });

    expect(engine.getView().current?.rightId).toBe('1');
    expect(engine.answer('right').ok).toBe(true);
    expect(engine.getView().current?.rightId).toBe(String(size + 2));
    expect(engine.answer('left').ok).toBe(true);
    expect(engine.getView().current?.rightId).toBe(expectedId);
  });

  it('выбирает участника группы по доле совпавших жанров и восстанавливает этот выбор', () => {
    const known = Array.from({ length: 27 }, (_, index) => [item(index + 1)]);
    const genres = ['action'];
    known[5]!.push({ ...item(100), genreIds: genres });
    known[6]![0]!.genreIds = ['action', 'drama', 'other', 'sports', 'music'];
    const pending = [{ ...item(90), genreIds: ['action', 'drama', 'action'] }];
    const input = { known, pending, initialOpponents: { '90': '1' } };
    const engine = new PairwiseSorterEngine(input);
    const old = new PairwiseSorterEngine(input, { algorithmVersion: 5 });

    genres[0] = 'comedy';
    for (const sorter of [engine, old]) {
      expect(sorter.answer('right').ok).toBe(true);
      expect(sorter.answer('left').ok).toBe(true);
    }
    const snapshot = engine.getState();
    expect(snapshot.input.hints?.['90']?.[2]).toEqual(['action', 'drama']);
    expect(engine.getView().current?.rightId).toBe('100');
    expect(engine.getView().currentGroups?.right).toEqual(['6', '100']);
    expect(old.getView().current?.rightId).toBe('7');
    expect(PairwiseSorterEngine.restore(storedSortingSession(snapshot)).getState()).toEqual(snapshot);
    expect(PairwiseSorterEngine.restore(storedSortingSession(old.getState())).getView()).toEqual(old.getView());
    expect(engine.answer('tie').ok).toBe(true);
    expect(engine.getView().orderedGroups[5]).toEqual(['6', '100', '90']);
  });

  it('по жанрам уточняет и первую опору по оценке, и смещённую 40%-ную пробу', () => {
    const known = Array.from({ length: 64 }, (_, index) => [item(index + 1)]);
    known[19]![0]!.userScore = 9;
    known[21]![0]!.genreIds = ['action'];
    known[40]![0]!.genreIds = ['action'];
    const pending = [{ ...item(90, 9), genreIds: ['action'] }];
    const engine = new PairwiseSorterEngine({ known, pending });

    expect(engine.getView().current?.rightId).toBe('22');
    expect(engine.answer('right').ok).toBe(true);
    expect(engine.getView().current?.rightId).toBe('41');
  });

  it('сохраняет обе опоры по франшизе при наличии соседей с совпадающими жанрами', () => {
    const known = Array.from({ length: 64 }, (_, index) => [item(index + 1)]);
    known[19] = [{ ...item(20, 9), franchise: 'series' }];
    known[29] = [{ ...item(30, 6), franchise: 'series' }];
    known[20]![0]!.genreIds = ['action'];
    known[28]![0]!.genreIds = ['action'];
    const pending = [{ ...item(90, 9), franchise: 'series', genreIds: ['action'] }];
    const engine = new PairwiseSorterEngine({ known, pending });

    expect(engine.getView().current?.rightId).toBe('20');
    expect(engine.answer('right').ok).toBe(true);
    expect(engine.getView().current?.rightId).toBe('30');
  });

  it('воспроизводит журнал версии 3 с исходной подсказкой и обычной серединой', () => {
    const known = Array.from({ length: 10 }, (_, index) => [{ ...item(index + 1), communityScore: 10 - index }]);
    const old = new PairwiseSorterEngine({ known, pending: [{ ...item(90, 9), communityScore: 1 }] }, { algorithmVersion: 3 });

    expect(old.getView().current?.rightId).toBe('10');
    expect(old.answer('left').ok).toBe(true);
    const snapshot = old.getState();
    expect(snapshot.progress.current?.rightId).toBe('5');
    const restored = PairwiseSorterEngine.restore(storedSortingSession(snapshot));
    expect(restored.getState()).toEqual(snapshot);
    expect(restored.undo().ok).toBe(true);
    expect(restored.getView().current?.rightId).toBe('10');
  });

  it('уточняет прогноз после каждых 25 прямых ответов и восстанавливает его из журнала', () => {
    const pending = shuffled(150, 17).map(value => ({ ...item(value), franchise: `series-${value % 20}` }));
    const engine = new PairwiseSorterEngine({ known: [], pending }, { random: () => .99 });
    const forecast = () => {
      const view = engine.getView();
      return view.directComparisonCount + view.remainingEstimate;
    };
    const initial = forecast();
    for (let answered = 0; answered < 24; answered++) expect(engine.answer(response(engine)).ok).toBe(true);
    expect(forecast()).toBe(initial);
    expect(engine.answer('skip').ok).toBe(true);
    expect(forecast()).toBe(initial);

    expect(engine.answer(response(engine)).ok).toBe(true);
    const firstUpdate = forecast();
    expect(firstUpdate).not.toBe(initial);
    for (let answered = 25; answered < 49; answered++) expect(engine.answer(response(engine)).ok).toBe(true);
    expect(forecast()).toBe(firstUpdate);

    expect(engine.answer(response(engine)).ok).toBe(true);
    const secondUpdate = forecast();
    expect(secondUpdate).not.toBe(firstUpdate);
    expect(engine.answer(response(engine)).ok).toBe(true);
    expect(forecast()).toBe(secondUpdate);

    const restored = PairwiseSorterEngine.restore(engine.getState());
    expect(restored.getView().remainingEstimate).toBe(engine.getView().remainingEstimate);
    engine.undo();
    engine.undo();
    expect(forecast()).toBe(firstUpdate);
  });

  it('считает все транзитивные следствия обычных ответов, даже если алгоритм их не запрашивал', () => {
    const pending = [1, 2, 3, 4].map(value => ({ ...item(value), communityScore: 10 - value }));
    const engine = new PairwiseSorterEngine({ known: [], pending }, { random: () => .99 });
    engine.answer(response(engine));
    expect(engine.getView().inferredComparisonCount).toBe(0);
    engine.answer(response(engine));
    expect(engine.getView().inferredComparisonCount).toBe(1);
    engine.answer(response(engine));
    expect(engine.getView().inferredComparisonCount).toBe(3);
    expect(engine.getView().status).toBe('complete');
    expect(PairwiseSorterEngine.restore(engine.getState()).getView().inferredComparisonCount).toBe(3);
    engine.undo();
    expect(engine.getView().inferredComparisonCount).toBe(1);
  });

  it('откладывает после пропуска единственной опоры и восстанавливает очередь через undo и JSON', () => {
    const engine = new PairwiseSorterEngine({ known: [], pending: [3, 1, 2].map(value => item(value)) }, { random: () => .99 });
    const before = engine.getState().progress;
    const upper = engine.getView().comparisonUpperBound;
    expect(before.current).toEqual({ leftId: '1', rightId: '3' });
    expect(engine.getView().canSkip).toBe(true);
    expect(engine.answer('skip').ok).toBe(true);
    expect(engine.getView().current).toEqual({ leftId: '2', rightId: '3' });
    expect(new Set([...engine.getView().orderedGroups.flat(), ...engine.getView().pendingIds])).toEqual(new Set(['1', '2', '3']));
    expect(engine.getView().comparisonCount).toBe(0);
    engine.undo();
    expect(engine.getState().progress).toEqual(before);
    engine.answer('skip');
    const restored = PairwiseSorterEngine.restore(JSON.parse(JSON.stringify(engine.getState())));
    expect(restored.getState()).toEqual(engine.getState());
    while (engine.getView().current) {
      const answer = response(engine);
      engine.answer(answer); restored.answer(answer);
      expect(restored.getState()).toEqual(engine.getState());
      expect(engine.getView().comparisonUpperBound).toBe(upper);
    }
    expect(engine.getView().orderedGroups.flat()).toEqual(['1', '2', '3']);
  });

  it('после полного круга пропусков возвращает нужную пару, а транзитивные ответы считает без повторного чтения прямых', () => {
    const input = { known: [], pending: [3, 1, 2].map(value => item(value)) };
    const cycle = new PairwiseSorterEngine(input, { random: () => .99, algorithmVersion: 4 });
    const first = cycle.getView().current;
    cycle.answer('skip'); cycle.answer('skip'); cycle.answer('skip');
    expect(cycle.getView().current).toEqual(first);
    expect(cycle.getView().comparisonCount).toBe(0);
    expect(PairwiseSorterEngine.restore(cycle.getState()).getState()).toEqual(cycle.getState());

    const engine = new PairwiseSorterEngine(input, { random: () => .99, algorithmVersion: 4 });
    engine.answer('skip');
    engine.answer(response(engine));
    engine.answer(response(engine));
    expect(engine.getView().status).toBe('complete');
    expect(engine.getView().comparisonCount).toBe(2);
    expect(engine.getView().inferredComparisonCount).toBe(1);
    expect(engine.getView().orderedGroups.flat()).toEqual(['1', '2', '3']);
    expect(PairwiseSorterEngine.restore(engine.getState()).getView().inferredComparisonCount).toBe(1);
    engine.undo();
    expect(engine.getView().inferredComparisonCount).toBe(0);
    engine.answer(response(engine));
    expect(engine.getView().inferredComparisonCount).toBe(1);
  });

  it('после трёх пропусков с соседними опорами вставляет следующий тайтл и восстанавливает очередь из JSON', () => {
    const engine = new PairwiseSorterEngine({
      known: [10, 20, 30, 40, 50].map(value => [item(value)]),
      pending: [item(35), item(32)],
      initialOpponents: { '35': '30' },
    }, { random: () => .99 });
    for (const opponent of ['30', '20', '40']) {
      expect(engine.getView().current).toEqual({ leftId: '35', rightId: opponent });
      expect(engine.answer('skip').ok).toBe(true);
    }
    expect(engine.getView().current?.leftId).toBe('32');
    const saved = engine.getState(2);
    const restored = PairwiseSorterEngine.restore(JSON.parse(JSON.stringify(storedSortingSession(saved))));
    expect(restored.getView().current).toEqual(engine.getView().current);
    expect(restored.undo().ok).toBe(true);
    expect(restored.getView().current).toEqual({ leftId: '35', rightId: '40' });
    expect(restored.answer('skip').ok).toBe(true);
    complete(restored);
    expect(restored.getView().orderedGroups.flat()).toEqual(['10', '20', '30', '32', '35', '40', '50']);
  });

  it('откладывает после второго пропуска, если опоры закончились, и продолжает внутри доказанных границ', () => {
    let engine = new PairwiseSorterEngine({
      known: [10, 20, 30, 40, 50, 60, 70].map(value => [item(value)]),
      pending: [item(45), item(43)],
      initialOpponents: { '45': '20' },
    }, { random: () => .99 });
    expect(engine.getView().current?.rightId).toBe('20');
    expect(engine.answer('right').ok).toBe(true);
    expect(engine.getView().current?.rightId).toBe('50');
    expect(engine.answer('left').ok).toBe(true);
    for (const opponent of ['40', '30']) {
      expect(engine.getView().current).toEqual({ leftId: '45', rightId: opponent });
      expect(engine.answer('skip').ok).toBe(true);
    }
    expect(engine.getView().current?.leftId).toBe('43');
    engine = PairwiseSorterEngine.restore(storedSortingSession(engine.getState(1)));
    for (let step = 0; engine.getView().current?.leftId === '43' && step < 7; step++) {
      expect(engine.answer(response(engine)).ok).toBe(true);
    }
    const progress = engine.getState().progress;
    expect(progress.current?.leftId).toBe('45');
    expect(progress.orderedIds.slice(progress.position.lower, progress.position.upper)).toEqual(['30', '40', '43']);
    complete(engine);
    expect(engine.getView().orderedGroups.flat()).toEqual(['10', '20', '30', '40', '43', '45', '50', '60', '70']);
  });

  it('после трёх пропусков последнего тайтла продолжает показывать его с доступными опорами', () => {
    const engine = new PairwiseSorterEngine({
      known: [10, 20, 30, 40].map(value => [item(value)]),
      pending: [item(25)],
      initialOpponents: { '25': '20' },
    });
    for (const opponent of ['20', '10', '30']) {
      expect(engine.getView().current).toEqual({ leftId: '25', rightId: opponent });
      expect(engine.answer('skip').ok).toBe(true);
    }
    expect(engine.getView().current).toEqual({ leftId: '25', rightId: '40' });
    expect(engine.getView().canSkip).toBe(false);
    expect(engine.answer('skip').ok).toBe(false);
    complete(engine);
  });

  it('не записывает бессмысленный пропуск единственной неизвестной пары', () => {
    const engine = new PairwiseSorterEngine({ known: [], pending: [2, 1].map(value => item(value)) });
    const before = engine.getState();
    expect(engine.getView().canSkip).toBe(false);
    expect(engine.answer('skip').ok).toBe(false);
    expect(engine.getState()).toEqual(before);
    engine.answer('tie');
    expect(engine.getView().orderedGroups).toEqual([['2', '1']]);
  });

  it('сочетает пропуски, ничьи и отмены с сохранением K и продолжением после каждого шага', () => {
    const known = [2, 6, 10];
    let engine = new PairwiseSorterEngine({
      known: known.map(value => [item(value)]),
      pending: shuffled(13, 81).filter(value => !known.includes(value)).map(value => item(value)),
    });
    for (let step = 0; engine.getView().current && step < 300; step++) {
      const before = engine.getState().progress;
      const answer = step % 4 === 0 && engine.getView().canSkip ? 'skip' : response(engine, 3);
      expect(engine.answer(answer).ok).toBe(true);
      if (step % 7 === 0) {
        engine.undo();
        expect(engine.getState().progress).toEqual(before);
        expect(engine.answer(answer).ok).toBe(true);
      }
      engine = PairwiseSorterEngine.restore(JSON.parse(JSON.stringify(engine.getState())));
    }
    expect(engine.getView().status).toBe('complete');
    const groups = engine.getView().orderedGroups;
    expect(new Set(groups.flat())).toEqual(new Set(Array.from({ length: 13 }, (_, i) => String(i + 1))));
    expect(groups.flat().filter(id => known.includes(Number(id)))).toEqual(known.map(String));
    expect(groups.map(group => Math.floor(Number(group[0]) / 3))).toEqual([0, 1, 2, 3, 4]);
    expect(groups.every(group => group.every(id => Math.floor(Number(id) / 3) === Math.floor(Number(group[0]) / 3)))).toBe(true);
    const beforeRevision = engine.getState().progress;
    const decision = engine.getView().activeAnswers.find(event => event.answer === 'left' || event.answer === 'right')!;
    expect(engine.revise(decision.id, 'tie', true).ok).toBe(true);
    expect(PairwiseSorterEngine.restore(engine.getState()).getState()).toEqual(engine.getState());
    engine.undo();
    expect(engine.getState().progress).toEqual(beforeRevision);
  });

  it('упорядочивает воспроизводимые случайные данные, сохраняет K и укладывается в верхнюю оценку', () => {
    for (const size of [0, 1, 2, 5, 17, 50]) for (const knownSize of [0, Math.floor(size / 2), size]) for (const seed of [3, 17, 81]) {
      const input: EngineInput = {
        known: Array.from({ length: knownSize }, (_, i) => [item(i + 1)]),
        pending: shuffled(size, seed).filter(x => x > knownSize).map(x => item(x, 11 - ((x * 7) % 10 + 1))),
      };
      const engine = new PairwiseSorterEngine(input, { sessionId: 'test' });
      complete(engine);
      expect(engine.getView().orderedGroups.flat()).toEqual(Array.from({ length: size }, (_, i) => String(i + 1)));
      expect(engine.getView().comparisonCount).toBeLessThanOrEqual(insertionUpperBound(knownSize, size - knownSize));
      expect(PairwiseSorterEngine.restore(JSON.parse(JSON.stringify(engine.getState()))).getState()).toEqual(engine.getState());
    }
  });

  it('точно отменяет и восстанавливает каждый шаг, включая первую пробу и двоичный поиск', () => {
    const input: EngineInput = { known: [[item(2)], [item(5)], [item(9)], [item(13)]], pending: [15, 1, 12, 3, 10, 4, 11, 6, 8, 7].map(x => item(x)) };
    const engine = new PairwiseSorterEngine(input);
    const phases = new Set<string>();
    while (engine.getView().current) {
      const before = engine.getState().progress;
      phases.add(before.position.phase);
      const answer = response(engine);
      engine.answer(answer);
      const after = engine.getState().progress;
      engine.undo();
      expect(engine.getState().progress).toEqual(before);
      const restored = PairwiseSorterEngine.restore(engine.getState());
      expect(restored.getState()).toEqual(engine.getState());
      engine.answer(answer); restored.answer(answer);
      expect(engine.getState()).toEqual(restored.getState());
      expect(engine.getState().progress).toEqual(after);
    }
    expect(phases).toEqual(new Set(['hint', 'binary']));
    expect(engine.getState().history.some(x => x.type === 'undo')).toBe(true);
  });

});

it('не считает готовую базу новыми выводами и пересчитывает равенства и новые связи классов', () => {
  const engine = new PairwiseSorterEngine({ known: [[item(1)], [item(2)], [item(3)]], pending: [item(4)] });
  expect(engine.getView().inferredComparisonCount).toBe(0);
  engine.answer('left');
  expect(engine.getView().inferredComparisonCount).toBe(2);
  engine.undo();
  expect(engine.getView().inferredComparisonCount).toBe(0);

  const ties = new PairwiseSorterEngine({ known: [], pending: [1, 2, 3, 4].map(value => item(value)) });
  while (ties.getView().current) ties.answer('tie');
  expect(ties.getView().inferredComparisonCount).toBe(3);

  const graph = new Relations({ known: [], pending: ['1', '2', '3', '4'] });
  graph.add({ leftId: '1', rightId: '2', answer: 'left', eventId: 'a' });
  graph.add({ leftId: '3', rightId: '4', answer: 'left', eventId: 'b' });
  expect(graph.countKnownPairs()).toBe(2);
  graph.add({ leftId: '2', rightId: '3', answer: 'left', eventId: 'c' });
  expect(graph.countKnownPairs()).toBe(6);
});

describe('журнал и пересмотр', () => {
  it('сохраняет пару, прогресс и недавнюю отмену после сворачивания журнала', () => {
    const input = { known: [], pending: shuffled(42, 42).map(value => item(value)) };
    const options = { sessionId: 'checkpoint', random: () => .99 };
    const full = new PairwiseSorterEngine(input, options);
    let compacted = new PairwiseSorterEngine(input, options);
    const limit = SORTING_SETTINGS.historyLimit;
    expect(() => compacted.getState(limit + 1)).toThrow(/предел журнала/);
    for (let step = 0; step < limit * 3; step += 1) {
      const view = full.getView();
      const answer = step % 17 === 0 && view.canSkip ? 'skip' : response(full, 2);
      expect(compacted.getView().current).toEqual(view.current);
      expect(compacted.answer(answer)).toEqual(full.answer(answer));
      if (step === 26) {
        const latest = view.activeAnswers.filter(event => event.answer !== 'skip').at(-1)!;
        expect(full.revise(latest.id, latest.answer!)).toEqual({ ok: true });
        expect(compacted.revise(latest.id, latest.answer!)).toEqual({ ok: true });
      }
      if (step % 11 === 0) expect(compacted.undo()).toEqual(full.undo());
      const saved = compacted.getState();
      expect(saved.history.length).toBeLessThanOrEqual(limit);
      const expected = full.getView();
      expect(saved.progress).toMatchObject({
        current: expected.current,
        orderedGroups: expected.orderedGroups,
        pendingIds: expected.pendingIds,
        comparisonCount: expected.directComparisonCount,
      });
      compacted = PairwiseSorterEngine.restore(JSON.parse(JSON.stringify(storedSortingSession(saved))));
      expect(compacted.getState().progress).toEqual(saved.progress);
      expect(compacted.getView().comparisonCount).toBe(full.getView().comparisonCount);
    }
    expect(compacted.getState().history).toHaveLength(limit);
    expect(compacted.getView().activeAnswers.length).toBeLessThanOrEqual(limit);
    const revisedInput = input.pending.slice(1);
    const random = vi.spyOn(Math, 'random').mockReturnValue(.99);
    const reused = compacted.withPending(revisedInput);
    const reference = full.withPending(revisedInput);
    random.mockRestore();
    expect(reused.getView().current).toEqual(reference.getView().current);
    expect(reused.answer(response(reference, 2)).ok).toBe(true);
    const savedWithReuse = reused.getState();
    expect(savedWithReuse.history.slice(-2).map(event => event.type)).toEqual(['reuse', 'answer']);
    expect(PairwiseSorterEngine.restore(storedSortingSession(savedWithReuse)).getState()).toEqual(savedWithReuse);
    complete(full, 2);
    complete(compacted, 2);
    expect(compacted.getView().orderedGroups).toEqual(full.getView().orderedGroups);
  });
  it('валидирует изменённый кэшированный снимок и не разделяет его изменяемую память с копией', () => {
    const engine = new PairwiseSorterEngine({ known: [], pending: [3, 1, 2].map(value => item(value)) });
    engine.answer('left');
    const state = engine.getState();
    const copy = PairwiseSorterEngine.copyValidatedState(state);
    copy.history[0]!.affectedIds.push('changed');
    expect(PairwiseSorterEngine.copyValidatedState(state)).toEqual(state);
    const damaged = structuredClone(state);
    damaged.progress.comparisonCount++;
    expect(() => PairwiseSorterEngine.copyValidatedState(damaged)).toThrow();
    const extra = structuredClone(state);
    Object.defineProperty(extra.history, 'toJSON', { value: () => [] });
    expect(() => PairwiseSorterEngine.copyValidatedState(extra)).toThrow();
  });

  it('не разделяет изменяемые события и параметры между представлением, снимком и живым движком', () => {
    const engine = new PairwiseSorterEngine({ known: [], pending: [3, 1, 2].map(value => item(value)) });
    engine.answer('left');
    const original = engine.getState();
    const view = engine.getView();
    view.activeAnswers[0]!.affectedIds.push('foreign');
    view.activeAnswers[0]!.answer = 'right';
    const snapshot = engine.getState();
    snapshot.history[0]!.affectedIds.push('foreign');
    snapshot.input.pending[0] = 'changed';
    snapshot.input.queue.reverse();
    expect(engine.getState()).toEqual(original);
    const countBeforeUndo = engine.getView().comparisonCount;
    engine.undo();
    expect(engine.getView().comparisonCount).toBe(countBeforeUndo);
    expect(engine.getView().directComparisonCount).toBe(0);
    expect(engine.getState().progress.comparisonCount).toBe(0);
  });

  it('сохраняет историю при исправлении, обнаруживает конфликт и отменяет изменение целиком', () => {
    const engine = new PairwiseSorterEngine({ known: [], pending: [4, 1, 3, 2].map(value => item(value)) }, { random: () => .99 });
    complete(engine);
    const before = engine.getState().progress;
    const first = engine.getView().activeAnswers[0]!;
    const result = engine.revise(first.id, 'tie');
    expect(result.ok).toBe(false);
    expect(result.conflict!.eventIds.length).toBeGreaterThan(0);
    expect(engine.getState().progress).toEqual(before);
    expect(engine.revise(first.id, 'tie', true).ok).toBe(true);
    engine.undo();
    expect(engine.getState().progress).toEqual(before);
    expect(engine.getState().history.some(event => event.type === 'revise')).toBe(true);
    expect(PairwiseSorterEngine.restore(engine.getState()).getState()).toEqual(engine.getState());
    const damaged = engine.getState(); damaged.progress.comparisonCount++;
    expect(() => PairwiseSorterEngine.restore(damaged)).toThrow();
    const duplicate = engine.getState(); duplicate.history[1]!.id = duplicate.history[0]!.id;
    expect(() => PairwiseSorterEngine.restore(duplicate)).toThrow();
    expect(engine.revise(first.id, 'tie', true).ok).toBe(true);
    complete(engine);
  });
});
