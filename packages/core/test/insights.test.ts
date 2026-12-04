import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { fixtureDifficulty, knockoutBracket, knockoutWinner, matchStreaks, positionHistory, simulateSeason, teamStreaks } from '../src/insights';
import { backtest, fitModel, observationsFromFixtures } from '../src/prediction';
import { OpenFootballProvider } from '../src/providers/openFootball';
import type { FetchLike } from '../src/providers/provider';
import { computeStandings } from '../src/standings';
import type { Fixture } from '../src/types';

const load = (n: string) => JSON.parse(readFileSync(new URL(`./fixtures/${n}`, import.meta.url), 'utf8'));
const fetchMock: FetchLike = async (url) => {
  const body = url.includes('worldcup') ? load('of-worldcup-2026.json') : url.includes('2024-25') ? load('of-en1-2024-25.json') : load('of-en1-2025-26.json');
  return { ok: true, status: 200, headers: { get: () => null }, json: async () => body, text: async () => '' };
};
const provider = () => new OpenFootballProvider({ fetch: fetchMock, now: () => Date.parse('2026-12-04') });
const pl2425 = () => provider().competitionFixtures('premier-league', '2024-25');

const fx = (id: string, h: string, a: string, hg: number | null, ag: number | null, kickoff: string): Fixture => ({
  id, competition: { id: 'premier-league', name: 'Premier League' }, kickoff, timeKnown: true,
  status: hg === null ? 'scheduled' : 'finished', home: { id: `t:${h}`, name: h }, away: { id: `t:${a}`, name: a }, score: { home: hg, away: ag },
});

describe('hemma-, borta- och formtabell (riktig data: PL 2024/25)', () => {
  it('hemma + borta = hela tabellen för varje lag, formtabellen har högst N matcher', async () => {
    const f = await pl2425();
    const all = computeStandings('premier-league', '2024-25', f);
    const home = computeStandings('premier-league', '2024-25', f, { venue: 'home' });
    const away = computeStandings('premier-league', '2024-25', f, { venue: 'away' });
    const get = (t: typeof all, id: string) => t.rows.find((r) => r.team.id === id)!;
    for (const r of all.rows) {
      expect(get(home, r.team.id).points + get(away, r.team.id).points).toBe(r.points);
      expect(get(home, r.team.id).played).toBe(19);
      expect(get(home, r.team.id).goalsFor + get(away, r.team.id).goalsFor).toBe(r.goalsFor);
    }
    expect(all.rows[0]!.team.name).toMatch(/Liverpool/);
    expect(all.rows[0]!.points).toBe(84);
    // Zoner gäller bara riktiga tabellen.
    expect(all.rows[0]!.zone).toBeDefined();
    expect(home.rows.every((r) => r.zone === undefined)).toBe(true);
    const form = computeStandings('premier-league', '2024-25', f, { lastN: 5 });
    expect(form.rows.every((r) => r.played === 5 && r.points <= 15)).toBe(true);
  });
});

