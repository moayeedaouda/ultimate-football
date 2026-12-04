/**
 * Cache med stale-while-revalidate och sammanslagning av samtidiga anrop.
 * - Färsk data (< ttl) returneras direkt.
 * - Inaktuell data (< staleTtl) returneras direkt och uppdateras i bakgrunden.
 * - Samtidiga anrop för samma nyckel delar på ETT anrop mot leverantören (skyddar API-kvoten).
 */
interface Entry<T> {
  value: T;
  storedAt: number;
}

export interface CacheOptions {
  ttlMs: number;
  staleTtlMs?: number;
}

export class SwrCache {
  private store = new Map<string, Entry<unknown>>();
  private inflight = new Map<string, Promise<unknown>>();
  constructor(private maxEntries = 5_000, private now: () => number = Date.now) {}

  async get<T>(key: string, opts: CacheOptions, load: () => Promise<T>): Promise<T> {
    const e = this.store.get(key) as Entry<T> | undefined;
    const age = e ? this.now() - e.storedAt : Infinity;
    if (e && age < opts.ttlMs) return e.value;
    if (e && age < (opts.staleTtlMs ?? opts.ttlMs)) {
      void this.refresh(key, load).catch(() => undefined);
      return e.value;
    }
    return this.refresh(key, load);
  }

  peek<T>(key: string): T | undefined {
    return (this.store.get(key) as Entry<T> | undefined)?.value;
  }

  set<T>(key: string, value: T): void {
    this.store.delete(key);
    this.store.set(key, { value, storedAt: this.now() });
    if (this.store.size > this.maxEntries) {
      const oldest = this.store.keys().next().value;
      if (oldest !== undefined) this.store.delete(oldest);
    }
  }

  private refresh<T>(key: string, load: () => Promise<T>): Promise<T> {
    const existing = this.inflight.get(key) as Promise<T> | undefined;
    if (existing) return existing;
    const p = load()
      .then((v) => { this.set(key, v); return v; })
      .finally(() => this.inflight.delete(key));
    this.inflight.set(key, p);
    return p;
  }
}
