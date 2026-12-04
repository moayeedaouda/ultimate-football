import type { NotificationPrefs } from '@ufa/core';

/** En registrerad enhet: anonymt id + pushtoken + notisinställningar. Ingen persondata krävs. */
export interface Device {
  id: string;
  pushToken: string;
  platform: 'ios' | 'android' | 'web';
  prefs: NotificationPrefs;
  updatedAt: string;
}

export interface DeviceStore {
  upsert(d: Device): Promise<void>;
  remove(id: string): Promise<void>;
  removeByToken(token: string): Promise<void>;
  all(): Promise<Device[]>;
  get(id: string): Promise<Device | undefined>;
}

export class MemoryDeviceStore implements DeviceStore {
  private map = new Map<string, Device>();
  async upsert(d: Device) { this.map.set(d.id, d); }
  async remove(id: string) { this.map.delete(id); }
  async removeByToken(token: string) { for (const [k, v] of this.map) if (v.pushToken === token) this.map.delete(k); }
  async all() { return [...this.map.values()]; }
  async get(id: string) { return this.map.get(id); }
}

/**
 * Supabase/PostgREST-implementation (tabell `devices`, se supabase/migrations). Använder
 * service-role-nyckeln och körs bara på servern – nyckeln skickas aldrig till appen.
 */
export class SupabaseDeviceStore implements DeviceStore {
  constructor(private url: string, private key: string, private fetchFn: typeof fetch = fetch) {}
  private h(extra: Record<string, string> = {}) {
    return { apikey: this.key, authorization: `Bearer ${this.key}`, 'content-type': 'application/json', ...extra };
  }
  private async req(path: string, init: RequestInit) {
    const res = await this.fetchFn(`${this.url}/rest/v1/${path}`, init);
    if (!res.ok) throw new Error(`Supabase ${res.status}: ${await res.text()}`);
    return res;
  }
  async upsert(d: Device) {
    await this.req('devices?on_conflict=id', {
      method: 'POST', headers: this.h({ prefer: 'resolution=merge-duplicates' }),
      body: JSON.stringify({ id: d.id, push_token: d.pushToken, platform: d.platform, prefs: d.prefs, updated_at: d.updatedAt }),
    });
  }
  async remove(id: string) { await this.req(`devices?id=eq.${encodeURIComponent(id)}`, { method: 'DELETE', headers: this.h() }); }
  async removeByToken(t: string) { await this.req(`devices?push_token=eq.${encodeURIComponent(t)}`, { method: 'DELETE', headers: this.h() }); }
  async all(): Promise<Device[]> {
    const res = await this.req('devices?select=*', { method: 'GET', headers: this.h() });
    const rows = (await res.json()) as Array<{ id: string; push_token: string; platform: Device['platform']; prefs: NotificationPrefs; updated_at: string }>;
    return rows.map((r) => ({ id: r.id, pushToken: r.push_token, platform: r.platform, prefs: r.prefs, updatedAt: r.updated_at }));
  }
  async get(id: string) { return (await this.all()).find((d) => d.id === id); }
}