describe('sviter', () => {
  it('räknar pågående rad, tar bort överlappande och kräver underlag', () => {
    const f = [
      fx('1', 'A', 'B', 0, 2, '2025-01-01T15:00:00Z'),
      fx('2', 'A', 'C', 2, 0, '2025-01-08T15:00:00Z'),
      fx('3', 'D', 'A', 0, 1, '2025-01-15T15:00:00Z'),
      fx('4', 'A', 'E', 3, 0, '2025-01-22T15:00:00Z'),
      fx('5', 'F', 'A', 0, 0, '2025-01-29T15:00:00Z'),
      fx('6', 'A', 'G', 0, 0, '2025-02-05T15:00:00Z'),
      fx('7', 'A', 'H', null, null, '2025-02-12T15:00:00Z'),
    ];
    const s = teamStreaks('t:A', f, { venues: ['all'] });
    const kinds = Object.fromEntries(s.map((x) => [x.kind, x.count]));
    expect(kinds['unbeaten']).toBe(5);
    expect(kinds['clean-sheets']).toBe(5);
    expect(kinds['wins']).toBeUndefined(); // senaste matchen var oavgjord
    expect(kinds['under25']).toBe(5); // 5 av 6 under 2,5
    expect(s.find((x) => x.kind === 'unbeaten')!.fixtureIds).toEqual(['6', '5', '4', '3', '2']);
    expect(s.find((x) => x.kind === 'unbeaten')!.label).toBe('Obesegrade i 5 matcher');
    // Inför match 4 räknas bara matcher 1–3.
    const pre = matchStreaks(f[3]!, f);
    expect(pre.home.find((x) => x.kind === 'wins')).toBeUndefined(); // bara 2 raka segrar före match 4
    const pre2 = teamStreaks('t:A', f, { before: Date.parse(f[3]!.kickoff), venues: ['all'], minRun: 2 });
    expect(pre2.find((x) => x.kind === 'wins')!.fixtureIds).toEqual(['3', '2']);
  });

  it('varje svit i riktig data stämmer mot sina matcher och bryts av matchen före', async () => {
    const f = await pl2425();
    const teams = [...new Set(f.map((x) => x.home.id))];
    let checked = 0;
    for (const t of teams) {
      for (const s of teamStreaks(t, f, { venues: ['all'] }).filter((x) => x.of === undefined)) {
        expect(s.fixtureIds.length).toBe(s.count);
        const own = f.filter((x) => x.home.id === t || x.away.id === t).sort((a, b) => b.kickoff.localeCompare(a.kickoff));
        expect(own.slice(0, s.count).map((x) => x.id)).toEqual(s.fixtureIds);
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(5);
  });
});

describe('tabellplacering över säsongen (riktig data: PL 2024/25)', () => {
  it('38 omgångar och sista punkten = sluttabellen', async () => {
    const f = await pl2425();
    const h = positionHistory('premier-league', '2024-25', f);
    expect(h.steps.length).toBe(38);
    expect(h.teams.length).toBe(20);
    const final = computeStandings('premier-league', '2024-25', f);
    for (const r of final.rows) {
      const t = h.teams.find((x) => x.team.id === r.team.id)!;
      expect(t.ranks.at(-1)).toBe(r.rank);
      expect(t.points.at(-1)).toBe(r.points);
    }
    const pool = h.teams.find((x) => /Liverpool/.test(x.team.name))!;
    expect(pool.ranks[0]).not.toBeNull();
    // Poängen kan aldrig minska mellan omgångar.
    for (const t of h.teams) for (let i = 1; i < t.points.length; i++) expect(t.points[i]! >= (t.points[i - 1] ?? 0)).toBe(true);
  });
});

describe('säsongssimulering (riktig data, säsongen avbruten efter 1 mars 2025)', () => {
  it('sannolikheter summerar rätt, och ledaren är favorit', async () => {
    const f = await pl2425();
    const cut = '2025-03-01T00:00:00Z';
    const partial = f.map((x) => (x.kickoff >= cut ? { ...x, status: 'scheduled' as const, score: { home: null, away: null } } : x));
    const obs = observationsFromFixtures(partial);
    const model = fitModel(obs, Date.parse(cut));
    const sim = simulateSeason('premier-league', '2024-25', partial, model, { iterations: 2000, seed: 7 });
    expect(sim.remainingFixtures).toBe(f.filter((x) => x.kickoff >= cut).length);
    expect(sim.skippedFixtures).toBe(0);
    const titleSum = sim.teams.reduce((a, t) => a + t.title, 0);
    expect(titleSum).toBeCloseTo(1, 6);
    for (const t of sim.teams) {
      expect(t.positions.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 6);
      expect(t.expectedPoints).toBeGreaterThanOrEqual(t.currentPoints);
    }
    const leader = sim.teams.find((t) => t.currentRank === 1)!;
    expect(leader.team.name).toMatch(/Liverpool/);
    expect(leader.title).toBeGreaterThan(0.8);
    // Nedflyttningszonen har 3 platser: summan över lag = 3.
    const rel = sim.zones.find((z) => /nedfl/i.test(z.label));
    expect(rel).toBeDefined();
    expect(sim.teams.reduce((a, t) => a + (t.zones[rel!.label] ?? 0), 0)).toBeCloseTo(3, 6);
    // Samma frö ger samma resultat.
    const again = simulateSeason('premier-league', '2024-25', partial, model, { iterations: 2000, seed: 7 });
    expect(again.teams[0]!.title).toBe(sim.teams[0]!.title);
  });

  it('modellen som används är validerad på samma data', async () => {
    const f = [...(await provider().competitionFixtures('premier-league', '2024-25'))];
    expect(backtest(observationsFromFixtures(f), { minMatches: 150 }).validated).toBe(true);
  });
});

describe('schemats svårighetsgrad', () => {
  it('tabellbaserat utan modell, och modellbaserat med', async () => {
    const f = await pl2425();
    const cut = '2025-03-01T00:00:00Z';
    const partial = f.map((x) => (x.kickoff >= cut ? { ...x, status: 'scheduled' as const, score: { home: null, away: null } } : x));
    const table = computeStandings('premier-league', '2024-25', partial);
    const team = table.rows[19]!.team.id; // sist i tabellen
    const byRank = fixtureDifficulty(team, partial, { standings: table, now: Date.parse(cut) });
    expect(byRank).toHaveLength(5);
    expect(byRank.every((d) => d.reason.includes('ligger'))).toBe(true);
    const model = fitModel(observationsFromFixtures(partial), Date.parse(cut));
    const byModel = fixtureDifficulty(team, partial, { model, now: Date.parse(cut) });
    expect(byModel.every((d) => d.winProbability !== undefined && d.reason.startsWith('Validerad modell'))).toBe(true);
    // Mot ledaren ska det vara svårare än mot ett lag i nedre halvan.
    const vsLeader = fixtureDifficulty(table.rows[0]!.team.id, partial, { model, now: Date.parse(cut), next: 30 });
    expect(Math.min(...vsLeader.map((d) => d.difficulty))).toBeLessThanOrEqual(2);
  });
});

describe('utslagsträd (riktig data: VM 2026)', () => {
  it('omgångar, länkning och vinnare inklusive straffar', async () => {
    const f = await provider().competitionFixtures('world-cup', '2026');
    const b = knockoutBracket(f)!;
    expect(b.rounds.map((r) => [r.label, r.matches.length])).toEqual([
      ['Sextondelsfinal', 16], ['Åttondelsfinal', 8], ['Kvartsfinal', 4], ['Semifinal', 2], ['Final', 1],
    ]);
    expect(b.linked).toBe(true);
    expect(b.thirdPlace).toBeDefined();
    // Varje match i omgång k+1 spelas av vinnarna från match 2j och 2j+1 i omgång k.
    for (let k = 0; k < b.rounds.length - 1; k++) {
      const cur = b.rounds[k]!.matches, next = b.rounds[k + 1]!.matches;
      next.forEach((m, j) => {
        const teams = new Set([m.fixture.home.id, m.fixture.away.id]);
        expect(teams.has(cur[2 * j]!.winnerId!)).toBe(true);
        expect(teams.has(cur[2 * j + 1]!.winnerId!)).toBe(true);
      });
    }
    // Minst en match avgjordes på straffar och har ändå en vinnare.
    const pens = b.rounds.flatMap((r) => r.matches).filter((m) => m.fixture.penalties);
    expect(pens.length).toBeGreaterThan(0);
    for (const m of pens) expect(m.winnerId).toBe(knockoutWinner(m.fixture));
    expect(b.rounds.flatMap((r) => r.matches).every((m) => m.winnerId)).toBe(true);
  });

  it('ligor utan slutspel ger inget träd', async () => {
    expect(knockoutBracket(await pl2425())).toBeNull();
  });
});

describe('kalenderexport (iCalendar)', () => {
  it('giltig struktur, UTC-tider, heldag utan klockslag, escaping och radbrytning', async () => {
    const { toICalendar } = await import('../src/calendar');
    const long = 'Ett mycket långt arenanamn med å, ä och ö som definitivt överskrider sjuttiofem oktetter på en rad';
    const ics = toICalendar([
      { ...fx('of:x;1', 'Malmö FF', 'AIK', null, null, '2026-04-05T13:00:00Z'), venue: long, round: 'Omgång 1' },
      { ...fx('of:x2', 'A, B', 'C', null, null, '2026-04-12T00:00:00Z'), timeKnown: false },
      { ...fx('of:x3', 'D', 'E', null, null, '2026-04-19T15:00:00Z'), status: 'cancelled' },
    ], { name: 'Test', source: 'openfootball', now: Date.parse('2026-01-01T00:00:00Z') });
    const lines = ics.split('\r\n');
    expect(lines[0]).toBe('BEGIN:VCALENDAR');
    expect(ics.endsWith('END:VCALENDAR\r\n')).toBe(true);
    expect(lines.filter((l) => l === 'BEGIN:VEVENT')).toHaveLength(2); // inställd match utelämnas
    expect(ics).toContain('DTSTART:20260405T130000Z');
    expect(ics).toContain('DTEND:20260405T145500Z');
    expect(ics).toContain('DTSTART;VALUE=DATE:20260412');
    expect(ics).toContain('UID:of:x\\;1@ultimate-football');
    expect(ics).toContain('SUMMARY:A\\, B – C');
    const enc = new TextEncoder();
    for (const l of lines) expect(enc.encode(l).length).toBeLessThanOrEqual(75);
    // Hopfogad igen blir arenanamnet intakt.
    expect(ics.replace(/\r\n /g, '')).toContain(`LOCATION:${long.replace(/,/g, '\\,')}`);
  });
});

describe('korta lagnamn', () => {
  it('entydiga korta namn för hela PL', async () => {
    const { compactTeamNames } = await import('../src/text');
    const f = await pl2425();
    const names = [...new Set(f.map((x) => x.home.name))];
    const m = compactTeamNames(names);
    const labels = [...m.values()];
    expect(new Set(labels).size).toBe(labels.length);
    expect(labels.every((l) => l.length <= 14)).toBe(true);
    const by = (re: RegExp) => m.get(names.find((n) => re.test(n))!);
    expect(by(/Manchester City/)).toBe('Man City');
    expect(by(/Manchester United/)).toBe('Man United');
    expect(by(/Brighton/)).toBe('Brighton');
    expect(by(/Newcastle/)).toBe('Newcastle');
    expect(by(/Aston Villa/)).toBe('Aston Villa');
    expect(by(/Crystal Palace/)).toBe('Crystal Palace');
    expect(by(/Wolverhampton/)).toBe('Wolverhampton');
    console.log(labels.join(', '));
  });
});

describe('livetabell via DataHub', () => {
  it('räknar in pågående matcher och säger hur många', async () => {
    const { DataHub } = await import('../src/hub');
    const live = { ...fx('af:9', 'C', 'A', 2, 0, '2026-12-04T15:00:00Z'), status: 'live-2h' as const, minute: 70 };
    const fixtures = [fx('af:1', 'A', 'B', 1, 0, '2026-11-01T15:00:00Z'), fx('af:2', 'C', 'D', 0, 0, '2026-11-01T15:00:00Z'), live];
    const hub = new DataHub([{
      id: 'api-football', prefix: 'af', label: 'stub', capabilities: new Set(['fixtures']), attribution: 'x', isLiveSource: true,
      supportsCompetition: () => true, competitionFixtures: async () => fixtures,
    }], () => Date.parse('2026-12-04T16:10:00Z'));
    const r = await hub.standingsView('premier-league', 'live');
    if ('unavailable' in r) throw new Error(r.message);
    expect(r.data.liveMatches).toBe(1);
    expect(r.data.note).toMatch(/1 pågående match/);
    expect(r.data.rows[0]!.team.name).toBe('C'); // 1+3 p med livematchen
    const plain = computeStandings('premier-league', '2026-27', fixtures);
    expect(plain.rows[0]!.team.name).toBe('A');
  });
});
