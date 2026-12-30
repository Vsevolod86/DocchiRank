import { userMessage, i18n } from '../../shared/i18n/i18n';
import { tagRanking } from '../../entities/collection/genres';
import type { Collection } from '../../entities/collection/model';
import type { Score } from '../../entities/work/list-entry';
import type { ListMetadataSource } from '../../integrations/list-source';
import { ImportError, parseProfileInput } from '../../integrations/shikimori/api-data';
import { updateShikimoriExport } from '../../integrations/shikimori/list-json';

type ExportRanking = Pick<Collection, 'media' | 'works' | 'orderedIds' | 'genreRanking' | 'themeRanking'>;
export type ExportSource = Pick<ListMetadataSource, 'lookupProfile' | 'loadExport'>;

export interface PreparedExport {
    filename: string;
    result: ReturnType<typeof updateShikimoriExport>;
}

type Verification =
    | { status: 'idle' }
    | { status: 'checking' | 'verified'; nickname: string }
    | { status: 'error'; message: string };

type ExportFile =
    | { status: 'idle' | 'loading' | 'reading' }
    | { status: 'error'; message: string }
    | { status: 'ready'; automatic: boolean; contents: string; prepared: PreparedExport };

/** Проверка профиля и выбор файла независимы. Ручной выбор имеет приоритет даже во время проверки ника. */
export class ShikimoriExport {
    private profileRequest?: AbortController;
    private fileRequest?: AbortController;
    private closed = false;
    private verification: Verification = { status: 'idle' };
    private file: ExportFile = { status: 'idle' };
    readonly allowRanks: boolean;
    private includeRanks: boolean;

    constructor(
        private readonly ranking: ExportRanking,
        private readonly grades: ReadonlyMap<string, Score>,
        private readonly source: ExportSource,
        private readonly changed: () => void,
    ) {
        this.allowRanks = !tagRanking(ranking);
        this.includeRanks = this.allowRanks;
    }

    get profile(): Readonly<Verification> { return this.verification; }
    get sourceFile(): Readonly<ExportFile> { return this.file; }
    get prepared(): PreparedExport | null { return this.file.status === 'ready' ? this.file.prepared : null; }

    resetProfile(): void {
        if (this.closed) return;
        this.profileRequest?.abort();
        this.fileRequest?.abort();
        this.verification = { status: 'idle' };
        this.file = { status: 'idle' };
        this.changed();
    }

    async verify(input: string): Promise<void> {
        if (this.closed || !input.trim() || this.profile.status === 'checking' || this.profile.status === 'verified') return;
        const request = this.profileRequest = new AbortController();
        const { signal } = request;
        let nickname: string;
        try {
            const normalized = parseProfileInput(input);
            this.verification = { status: 'checking', nickname: normalized };
            this.changed();
            const account = await this.source.lookupProfile(normalized, { signal });
            if (signal.aborted) return;
            nickname = account.nickname;
        } catch (error) {
            if (signal.aborted) return;
            const describe = error instanceof ImportError ? () => error.message : userMessage(error, () => i18n.errors.verificationFailed);
            this.verification = { status: 'error', get message() { return describe(); } };
            this.changed();
            return;
        }
        this.verification = { status: 'verified', nickname };
        this.changed();
        if (this.file.status !== 'idle' || signal.aborted) return;
        const { media } = this.ranking;
        await this.read(`${nickname}_${media}s.json`, true, signal => this.source.loadExport(nickname, media, { signal }));
    }

    selectFile(filename: string, readText: () => Promise<string>): Promise<void> {
        return this.read(filename, false, readText);
    }

    setRanks(enabled: boolean): void {
        if (this.closed || !this.allowRanks || enabled === this.includeRanks) return;
        this.includeRanks = enabled;
        if (this.file.status !== 'ready') return;
        const { contents, automatic, prepared } = this.file;
        this.prepare(contents, prepared.filename, automatic);
        this.changed();
    }

    dispose(): void {
        this.closed = true;
        this.profileRequest?.abort();
        this.fileRequest?.abort();
        this.file = { status: 'idle' };
    }

    private async read(filename: string, automatic: boolean, readText: (signal: AbortSignal) => Promise<string>): Promise<void> {
        if (this.closed) return;
        this.fileRequest?.abort();
        const request = this.fileRequest = new AbortController();
        const { signal } = request;
        this.file = { status: automatic ? 'loading' : 'reading' };
        this.changed();
        try {
            const contents = await readText(signal);
            if (signal.aborted) return;
            this.prepare(contents, filename, automatic);
        } catch (error) {
            if (signal.aborted) return;
            const describe = error instanceof ImportError ? () => error.message : userMessage(error, () => i18n.errors.exportFailed);
            this.file = { status: 'error', get message() { return automatic ? i18n.errors.automaticLoadFailed : describe(); } };
        }
        this.changed();
    }

    private prepare(contents: string, filename: string, automatic: boolean): void {
        const { works, media, orderedIds } = this.ranking;
        const result = updateShikimoriExport(contents, this.grades, works, media, this.includeRanks ? orderedIds : undefined);
        this.file = { status: 'ready', contents, automatic, prepared: { filename, result } };
    }
}
