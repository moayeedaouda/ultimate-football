import {
  type AvailabilityRecord, type Broadcast, type Capability, type Fixture, type FootballProvider, type Lineup, type MatchDetail, type MatchEvent,
  type NewsItem, type Player, type PlayerMatchStats, type PlayerProfile, type Position, type SeasonPlayerStats, type Standings, type Team,
  type Transfer, computeStandings, LIVE_STATUSES, ProviderError, classifyNews,
} from '@ufa/core';

/**
 * TESTDATA – helt påhittade lag, spelare och matcher för att kunna visa och testa funktioner som
 * kräver licensierad data (händelser, betyg, skador, övergångar, födelsedagar, TV).
 *
 * - Aktiveras bara med DEMO_DATA=1.
 * - Egen leverantör ("demo") med egna id:n ("demo:") – blandas aldrig ihop med riktiga matcher.
 * - Alla namn är fiktiva och märkta. Appen visar en tydlig TESTDATA-etikett på allt härifrån.
 */
const P = 'demo';
export const DEMO_COMPETITION = 'demo:testligan';
export const DEMO_LABEL = 'TESTDATA – påhittade lag och matcher';

const TEAMS = ['Testlag Nord', 'Testlag Syd', 'Testlag Öst', 'Testlag Väst', 'Provstad IF', 'Exempelby FK', 'Låtsasvik BK', 'Fiktiva FF'];
const FIRST = ['Alex', 'Kim', 'Robin', 'Sam', 'Charlie', 'Noa', 'Love', 'Billie', 'Eli', 'Mika', 'Ture', 'Vide', 'Iris', 'Juni', 'Ellis', 'Nour'];
const LAST = ['Testsson', 'Provberg', 'Exempelström', 'Låtsasdahl', 'Fiktivsson', 'Demolin'];
const POS: Position[] = ['GK', 'DF', 'DF', 'DF', 'DF', 'MF', 'MF', 'MF', 'FW', 'FW', 'FW', 'GK', 'DF', 'MF', 'FW', 'MF'];

/** Deterministisk slump så att testdatan är stabil mellan anrop. */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
}
const hash = (str: string) => [...str].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7);

const teamId = (i: number) => `${P}:team-${i}`;
const playerId = (t: number, n: number) => `${P}:player-${t}-${n}`;

/** Strikt tolkning av test-id:n – ogiltiga id:n ger "hittades inte" i stället för skräpdata. */
function teamIdx(id: string): number {
  const m = /^demo:team-(\d+)$/.exec(id);
  const t = m ? Number(m[1]) : NaN;
  if (!Number.isInteger(t) || !TEAMS[t]) throw new ProviderError('demo', 'Hittades inte', 404, 'not-found');
  return t;
}
function playerIdx(id: string): [number, number] {
  const m = /^demo:player-(\d+)-(\d+)$/.exec(id);
  if (!m || !TEAMS[Number(m[1])]) throw new ProviderError('demo', 'Hittades inte', 404, 'not-found');
  return [Number(m[1]), Number(m[2])];
}

function squad(t: number, now: Date): Player[] {
  return POS.map((pos, n) => {
    const r = rng(t * 100 + n);
    // Några spelare fyller år idag och de närmaste dagarna, för att kunna visa kalendern.
    const offset = (t * 16 + n) % 40;
    const bd = new Date(now.getTime() + (offset - 2) * 86_400_000);
    const age = 18 + Math.floor(r() * 16);
    return {
      id: playerId(t, n), name: `${FIRST[(t * 3 + n) % FIRST.length]} ${LAST[(t + n) % LAST.length]} (test)`,
      position: pos, shirtNumber: n + 1, nationality: 'Testland',
      birthDate: `${bd.getUTCFullYear() - age}-${String(bd.getUTCMonth() + 1).padStart(2, '0')}-${String(bd.getUTCDate()).padStart(2, '0')}`,
      heightCm: 170 + Math.floor(r() * 25),
      team: { id: teamId(t), name: TEAMS[t]! },
    };
  });
}

export class DemoProvider implements FootballProvider {
  readonly id = 'demo' as const;
  readonly prefix = P;
  readonly label = 'TESTDATA (påhittad)';
  readonly isLiveSource = true;
  readonly liveRefreshMs = 30_000;
  readonly attribution = DEMO_LABEL;
  readonly capabilities: ReadonlySet<Capability> = new Set<Capability>(['fixtures', 'live', 'events', 'lineups', 'matchStats', 'playerMatchStats', 'xg', 'standings', 'topScorers', 'teams', 'squads', 'players', 'injuries', 'transfers', 'birthdays', 'careers', 'ratings']);

