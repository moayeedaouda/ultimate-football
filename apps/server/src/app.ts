import {
  COMPETITIONS, comparePlayers, competitionById, computeStandings, type DataHub, type Fixture, fold, isUnavailable,
  type NewsCategory, type NotificationPrefs, type Result, standingsDelta, teamForm,
} from '@ufa/core';
import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { streamSSE } from 'hono/streaming';
import { AnalystError, type FootballAnalyst } from './ai/analyst.js';
import type { LiveService } from './live.js';
import type { NewsService } from './news.js';
import type { DeviceStore } from './store.js';
import type { VideoService } from './video.js';
import { registerFeatureRoutes } from './features.js';
import { MemoryVoteStore, registerInsightRoutes, type VoteStore } from './insights.js';
import type { TvService } from './tv.js';
import type Anthropic from '@anthropic-ai/sdk';

export interface Services {
  /** CORS-huvuden för webbläsare (standard: på). Av i appens inbyggda läge – där finns ingen annan origin,
   *  och React Natives Response saknar `body`, så Hono skulle tappa svaret när middlewaren bygger om det. */
  cors?: boolean;
  hub: DataHub;
  live: LiveService;
  news: NewsService;
  video: VideoService;
  devices: DeviceStore;
  analyst?: FootballAnalyst;
  allowedOrigins?: string[];
  tv: TvService;
  /** Fansens röster. Standard: i minnet. */
  votes?: VoteStore;
  /** Klocka (för tester). */
  now?: () => number;
  /** Klient för mindre AI-uppgifter (nyhetssammanfattning, elvaanalys). */
  ai?: Pick<Anthropic, 'beta'>;
}

