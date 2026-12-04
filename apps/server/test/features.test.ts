import { readFileSync } from 'node:fs';
import { DataHub, type FetchLike, OpenFootballProvider, type SavedXI } from '@ufa/core';
import { describe, expect, it, vi } from 'vitest';
import { FootballAnalyst } from '../src/ai/analyst';
import { runTool } from '../src/ai/tools';
import { createApp } from '../src/app';
import { DemoProvider, demoBroadcasts, demoNews } from '../src/demo';
import { DigestService } from '../src/digest';
import { LiveService } from '../src/live';
import { NewsService } from '../src/news';
import { MemoryDeviceStore } from '../src/store';
import { parseXmltv, TvService, xmltvTime } from '../src/tv';
import { VideoService } from '../src/video';

const NOW = Date.parse('2026-12-04T12:00:00Z');
const real = JSON.parse(readFileSync(new URL('../../../packages/core/test/fixtures/of-en1-2024-25.json', import.meta.url), 'utf8'));
const realNext = JSON.parse(readFileSync(new URL('../../../packages/core/test/fixtures/of-en1-2025-26.json', import.meta.url), 'utf8'));
const ofFetch: FetchLike = async (url) => {
  const body = url.includes('2024-25/en.1') ? real : url.includes('2025-26/en.1') ? realNext : undefined;
  return { ok: !!body, status: body ? 200 : 404, headers: { get: () => null }, json: async () => body, text: async () => '' };
};

function setup(opts: { demo?: boolean; epg?: string } = {}) {
  const providers = [new OpenFootballProvider({ fetch: ofFetch, now: () => NOW }), ...(opts.demo ? [new DemoProvider(() => NOW)] : [])];
  const hub = new DataHub(providers, () => NOW);
  const devices = new MemoryDeviceStore();
  const news = new NewsService([], fetch, () => [], opts.demo ? () => demoNews(NOW) : undefined);
  const epgFetch = (async () => new Response(opts.epg ?? '')) as unknown as typeof fetch;
  const tv = new TvService(hub, {
    epgFeeds: opts.epg ? [{ name: 'Testtablå', url: 'https://epg.example/tv.xml', official: true, channels: [{ xmltvId: 'kanal1.se', name: 'Kanal 1', access: 'free' }] }] : [],
    extra: opts.demo ? [demoBroadcasts] : undefined,
    fetch: epgFetch,
  });
  const live = new LiveService(hub, devices, undefined, 60_000);
  const app = createApp({ hub, devices, live, news, tv, video: new VideoService(undefined) });
  return { app, hub, devices, news, tv, live };
}

const json = async (app: ReturnType<typeof setup>['app'], path: string, init?: RequestInit) => (await app.request(path, init)).json();

describe('ligakatalog och statistik (riktig data)', () => {
  it('katalogen visar täckning per tävling och kan filtreras', async () => {
    const { app } = setup();
    const all = await json(app, '/catalog');
    expect(all.total).toBeGreaterThan(40);
    const pl = all.items.find((x: { id: string }) => x.id === 'premier-league');
    expect(pl.coverage.level).toBe('basic');
    const allsv = all.items.find((x: { id: string }) => x.id === 'allsvenskan');
    expect(allsv.coverage.level).toBe('unknown');
    const women = await json(app, '/catalog?women=1');
    expect(women.items.every((x: { women: boolean }) => x.women)).toBe(true);
    expect((await json(app, '/catalog?country=England')).items.map((x: { id: string }) => x.id)).toContain('championship');
  });

  it('säsong mot säsong och lag mot lag ur riktig PL-data', async () => {
    const { app } = setup();
    const s = await json(app, '/compare/seasons?competition=premier-league&seasons=2024-25,2025-26');
    expect(s.data.columns[0]).toEqual({ label: '2024-25', matches: 380 });
    expect(s.data.rows[0].values[0]).toBe(2.93);
    const teams = await json(app, '/competitions/premier-league/standings?season=2024-25');
    const [liv, ars] = teams.data.rows.slice(0, 2).map((r: { team: { id: string } }) => r.team.id);
    const cmp = await json(app, `/compare/teams?a=${liv}&b=${ars}&season=2024-25`);
    expect(cmp.data.a.total.played).toBeGreaterThan(0);
    expect(cmp.data.formIndex.a.basis).toBe('resultat');
  });

  it('funktioner som kräver licensierad data förklarar varför de saknas', async () => {
    const { app } = setup();
    expect((await json(app, '/tv')).message).toMatch(/Ingen verifierad TV-tablå/);
    expect((await json(app, '/birthdays')).unavailable).toBe(true);
    expect((await json(app, '/news/clusters')).unavailable).toBe(true);
    const teams = await json(app, '/competitions/premier-league/standings?season=2024-25');
    const id = teams.data.rows[0].team.id;
    expect((await json(app, `/teams/${id}/availability`)).message).toMatch(/Skadeinformation/);
    const fx = await json(app, '/competitions/premier-league/fixtures?season=2024-25');
    expect((await json(app, `/matches/${encodeURIComponent(fx.data[0].id)}/ratings`)).message).toMatch(/spelarstatistik/);
  });
});