  constructor(private now: () => number = Date.now) {}

  supportsCompetition(id: string) {
    return id === DEMO_COMPETITION;
  }

  /** Dubbelserie där omgångarna ligger var tredje dag, centrerat kring idag. */
  private schedule(): Fixture[] {
    const now = new Date(this.now());
    const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
    const n = TEAMS.length;
    const rounds: Array<Array<[number, number]>> = [];
    const idx = [...Array(n).keys()];
    for (let r = 0; r < n - 1; r++) {
      const pairs: Array<[number, number]> = [];
      for (let i = 0; i < n / 2; i++) pairs.push(r % 2 ? [idx[i]!, idx[n - 1 - i]!] : [idx[n - 1 - i]!, idx[i]!]);
      rounds.push(pairs);
      idx.splice(1, 0, idx.pop()!);
    }
    const all = [...rounds, ...rounds.map((r) => r.map(([a, b]) => [b, a] as [number, number]))];
    const out: Fixture[] = [];
    all.forEach((pairs, r) => {
      const day = today + (r - 9) * 3 * 86_400_000;
      pairs.forEach(([h, a], i) => {
        const kickoff = new Date(day + (13 + i * 2) * 3_600_000);
        out.push(this.fixture(`${r}-${h}-${a}`, r + 1, h, a, kickoff));
      });
    });
    return out;
  }

  private fixture(key: string, round: number, h: number, a: number, kickoff: Date): Fixture {
    const r = rng(hash(key));
    const now = this.now();
    const elapsed = Math.floor((now - kickoff.getTime()) / 60_000);
    const hg = Math.floor(r() * 3.2), ag = Math.floor(r() * 2.6);
    let status: Fixture['status'] = 'scheduled', minute: number | undefined, score = { home: null as number | null, away: null as number | null };
    if (elapsed >= 115) { status = 'finished'; score = { home: hg, away: ag }; }
    else if (elapsed >= 0) {
      minute = elapsed < 45 ? elapsed + 1 : elapsed < 60 ? 45 : Math.min(90, elapsed - 14);
      status = elapsed < 45 ? 'live-1h' : elapsed < 60 ? 'halftime' : 'live-2h';
      const frac = Math.min(1, (minute ?? 0) / 90);
      score = { home: Math.floor(hg * frac), away: Math.floor(ag * frac) };
    }
    return {
      id: `${P}:${key}`, competition: { id: DEMO_COMPETITION, name: 'Testligan (TESTDATA)', country: { name: 'Testland' } },
      round: `Omgång ${round}`, kickoff: kickoff.toISOString(), timeKnown: true, status, minute,
      home: { id: teamId(h), name: TEAMS[h]! }, away: { id: teamId(a), name: TEAMS[a]! }, score,
      halftime: status === 'finished' ? { home: Math.min(hg, Math.floor(hg / 2 + 0.5)), away: Math.min(ag, Math.floor(ag / 2)) } : undefined,
      venue: `${TEAMS[h]} Arena (test)`, referee: 'Domare Test',
    };
  }

  async fixturesByDate(date: string) {
    return this.schedule().filter((f) => f.kickoff.slice(0, 10) === date);
  }
  async liveFixtures() {
    return this.schedule().filter((f) => LIVE_STATUSES.has(f.status));
  }
  async competitionFixtures() {
    return this.schedule();
  }
  async teamFixtures(id: string) {
    return this.schedule().filter((f) => f.home.id === id || f.away.id === id);
  }
  async headToHead(a: string, b: string) {
    return this.schedule().filter((f) => (f.home.id === a && f.away.id === b) || (f.home.id === b && f.away.id === a));
  }
  async standings(): Promise<Standings> {
    return computeStandings(DEMO_COMPETITION, 'test', this.schedule());
  }

