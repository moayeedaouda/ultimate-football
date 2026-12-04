import { readFileSync } from 'node:fs';
import { DataHub, type FetchLike, OpenFootballProvider } from '@ufa/core';
import { describe, expect, it } from 'vitest';
import { runTool } from '../src/ai/tools';
import { createApp } from '../src/app';
import { MemoryVoteStore } from '../src/insights';
import { LiveService } from '../src/live';
import { NewsService } from '../src/news';
import { MemoryDeviceStore } from '../src/store';
import { TvService } from '../src/tv';
import { VideoService } from '../src/video';

const load = (n: string) => JSON.parse(readFileSync(new URL(`../../../packages/core/test/fixtures/${n}`, import.meta.url), 'utf8'));
const pl2425 = load('of-en1-2024-25.json');
const wc2026 = load('of-worldcup-2026.json');

// Riktig PL 2025/26 "mitt i säsongen": resultat efter 1 mars 2026 tas bort, som i källan före de spelats.
const NOW = Date.parse('2026-03-01T12:00:00Z');
const pl2526 = load('of-en1-2025-26.json');
const partial = { ...pl2526, matches: pl2526.matches.map((m: { date: string; score?: unknown }) => (m.date >= '2026-03-01' ? { ...m, score: undefined } : m)) };

const ofFetch: FetchLike = async (url) => {
  const body = url.includes('2024-25/en.1') ? pl2425 : url.includes('2025-26/en.1') ? partial : url.includes('worldcup.json/master/2026') ? wc2026 : undefined;
  return { ok: !!body, status: body ? 200 : 404, headers: { get: () => null }, json: async () => body, text: async () => '' };
};

// Samma säsong men källan "släpar": matcherna i februari 2026 är spelade men saknar resultat.
const lagging = { ...partial, matches: partial.matches.map((m: { date: string; score?: unknown }) => (m.date >= '2026-02-01' && m.date < '2026-03-01' ? { ...m, score: undefined } : m)) };
const laggingFetch: FetchLike = async (url) => (url.includes('2025-26/en.1')
  ? { ok: true, status: 200, headers: { get: () => null }, json: async () => lagging, text: async () => '' }
  : ofFetch(url));

function setup(now = NOW, fetchFn: FetchLike = ofFetch) {
  const hub = new DataHub([new OpenFootballProvider({ fetch: fetchFn, now: () => now })], () => now);
  const devices = new MemoryDeviceStore();
  const votes = new MemoryVoteStore();
  const tv = new TvService(hub, { epgFeeds: [], fetch: (async () => new Response('')) as unknown as typeof fetch });
  const app = createApp({
    hub, devices, votes, tv, now: () => now, live: new LiveService(hub, devices, undefined, 60_000),
    news: new NewsService([], fetch, () => []), video: new VideoService(undefined),
  });
  return { app, hub, votes };
}
type App = ReturnType<typeof setup>['app'];
const json = async (app: App, path: string, init?: RequestInit) => (await app.request(path, init)).json();
const fixtures = async (app: App) => (await json(app, '/competitions/premier-league/fixtures')).data as Array<{ id: string; status: string; kickoff: string; home: { id: string } }>;

describe('tabellvyer och tabellkurva (riktig data)', () => {
  it('hemma/borta/form, felaktig vy ger 400', async () => {
    const { app } = setup();
    const home = await json(app, '/competitions/premier-league/table?view=home&season=2024-25');
    expect(home.data.rows).toHaveLength(20);
    expect(home.data.rows.every((r: { played: number }) => r.played === 19)).toBe(true);
    expect(home.data.note).toMatch(/Hemmatabell/);
    expect(home.source.provider).toBe('openfootball');
    const form = await json(app, '/competitions/premier-league/table?view=form');
    expect(form.data.rows.every((r: { played: number }) => r.played <= 5)).toBe(true);
    const live = await json(app, '/competitions/premier-league/table?view=live');
    expect(live.data.liveMatches).toBe(0);
    expect((await app.request('/competitions/premier-league/table?view=xyz')).status).toBe(400);
    expect((await json(app, '/competitions/world-cup/table?view=home')).unavailable).toBe(true);
  });

  it('tabellkurva för pågående säsong', async () => {
    const { app } = setup();
    const h = await json(app, '/competitions/premier-league/history');
    expect(h.data.steps.length).toBeGreaterThan(20);
    expect(h.data.steps.length).toBeLessThan(38);
    expect(h.data.teams).toHaveLength(20);
  });
});