describe('TV-guide från XMLTV-tablå', () => {
  const epg = `<?xml version="1.0"?><tv>
    <channel id="kanal1.se"><display-name>Kanal 1</display-name></channel>
    <programme start="20251202200000 +0100" stop="20251202203000 +0100" channel="kanal1.se"><title>Studio Premier League</title><credits><presenter>Programledare X</presenter><guest>Expert Y</guest></credits></programme>
    <programme start="20251202203000 +0100" stop="20251202223000 +0100" channel="kanal1.se"><title>Fotboll: Premier League</title><sub-title>Fulham - Manchester City</sub-title><category>Sport</category><credits><commentator>Kommentator Z</commentator></credits><url>https://kanal1.example/match</url></programme>
    <programme start="20251202223000 +0100" channel="annan.se"><title>Fotboll: Fulham - Manchester City (repris)</title></programme>
  </tv>`;

  it('tolkar XMLTV-tider och credits', () => {
    expect(xmltvTime('20251201200000 +0100')).toBe('2025-12-01T19:00:00.000Z');
    const feed = parseXmltv(epg, { name: 'T', url: 'u', official: true, channels: [{ xmltvId: 'kanal1.se', name: 'Kanal 1' }] });
    expect(feed.programmes).toHaveLength(2);
    expect(feed.programmes[1]!.commentators).toEqual(['Kommentator Z']);
  });

  it('kopplar sändningen till en riktig match (PL 2025-26) med studio och kommentator', async () => {
    const { app } = setup({ epg });
    const fx = (await json(app, '/competitions/premier-league/fixtures?season=2025-26')).data as Array<{ id: string; kickoff: string; home: { name: string }; away: { name: string } }>;
    const match = fx.find((f) => f.home.name.startsWith('Fulham') && f.away.name.startsWith('Manchester City'));
    expect(match).toBeTruthy();
    const date = match!.kickoff.slice(0, 10);
    const g = await json(app, `/tv?date=${date}`);
    const entry = g.entries.find((e: { fixture: { id: string } }) => e.fixture.id === match!.id);
    expect(match!.kickoff).toBe('2025-12-02T19:30:00.000Z');
    expect(entry.status).toBe('confirmed');
    expect(entry.broadcasts[0].channel.name).toBe('Kanal 1');
    expect(entry.broadcasts[0].studioStart).toBe('2025-12-02T19:00:00.000Z');
    expect(entry.broadcasts[0].presenters).toEqual(['Programledare X']);
    expect(entry.broadcasts[0].url).toBe('https://kanal1.example/match');

    expect(entry.broadcasts[0].commentators).toEqual(['Kommentator Z']);
    expect(entry.broadcasts[0].channel.access).toBe('free');
  });
});

