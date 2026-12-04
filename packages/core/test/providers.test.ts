import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ApiFootballProvider } from '../src/providers/apiFootball';
import { FootballDataProvider } from '../src/providers/footballData';
import { OpenFootballProvider } from '../src/providers/openFootball';
import { ProviderError, type FetchLike } from '../src/providers/provider';

const fixture = (name: string) => JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8'));

function mockFetch(routes: Record<string, unknown>, calls: string[] = []): FetchLike {
  return async (url, init) => {
    calls.push(url + ' ' + JSON.stringify(init?.headers ?? {}));
    const key = Object.keys(routes).find((k) => url.includes(k));
    const body = key ? routes[key] : undefined;
    return {
      ok: !!key, status: key ? 200 : 404, headers: { get: () => null },
      json: async () => body, text: async () => JSON.stringify(body),
    };
  };
}

describe('API-Football', () => {
  it('mappar matchdetalj: händelser, uppställningar, statistik, xG och spelarbetyg', async () => {
    const calls: string[] = [];
    const p = new ApiFootballProvider({ apiKey: 'k', fetch: mockFetch({ 'fixtures?id=1035001': fixture('af-fixture-detail.json') }, calls) });
    const d = await p.matchDetail('af:1035001');
    expect(calls[0]).toContain('https://v3.football.api-sports.io/fixtures?id=1035001');
    expect(calls[0]).toContain('x-apisports-key');
    expect(d.fixture.competition.id).toBe('allsvenskan');
    expect(d.fixture.status).toBe('live-2h');
    expect(d.fixture.minute).toBe(67);
    expect(d.fixture.score).toEqual({ home: 2, away: 1 });
    expect(d.fixture.referee).toBe('Glenn Nyberg');
    expect(d.events!.map((e) => e.type)).toEqual(['goal', 'penalty-goal', 'yellow', 'goal', 'substitution']);
    expect(d.events![0]!.related?.name).toBe('B. Passare');
    expect(d.events![2]!.extraMinute).toBe(2);
    expect(d.lineups![0]!.formation).toBe('4-3-3');
    expect(d.lineups![0]!.startXI[0]!.position).toBe('GK');
    expect(d.stats!.home).toMatchObject({ possession: 58, shots: 14, shotsOnTarget: 6, xg: 1.87, passAccuracy: 84 });
    expect(d.stats!.home.offsides).toBeUndefined(); // null => levereras ej, inte 0
    expect(d.stats!.away.offsides).toBe(2);
    expect(d.players![0]).toMatchObject({ rating: 7.8, goals: 1, keyPasses: 2 });
    expect(d.missing).toEqual([]);
  });

  it('händelse-id:n är stabila mellan hämtningar (för dedup av notiser)', async () => {
    const p = new ApiFootballProvider({ apiKey: 'k', fetch: mockFetch({ 'fixtures?id=': fixture('af-fixture-detail.json') }) });
    const a = await p.matchDetail('af:1035001');
    const b = await p.matchDetail('af:1035001');
    expect(a.events!.map((e) => e.id)).toEqual(b.events!.map((e) => e.id));
    expect(new Set(a.events!.map((e) => e.id)).size).toBe(a.events!.length);
  });

  it('kastar ProviderError när API:t svarar med errors-objekt (HTTP 200)', async () => {
    const p = new ApiFootballProvider({ apiKey: 'bad', fetch: mockFetch({ fixtures: { errors: { token: 'Error/Missing application key.' }, response: [] } }) });
    await expect(p.liveFixtures()).rejects.toMatchObject({ kind: 'auth' });
  });

  it('mappar tabell med leverantörens zonbeskrivning och form senast-först', async () => {
    const p = new ApiFootballProvider({ apiKey: 'k', fetch: mockFetch({ standings: { errors: [], response: [{ league: { standings: [[
      { rank: 1, team: { id: 375, name: 'Malmo FF' }, points: 40, goalsDiff: 20, group: 'Allsvenskan', form: 'LWWDW', description: 'Promotion - Champions League (Qualification)', all: { played: 17, win: 12, draw: 4, lose: 1, goals: { for: 35, against: 15 } } },
      { rank: 16, team: { id: 1, name: 'Bottom' }, points: 5, goalsDiff: -20, group: 'Allsvenskan', form: null, description: null, all: { played: 17, win: 1, draw: 2, lose: 14, goals: { for: 10, against: 30 } } },
    ]] } }] } }) });
    const st = await p.standings('allsvenskan', '2026');
    expect(st.rows[0]!.form).toEqual(['W', 'D', 'W', 'W', 'L']);
    expect(st.rows[0]!.zoneLabel).toContain('Champions League');
    expect(st.rows[1]!.zone).toBe('relegation');
  });

  it('slår upp liga-id via namn när det inte är känt', async () => {
    const calls: string[] = [];
    const p = new ApiFootballProvider({ apiKey: 'k', fetch: mockFetch({ 'leagues?': { errors: [], response: [{ league: { id: 44, name: 'Damallsvenskan' } }] }, 'fixtures?league=44': { errors: [], response: [] } }, calls) });
    await p.competitionFixtures('damallsvenskan', '2026');
    expect(calls[0]).toContain('leagues?name=Damallsvenskan&country=Sweden');
    expect(calls[1]).toContain('fixtures?league=44&season=2026');
  });
});

