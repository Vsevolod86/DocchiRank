type PreferenceStorage = Pick<Storage, 'getItem' | 'setItem'>;

/** Некритичные настройки интерфейса. Записи коллекций и указатель продолжения используют свои хранилища. */
export class Preferences {
  private readonly pending = new Map<string, string>();

  constructor(private readonly storage?: PreferenceStorage) {}

  private read(key: string): string | null {
    if (this.pending.has(key)) return this.pending.get(key)!;
    try { return (this.storage ?? window.localStorage).getItem(key); }
    catch { return null; }
  }

  choice<T extends string>(key: string, values: readonly T[], fallback: T): T {
    const saved = this.read(key);
    return values.find(value => value === saved) ?? fallback;
  }

  options(key: string): Record<string, unknown> {
    try {
      const value = JSON.parse(this.read(key) ?? 'null');
      if (value && typeof value === 'object' && !Array.isArray(value)) return value;
    } catch { /* Повреждённые настройки не мешают открытию приложения. */ }
    return {};
  }

  seen(key: string): boolean { return this.read(key) === '1'; }

  write(key: string, value: string): void {
    try {
      (this.storage ?? window.localStorage).setItem(key, value);
      this.pending.delete(key);
    } catch { this.pending.set(key, value); }
  }
}