  async matchDetail(id: string): Promise<MatchDetail> {
    const f = this.schedule().find((x) => x.id === id);
    if (!f) throw new ProviderError(this.id, 'Hittades inte', 404, 'not-found');
    const hi = Number(f.home.id.split('-').pop()), ai = Number(f.away.id.split('-').pop());
    const now = new Date(this.now());
    const lineup = (t: number, teamRef: string): Lineup => {
      const sq = squad(t, now);
      const grid = ['1:1', '2:4', '2:3', '2:2', '2:1', '3:3', '3:2', '3:1', '4:3', '4:2', '4:1'];
      return { teamId: teamRef, formation: '4-3-3', coach: { id: `${P}:coach-${t}`, name: `Tränare ${TEAMS[t]} (test)` }, startXI: sq.slice(0, 11).map((p, i) => ({ player: { id: p.id, name: p.name }, number: p.shirtNumber, position: p.position, grid: grid[i] })), substitutes: sq.slice(11).map((p) => ({ player: { id: p.id, name: p.name }, number: p.shirtNumber, position: p.position })) };
    };
    const lineups = Date.parse(f.kickoff) - this.now() < 60 * 60_000 ? [lineup(hi, f.home.id), lineup(ai, f.away.id)] : undefined;
    if (f.status === 'scheduled') return { fixture: f, lineups, missing: lineups ? [] : ['lineups'] };
    const r = rng(hash(f.id));
    const events: MatchEvent[] = [];
    const goals = (n: number, t: number, team: string) => {
      for (let g = 0; g < n; g++) {
        const sq = squad(t, now);
        const scorer = sq[8 + Math.floor(r() * 3)]!, assist = sq[5 + Math.floor(r() * 3)]!;
        events.push({ id: `${f.id}:g:${team}:${g}`, minute: 5 + Math.floor(r() * 80), type: 'goal', teamId: team, player: { id: scorer.id, name: scorer.name }, related: { id: assist.id, name: assist.name } });
      }
    };
    goals(f.score.home ?? 0, hi, f.home.id);
    goals(f.score.away ?? 0, ai, f.away.id);
    const yp = squad(ai, now)[2]!;
    events.push({ id: `${f.id}:y1`, minute: 34, type: 'yellow', teamId: f.away.id, player: { id: yp.id, name: yp.name } });
    events.sort((a, b) => a.minute - b.minute);
    const stats = (seed: number) => {
      const q = rng(seed);
      const shots = 6 + Math.floor(q() * 12);
      return { shots, shotsOnTarget: Math.floor(shots * (0.3 + q() * 0.3)), possession: 0, corners: Math.floor(q() * 9), fouls: 6 + Math.floor(q() * 9), passes: 300 + Math.floor(q() * 300), passAccuracy: 70 + Math.floor(q() * 20), xg: Math.round(q() * 260) / 100, saves: Math.floor(q() * 5), yellowCards: 1 };
    };
    const hs = stats(hash(f.id) + 1), as = stats(hash(f.id) + 2);
    hs.possession = 35 + Math.floor(r() * 30); as.possession = 100 - hs.possession;
    const players = (t: number, team: string, goalsFor: MatchEvent[]): PlayerMatchStats[] => squad(t, now).slice(0, 11).map((p, i) => {
      const q = rng(hash(p.id + f.id));
      return {
        player: { id: p.id, name: p.name }, teamId: team, minutes: 90, goals: goalsFor.filter((e) => e.player?.id === p.id).length,
        assists: goalsFor.filter((e) => e.related?.id === p.id).length, shots: p.position === 'FW' ? 1 + Math.floor(q() * 4) : Math.floor(q() * 2),
        shotsOnTarget: p.position === 'FW' ? Math.floor(q() * 3) : 0, passes: 20 + Math.floor(q() * 50), keyPasses: Math.floor(q() * (p.position === 'MF' ? 4 : 2)),
        passAccuracy: 68 + Math.floor(q() * 27), tackles: Math.floor(q() * (p.position === 'DF' ? 6 : 3)), interceptions: Math.floor(q() * (p.position === 'DF' ? 5 : 2)),
        duels: 4 + Math.floor(q() * 12), duelsWon: 2 + Math.floor(q() * 6), dribbles: Math.floor(q() * 3), foulsCommitted: Math.floor(q() * 3),
        xg: p.position === 'FW' ? Math.round(q() * 80) / 100 : undefined, rating: undefined, ...(i === 0 ? { shots: 0, shotsOnTarget: 0 } : {}),
      };
    }).map((s) => ({ ...s, duelsWon: Math.min(s.duelsWon!, s.duels!) }));
    return {
      fixture: f, events, lineups: lineups ?? [lineup(hi, f.home.id), lineup(ai, f.away.id)], stats: { home: hs, away: as },
      players: [...players(hi, f.home.id, events.filter((e) => e.teamId === f.home.id && e.type === 'goal')), ...players(ai, f.away.id, events.filter((e) => e.teamId === f.away.id && e.type === 'goal'))],
      missing: [], notes: [DEMO_LABEL],
    };
  }