describe('football-data.org', () => {
  it('mappar matcher och markerar saknade kapabiliteter', async () => {
    const m = { id: 99, utcDate: '2026-12-05T15:00:00Z', status: 'IN_PLAY', minute: 63, competition: { id: 2021, name: 'Premier League', code: 'PL' }, homeTeam: { id: 57, name: 'Arsenal FC', shortName: 'Arsenal' }, awayTeam: { id: 61, name: 'Chelsea FC' }, score: { duration: 'REGULAR', fullTime: { home: 1, away: 0 }, halfTime: { home: 0, away: 0 } }, referees: [{ name: 'M. Oliver', type: 'REFEREE' }] };
    const p = new FootballDataProvider({ apiKey: 'k', fetch: mockFetch({ '/matches/99': m }) });
    const d = await p.matchDetail('fd:99');
    expect(d.fixture).toMatchObject({ status: 'live-2h', minute: 63, referee: 'M. Oliver', competition: { id: 'premier-league' } });
    expect(d.missing).toContain('lineups');
    expect(d.events).toBeUndefined();
  });

  it('401 ger auth-fel', async () => {
    const p = new FootballDataProvider({ apiKey: 'k', fetch: async () => ({ ok: false, status: 401, headers: { get: () => null }, json: async () => ({}), text: async () => '' }) });
    await expect(p.liveFixtures()).rejects.toBeInstanceOf(ProviderError);
  });
});

describe('openfootball (riktig data)', () => {
  const of2425 = fixture('of-en1-2024-25.json');
  const p = new OpenFootballProvider({ fetch: mockFetch({ '2024-25/en.1.json': of2425 }), now: () => Date.parse('2026-12-04T00:00:00Z') });

  it('räknar fram korrekt slutsställning för Premier League 2024/25', async () => {
    const st = await p.standings('premier-league', '2024-25');
    expect(st.rows).toHaveLength(20);
    expect(st.rows[0]!.team.name).toMatch(/Liverpool/);
    expect(st.rows[0]!.points).toBe(84);
    expect(st.rows[0]!.zone).toBe('champions');
    expect(st.rows.every((r) => r.played === 38)).toBe(true);
    const bottom3 = st.rows.slice(17).map((r) => r.team.name).join(' ');
    expect(bottom3).toMatch(/Leicester/);
    expect(bottom3).toMatch(/Ipswich/);
    expect(bottom3).toMatch(/Southampton/);
    expect(st.rows.at(-1)!.zone).toBe('relegation');
    const gf = st.rows.reduce((s, r) => s + r.goalsFor, 0);
    const ga = st.rows.reduce((s, r) => s + r.goalsAgainst, 0);
    expect(gf).toBe(ga);
  });

  it('konverterar lokal avsparkstid till UTC (BST på sommaren)', async () => {
    const fx = await p.competitionFixtures('premier-league', '2024-25');
    const first = fx.find((f) => f.kickoff.startsWith('2024-08-16'))!;
    expect(first.kickoff).toBe('2024-08-16T19:00:00.000Z'); // 20:00 BST
    expect(first.status).toBe('finished');
  });

  it('gissar aldrig resultat: passerat datum utan resultat => unknown', async () => {
    const pp = new OpenFootballProvider({ fetch: mockFetch({ 'x/en.1.json': { matches: [{ date: '2026-11-01', time: '15:00', team1: 'A FC', team2: 'B FC' }, { date: '2027-01-01', team1: 'A FC', team2: 'B FC' }] } }), now: () => Date.parse('2026-12-04T00:00:00Z') });
    const fx = await pp.competitionFixtures('premier-league', 'x');
    expect(fx[0]!.status).toBe('unknown');
    expect(fx[0]!.score.home).toBeNull();
    expect(fx[1]!.status).toBe('scheduled');
    expect(fx[1]!.timeKnown).toBe(false);
  });
});