describe('säsongssimulering', () => {
  it('pågående säsong med validerad modell ger sannolikheter som summerar till 1', async () => {
    const { app } = setup();
    const sim = await json(app, '/competitions/premier-league/simulation');
    expect(sim.unavailable).toBeUndefined();
    expect(sim.data.remainingFixtures).toBeGreaterThan(50);
    const title = sim.data.teams.reduce((a: number, t: { title: number }) => a + t.title, 0);
    expect(title).toBeCloseTo(1, 6);
    expect(sim.data.notes.join(' ')).toMatch(/validerade modell/);
  });

  it('ingen simulering när källan saknar resultat för spelade matcher; sviter visar hur aktuella de är', async () => {
    const { app } = setup(NOW, laggingFetch);
    const sim = await json(app, '/competitions/premier-league/simulation');
    expect(sim.unavailable).toBe(true);
    expect(sim.message).toMatch(/saknar resultat för \d+ redan spelade matcher/);
    const ins = await json(app, '/teams/of:arsenal-fc/insights');
    expect(ins.data.missingResults).toBeGreaterThan(0);
    expect(ins.data.asOf < '2026-02-01').toBe(true);
    const home = await json(app, '/competitions/premier-league/table?view=home');
    expect(home.data.note).toMatch(/saknar resultat/);
  });

  it('ingen simulering utan data, för cuper eller för färdigspelad säsong', async () => {
    const after = setup(Date.parse('2026-12-04T12:00:00Z')); // 2026/27 finns inte i mocken
    expect((await json(after.app, '/competitions/premier-league/simulation')).unavailable).toBe(true);
    const { app } = setup();
    const wc = await json(app, '/competitions/world-cup/simulation');
    expect(wc.unavailable).toBe(true);
    expect(wc.message).toMatch(/bara för ligor/);
  });
});

describe('utslagsträd, sviter, laginsikter', () => {
  it('VM 2026-trädet från riktig data, inget träd för en liga', async () => {
    const { app } = setup(Date.parse('2026-12-04T12:00:00Z'));
    const b = await json(app, '/competitions/world-cup/bracket?season=2026');
    expect(b.data.rounds.map((r: { label: string }) => r.label)).toEqual(['Sextondelsfinal', 'Åttondelsfinal', 'Kvartsfinal', 'Semifinal', 'Final']);
    expect(b.data.linked).toBe(true);
    expect((await json(app, '/competitions/premier-league/bracket?season=2024-25')).unavailable).toBe(true);
  });

  it('sviter inför match och laginsikter med svårighetsgrad', async () => {
    const { app } = setup();
    const fx = await fixtures(app);
    const next = fx.find((f) => f.status === 'scheduled')!;
    const st = await json(app, `/matches/${encodeURIComponent(next.id)}/streaks`);
    expect(st.data.basis).toMatch(/före avspark/);
    expect(Array.isArray(st.data.home)).toBe(true);
    const ins = await json(app, `/teams/${encodeURIComponent(next.home.id)}/insights`);
    expect(ins.data.difficulty.length).toBeGreaterThan(0);
    expect(ins.data.difficulty[0].reason).toMatch(/Validerad modell/);
  });
});

describe('kalender', () => {
  it('lag- och ligakalender som text/calendar', async () => {
    const { app } = setup();
    const res = await app.request('/competitions/premier-league/calendar.ics');
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toMatch(/text\/calendar/);
    const body = await res.text();
    expect(body.match(/BEGIN:VEVENT/g)).toHaveLength(380);
    expect(body).toContain('X-WR-CALNAME:Premier League');
    expect((await app.request('/competitions/okand-liga/calendar.ics')).status).toBe(404);
  });
});

