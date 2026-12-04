import { describe, expect, it, vi } from 'vitest';
import { SwrCache } from '../src/cache';
import { DataHub } from '../src/hub';
import { categorize, cleanSummary, dedupeNews, MAX_SUMMARY_CHARS, rankNews } from '../src/news';
import { DedupStore, diffSnapshots, shouldNotify, type NotificationPrefs } from '../src/notifications';
import { ProviderError, type FootballProvider } from '../src/providers/provider';
import { SearchIndex } from '../src/search';
import { comparePlayers, per90, teamForm } from '../src/stats';
import { computeStandings } from '../src/standings';
import type { Fixture, NewsItem, SeasonPlayerStats } from '../src/types';
import { isUnavailable } from '../src/types';

const fx = (id: string, h: string, a: string, hg: number | null, ag: number | null, day: number, status: Fixture['status'] = 'finished'): Fixture => ({
  id, competition: { id: 'allsvenskan', name: 'Allsvenskan' }, kickoff: new Date(Date.UTC(2026, 3, day, 15)).toISOString(), timeKnown: true,
  status, home: { id: h, name: h }, away: { id: a, name: a }, score: { home: hg, away: ag },
});

describe('tabell', () => {
  it('sorterar på poäng, målskillnad, gjorda mål och sätter allsvenska zoner', () => {
    const teams = Array.from({ length: 16 }, (_, i) => `T${i + 1}`);
    const games: Fixture[] = [];
    let d = 1;
    for (let i = 0; i < 16; i++) for (let j = 0; j < 16; j++) if (i !== j) games.push(fx(`${i}-${j}`, teams[i]!, teams[j]!, i < j ? 2 : 0, i < j ? 0 : 1, d++ % 28 + 1));
    const st = computeStandings('allsvenskan', '2026', games);
    expect(st.rows).toHaveLength(16);
    expect(st.rows[0]!.team.id).toBe('T1');
    expect(st.rows[0]!.zone).toBe('champions');
    expect(st.rows[13]!.zone).toBe('relegation-playoff');
    expect(st.rows[15]!.zone).toBe('relegation');
    expect(st.rows[0]!.form).toHaveLength(5);
  });

  it('räknar inte schemalagda matcher', () => {
    const st = computeStandings('allsvenskan', '2026', [fx('1', 'A', 'B', null, null, 1, 'scheduled')]);
    expect(st.rows.every((r) => r.played === 0)).toBe(true);
  });
});

describe('statistik', () => {
  const base = (name: string, pos: 'FW' | 'DF', minutes: number, goals: number, comp = 'premier-league'): SeasonPlayerStats => ({ player: { id: name, name, position: pos }, minutes, goals, xg: goals * 0.9, shots: goals * 4, competitionId: comp });
  it('per 90 kräver minsta speltid', () => {
    expect(per90(base('a', 'FW', 900, 10), 'goals')).toBe(1);
    expect(per90(base('a', 'FW', 200, 3), 'goals')).toBeNull();
  });
  it('rättvis jämförelse varnar för olika position, låg speltid och olika tävlingar', () => {
    const c = comparePlayers(base('A', 'FW', 1800, 15), base('B', 'DF', 300, 1, 'allsvenskan'));
    expect(c.warnings.join(' ')).toMatch(/positioner/);
    expect(c.warnings.join(' ')).toMatch(/minuter/);
    expect(c.warnings.join(' ')).toMatch(/tävlingar/);
    const goals = c.rows.find((r) => r.key === 'goals')!;
    expect(goals.b).toBeNull();
    expect(goals.leader).toBe('n/a');
  });
  it('form räknar senaste matcher och hemma/borta separat', () => {
    const f = teamForm('A', [fx('1', 'A', 'B', 2, 0, 1), fx('2', 'C', 'A', 1, 1, 2), fx('3', 'A', 'D', 0, 3, 3)]);
    expect(f.results).toEqual(['L', 'D', 'W']);
    expect(f.points).toBe(4);
    expect(f.home.played).toBe(2);
    expect(f.away.points).toBe(1);
  });
});

