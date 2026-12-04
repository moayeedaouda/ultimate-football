import { readFileSync } from 'node:fs';
import { DataHub, type Fixture, type FootballProvider, OpenFootballProvider, type FetchLike } from '@ufa/core';
import { describe, expect, it, vi } from 'vitest';
import { FootballAnalyst, groundFacts } from '../src/ai/analyst';
import { createApp } from '../src/app';
import { LiveService } from '../src/live';
import { NewsService, parseFeed } from '../src/news';
import { ExpoPushSender } from '../src/push';
import { MemoryDeviceStore } from '../src/store';
import { VideoService } from '../src/video';
import { TvService } from '../src/tv';

const real = JSON.parse(readFileSync(new URL('../../../packages/core/test/fixtures/of-en1-2024-25.json', import.meta.url), 'utf8'));
const ofFetch: FetchLike = async (url) => ({ ok: url.includes('2024-25/en.1'), status: url.includes('2024-25/en.1') ? 200 : 404, headers: { get: () => null }, json: async () => real, text: async () => '' });

function services(extra: Partial<Parameters<typeof createApp>[0]> = {}) {
  const hub = new DataHub([new OpenFootballProvider({ fetch: ofFetch, now: () => Date.parse('2025-06-01T00:00:00Z') })], () => Date.parse('2025-06-01T00:00:00Z'));
  const devices = new MemoryDeviceStore();
  return { hub, devices, live: new LiveService(hub, devices, undefined, 60_000), news: new NewsService([]), video: new VideoService(undefined), tv: new TvService(hub, { epgFeeds: [] }), ...extra };
}

describe('HTTP-API', () => {
  const app = createApp(services());

  it('tabell med källa (riktig PL 24/25-data)', async () => {
    const r = await app.request('/competitions/premier-league/standings?season=2024-25');
    const body = await r.json();
    expect(body.source.provider).toBe('openfootball');
    expect(body.source.live).toBe(false);
    expect(body.data.rows[0].points).toBe(84);
  });

  it('live utan livekälla => tydlig förklaring, aldrig falsk data', async () => {
    const body = await (await app.request('/fixtures/live')).json();
    expect(body.unavailable).toBe(true);
    expect(body.message).toMatch(/livekälla/);
  });

  it('validerar indata', async () => {
    expect((await app.request('/fixtures?date=igår')).status).toBe(400);
    expect((await app.request('/competitions/premier-league/standings?season=x;drop')).status).toBe(400);
    expect((await app.request('/ai/ask', { method: 'POST', body: '{}' })).status).toBe(503);
  });

  it('nyheter och video säger "ej konfigurerad" utan licensierade källor', async () => {
    expect((await (await app.request('/news')).json()).reason).toBe('not-configured');
    expect((await (await app.request('/videos')).json()).reason).toBe('not-configured');
  });

  it('sök hittar lag efter uppvärmning', async () => {
    await app.request('/competitions/premier-league/standings?season=2024-25');
    const body = await (await app.request('/search?q=liverpol')).json();
    expect(body.results[0].title).toMatch(/Liverpool/);
  });

  it('enhetsregistrering validerar pushtoken', async () => {
    const bad = await app.request('/devices/abcdefgh12', { method: 'PUT', body: JSON.stringify({ pushToken: 'x', prefs: { followedTeams: [] } }) });
    expect(bad.status).toBe(400);
    const ok = await app.request('/devices/abcdefgh12', { method: 'PUT', body: JSON.stringify({ pushToken: 'ExponentPushToken[abc]', platform: 'ios', prefs: { types: {}, overrides: {}, followedTeams: ['t'], followedPlayers: [], followedCompetitions: [] } }) });
    expect(ok.status).toBe(200);
    expect((await app.request('/devices/abcdefgh12', { method: 'DELETE' })).status).toBe(200);
  });
});

describe('AI-analytiker (AI-klient mockad)', () => {
  process.env.AI_MODEL = 'test-model';
  it('kör verktygsloop mot datalagret och returnerar strukturerat, belagt svar', async () => {
    const { hub } = services();
    const calls: Array<Record<string, unknown>> = [];
    const create = vi.fn(async (req: Record<string, unknown>) => {
      calls.push(JSON.parse(JSON.stringify(req)));
      if (calls.length === 1) {
        return { model: 'test-model', stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 'tu1', name: 'get_standings', input: { competition_id: 'premier-league' } }] };
      }
      const answer = {
        summary: 'Liverpool vann ligan.',
        facts: [
          { text: 'Liverpool tog 84 poäng.', source: 'get_standings' },
          { text: 'Salah gjorde 29 mål.', source: 'minnet' }, // ej belagt – ska tas bort
        ],
        statistical: [{ text: '84/38 = 2,21 p/match', basis: 'tabell' }],
        tactical: [], predictions: [], dataGaps: ['xG saknas i källan'],
      };
      return { model: 'test-model', stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(answer) }] };
    });
    const analyst = new FootballAnalyst(hub, { beta: { messages: { create } } } as never, { now: () => new Date('2025-06-01') });
    const a = await analyst.ask({ question: 'Vem vann Premier League?' });

    expect(calls[0]!.model).toBe('test-model');
    expect(calls[0]!.fallbacks).toBe('default');
    expect((calls[0]!.output_config as { format: { type: string } }).format.type).toBe('json_schema');
    // Verktygsresultatet innehöll riktig tabelldata från källan
    const toolResult = (calls[1]!.messages as Array<{ content: unknown }>).at(-1)!.content as Array<{ content: string }>;
    const parsed = JSON.parse(toolResult[0]!.content);
    expect(parsed.source).toBe('openfootball');
    expect(parsed.live).toBe(false);
    expect(a.facts).toHaveLength(1);
    expect(a.facts[0]!.text).toMatch(/84/);
    expect(a.dataGaps.join(' ')).toMatch(/togs bort/);
    expect(a.toolsUsed).toEqual(['get_standings']);
  });

  it('groundFacts behåller bara fakta som citerar använda verktyg', () => {
    const r = groundFacts({ facts: [{ text: 'a', source: 'get_match_detail (af:1)' }, { text: 'b', source: 'get_player' }], dataGaps: [] }, ['get_match_detail']);
    expect(r.facts.map((f) => f.text)).toEqual(['a']);
  });

  it('refusal ger tydligt fel', async () => {
    const { hub } = services();
    const analyst = new FootballAnalyst(hub, { beta: { messages: { create: async () => ({ stop_reason: 'refusal', content: [] }) } } } as never);
    await expect(analyst.ask({ question: 'x' })).rejects.toMatchObject({ code: 'refusal' });
  });
});

