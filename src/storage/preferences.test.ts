import { expect, it, vi } from 'vitest';
import { Preferences } from './preferences';

it('отбрасывает неизвестные значения и повреждённые или не объектные настройки', () => {
  const values = ['other', 'dark', '{', '[]', 'null', '{"format":"png"}'];
  const settings = new Preferences({ getItem: () => values.shift() ?? null, setItem: vi.fn() });
  expect(settings.choice('theme', ['dark', 'light'], 'light')).toBe('light');
  expect(settings.choice('theme', ['dark', 'light'], 'light')).toBe('dark');
  for (let i = 0; i < 3; i++) expect(settings.options('download')).toEqual({});
  expect(settings.options('download')).toEqual({ format: 'png' });
});

it('сохраняет выбор в памяти при отказе чтения и записи, возвращается к хранилищу после успешной записи', () => {
  const fail = () => { throw new Error('Недоступно'); };
  const storage = { getItem: vi.fn<Storage['getItem']>(fail), setItem: vi.fn<Storage['setItem']>(fail) };
  const settings = new Preferences(storage);
  expect(settings.seen('hint')).toBe(false);
  settings.write('hint', '1');
  storage.getItem.mockReturnValue(null);
  expect(settings.seen('hint')).toBe(true);
  storage.setItem.mockImplementation(() => {});
  settings.write('hint', '1');
  expect(settings.seen('hint')).toBe(false);
});