  async team(id: string): Promise<{ team: Team; squad?: Player[] }> {
    const t = teamIdx(id);
    return { team: { id, name: TEAMS[t]!, country: 'Testland', founded: 1900 + t, venue: { name: `${TEAMS[t]} Arena (test)`, capacity: 10_000 + t * 1000 }, coach: { id: `${P}:coach-${t}`, name: `Tränare ${TEAMS[t]} (test)` } }, squad: squad(t, new Date(this.now())) };
  }

  async squadPlayers(id: string) {
    return squad(teamIdx(id), new Date(this.now()));
  }

  private seasonStats(p: Player): SeasonPlayerStats {
    const q = rng(hash(p.id));
    const apps = 8 + Math.floor(q() * 6);
    return {
      player: p, team: p.team, competitionId: DEMO_COMPETITION, season: 'test', appearances: apps, starts: apps - 1, minutes: apps * 80,
      goals: p.position === 'FW' ? Math.floor(q() * 9) : Math.floor(q() * 2), assists: Math.floor(q() * 5), shots: Math.floor(q() * 30), shotsOnTarget: Math.floor(q() * 12),
      passes: 200 + Math.floor(q() * 600), keyPasses: Math.floor(q() * 20), passAccuracy: 70 + Math.floor(q() * 20), tackles: Math.floor(q() * 30), interceptions: Math.floor(q() * 20),
      duels: 50 + Math.floor(q() * 80), duelsWon: 30 + Math.floor(q() * 30), rating: Math.round((6.2 + q() * 1.2) * 100) / 100, yellow: Math.floor(q() * 4), red: 0,
    };
  }

  async player(id: string): Promise<{ player: Player; seasons: SeasonPlayerStats[] }> {
    const [t, n] = playerIdx(id);
    const p = squad(t, new Date(this.now()))[n];
    if (!p) throw new ProviderError(this.id, 'Hittades inte', 404, 'not-found');
    return { player: p, seasons: [this.seasonStats(p)] };
  }

  async playerExtras(id: string): Promise<Omit<PlayerProfile, 'player' | 'seasons'>> {
    const [t] = playerIdx(id);
    const prev = (t + 1) % TEAMS.length;
    return {
      career: [{ team: { id: teamId(prev), name: TEAMS[prev]! }, from: '2021', to: '2023' }, { team: { id: teamId(t), name: TEAMS[t]! }, from: '2024', to: '2026' }],
      transfers: [{ id: `${id}:tr`, player: { id, name: '' }, from: { id: teamId(prev), name: TEAMS[prev]! }, to: { id: teamId(t), name: TEAMS[t]! }, date: '2024-01-15', type: 'Permanent (test)', status: 'confirmed', source: { name: 'TESTDATA', kind: 'demo', fetchedAt: new Date(this.now()).toISOString() } }],
      sidelined: [{ type: 'Hamstring (test)', start: '2025-03-01', end: '2025-03-20' }],
      missing: [],
    };
  }

  async topScorers() {
    const all = TEAMS.flatMap((_, t) => squad(t, new Date(this.now())).map((p) => this.seasonStats(p)));
    return all.sort((a, b) => (b.goals ?? 0) - (a.goals ?? 0)).slice(0, 20);
  }

  async availability(id: string): Promise<AvailabilityRecord[]> {
    const t = teamIdx(id);
    const sq = squad(t, new Date(this.now()));
    const next = this.schedule().find((f) => (f.home.id === id || f.away.id === id) && f.status === 'scheduled');
    const at = new Date(this.now()).toISOString();
    const src = { name: 'TESTDATA', kind: 'demo' as const };
    const fixture = next ? { id: next.id, kickoff: next.kickoff } : undefined;
    return [
      { id: `${id}:a1`, player: { id: sq[3]!.id, name: sq[3]!.name }, team: { id, name: TEAMS[t]! }, status: 'injured', type: 'Knäskada (test)', since: at, fixture, updatedAt: at, source: src },
      { id: `${id}:a2`, player: { id: sq[6]!.id, name: sq[6]!.name }, team: { id, name: TEAMS[t]! }, status: 'doubtful', reason: 'Lårkaka (test)', fixture, updatedAt: at, source: src },
      ...(t % 2 ? [{ id: `${id}:a3`, player: { id: sq[9]!.id, name: sq[9]!.name }, team: { id, name: TEAMS[t]! }, status: 'suspended' as const, reason: 'Avstängd, gula kort (test)', fixture, updatedAt: at, source: src }] : []),
    ];
  }