describe('live + push', () => {
  it('skickar målnotis en gång till följare och rensar ogiltiga tokens', async () => {
    let score = 0;
    const fixture = (): Fixture => ({ id: 'af:1', competition: { id: 'allsvenskan', name: 'Allsvenskan' }, kickoff: new Date().toISOString(), timeKnown: true, status: 'live-1h', minute: 10 + score, home: { id: 'af:375', name: 'Malmö FF' }, away: { id: 'af:363', name: 'AIK' }, score: { home: score, away: 0 } });
    const provider: FootballProvider = {
      id: 'api-football', prefix: 'af', label: 'stub', capabilities: new Set(['live', 'fixtures']), attribution: '', isLiveSource: true, liveRefreshMs: 1,
      supportsCompetition: () => true, liveFixtures: async () => [fixture()],
    };
    const hub = new DataHub([provider]);
    const devices = new MemoryDeviceStore();
    const prefs = { types: {}, overrides: {}, followedTeams: [], followedPlayers: [], followedCompetitions: ['allsvenskan'] };
    await devices.upsert({ id: 'd1', pushToken: 'ExponentPushToken[ok]', platform: 'ios', prefs, updatedAt: '' });
    await devices.upsert({ id: 'd2', pushToken: 'ExponentPushToken[dead]', platform: 'android', prefs, updatedAt: '' });
    const pushFetch = vi.fn(async (_u: unknown, init: { body: string }) => {
      const msgs = JSON.parse(init.body) as Array<{ to: string }>;
      return new Response(JSON.stringify({ data: msgs.map((m) => (m.to.includes('dead') ? { status: 'error', details: { error: 'DeviceNotRegistered' } } : { status: 'ok' })) }));
    });
    const live = new LiveService(hub, devices, new ExpoPushSender(undefined, pushFetch as never), 1_000_000);
    await live.tick();
    score = 1;
    (hub.cache as unknown as { store: Map<string, unknown> }).store.clear();
    const alerts = await live.tick();
    live.stop();
    expect(alerts.map((a) => a.type)).toEqual(['goal']);
    expect(pushFetch).toHaveBeenCalledTimes(1);
    const sent = JSON.parse((pushFetch.mock.calls[0]![1] as { body: string }).body);
    expect(sent).toHaveLength(2);
    expect(sent[0].title).toMatch(/MÅL! Malmö FF – AIK 1–0/);
    expect((await devices.all()).map((d) => d.id)).toEqual(['d1']);
    (hub.cache as unknown as { store: Map<string, unknown> }).store.clear();
    await live.tick();
    expect(pushFetch).toHaveBeenCalledTimes(1); // ingen dubblett
  });
});

describe('nyheter', () => {
  const rss = `<?xml version="1.0"?><rss version="2.0" xmlns:media="http://search.yahoo.com/mrss/"><channel><title>X</title>
    <item><title>Malmö FF värvar ny anfallare</title><link>https://ex.se/a1</link><description>&lt;p&gt;${'Text '.repeat(200)}&lt;/p&gt;</description><pubDate>Thu, 03 Dec 2026 10:00:00 GMT</pubDate><media:thumbnail url="https://ex.se/i.jpg"/></item>
    <item><title>Utan länk</title></item></channel></rss>`;
  it('parsar RSS, kortar utdrag och kategoriserar', () => {
    const items = parseFeed(rss, { name: 'Ex', url: 'x', licensed: true, categories: ['swedish'], allowImages: true });
    expect(parseFeed(rss, { name: 'Ex', url: 'x', licensed: true })[0]!.image).toBeUndefined();
    expect(items).toHaveLength(1);
    expect(items[0]!.summary!.length).toBeLessThanOrEqual(281);
    expect(items[0]!.image).toBe('https://ex.se/i.jpg');
    expect(items[0]!.categories).toEqual(expect.arrayContaining(['swedish', 'transfers']));
    expect(items[0]!.publishedAt).toBe('2026-12-03T10:00:00.000Z');
  });
  it('parsar Atom och taggar följda lag', async () => {
    const atom = `<feed xmlns="http://www.w3.org/2005/Atom"><entry><title>AIK klart för final</title><link href="https://ex.se/b"/><updated>2026-12-01T10:00:00Z</updated><summary>Kort</summary></entry></feed>`;
    const svc = new NewsService([{ name: 'A', url: 'u', licensed: true }], (async () => new Response(atom)) as never, () => [{ id: 'aik', names: ['AIK'] }]);
    const feed = await svc.feed({ tags: ['aik'] });
    expect(feed[0]!.tags).toEqual(['aik']);
  });
});