describe('funktioner med märkt testdata (DEMO)', () => {
  it('testdata är separat och tydligt märkt', async () => {
    const { app } = setup({ demo: true });
    const day = new Date(NOW).toISOString().slice(0, 10);
    const fx = await json(app, `/fixtures?date=${day}`);
    const demo = fx.data.filter((f: { id: string }) => f.id.startsWith('demo:'));
    expect(demo.length).toBeGreaterThan(0);
    expect(demo.every((f: { competition: { name: string } }) => f.competition.name.includes('TESTDATA'))).toBe(true);
    expect(demo.every((f: { provider?: string }) => f.provider === 'demo')).toBe(true);
    expect((await json(app, '/sources')).demo).toBe(true);
  });

  it('matchcenter: betyg med faktorer, eftermatchanalys, TV och nyheter', async () => {
    const { app } = setup({ demo: true });
    const all = await json(app, '/competitions/demo:testligan/fixtures');
    const played = all.data.find((f: { status: string }) => f.status === 'finished');
    const r = await json(app, `/matches/${encodeURIComponent(played.id)}/ratings`);
    expect(r.source.provider).toBe('demo');
    const rated = r.data.players.filter((p: { rating: number | null }) => p.rating !== null);
    expect(rated.length).toBeGreaterThan(15);
    expect(rated[0].factors.length).toBeGreaterThan(0);
    expect(r.data.teams.home.rating).toBeGreaterThan(0);
    expect(r.data.manOfTheMatch).toBeTruthy();
    const a = await json(app, `/matches/${encodeURIComponent(played.id)}/analysis`);
    expect(a.data.findings.length).toBeGreaterThan(0);
    const today = all.data.find((f: { kickoff: string }) => f.kickoff.slice(0, 10) === new Date(NOW).toISOString().slice(0, 10));
    const tv = await json(app, `/matches/${encodeURIComponent(today.id)}/tv`);
    expect(['confirmed', 'unknown']).toContain(tv.status);
    const n = await json(app, `/news/clusters`);
    const nord = n.data.find((c: { tags: string[] }) => c.tags.includes('demo:team-0'));
    expect(nord.sources.length).toBe(2);
    expect(nord.status).toBe('confirmed');
    expect(n.data.some((c: { status: string }) => c.status === 'rumour')).toBe(true);
  });

  it('skaderadar, transferradar, födelsedagar, spelarprofil och veckans elva', async () => {
    const { app } = setup({ demo: true });
    const inj = await json(app, '/radar/injuries?teams=demo:team-0,demo:team-1');
    const statuses = inj.groups.flatMap((g: { records: Array<{ status: string }> }) => g.records.map((x) => x.status));
    expect(statuses).toContain('injured');
    expect(statuses).toContain('doubtful');
    const tr = await json(app, '/radar/transfers?teams=demo:team-0');
    expect(tr.radar.confirmed.length).toBe(1);
    expect(tr.radar.official.length).toBe(1);
    const b = await json(app, '/birthdays?days=3');
    expect(b.data.length).toBeGreaterThan(0);
    expect(b.data[0].date >= new Date(NOW).toISOString().slice(0, 10)).toBe(true);
    const prof = await json(app, `/players/${encodeURIComponent('demo:player-0-8')}/profile`);
    expect(prof.data.career).toHaveLength(2);
    expect(prof.data.player.birthDate).toMatch(/^\d{4}-/);
    const tow = await json(app, '/competitions/demo:testligan/team-of-period?kind=month');
    expect(Object.keys(tow.data.xi.players)).toHaveLength(11);
    expect(tow.data.xi.generated.method).toMatch(/betyg/);
  });

  it('finder, flöde, graf och Build XI', async () => {
    const { app } = setup({ demo: true });
    const f = await json(app, '/finder?tv=1&follow=demo:team-0');
    expect(f.data.length).toBeGreaterThan(0);
    expect(f.data.every((x: { broadcasts: unknown[] }) => x.broadcasts.length > 0)).toBe(true);
    const feed = await json(app, '/feed', { method: 'POST', body: JSON.stringify({ teams: ['demo:team-0'] }), headers: { 'content-type': 'application/json' } });
    expect(feed.timeline.length).toBeGreaterThan(0);
    expect(feed.briefing.sections.length).toBeGreaterThan(0);
    const g = await json(app, '/graph/demo:team-0');
    expect(g.relations.map((r: { kind: string }) => r.kind)).toContain('plays-for');
    const xi: SavedXI = { id: 'x', name: 'Test', kind: 'dream', formation: '4-4-2', players: { gk: { id: 'a', name: 'A', position: 'FW' } }, createdAt: '', updatedAt: '' };
    const an = await json(app, '/xi/analyze', { method: 'POST', body: JSON.stringify({ xi, ai: true }), headers: { 'content-type': 'application/json' } });
    expect(an.analysis.outOfPosition).toHaveLength(1);
    expect(an.aiError).toMatch(/inte konfigurerad/);
  });

  it('notiser: skador/comeback och nästa match för följda lag', async () => {
    const { hub, devices, live, news, tv } = setup({ demo: true });
    const sent: Array<{ title: string }> = [];
    (live as unknown as { push: unknown }).push = { send: async (m: Array<{ title: string }>) => { sent.push(...m); return { invalidTokens: [] }; } };
    await devices.upsert({ id: 'dev-123456', pushToken: 'ExponentPushToken[x]', platform: 'ios', updatedAt: '', prefs: { types: {}, overrides: {}, followedTeams: ['demo:team-0'], followedPlayers: [], followedCompetitions: [] } });
    const d = new DigestService(hub, devices, live, news, tv);
    const first = await d.run(new Date(NOW));
    expect(first.some((a) => a.type === 'injury')).toBe(false); // första hämtningen är baslinje
    expect(first.some((a) => a.type === 'next-match' || a.type === 'tv' || a.type === 'birthday')).toBe(true);
    const second = await d.run(new Date(NOW));
    expect(second.filter((a) => a.type === 'next-match').length).toBe(first.filter((a) => a.type === 'next-match').length);
    const titles = sent.map((m) => m.title);
    expect(new Set(titles).size).toBe(titles.length); // inga dubbletter
  });
});

