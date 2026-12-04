import {
  type Broadcast, dedupeBroadcasts, type EditorialBroadcast, editorialToBroadcasts, type EpgFeed, type EpgProgramme, type Fixture,
  isUnavailable, matchEpgToFixtures, sameFixture, SwrCache, type TvChannel, tvGuide, whereToWatch, type DataHub,
} from '@ufa/core';
import { XMLParser } from 'fast-xml-parser';

/**
 * TV-tjänst: samlar sändningsuppgifter från verifierade källor och kopplar dem till matcher.
 *  1. XMLTV-tablåer (EPG) från tablåleverantör/kanal med licens  – TV_EPG_FEEDS
 *  2. Sportmonks "TV stations" per match                          – SPORTMONKS_TOKEN
 *  3. Redaktionella uppgifter med källänk (JSON eller Supabase)   – TV_EDITORIAL_FILE / tabellen broadcasts
 */

export interface EpgFeedConfig {
  name: string;
  url: string;
  /** true om tablån kommer direkt från kanalen/rättighetsinnehavaren (då räknas sändningen som bekräftad). */
  official: boolean;
  /** Kanaler att ta med, med visningsnamn och verifierad åtkomst (gratis/abonnemang). */
  channels: Array<{ xmltvId: string; name: string; kind?: 'tv' | 'streaming'; access?: 'free' | 'subscription' | 'unknown'; url?: string }>;
}

const xml = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '@_', textNodeName: '#text', isArray: (name) => ['programme', 'channel', 'title', 'sub-title', 'desc', 'category', 'commentator', 'presenter', 'guest', 'url', 'display-name'].includes(name) });

/** XMLTV-tid "20260801174500 +0200" → ISO. */
export function xmltvTime(v: string | undefined): string | undefined {
  if (!v) return undefined;
  const m = v.match(/^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})?\s*([+-]\d{4})?/);
  if (!m) return undefined;
  const [, y, mo, d, h, mi, s, tz] = m;
  const off = tz ? (Number(tz.slice(0, 3)) * 60 + Math.sign(Number(tz.slice(0, 3)) || 1) * Number(tz.slice(3))) : 0;
  return new Date(Date.UTC(Number(y), Number(mo) - 1, Number(d), Number(h), Number(mi), Number(s ?? 0)) - off * 60_000).toISOString();
}

