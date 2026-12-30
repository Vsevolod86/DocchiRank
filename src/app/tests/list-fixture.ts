import type { SourceSnapshot } from '../../entities/collection/list';

export const LIST_FIXTURE: SourceSnapshot = {
    media: 'anime',
    profile: { id: 'demo', nickname: 'Демонстрация', url: null, source: 'demo' },
    works: [
        { id: '5114', name: 'Fullmetal Alchemist: Brotherhood', russian: 'Стальной алхимик: Братство', coverUrl: null, communityScore: null, kind: 'tv', url: 'https://shikimori.io/animes/5114' },
        { id: '9253', name: 'Steins;Gate', russian: 'Врата Штейна', coverUrl: null, communityScore: null, kind: 'tv', url: 'https://shikimori.io/animes/9253' },
        { id: '1', name: 'Cowboy Bebop', russian: 'Ковбой Бибоп', coverUrl: null, communityScore: null, kind: 'tv', url: 'https://shikimori.io/animes/1' },
        { id: '199', name: 'Sen to Chihiro no Kamikakushi', russian: 'Унесённые призраками', coverUrl: null, communityScore: null, kind: 'movie', url: 'https://shikimori.io/animes/199' },
        { id: '33352', name: 'Violet Evergarden', russian: 'Вайолет Эвергарден', coverUrl: null, communityScore: null, kind: 'tv', url: 'https://shikimori.io/animes/33352' },
        { id: '32281', name: 'Kimi no Na wa.', russian: 'Твоё имя', coverUrl: null, communityScore: null, kind: 'movie', url: 'https://shikimori.io/animes/32281' },
    ],
    entries: [
        { id: 'demo-5114', workId: '5114', status: 'completed', originalScore: 9, importedAt: '2026-11-19T00:00:00+07:00' },
        { id: 'demo-9253', workId: '9253', status: 'completed', originalScore: 8, importedAt: '2026-11-19T00:00:00+07:00' },
        { id: 'demo-1', workId: '1', status: 'completed', originalScore: 8, importedAt: '2026-11-19T00:00:00+07:00' },
        { id: 'demo-199', workId: '199', status: 'completed', originalScore: 9, importedAt: '2026-11-19T00:00:00+07:00' },
        { id: 'demo-33352', workId: '33352', status: 'completed', originalScore: null, importedAt: '2026-11-19T00:00:00+07:00' },
        { id: 'demo-32281', workId: '32281', status: 'watching', originalScore: null, importedAt: '2026-11-19T00:00:00+07:00' },
    ],
};