describe('AI-verktyg för nya funktioner', () => {
  it('TV-verktyget vägrar gissa när ingen tablå finns, och rykten hålls isär', async () => {
    const { hub, tv, news } = setup();
    expect(await runTool({ hub, tv, news }, 'get_tv_guide', { date: '2026-12-04' })).toMatchObject({ available: false });
    const demo = setup({ demo: true });
    const t = await runTool({ hub: demo.hub, tv: demo.tv, news: demo.news }, 'get_transfers', { team_id: 'demo:team-5' }) as { rumours: unknown[]; note: string };
    expect(t.rumours.length).toBe(1);
    expect(t.note).toMatch(/aldrig presenteras som fakta/);
    const cc = await runTool({ hub }, 'compare_competitions', { competition_ids: ['premier-league'], season: '2024-25' }) as { comparison: { ranking: Array<{ goalsPerMatch: number }> } };
    expect(cc.comparison.ranking[0]!.goalsPerMatch).toBe(2.93);
  });

  it('svaret har spekulationsavsnitt och tidsstämplade fakta', async () => {
    const { hub, tv, news } = setup({ demo: true });
    const create = vi.fn()
      .mockResolvedValueOnce({ stop_reason: 'tool_use', model: 'm', content: [{ type: 'tool_use', id: 't1', name: 'get_transfers', input: { team_id: 'demo:team-5' } }] })
      .mockResolvedValueOnce({ stop_reason: 'end_turn', model: 'm', content: [{ type: 'text', text: JSON.stringify({
        summary: 'Inga bekräftade nyförvärv; ett rykte finns.', facts: [{ text: '1 bekräftad övergång', source: 'get_transfers (demo)', asOf: '2026-12-04T12:00:00Z' }],
        statistical: [], tactical: [], predictions: [], speculation: [{ text: 'Intresse för anfallare', basis: 'rykte i Ryktesbladet' }], dataGaps: [],
      }) }] });
    const a = new FootballAnalyst({ hub, tv, news }, { beta: { messages: { create } } } as never);
    const ans = await a.ask({ question: 'Värvar Exempelby?' });
    expect(ans.speculation).toHaveLength(1);
    expect(ans.facts[0]!.asOf).toBe('2026-12-04T12:00:00Z');
    const req = create.mock.calls[0]![0];
    expect(req.tools.map((t: { name: string }) => t.name)).toContain('where_to_watch');
    expect(req.system).toMatch(/Ett rykte blir aldrig ett faktum/);
  });
});
