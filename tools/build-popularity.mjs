import { readFileSync, writeFileSync } from 'node:fs';
import { POPULARITY_SETTINGS } from '../src/config/classification.ts';

// Оба справочника используют одну выборку завершённых релизов. Год 0 означает неизвестную дату.
const source = new URL('../data/shikimori-anime.json', import.meta.url);
const target = new URL('../src/catalog/popularity-counts.json', import.meta.url);
const { works } = JSON.parse(readFileSync(source, 'utf8'));
const years = new Map();
const ratings = [];
for (const work of works) {
    if (work.status !== 'released') continue;
    const lists = work.statusesStats.reduce((sum, entry) => sum + entry.count, 0);
    if (!Number.isSafeInteger(lists) || !Number.isSafeInteger(work.completedCount)
        || work.completedCount < 0 || work.completedCount > lists) throw Error('Некорректный охват ' + work.id);
    if (lists < POPULARITY_SETTINGS.minLists) continue;
    const year = work.airedOn?.year ?? 0;
    if (!years.has(year)) years.set(year, []);
    years.get(year).push(work.completedCount);

    if (!work.score) continue;
    const votes = work.scoresStats.reduce((sum, entry) => sum + entry.count, 0);
    if (!Number.isSafeInteger(votes) || votes < 0 || !Number.isFinite(work.score) || work.score < 0 || work.score > 10) {
        throw Error('Некорректная оценка ' + work.id);
    }
    const tags = work.genres.filter(tag => tag.kind === 'genre' || tag.kind === 'theme')
        .map(tag => tag.kind + ':' + tag.id);
    ratings.push([work.id, work.score, votes, ...new Set(tags)]);
}
if (!years.size || !ratings.length) throw Error('Пустой опорный каталог.');
const rows = [...years].sort(([a], [b]) => a - b).map(([year, counts]) =>
    '  "' + year + '": ' + JSON.stringify(counts.sort((a, b) => a - b)));
writeFileSync(target, '{\n' + rows.join(',\n') + '\n}\n');
const scoresTarget = new URL('../src/catalog/community-scores.json', import.meta.url);
writeFileSync(scoresTarget, '[\n' + ratings.map(row => JSON.stringify(row)).join(',\n') + '\n]\n');
