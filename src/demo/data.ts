import type { ListEntry } from '../entities/work/list-entry';
import type { SourceSnapshot } from '../entities/collection/list';
import alchemist from './covers/5114.svg?inline';
import yourName from './covers/32281.svg?inline';
import spiritedAway from './covers/199.svg?inline';
import attackOnTitan from './covers/16498.svg?inline';
import attackOnTitanSeasonTwo from './covers/25777.svg?inline';
import haikyu from './covers/20583.svg?inline';
import clannad from './covers/2167.svg?inline';
import gurrenLagann from './covers/2001.svg?inline';
import naruto from './covers/20.svg?inline';

// Метаданные из Shikimori и локальные абстрактные иллюстрации для демонстрации без сети.
const works: SourceSnapshot['works'] = [
    { id: "5114", genres: [{ id: "1", name: "Action", russian: "Экшен" }, { id: "2", name: "Adventure", russian: "Приключения" }, { id: "8", name: "Drama", russian: "Драма" }, { id: "10", name: "Fantasy", russian: "Фэнтези" }], themes: [{ id: "38", name: "Military", russian: "Военное" }], releaseDate: "2009-04-05", name: "Fullmetal Alchemist: Brotherhood", russian: "Стальной алхимик: Братство", coverUrl: alchemist, communityScore: 9.11, kind: "tv", url: "https://shikimori.io/animes/z5114-fullmetal-alchemist-brotherhood" },
    { id: "32281", genres: [{ id: "8", name: "Drama", russian: "Драма" }], themes: [{ id: "114", name: "Award Winning", russian: "Удостоено наград" }], releaseDate: "2016-08-26", name: "Kimi no Na wa.", russian: "Твоё имя", coverUrl: yourName, communityScore: 8.82, kind: "movie", url: "https://shikimori.io/animes/32281-kimi-no-na-wa" },
    { id: "199", genres: [{ id: "2", name: "Adventure", russian: "Приключения" }, { id: "10", name: "Fantasy", russian: "Фэнтези" }], themes: [{ id: "114", name: "Award Winning", russian: "Удостоено наград" }, { id: "6", name: "Mythology", russian: "Мифология" }], releaseDate: "2001-07-20", name: "Sen to Chihiro no Kamikakushi", russian: "Унесённые призраками", coverUrl: spiritedAway, communityScore: 8.77, kind: "movie", url: "https://shikimori.io/animes/z199-sen-to-chihiro-no-kamikakushi" },
    { id: "16498", genres: [{ id: "1", name: "Action", russian: "Экшен" }, { id: "8", name: "Drama", russian: "Драма" }, { id: "117", name: "Suspense", russian: "Триллер" }], themes: [{ id: "114", name: "Award Winning", russian: "Удостоено наград" }, { id: "105", name: "Gore", russian: "Жестокость" }, { id: "38", name: "Military", russian: "Военное" }, { id: "141", name: "Survival", russian: "Выживание" }], releaseDate: "2013-04-07", name: "Shingeki no Kyojin", russian: "Атака титанов", coverUrl: attackOnTitan, communityScore: 8.58, kind: "tv", franchise: "shingeki_no_kyojin", url: "https://shikimori.io/animes/16498-shingeki-no-kyojin" },
    { id: "25777", genres: [{ id: "1", name: "Action", russian: "Экшен" }, { id: "8", name: "Drama", russian: "Драма" }, { id: "117", name: "Suspense", russian: "Триллер" }], themes: [{ id: "105", name: "Gore", russian: "Жестокость" }, { id: "38", name: "Military", russian: "Военное" }, { id: "141", name: "Survival", russian: "Выживание" }], releaseDate: "2017-04-01", name: "Shingeki no Kyojin Season 2", russian: "Атака титанов 2", coverUrl: attackOnTitanSeasonTwo, communityScore: 8.48, kind: "tv", franchise: "shingeki_no_kyojin", url: "https://shikimori.io/animes/25777-shingeki-no-kyojin-season-2" },
    { id: "20583", genres: [{ id: "30", name: "Sports", russian: "Спорт" }], themes: [{ id: "23", name: "School", russian: "Школа" }, { id: "102", name: "Team Sports", russian: "Командный спорт" }], releaseDate: "2014-04-06", name: "Haikyuu!!", russian: "Волейбол!!", coverUrl: haikyu, communityScore: 8.43, kind: "tv", url: "https://shikimori.io/animes/z20583-haikyuu" },
    { id: "2167", genres: [{ id: "8", name: "Drama", russian: "Драма" }, { id: "22", name: "Romance", russian: "Романтика" }], themes: [{ id: "23", name: "School", russian: "Школа" }], releaseDate: "2007-10-05", name: "Clannad", russian: "Кланнад", coverUrl: clannad, communityScore: 7.99, kind: "tv", url: "https://shikimori.io/animes/z2167-clannad" },
    { id: "2001", genres: [{ id: "2", name: "Adventure", russian: "Приключения" }, { id: "24", name: "Sci-Fi", russian: "Фантастика" }], themes: [{ id: "114", name: "Award Winning", russian: "Удостоено наград" }, { id: "18", name: "Mecha", russian: "Меха" }], releaseDate: "2007-04-01", name: "Tengen Toppa Gurren Lagann", russian: "Гуррен-Лаганн, пронзающий небеса", coverUrl: gurrenLagann, communityScore: 8.65, kind: "tv", url: "https://shikimori.io/animes/z2001-tengen-toppa-gurren-lagann" },
    { id: "20", genres: [{ id: "1", name: "Action", russian: "Экшен" }, { id: "2", name: "Adventure", russian: "Приключения" }, { id: "10", name: "Fantasy", russian: "Фэнтези" }], themes: [{ id: "17", name: "Martial Arts", russian: "Боевые искусства" }], releaseDate: "2002-10-03", name: "Naruto", russian: "Наруто", coverUrl: naruto, communityScore: 8.03, kind: "tv", url: "https://shikimori.io/animes/z20-naruto" },
];

export const DEMO_SNAPSHOT: SourceSnapshot = {
    media: 'anime',
    profile: { id: 'demo', nickname: 'Демонстрация', url: null, source: 'demo' },
    works,
    entries: works.map(({ id }): ListEntry => ({
        id: `demo-${id}`, workId: id, status: 'completed', originalScore: null, importedAt: '2026-11-22T00:00:00+07:00',
    })),
};