describe('notiser', () => {
  const live = (score: [number, number], status: Fixture['status'] = 'live-1h') => ({ fixture: { ...fx('m1', 'mff', 'aik', score[0], score[1], 1, status), minute: 20 } });
  const prefs: NotificationPrefs = { types: {}, overrides: {}, followedTeams: ['mff'], followedPlayers: [], followedCompetitions: [] };

  it('upptäcker avspark, mål (via resultat), halvtid och slut', () => {
    const s0 = live([0, 0], 'scheduled');
    const s1 = live([0, 0]);
    const s2 = live([1, 0]);
    const s3 = live([1, 0], 'halftime');
    const s4 = live([1, 0], 'finished');
    expect(diffSnapshots(s0, s1).map((a) => a.type)).toEqual(['kickoff']);
    expect(diffSnapshots(s1, s2).map((a) => a.type)).toEqual(['goal']);
    expect(diffSnapshots(s2, s3).map((a) => a.type)).toEqual(['halftime']);
    expect(diffSnapshots(s3, s4).map((a) => a.type)).toEqual(['fulltime']);
    expect(diffSnapshots(s2, s2)).toEqual([]);
  });

  it('första snapshot efter omstart ger inga falska notiser', () => {
    expect(diffSnapshots(undefined, live([2, 1], 'finished'))).toEqual([]);
  });

  it('per-entitet-inställningar och tysta timmar', () => {
    const goal = diffSnapshots(live([0, 0]), live([1, 0]))[0]!;
    expect(shouldNotify(goal, prefs)).toBe(true);
    expect(shouldNotify(goal, { ...prefs, followedTeams: [] })).toBe(false);
    expect(shouldNotify(goal, { ...prefs, overrides: { 'team:mff': { goal: false } } })).toBe(false);
    const ht = diffSnapshots(live([1, 0]), live([1, 0], 'halftime'))[0]!;
    expect(shouldNotify(ht, prefs)).toBe(false); // halvtid av som standard
    const ko = diffSnapshots(live([0, 0], 'scheduled'), live([0, 0]))[0]!;
    const quiet = { ...prefs, quietHours: { from: 23, to: 7, tzOffsetMinutes: 60 } };
    expect(shouldNotify(ko, quiet, new Date('2026-04-01T23:30:00Z'))).toBe(false);
    expect(shouldNotify(ko, quiet, new Date('2026-04-01T12:00:00Z'))).toBe(true);
  });

  it('dedup skickar samma notis högst en gång', () => {
    const d = new DedupStore();
    expect(d.claim('u1', 'm1:ev:1')).toBe(true);
    expect(d.claim('u1', 'm1:ev:1')).toBe(false);
    expect(d.claim('u2', 'm1:ev:1')).toBe(true);
  });
});

describe('sök', () => {
  const idx = new SearchIndex();
  idx.add([
    { id: '1', kind: 'team', title: 'Malmö FF', weight: 60 },
    { id: '2', kind: 'team', title: 'Atlético Madrid', aliases: ['Atleti'] },
    { id: '3', kind: 'player', title: 'Zlatan Ibrahimović' },
    { id: '4', kind: 'team', title: 'Manchester United', aliases: ['MUFC', 'Man Utd'] },
  ]);
  it('är okänslig för diakritiska tecken och skiftläge', () => {
    expect(idx.search('malmo')[0]!.title).toBe('Malmö FF');
    expect(idx.search('ATLETICO')[0]!.title).toBe('Atlético Madrid');
    expect(idx.search('ibrahimovic')[0]!.title).toBe('Zlatan Ibrahimović');
  });
  it('hittar alias, ordprefix och tolererar ett stavfel', () => {
    expect(idx.search('mufc')[0]!.id).toBe('4');
    expect(idx.search('united')[0]!.id).toBe('4');
    expect(idx.search('zlatn')[0]!.id).toBe('3');
    expect(idx.search('m', {})).toEqual([]);
  });
});

