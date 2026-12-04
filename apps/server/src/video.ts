import { fold, SwrCache, type VideoItem } from '@ufa/core';

/**
 * Höjdpunkter via ScoreBat Video API v3 – videor som ScoreBat har rätt att låta tredje part
 * bädda in (officiella embeds). Kräver token (SCOREBAT_TOKEN). Vi visar endast inbäddningar,
 * laddar aldrig ned eller återpublicerar videofiler.
 */
interface SbItem { title: string; competition: string; matchviewUrl: string; thumbnail: string; date: string; videos: Array<{ id: string; title: string; embed: string }> }

export class VideoService {
  private cache = new SwrCache(10);
  constructor(private token: string | undefined, private fetchFn: typeof fetch = fetch) {}

  get configured(): boolean {
    return !!this.token;
  }

  async latest(): Promise<VideoItem[]> {
    if (!this.token) return [];
    return this.cache.get('feed', { ttlMs: 10 * 60_000, staleTtlMs: 60 * 60_000 }, async () => {
      const res = await this.fetchFn(`https://www.scorebat.com/video-api/v3/feed/?token=${encodeURIComponent(this.token!)}`);
      if (!res.ok) throw new Error(`ScoreBat HTTP ${res.status}`);
      const body = (await res.json()) as { response?: SbItem[] };
      return (body.response ?? []).flatMap((m) => {
        const src = /src=['"]([^'"]+)['"]/.exec(m.videos[0]?.embed ?? '')?.[1];
        if (!src?.startsWith('https://')) return [];
        return [{ id: `sb:${m.videos[0]!.id}`, title: m.title, embedUrl: src, thumbnail: m.thumbnail, provider: 'scorebat' as const, teamIds: [], publishedAt: m.date }];
      });
    });
  }

  /** Kopplar videor till matcher/lag via lagnamn i titeln ("Home - Away"). */
  async forTeams(names: string[]): Promise<VideoItem[]> {
    const keys = names.map((n) => fold(n).replace(/\b(fc|afc|cf)\b/g, '').trim()).filter((k) => k.length >= 3);
    return (await this.latest()).filter((v) => keys.some((k) => fold(v.title).includes(k)));
  }
}