export function parseXmltv(text: string, cfg: EpgFeedConfig, fetchedAt = new Date().toISOString()): EpgFeed {
  const doc = xml.parse(text) as { tv?: { programme?: Array<Record<string, unknown>> } };
  const wanted = new Map(cfg.channels.map((c) => [c.xmltvId, c]));
  const t = (v: unknown): string | undefined => {
    const first = Array.isArray(v) ? v[0] : v;
    if (first === undefined || first === null) return undefined;
    if (typeof first === 'string' || typeof first === 'number') return String(first).trim();
    const x = (first as Record<string, unknown>)['#text'];
    return x === undefined ? undefined : String(x).trim();
  };
  const all = (v: unknown): string[] => (Array.isArray(v) ? v : v === undefined ? [] : [v]).map((x) => t(x)).filter((x): x is string => !!x);
  const programmes: EpgProgramme[] = [];
  for (const p of doc.tv?.programme ?? []) {
    const channelId = String(p['@_channel'] ?? '');
    if (wanted.size && !wanted.has(channelId)) continue;
    const start = xmltvTime(p['@_start'] as string);
    const title = t(p.title);
    if (!start || !title) continue;
    const credits = (p.credits ?? {}) as Record<string, unknown>;
    const url = all(p.url).find((u) => /^https:\/\//.test(u));
    programmes.push({
      channelId, start, stop: xmltvTime(p['@_stop'] as string), title, subTitle: t(p['sub-title']), desc: t(p.desc),
      categories: all(p.category), commentators: all(credits.commentator), presenters: all(credits.presenter), guests: all(credits.guest), url,
    });
  }
  const channels: TvChannel[] = cfg.channels.map((c) => ({ id: c.xmltvId, name: c.name, kind: c.kind ?? 'tv', access: c.access ?? 'unknown', url: c.url }));
  return { name: cfg.name, official: cfg.official, url: cfg.url, channels, programmes, fetchedAt };
}

/**
 * Sportmonks v3: GET /football/fixtures/date/{date}?include=participants;tvStations.tvStation
 * Byggt mot leverantörens dokumenterade format – ej verifierat mot riktigt konto här.
 */
export async function sportmonksBroadcasts(date: string, token: string, countryId: string | undefined, fixtures: Fixture[], fetchFn: typeof fetch = fetch): Promise<Broadcast[]> {
  const filters = countryId ? `&filters=tvstationCountries:${encodeURIComponent(countryId)}` : '';
  const res = await fetchFn(`https://api.sportmonks.com/v3/football/fixtures/date/${date}?include=participants;tvStations.tvStation${filters}&per_page=50`, { headers: { Authorization: token } });
  if (!res.ok) throw new Error(`Sportmonks HTTP ${res.status}`);
  const body = (await res.json()) as { data?: Array<{ starting_at_timestamp?: number; participants?: Array<{ name: string; meta?: { location?: string } }>; tvstations?: Array<{ tvstation?: { id: number; name: string; url?: string | null; image_path?: string | null; type?: string } }> }> };
  const fetchedAt = new Date().toISOString();
  const out: Broadcast[] = [];
  for (const m of body.data ?? []) {
    const home = m.participants?.find((p) => p.meta?.location === 'home')?.name;
    const away = m.participants?.find((p) => p.meta?.location === 'away')?.name;
    if (!home || !away || !m.starting_at_timestamp) continue;
    const kickoff = new Date(m.starting_at_timestamp * 1000).toISOString();
    const f = fixtures.find((x) => sameFixture(x, { kickoff, home: { id: '', name: home }, away: { id: '', name: away } }));
    for (const s of m.tvstations ?? []) {
      if (!s.tvstation) continue;
      out.push({
        id: `sm:${s.tvstation.id}:${kickoff}:${home}`,
        fixtureId: f?.id,
        match: { home, away, kickoff },
        channel: { id: `sm:${s.tvstation.id}`, name: s.tvstation.name, kind: s.tvstation.type === 'channel' ? 'tv' : 'streaming', access: 'unknown', url: s.tvstation.url ?? undefined, logo: s.tvstation.image_path ?? undefined },
        kickoff,
        url: s.tvstation.url?.startsWith('https://') ? s.tvstation.url : undefined,
        status: 'confirmed',
        source: { name: 'Sportmonks (TV stations)', kind: 'provider', fetchedAt },
      });
    }
  }
  return out;
}

export interface TvOptions {
  epgFeeds: EpgFeedConfig[];
  sportmonksToken?: string;
  sportmonksCountryId?: string;
  editorial?: () => Promise<EditorialBroadcast[]>;
  /** Extra källor, t.ex. testdata (märkt). */
  extra?: Array<(date: string, fixtures: Fixture[]) => Promise<Broadcast[]>>;
  fetch?: typeof fetch;
}

export class TvService {
  private cache = new SwrCache(50);
  constructor(private hub: DataHub, private opts: TvOptions) {}

  get configured(): boolean {
    return this.opts.epgFeeds.length > 0 || !!this.opts.sportmonksToken || !!this.opts.editorial || !!this.opts.extra?.length;
  }

  sources() {
    return [
      ...this.opts.epgFeeds.map((f) => ({ name: f.name, kind: 'epg', official: f.official, channels: f.channels.map((c) => c.name) })),
      ...(this.opts.sportmonksToken ? [{ name: 'Sportmonks TV stations', kind: 'provider', official: false, channels: [] as string[] }] : []),
      ...(this.opts.editorial ? [{ name: 'Redaktionellt verifierade sändningar', kind: 'editorial', official: true, channels: [] as string[] }] : []),
    ];
  }

  private async epg(cfg: EpgFeedConfig): Promise<EpgFeed | null> {
    return this.cache.get(`epg:${cfg.url}`, { ttlMs: 30 * 60_000, staleTtlMs: 6 * 3_600_000 }, async () => {
      const res = await (this.opts.fetch ?? fetch)(cfg.url, { headers: { 'user-agent': 'UltimateFootballApp/1.0 (tv guide)' } });
      if (!res.ok) throw new Error(`EPG HTTP ${res.status}`);
      return parseXmltv(await res.text(), cfg);
    }).catch(() => null);
  }

  async fixturesFor(date: string): Promise<Fixture[]> {
    const r = await this.hub.fixturesByDate(date);
    return isUnavailable(r) ? [] : r.data;
  }

  /** Alla verifierade sändningar för ett datum, kopplade till matcher. */
  async broadcasts(date: string): Promise<{ fixtures: Fixture[]; broadcasts: Broadcast[]; errors: string[] }> {
    const fixtures = await this.fixturesFor(date);
    const errors: string[] = [];
    const lists = await Promise.all([
      ...this.opts.epgFeeds.map(async (cfg) => {
        const feed = await this.epg(cfg);
        if (!feed) { errors.push(`Tablån ${cfg.name} kunde inte hämtas.`); return []; }
        return matchEpgToFixtures(fixtures, feed);
      }),
      this.opts.sportmonksToken
        ? this.cache.get(`sm:${date}`, { ttlMs: 30 * 60_000, staleTtlMs: 6 * 3_600_000 }, () => sportmonksBroadcasts(date, this.opts.sportmonksToken!, this.opts.sportmonksCountryId, fixtures, this.opts.fetch)).catch((e) => { errors.push(`Sportmonks: ${(e as Error).message}`); return []; })
        : Promise.resolve([]),
      this.opts.editorial ? this.opts.editorial().then((e) => editorialToBroadcasts(fixtures, e.filter((x) => x.kickoff.slice(0, 10) === date))).catch(() => []) : Promise.resolve([]),
      ...(this.opts.extra ?? []).map((fn) => fn(date, fixtures).catch(() => [])),
    ]);
    return { fixtures, broadcasts: dedupeBroadcasts(lists.flat()), errors };
  }

  async guide(date: string, opts: { onlyBroadcast?: boolean; channelIds?: string[]; freeOnly?: boolean } = {}) {
    const { fixtures, broadcasts, errors } = await this.broadcasts(date);
    const entries = tvGuide(fixtures, broadcasts, opts);
    const channels = [...new Map(broadcasts.map((b) => [b.channel.id, b.channel])).values()];
    return { date, entries, channels, errors, sources: this.sources() };
  }

  async whereToWatch(query: string, days = 7, from = new Date()) {
    const dates = Array.from({ length: days }, (_, i) => new Date(from.getTime() + i * 86_400_000).toISOString().slice(0, 10));
    const all = await Promise.all(dates.map((d) => this.broadcasts(d)));
    return whereToWatch(query, all.flatMap((x) => x.fixtures), all.flatMap((x) => x.broadcasts)).slice(0, 20);
  }

  async forFixture(fixture: Fixture) {
    const { broadcasts } = await this.broadcasts(fixture.kickoff.slice(0, 10));
    return tvGuide([fixture], broadcasts)[0]!;
  }
}

/** Läser redaktionella sändningar från en JSON-fil (lista av EditorialBroadcast). */
export function editorialFromFile(path: string): () => Promise<EditorialBroadcast[]> {
  return async () => {
    const { readFile } = await import('node:fs/promises');
    return JSON.parse(await readFile(path, 'utf8')) as EditorialBroadcast[];
  };
}