/** Svarar med data + källa, eller 200 med `unavailable` så att appen kan förklara varför. */
function send<T>(c: { json: (b: unknown, s?: number) => Response }, r: Result<T>) {
  return c.json(r);
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const SEASON_RE = /^\d{4}(-\d{2})?$/;

export function createApp(s: Services) {
  const app = new Hono();
  if (s.cors !== false) app.use('*', cors({ origin: s.allowedOrigins?.includes('*') || !s.allowedOrigins ? '*' : s.allowedOrigins }));
  app.onError((err, c) => {
    console.error(err);
    return c.json({ error: 'Internt fel' }, 500);
  });

  app.get('/health', (c) => c.json({ ok: true }));

  // Registreras före /teams/:id m.fl. så att t.ex. /teams/search inte tolkas som ett lag-id.
  registerFeatureRoutes(app, { hub: s.hub, news: s.news, tv: s.tv, ai: s.ai });
  const votes = s.votes ?? new MemoryVoteStore();
  registerInsightRoutes(app, { hub: s.hub, votes, now: s.now });

  app.get('/sources', (c) =>
    c.json({
      football: s.hub.status(),
      ai: !!s.analyst,
      news: s.news.configured,
      newsSources: s.news.sources(),
      video: s.video.configured,
      tv: s.tv.configured,
      tvSources: s.tv.sources(),
      demo: s.hub.providers.some((p) => p.id === 'demo'),
    }),
  );

  app.get('/competitions', (c) =>
    c.json(COMPETITIONS.map((x) => ({
      id: x.id, name: x.name, country: x.country, type: x.type, women: !!x.women, youth: !!x.youth, popularity: x.popularity,
      season: s.hub.season(x.id), covered: s.hub.providers.some((p) => p.supportsCompetition(x.id)),
    }))),
  );

  app.get('/fixtures', async (c) => {
    const date = c.req.query('date') ?? new Date().toISOString().slice(0, 10);
    if (!DATE_RE.test(date)) return c.json({ error: 'Ogiltigt datum' }, 400);
    return send(c, await s.hub.fixturesByDate(date));
  });

  app.get('/fixtures/live', async (c) => send(c, await s.hub.liveFixtures()));

  app.get('/live/stream', (c) =>
    streamSSE(c, async (stream) => {
      const first = await s.hub.liveFixtures();
      await stream.writeSSE({ event: 'live', data: JSON.stringify(first) });
      if (isUnavailable(first)) return;
      let closed = false;
      const unsub = s.live.subscribe((fixtures, meta) => {
        if (!closed) void stream.writeSSE({ event: 'live', data: JSON.stringify({ data: fixtures, source: { provider: meta.source, fetchedAt: meta.fetchedAt, live: true } }) });
      });
      stream.onAbort(() => { closed = true; unsub(); });
      while (!closed) {
        await stream.sleep(25_000);
        if (!closed) await stream.writeSSE({ event: 'ping', data: '' });
      }
    }),
  );

  app.get('/matches/:id', async (c) => send(c, await s.hub.matchDetail(c.req.param('id'))));

  app.get('/matches/:id/prediction', async (c) => {
    const md = await s.hub.matchDetail(c.req.param('id'));
    if (isUnavailable(md)) return send(c, md);
    return send(c, await s.hub.prediction(md.data.fixture));
  });

  /** Tabellpåverkan: hur tabellen ser ut med matchens aktuella/slutliga resultat jämfört med utan den. */
  app.get('/matches/:id/impact', async (c) => {
    const md = await s.hub.matchDetail(c.req.param('id'));
    if (isUnavailable(md)) return send(c, md);
    const f = md.data.fixture;
    const def = competitionById(f.competition.id);
    if (!def || def.type !== 'league') return c.json({ unavailable: true, capability: 'standings', reason: 'not-provided', message: 'Tabellpåverkan visas bara för ligamatcher.' });
    const fx = await s.hub.competitionFixtures(f.competition.id);
    if (isUnavailable(fx)) return send(c, fx);
    const others = fx.data.filter((x) => x.id !== f.id);
    const season = s.hub.season(f.competition.id);
    const without = computeStandings(f.competition.id, season, others);
    const withMatch = computeStandings(f.competition.id, season, [...others, f], { includeLive: true });
    return c.json({ data: { before: without, after: withMatch, delta: standingsDelta(without, withMatch), note: 'Beräknad från matchresultat i källan; officiell tabell kan ha andra särskiljningsregler.' }, source: fx.source });
  });

  app.get('/competitions/:id/standings', async (c) => {
    const season = c.req.query('season');
    if (season && !SEASON_RE.test(season)) return c.json({ error: 'Ogiltig säsong' }, 400);
    return send(c, await s.hub.standings(c.req.param('id'), season));
  });
  app.get('/competitions/:id/fixtures', async (c) => send(c, await s.hub.competitionFixtures(c.req.param('id'), c.req.query('season'))));
  app.get('/competitions/:id/scorers', async (c) => send(c, await s.hub.topScorers(c.req.param('id'), c.req.query('season'))));
  app.get('/competitions/:id/assists', async (c) => send(c, await s.hub.topAssists(c.req.param('id'), c.req.query('season'))));
  app.get('/competitions/:id/model', async (c) => c.json(await s.hub.validation(c.req.param('id'))));

  app.get('/teams/:id', async (c) => {
    const id = c.req.param('id');
    const [team, fixtures, injuries] = await Promise.all([s.hub.team(id), s.hub.teamFixtures(id), s.hub.injuries(id)]);
    const fx = isUnavailable(fixtures) ? [] : fixtures.data;
    const now = Date.now();
    return c.json({
      team,
      fixtures,
      form: fx.length ? teamForm(id, fx) : null,
      recent: fx.filter((f) => Date.parse(f.kickoff) < now).slice(-10).reverse(),
      upcoming: fx.filter((f) => Date.parse(f.kickoff) >= now).slice(0, 10),
      injuries,
    });
  });

  app.get('/players/compare', async (c) => {
    const a = c.req.query('a'), b = c.req.query('b');
    if (!a || !b) return c.json({ error: 'Ange a och b' }, 400);
    const [pa, pb] = await Promise.all([s.hub.player(a), s.hub.player(b)]);
    if (isUnavailable(pa)) return send(c, pa);
    if (isUnavailable(pb)) return send(c, pb);
    const main = (x: typeof pa.data) => [...x.seasons].sort((p, q) => (q.minutes ?? 0) - (p.minutes ?? 0))[0];
    const sa = main(pa.data), sb = main(pb.data);
    if (!sa || !sb) return c.json({ unavailable: true, capability: 'players', reason: 'not-provided', message: 'Säsongsstatistik saknas.' });
    return c.json({ data: { a: sa, b: sb, comparison: comparePlayers(sa, sb) }, source: pa.source });
  });
  app.get('/players/:id', async (c) => send(c, await s.hub.player(c.req.param('id'), c.req.query('season'))));

  app.get('/search', async (c) => {
    const q = c.req.query('q') ?? '';
    if (s.hub.search.size < 50) await s.hub.warmSearch().catch(() => undefined);
    const results = s.hub.search.search(q, { limit: 25 });
    // Matcher: sök bland dagens matcher på lagnamn.
    let fixtures: Fixture[] = [];
    if (q.length >= 3) {
      const today = await s.hub.fixturesByDate(new Date().toISOString().slice(0, 10));
      if (!isUnavailable(today)) {
        const fq = fold(q);
        fixtures = today.data.filter((f) => fold(`${f.home.name} ${f.away.name}`).includes(fq)).slice(0, 5);
      }
    }
    let news: unknown[] = [];
    if (q.length >= 3 && s.news.configured) {
      news = (await s.news.all()).filter((n) => fold(n.title).includes(fold(q))).slice(0, 5);
    }
    return c.json({ results, fixtures, news });
  });

  app.get('/news', async (c) => {
    if (!s.news.configured) return c.json({ unavailable: true, capability: 'news', reason: 'not-configured', message: 'Inga licensierade nyhetskällor är konfigurerade (NEWS_FEEDS).' });
    const tags = c.req.query('tags')?.split(',').filter(Boolean);
    const categories = c.req.query('categories')?.split(',').filter(Boolean) as NewsCategory[] | undefined;
    return c.json({ data: await s.news.feed({ tags, categories }), source: { provider: 'rss', fetchedAt: new Date().toISOString(), live: false } });
  });

  app.get('/videos', async (c) => {
    if (!s.video.configured) return c.json({ unavailable: true, capability: 'video', reason: 'not-configured', message: 'Ingen licensierad videokälla är konfigurerad (SCOREBAT_TOKEN).' });
    const teams = c.req.query('teams')?.split(',').filter(Boolean);
    const data = teams?.length ? await s.video.forTeams(teams) : await s.video.latest();
    return c.json({ data, source: { provider: 'scorebat', fetchedAt: new Date().toISOString(), live: false } });
  });

  // --- AI ---
  const buckets = new Map<string, { tokens: number; at: number }>();
  app.post('/ai/ask', async (c) => {
    if (!s.analyst) return c.json({ error: 'AI-analytikern är inte konfigurerad (ANTHROPIC_API_KEY eller AI_MODEL saknas).', code: 'not-configured' }, 503);
    const ip = c.req.header('x-forwarded-for')?.split(',')[0]?.trim() ?? 'local';
    const b = buckets.get(ip) ?? { tokens: 10, at: Date.now() };
    b.tokens = Math.min(10, b.tokens + ((Date.now() - b.at) / 60_000) * 5);
    b.at = Date.now();
    if (b.tokens < 1) return c.json({ error: 'För många frågor – vänta en stund.' }, 429);
    b.tokens -= 1;
    buckets.set(ip, b);
    const body = await c.req.json().catch(() => null) as { question?: unknown; context?: Record<string, string>; history?: Array<{ role: 'user' | 'assistant'; content: string }> } | null;
    const question = typeof body?.question === 'string' ? body.question.trim() : '';
    if (!question || question.length > 1000) return c.json({ error: 'Ange en fråga (max 1000 tecken).' }, 400);
    try {
      return c.json(await s.analyst.ask({ question, context: body?.context, history: body?.history?.filter((h) => typeof h.content === 'string').slice(-8) }));
    } catch (e) {
      if (e instanceof AnalystError) return c.json({ error: e.message, code: e.code }, 422);
      throw e;
    }
  });

  // --- Enheter & notiser ---
  app.put('/devices/:id', async (c) => {
    const id = c.req.param('id');
    if (!/^[a-zA-Z0-9-]{8,64}$/.test(id)) return c.json({ error: 'Ogiltigt enhets-id' }, 400);
    const body = await c.req.json().catch(() => null) as { pushToken?: string; platform?: 'ios' | 'android' | 'web'; prefs?: NotificationPrefs } | null;
    if (!body?.pushToken || !/^Expo(nent)?PushToken\[.+\]$/.test(body.pushToken)) return c.json({ error: 'Ogiltig pushtoken' }, 400);
    const prefs = body.prefs;
    if (!prefs || !Array.isArray(prefs.followedTeams)) return c.json({ error: 'Ogiltiga inställningar' }, 400);
    await s.devices.upsert({ id, pushToken: body.pushToken, platform: body.platform ?? 'ios', prefs, updatedAt: new Date().toISOString() });
    s.live.ensureRunning();
    return c.json({ ok: true });
  });
  app.delete('/devices/:id', async (c) => {
    await Promise.all([s.devices.remove(c.req.param('id')), votes.removeDevice(c.req.param('id'))]);
    return c.json({ ok: true });
  });

  return app;
}