  async injuries(id: string): Promise<Player[]> {
    return (await this.availability(id)).map((a) => ({ id: a.player.id, name: a.player.name, injury: { type: a.type ?? a.reason ?? a.status, source: 'demo' } }));
  }

  async transfers(id: string): Promise<Transfer[]> {
    const t = teamIdx(id);
    const from = (t + 3) % TEAMS.length;
    return [{ id: `${id}:t1`, player: { id: playerId(t, 15), name: squad(t, new Date(this.now()))[15]!.name }, from: { id: teamId(from), name: TEAMS[from]! }, to: { id, name: TEAMS[t]! }, date: new Date(this.now() - 10 * 86_400_000).toISOString().slice(0, 10), type: 'Lån (test)', status: 'confirmed', source: { name: 'TESTDATA', kind: 'demo', fetchedAt: new Date(this.now()).toISOString() } }];
  }
}

/** Testnyheter (fiktiva, märkta) för att visa nyhetscentralens gruppering och status. */
export function demoNews(now = Date.now()): NewsItem[] {
  const at = (h: number) => new Date(now - h * 3_600_000).toISOString();
  const mk = (id: string, title: string, source: string, h: number, tags: string[], kind: 'official' | 'media' = 'media', categories: NewsItem['categories'] = ['clubs']): NewsItem => {
    const c = classifyNews({ title }, kind);
    return { id: `demo-news-${id}`, title: `${title} [TESTDATA]`, summary: 'Påhittad testnyhet för att visa funktionen. Ingen riktig händelse.', url: `https://example.com/testdata/${id}`, source, sourceKind: kind, publishedAt: at(h), categories, tags, status: c.status, statusReason: c.reason };
  };
  return [
    mk('1', 'Testlag Nord värvar mittfältare från Provstad IF', 'Testtidningen', 6, [teamId(0), teamId(4)], 'media', ['transfers']),
    mk('2', 'Officiellt: Testlag Nord presenterar mittfältare', 'Testlag Nord (officiell)', 3, [teamId(0)], 'official', ['transfers']),
    mk('3', 'Uppgifter: Exempelby FK intresserad av anfallare', 'Ryktesbladet', 2, [teamId(5)], 'media', ['transfers']),
    mk('4', 'Testlag Syd utan back i nästa match – skada', 'Testtidningen', 5, [teamId(1)], 'media', ['injuries']),
    mk('5', 'Låtsasvik BK vann toppmötet', 'Testradion', 20, [teamId(6)]),
  ];
}

/** Testsändningar på en påhittad kanal – för att visa TV-guiden. */
export async function demoBroadcasts(date: string, fixtures: Fixture[]): Promise<Broadcast[]> {
  return fixtures.filter((f) => f.id.startsWith(`${P}:`) && f.kickoff.slice(0, 10) === date).slice(0, 3).map((f, i) => ({
    id: `demo-tv:${f.id}`, fixtureId: f.id, match: { home: f.home.name, away: f.away.name, kickoff: f.kickoff, competition: f.competition.name },
    channel: { id: 'demo-ch', name: 'TESTKANAL (testdata)', kind: i % 2 ? 'streaming' : 'tv', access: i % 2 ? 'subscription' : 'free' },
    broadcastStart: new Date(Date.parse(f.kickoff) - 60 * 60_000).toISOString(), studioStart: new Date(Date.parse(f.kickoff) - 60 * 60_000).toISOString(),
    kickoff: f.kickoff, commentators: ['Kommentator Test'], presenters: ['Programledare Test'], experts: ['Expert Test'],
    status: 'confirmed', source: { name: 'TESTDATA', kind: 'demo', fetchedAt: new Date().toISOString() }, title: `${f.home.name} – ${f.away.name} (test)`,
  }));
}