describe('fansens röster', () => {
  it('röst före avspark, ändra röst, stängt efter avspark, radera mina data', async () => {
    const { app, votes } = setup();
    const fx = await fixtures(app);
    const upcoming = fx.find((f) => f.status === 'scheduled')!;
    const played = fx.find((f) => f.status === 'finished')!;
    const post = (id: string, body: unknown) => app.request(`/matches/${encodeURIComponent(id)}/votes`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });

    expect((await post(upcoming.id, { deviceId: 'kort', choice: 'home' })).status).toBe(400);
    expect((await post(upcoming.id, { deviceId: 'enhet-0001', choice: 'vinst' })).status).toBe(400);
    const r1 = await (await post(upcoming.id, { deviceId: 'enhet-0001', choice: 'home' })).json();
    expect(r1).toMatchObject({ open: true, total: 1, mine: 'home', shares: null });
    expect(r1.note).toMatch(/inte en prognos/);
    const r2 = await (await post(upcoming.id, { deviceId: 'enhet-0001', choice: 'away' })).json();
    expect(r2.counts).toEqual({ home: 0, draw: 0, away: 1 }); // ändrad röst, inte dubbel
    for (let i = 0; i < 9; i++) await post(upcoming.id, { deviceId: `enhet-1${String(i).padStart(3, '0')}`, choice: 'draw' });
    const r3 = await json(app, `/matches/${encodeURIComponent(upcoming.id)}/votes?deviceId=enhet-0001`);
    expect(r3.total).toBe(10);
    expect(r3.shares.draw).toBeCloseTo(0.9);
    expect(r3.mine).toBe('away');

    expect((await post(played.id, { deviceId: 'enhet-0001', choice: 'home' })).status).toBe(409);
    expect((await json(app, `/matches/${encodeURIComponent(played.id)}/votes`)).open).toBe(false);

    await app.request('/devices/enhet-0001', { method: 'DELETE' });
    expect(await votes.get(upcoming.id, 'enhet-0001')).toBeUndefined();
    expect((await votes.tally(upcoming.id)).draw).toBe(9);
  });
});

describe('AI-verktyg för insikter', () => {
  it('simulering, sviter och tabellvy med källa', async () => {
    const { hub } = setup();
    const sim = (await runTool(hub, 'get_season_simulation', { competition_id: 'premier-league' })) as { available: boolean; source: string; data: { teams: Array<{ team: string; title: number }> } };
    expect(sim.available).toBe(true);
    expect(sim.source).toBe('openfootball');
    expect(typeof sim.data.teams[0]!.team).toBe('string');
    const st = (await runTool(hub, 'get_streaks', { team_id: 'of:arsenal-fc', fixture_id: null })) as { available: boolean; data: { streaks: unknown[]; upcomingDifficulty: unknown[] } };
    expect(st.available).toBe(true);
    expect(st.data.upcomingDifficulty.length).toBeGreaterThan(0);
    const away = (await runTool(hub, 'get_table_view', { competition_id: 'premier-league', view: 'away' })) as { data: { view: string } };
    expect(away.data.view).toBe('away');
    const cup = (await runTool(hub, 'get_season_simulation', { competition_id: 'world-cup' })) as { available: boolean; reason: string };
    expect(cup.available).toBe(false);
  });
});

describe('inbyggt läge i appen (React Native)', () => {
  it('svaren behåller sitt innehåll när Response saknar body, som i React Native', async () => {
    const Native = globalThis.Response;
    // React Natives Response (whatwg-fetch) har ingen `body`-ström.
    class NoBodyResponse extends Native {
      override get body() { return null; }
    }
    globalThis.Response = NoBodyResponse as typeof Response;
    try {
      const hub = new DataHub([new OpenFootballProvider({ fetch: ofFetch, now: () => NOW })], () => NOW);
      const devices = new MemoryDeviceStore();
      const none = (async () => new Native('', { status: 404 })) as unknown as typeof fetch;
      const app = createApp({
        hub, devices, cors: false, tv: new TvService(hub, { epgFeeds: [], fetch: none }),
        live: new LiveService(hub, devices, undefined, 60_000), news: new NewsService([], none, () => []), video: new VideoService(undefined, none),
      });
      expect(await (await app.request('/health')).json()).toEqual({ ok: true });
      const tv = await (await app.request('/tv?date=2026-03-01&only=1')).json();
      expect(tv.unavailable).toBe(true);
    } finally {
      globalThis.Response = Native;
    }
  });
});
