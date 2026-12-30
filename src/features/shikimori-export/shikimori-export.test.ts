import { expect, it, vi } from 'vitest';
import { ShikimoriExport, type ExportSource } from './shikimori-export';

const ranking = { media: 'anime' as const, works: [], orderedIds: ['1'] };
const grades = new Map([['1', 9 as const]]);
const tag = { name: 'Drama', id: '2' };
const text = 'Мой отзыв\nDocchiRank: 7;';
const original = JSON.stringify([{
    target_id: 1, target_type: 'Anime', target_title: 'Test', score: 3,
    status: 'completed', rewatches: 1, episodes: 12, text,
}]);

function makeSource() {
    return {
        lookupProfile: vi.fn<ExportSource['lookupProfile']>().mockResolvedValue({
            id: '1', nickname: 'User', source: 'shikimori', url: null,
        }),
        loadExport: vi.fn<ExportSource['loadExport']>().mockResolvedValue(original),
    };
}

it('сохраняет ручной файл при позднем ответе автозагрузки и пересчитывает места из оригинала', async () => {
    const source = makeSource();
    let finish!: (contents: string) => void;
    source.loadExport.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    const operation = new ShikimoriExport(ranking, grades, source, vi.fn());
    const verify = operation.verify('User');
    await vi.waitFor(() => expect(source.loadExport).toHaveBeenCalledOnce());
    await operation.selectFile('manual.json', async () => original);
    expect(source.loadExport.mock.calls[0]?.[2]?.signal?.aborted).toBe(true);
    finish('[]');
    await verify;
    expect(operation.prepared?.filename).toBe('manual.json');
    const row = () => JSON.parse(operation.prepared!.result.text)[0];
    expect(row()).toMatchObject({ score: 9, text: 'Мой отзыв\nDocchiRank: 1;' });
    operation.setRanks(false);
    expect(row().text).toBe(text);
    operation.setRanks(true);
    expect(row().text).toBe('Мой отзыв\nDocchiRank: 1;');
});

it.each([
    { genreRanking: { sourceCollectionId: 'original', genre: tag } },
    { themeRanking: { sourceCollectionId: 'original', theme: tag } },
])('оставляет комментарии в отдельных рейтингах %o', async extra => {
    const operation = new ShikimoriExport({ ...ranking, ...extra }, grades, makeSource(), vi.fn());
    operation.setRanks(true);
    await operation.verify('User');
    expect(operation.allowRanks).toBe(false);
    expect(JSON.parse(operation.prepared!.result.text)[0]).toMatchObject({ score: 9, text });
});

it('не запускает автозагрузку поверх ручного выбора во время проверки ника', async () => {
    const source = makeSource();
    const operation = new ShikimoriExport(ranking, grades, source, vi.fn());
    await Promise.all([operation.verify('User'), operation.selectFile('local.json', async () => original)]);
    expect(source.loadExport).not.toHaveBeenCalled();
    expect(operation.prepared?.filename).toBe('local.json');
});

it('при закрытии игнорирует запоздалые ответы проверки и чтения файла', async () => {
    const source = makeSource();
    const refresh = vi.fn();
    const operation = new ShikimoriExport(ranking, grades, source, refresh);
    const pending = [operation.verify('User'), operation.selectFile('local.json', async () => original)];
    operation.dispose();
    refresh.mockClear();
    await Promise.all(pending);
    expect(source.lookupProfile.mock.calls[0]?.[1]?.signal?.aborted).toBe(true);
    expect(source.loadExport).not.toHaveBeenCalled();
    expect(refresh).not.toHaveBeenCalled();
    expect(operation.prepared).toBeNull();
});

it('отменяет чтение старого файла при смене ника', async () => {
    const operation = new ShikimoriExport(ranking, grades, makeSource(), vi.fn());
    const pending = operation.selectFile('old.json', async () => original);
    operation.resetProfile();
    await pending;
    expect(operation.prepared).toBeNull();
    expect(operation.sourceFile.status).toBe('idle');
});