describe('nyheter', () => {
  it('kortar utdrag och rensar HTML – aldrig hela artikeln', () => {
    const s = cleanSummary(`<p>${'Lång text '.repeat(100)}</p><script>x</script>`)!;
    expect(s.length).toBeLessThanOrEqual(MAX_SUMMARY_CHARS + 1);
    expect(s).not.toContain('<');
    expect(s.endsWith('…')).toBe(true);
  });
  it('kategoriserar', () => {
    expect(categorize({ title: 'Malmö FF värvar mittfältare – klar för fyra år' })).toContain('transfers');
    expect(categorize({ title: 'Ny huvudtränare i AIK' })).toContain('managers');
    expect(categorize({ title: 'Korsbandsskada för stjärnan', summary: 'Skadad resten av säsongen' })).toContain('injuries');
  });
  it('tar bort dubbletter och rangordnar efter följda lag', () => {
    const now = Date.parse('2026-12-04T12:00:00Z');
    const item = (id: string, title: string, url: string, tags: string[], h: number): NewsItem => ({ id, title, url, source: 's', publishedAt: new Date(now - h * 3_600_000).toISOString(), categories: [], tags });
    const list = [item('1', 'Generell nyhet', 'https://a/1', [], 0), item('2', 'MFF vinner', 'https://a/2?utm=x', ['mff'], 5), item('3', 'MFF vinner!', 'https://b/2', ['mff'], 6)];
    expect(dedupeNews(list)).toHaveLength(2);
    expect(rankNews(list, { tags: ['mff'], categories: [] }, now)[0]!.id).toBe('2');
  });
});

describe('cache', () => {
  it('slår ihop samtidiga anrop och serverar inaktuell data medan den uppdateras', async () => {
    let t = 0;
    const c = new SwrCache(100, () => t);
    const load = vi.fn(async () => `v${load.mock.calls.length}`);
    const [a, b] = await Promise.all([c.get('k', { ttlMs: 10, staleTtlMs: 100 }, load), c.get('k', { ttlMs: 10, staleTtlMs: 100 }, load)]);
    expect(a).toBe('v1'); expect(b).toBe('v1'); expect(load).toHaveBeenCalledTimes(1);
    t = 50;
    expect(await c.get('k', { ttlMs: 10, staleTtlMs: 100 }, load)).toBe('v1'); // inaktuell men direkt
    await new Promise((r) => setTimeout(r, 0));
    expect(c.peek('k')).toBe('v2'); // uppdaterad i bakgrunden
  });
});

describe('DataHub', () => {
  const stub = (over: Partial<FootballProvider>): FootballProvider => ({
    id: 'openfootball', prefix: 'of', label: 'stub', capabilities: new Set(['fixtures', 'standings']), attribution: 'x', isLiveSource: false,
    supportsCompetition: () => true, ...over,
  });

  it('säger tydligt när ingen livekälla finns – visar aldrig falska liveuppgifter', async () => {
    const hub = new DataHub([stub({})]);
    const r = await hub.liveFixtures();
    expect(isUnavailable(r)).toBe(true);
    if (isUnavailable(r)) expect(r.reason).toBe('not-configured');
  });

  it('faller tillbaka till nästa källa vid fel och anger källa', async () => {
    const failing = stub({ id: 'api-football', prefix: 'af', capabilities: new Set(['fixtures']), fixturesByDate: async () => { throw new ProviderError('api-football', 'kvot', 429, 'rate-limit'); } });
    const ok = stub({ fixturesByDate: async () => [fx('of:1', 'A', 'B', 1, 0, 1)] });
    const hub = new DataHub([failing, ok]);
    const r = await hub.fixturesByDate('2026-04-01');
    expect(isUnavailable(r)).toBe(false);
    if (!isUnavailable(r)) { expect(r.source.provider).toBe('openfootball'); expect(r.source.live).toBe(false); }
  });

  it('routar id-uppslag till ägande källa via prefix', async () => {
    const af = stub({ id: 'api-football', prefix: 'af', capabilities: new Set(['events']), matchDetail: async (id) => ({ fixture: fx(id, 'A', 'B', 0, 0, 1), missing: [] }) });
    const hub = new DataHub([stub({}), af]);
    const r = await hub.matchDetail('af:5');
    expect(!isUnavailable(r) && r.source.provider).toBe('api-football');
    expect(isUnavailable(await hub.matchDetail('zz:1'))).toBe(true);
  });
});

describe('notiser vid omstart', () => {
  it('ger ingen avsparksnotis för en match som redan pågår när servern startar', () => {
    const f: Fixture = { id: 'x', competition: { id: 'c', name: 'c' }, kickoff: '2026-01-01T15:00:00Z', timeKnown: true, status: 'live-2h', minute: 70, home: { id: 'a', name: 'A' }, away: { id: 'b', name: 'B' }, score: { home: 1, away: 0 } };
    expect(diffSnapshots(undefined, { fixture: f })).toEqual([]);
  });
});
