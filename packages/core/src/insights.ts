import { competitionById, zoneFor } from './competitions';
import { type ModelParams, scoreMatrix } from './prediction';
import { computeStandings } from './standings';
import type { Fixture, Standings, TeamRef } from './types';
import { FINISHED_STATUSES } from './types';

/*
 * Insikter som räknas fram ur matchresultat: sviter, tabellplacering över tid, schemats
 * svårighetsgrad, säsongssimulering och utslagsträd. Allt bygger enbart på resultat i källan
 * och redovisar sitt underlag (vilka matcher, hur många, vilken metod).
 */

const finished = (f: Fixture) => FINISHED_STATUSES.has(f.status) && f.score.home !== null && f.score.away !== null;
const byTime = (a: Fixture, b: Fixture) => Date.parse(a.kickoff) - Date.parse(b.kickoff);

// ---------------------------------------------------------------------------
// Sviter
// ---------------------------------------------------------------------------

export type StreakKind = 'wins' | 'unbeaten' | 'losses' | 'winless' | 'clean-sheets' | 'scored' | 'no-goals' | 'over25' | 'under25' | 'btts';
export type Venue = 'all' | 'home' | 'away';

export interface Streak {
  kind: StreakKind;
  venue: Venue;
  /** Antal matcher som uppfyller villkoret. */
  count: number;
  /** För frekvenssviter ("5 av 6"): antal matcher i urvalet. Saknas för pågående rader. */
  of?: number;
  label: string;
  sentiment: 'positive' | 'negative' | 'neutral';
  /** Underlaget: matcherna sviten bygger på, senaste först. */
  fixtureIds: string[];
}

interface TeamResult { f: Fixture; gf: number; ga: number; home: boolean }

function teamResults(teamId: string, fixtures: Fixture[], before?: number): TeamResult[] {
  return fixtures
    .filter((f) => finished(f) && (f.home.id === teamId || f.away.id === teamId) && (before === undefined || Date.parse(f.kickoff) < before))
    .sort(byTime)
    .reverse()
    .map((f) => {
      const home = f.home.id === teamId;
      return { f, home, gf: (home ? f.score.home : f.score.away)!, ga: (home ? f.score.away : f.score.home)! };
    });
}

const VENUE_TEXT: Record<Venue, string> = { all: '', home: ' hemma', away: ' borta' };

const RUNS: Array<{ kind: StreakKind; test: (r: TeamResult) => boolean; text: (n: number, v: string) => string; sentiment: Streak['sentiment'] }> = [
  { kind: 'wins', test: (r) => r.gf > r.ga, text: (n, v) => `${n} raka segrar${v}`, sentiment: 'positive' },
  { kind: 'unbeaten', test: (r) => r.gf >= r.ga, text: (n, v) => `Obesegrade${v} i ${n} matcher`, sentiment: 'positive' },
  { kind: 'losses', test: (r) => r.gf < r.ga, text: (n, v) => `${n} raka förluster${v}`, sentiment: 'negative' },
  { kind: 'winless', test: (r) => r.gf <= r.ga, text: (n, v) => `Utan seger${v} i ${n} matcher`, sentiment: 'negative' },
  { kind: 'clean-sheets', test: (r) => r.ga === 0, text: (n, v) => `Hållit nollan${v} ${n} matcher i rad`, sentiment: 'positive' },
  { kind: 'scored', test: (r) => r.gf > 0, text: (n, v) => `Gjort mål${v} i ${n} raka matcher`, sentiment: 'positive' },
  { kind: 'no-goals', test: (r) => r.gf === 0, text: (n, v) => `Mållösa${v} i ${n} raka matcher`, sentiment: 'negative' },
];

/**
 * Pågående sviter (räknat från senaste matchen bakåt) och frekvenser i de senaste matcherna.
 * Visar bara det som är anmärkningsvärt: pågående rader om minst `minRun` matcher, och
 * frekvenser om minst 5 av 6 (eller högst 1 av 6). En svit som helt täcks av en starkare
 * (t.ex. "obesegrade 4" när "4 raka segrar") tas bort.
 */
export function teamStreaks(teamId: string, fixtures: Fixture[], opts: { before?: number; venues?: Venue[]; minRun?: number; window?: number } = {}): Streak[] {
  const minRun = opts.minRun ?? 3;
  const window = opts.window ?? 6;
  const all = teamResults(teamId, fixtures, opts.before);
  const out: Streak[] = [];
  for (const venue of opts.venues ?? ['all', 'home', 'away']) {
    const list = venue === 'all' ? all : all.filter((r) => r.home === (venue === 'home'));
    // Hemma/borta-sviter måste vara längre för att vara intressanta (färre matcher per vecka).
    const need = venue === 'all' ? minRun : minRun + 1;
    const runs: Streak[] = [];
    for (const def of RUNS) {
      let n = 0;
      while (n < list.length && def.test(list[n]!)) n++;
      if (n >= need) runs.push({ kind: def.kind, venue, count: n, label: def.text(n, VENUE_TEXT[venue]), sentiment: def.sentiment, fixtureIds: list.slice(0, n).map((r) => r.f.id) });
    }
    // Ta bort en svit om en mer specifik svit av samma längd redan säger samma sak.
    const covered = (k: StreakKind, by: StreakKind) => {
      const a = runs.find((r) => r.kind === k), b = runs.find((r) => r.kind === by);
      return a && b && b.count >= a.count;
    };
    out.push(...runs.filter((r) =>
      !(r.kind === 'unbeaten' && covered('unbeaten', 'wins')) &&
      !(r.kind === 'winless' && covered('winless', 'losses'))));

    if (venue === 'all' && list.length >= window) {
      const last = list.slice(0, window);
      const ids = last.map((r) => r.f.id);
      const over = last.filter((r) => r.gf + r.ga > 2.5).length;
      const btts = last.filter((r) => r.gf > 0 && r.ga > 0).length;
      if (over >= window - 1) out.push({ kind: 'over25', venue, count: over, of: window, label: `Över 2,5 mål i ${over} av de senaste ${window} matcherna`, sentiment: 'neutral', fixtureIds: ids });
      if (over <= 1) out.push({ kind: 'under25', venue, count: window - over, of: window, label: `Under 2,5 mål i ${window - over} av de senaste ${window} matcherna`, sentiment: 'neutral', fixtureIds: ids });
      if (btts >= window - 1) out.push({ kind: 'btts', venue, count: btts, of: window, label: `Båda lagen har gjort mål i ${btts} av de senaste ${window} matcherna`, sentiment: 'neutral', fixtureIds: ids });
    }
  }
  // En hemma/borta-svit som täcks av samma sorts svit totalt säger inget nytt.
  const total = new Map(out.filter((x) => x.venue === 'all').map((x) => [x.kind, x.count]));
  const kept = out.filter((x) => x.venue === 'all' || (total.get(x.kind) ?? 0) < x.count);
  return kept.sort((a, b) => significance(b) - significance(a));
}

/** Rangordning: segrar/förluster och nollor väger tyngre än "gjort mål". */
const WEIGHT: Record<StreakKind, number> = { wins: 3, losses: 3, 'clean-sheets': 2.5, 'no-goals': 2.5, unbeaten: 1.5, winless: 1.5, scored: 0.7, over25: 1, under25: 1, btts: 1 };
function significance(s: Streak): number {
  return s.count * WEIGHT[s.kind] * (s.venue === 'all' ? 1 : 0.8);
}

/**
 * Sviter inför en match: hemmalaget totalt + hemma, bortalaget totalt + borta. Endast matcher
 * spelade före avspark räknas, så att en spelad match inte "läcker" in i sin egen förhandsinfo.
 */
export function matchStreaks(fixture: Fixture, fixtures: Fixture[], now = Date.now()) {
  const before = Math.min(Date.parse(fixture.kickoff), now);
  const teams = [fixture.home.id, fixture.away.id];
  return {
    home: teamStreaks(fixture.home.id, fixtures, { before, venues: ['all', 'home'] }),
    away: teamStreaks(fixture.away.id, fixtures, { before, venues: ['all', 'away'] }),
    ...resultsCoverage(fixtures.filter((f) => teams.includes(f.home.id) || teams.includes(f.away.id)), before),
    basis: 'Räknat på avslutade matcher i källan före avspark, i den här tävlingens matchdata (nuvarande och föregående säsong).',
  };
}

/**
 * Hur aktuell resultatdatan är: senaste kända resultat och antal matcher som borde ha spelats
 * men saknar resultat i källan (status 'unknown'). Visas så att sviter/tabeller inte ser
 * färskare ut än de är.
 */
export function resultsCoverage(fixtures: Fixture[], before = Date.now()): { asOf: string | null; missingResults: number } {
  let asOf: string | null = null;
  let missingResults = 0;
  for (const f of fixtures) {
    if (Date.parse(f.kickoff) >= before) continue;
    if (finished(f)) { if (!asOf || f.kickoff > asOf) asOf = f.kickoff; }
    else if (f.status === 'unknown') missingResults++;
  }
  return { asOf, missingResults };
}

// ---------------------------------------------------------------------------
// Tabellplacering över säsongen
// ---------------------------------------------------------------------------

export interface PositionHistory {
  /** En punkt per omgång (eller vecka om källan saknar omgångar). */
  steps: Array<{ label: string; cutoff: string }>;
  teams: Array<{ team: TeamRef; ranks: Array<number | null>; points: Array<number | null> }>;
  method: string;
}

/**
 * Placering efter varje omgång. Tabellen efter omgång N innehåller alla matcher spelade
 * fram till omgångens sista ordinarie speldag (median + 3 dagar), så att uppskjutna matcher
 * räknas när de faktiskt spelades och inte i förtid.
 */
export function positionHistory(competitionId: string, season: string, fixtures: Fixture[]): PositionHistory {
  const played = fixtures.filter(finished).sort(byTime);
  const groups = new Map<string, number[]>();
  const roundNo = (f: Fixture) => /(?:Omgång|Matchday|Round)\s*(\d+)/i.exec(f.round ?? '')?.[1];
  const useRounds = played.length > 0 && played.every((f) => roundNo(f));
  for (const f of played) {
    const t = Date.parse(f.kickoff);
    const key = useRounds ? roundNo(f)! : isoWeek(t);
    const list = groups.get(key) ?? [];
    list.push(t);
    groups.set(key, list);
  }
  const keys = [...groups.keys()].sort((a, b) => (useRounds ? Number(a) - Number(b) : a.localeCompare(b)));
  const steps = keys.map((k) => {
    const ts = groups.get(k)!.sort((a, b) => a - b);
    const median = ts[Math.floor(ts.length / 2)]!;
    const cutoff = Math.min(ts[ts.length - 1]!, median + 3 * 86_400_000);
    return { label: useRounds ? `Omg ${k}` : `v. ${k.slice(-2)}`, cutoff: new Date(cutoff).toISOString() };
  });
  // Säkerställ stigande cutoff (en omgång spelad tidigare än den förra ska inte gå bakåt).
  for (let i = 1; i < steps.length; i++) if (steps[i]!.cutoff < steps[i - 1]!.cutoff) steps[i]!.cutoff = steps[i - 1]!.cutoff;

  const teams = new Map<string, { team: TeamRef; ranks: Array<number | null>; points: Array<number | null> }>();
  for (const f of fixtures) for (const t of [f.home, f.away]) if (!teams.has(t.id)) teams.set(t.id, { team: t, ranks: [], points: [] });
  for (const step of steps) {
    const upto = played.filter((f) => f.kickoff <= step.cutoff);
    const table = computeStandings(competitionId, season, upto);
    const byId = new Map(table.rows.map((r) => [r.team.id, r]));
    for (const [id, t] of teams) {
      const r = byId.get(id);
      t.ranks.push(r && r.played > 0 ? r.rank : null);
      t.points.push(r && r.played > 0 ? r.points : null);
    }
  }
  return {
    steps,
    teams: [...teams.values()],
    method: useRounds
      ? 'Tabell beräknad från resultat efter varje omgång. Uppskjutna matcher räknas när de spelades.'
      : 'Källan saknar omgångar – tabell beräknad vecka för vecka.',
  };
}

function isoWeek(t: number): string {
  const d = new Date(t);
  const day = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - day + 3);
  const firstThu = new Date(Date.UTC(d.getUTCFullYear(), 0, 4));
  const week = 1 + Math.round(((d.getTime() - firstThu.getTime()) / 86_400_000 - 3 + ((firstThu.getUTCDay() + 6) % 7)) / 7);
  return `${d.getUTCFullYear()}-W${String(week).padStart(2, '0')}`;
}

// ---------------------------------------------------------------------------
// Schemats svårighetsgrad
// ---------------------------------------------------------------------------

export interface FixtureDifficulty {
  fixture: Fixture;
  opponent: TeamRef;
  home: boolean;
  /** 1 = lättast, 5 = svårast. */
  difficulty: 1 | 2 | 3 | 4 | 5;
  /** Vad betyget bygger på, i klartext. */
  reason: string;
  /** Lagets vinstchans enligt validerad modell, när den användes. */
  winProbability?: number;
}

/**
 * Svårighetsgrad för lagets kommande matcher. Med validerad prognosmodell används lagets
 * förväntade poäng (3·P(vinst)+P(oavgjort)); annars motståndarens placering i tabellen.
 * Metoden står alltid i `reason`.
 */
export function fixtureDifficulty(teamId: string, fixtures: Fixture[], opts: { standings?: Standings; model?: ModelParams | null; next?: number; now?: number } = {}): FixtureDifficulty[] {
  const now = opts.now ?? Date.now();
  const upcoming = fixtures
    .filter((f) => f.status === 'scheduled' && Date.parse(f.kickoff) >= now - 3 * 3_600_000 && (f.home.id === teamId || f.away.id === teamId))
    .sort(byTime)
    .slice(0, opts.next ?? 5);
  const rows = opts.standings?.rows ?? [];
  const rank = new Map(rows.map((r) => [r.team.id, r.rank]));
  return upcoming.map((f) => {
    const home = f.home.id === teamId;
    const opponent = home ? f.away : f.home;
    const m = opts.model ? scoreMatrix(opts.model, f.home.id, f.away.id) : null;
    if (m) {
      let win = 0, draw = 0;
      for (const c of m.cells) {
        const gf = home ? c.home : c.away, ga = home ? c.away : c.home;
        if (gf > ga) win += c.p; else if (gf === ga) draw += c.p;
      }
      const xp = 3 * win + draw;
      const difficulty = (xp >= 2.1 ? 1 : xp >= 1.7 ? 2 : xp >= 1.3 ? 3 : xp >= 0.9 ? 4 : 5) as FixtureDifficulty['difficulty'];
      return { fixture: f, opponent, home, difficulty, winProbability: win, reason: `Validerad modell: ${(win * 100).toFixed(0)} % vinstchans, ${xp.toFixed(2)} förväntade poäng.` };
    }
    const r = rank.get(opponent.id);
    if (r === undefined || rows.length === 0) return { fixture: f, opponent, home, difficulty: 3, reason: 'Motståndaren saknas i tabellen – neutral bedömning.' };
    const q = (r - 1) / rows.length; // 0 = topp
    let difficulty = q < 0.2 ? 5 : q < 0.4 ? 4 : q < 0.6 ? 3 : q < 0.8 ? 2 : 1;
    if (!home && difficulty < 5) difficulty++;
    return { fixture: f, opponent, home, difficulty: difficulty as FixtureDifficulty['difficulty'], reason: `Motståndaren ligger ${r}:a av ${rows.length}${home ? '' : ', bortamatch (+1)'}.` };
  });
}

// ---------------------------------------------------------------------------
// Säsongssimulering
// ---------------------------------------------------------------------------

export interface SeasonSimulation {
  iterations: number;
  remainingFixtures: number;
  /** Fixtures som inte kunde simuleras (lag utan modellvärden) – redovisas, gissas inte. */
  skippedFixtures: number;
  zones: Array<{ label: string; from: number; to: number }>;
  teams: Array<{
    team: TeamRef;
    currentPoints: number;
    currentRank: number;
    expectedPoints: number;
    /** Sannolikhet att sluta på varje placering (index 0 = 1:a). */
    positions: number[];
    title: number;
    zones: Record<string, number>;
  }>;
  notes: string[];
}

/** Liten deterministisk slumpgenerator så att samma indata ger samma resultat. */
export function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Monte Carlo-simulering av återstående matcher med samma resultatfördelning som matchprognosen.
 * Får bara anropas med en modell som klarat valideringen (det kontrolleras av anroparen/servern).
 */
export function simulateSeason(competitionId: string, season: string, fixtures: Fixture[], model: ModelParams, opts: { iterations?: number; seed?: number } = {}): SeasonSimulation {
  const iterations = opts.iterations ?? 5000;
  const rnd = mulberry32(opts.seed ?? 20260101);
  const table = computeStandings(competitionId, season, fixtures);
  const teams = table.rows.map((r) => r.team);
  const idx = new Map(teams.map((t, i) => [t.id, i]));
  const n = teams.length;
  const base = table.rows.map((r) => ({ pts: r.points, gd: r.goalDiff, gf: r.goalsFor }));

  const remaining = fixtures.filter((f) => !finished(f) && f.status !== 'cancelled' && f.status !== 'abandoned');
  const sims: Array<{ h: number; a: number; cum: Float64Array; cells: Array<{ home: number; away: number }> }> = [];
  let skipped = 0;
  for (const f of remaining) {
    const m = scoreMatrix(model, f.home.id, f.away.id, 8);
    const h = idx.get(f.home.id), a = idx.get(f.away.id);
    if (!m || h === undefined || a === undefined) { skipped++; continue; }
    const cum = new Float64Array(m.cells.length);
    let s = 0;
    m.cells.forEach((c, i) => { s += c.p; cum[i] = s; });
    sims.push({ h, a, cum, cells: m.cells });
  }

  const posCount = Array.from({ length: n }, () => new Array<number>(n).fill(0));
  const ptsSum = new Array<number>(n).fill(0);
  const pts = new Float64Array(n), gd = new Float64Array(n), gf = new Float64Array(n), tie = new Float64Array(n);
  const order = teams.map((_, i) => i);
  for (let it = 0; it < iterations; it++) {
    for (let i = 0; i < n; i++) { pts[i] = base[i]!.pts; gd[i] = base[i]!.gd; gf[i] = base[i]!.gf; tie[i] = rnd(); }
    for (const s of sims) {
      const u = rnd() * s.cum[s.cum.length - 1]!;
      let lo = 0, hi = s.cum.length - 1;
      while (lo < hi) { const mid = (lo + hi) >> 1; if (s.cum[mid]! < u) lo = mid + 1; else hi = mid; }
      const c = s.cells[lo]!;
      gf[s.h] = gf[s.h]! + c.home; gf[s.a] = gf[s.a]! + c.away;
      gd[s.h] = gd[s.h]! + c.home - c.away; gd[s.a] = gd[s.a]! + c.away - c.home;
      if (c.home > c.away) pts[s.h] = pts[s.h]! + 3;
      else if (c.home < c.away) pts[s.a] = pts[s.a]! + 3;
      else { pts[s.h] = pts[s.h]! + 1; pts[s.a] = pts[s.a]! + 1; }
    }
    order.sort((x, y) => pts[y]! - pts[x]! || gd[y]! - gd[x]! || gf[y]! - gf[x]! || tie[y]! - tie[x]!);
    order.forEach((t, rank) => { const row = posCount[t]!; row[rank] = row[rank]! + 1; });
    for (let i = 0; i < n; i++) ptsSum[i] = ptsSum[i]! + pts[i]!;
  }

  const def = competitionById(competitionId);
  const zones = (def?.zones ?? []).filter((z) => z.from <= n).map((z) => ({ label: z.label, from: z.from, to: Math.min(z.to, n) }));
  return {
    iterations,
    remainingFixtures: remaining.length,
    skippedFixtures: skipped,
    zones,
    teams: teams.map((team, i) => {
      const positions = posCount[i]!.map((c) => c / iterations);
      const z: Record<string, number> = {};
      for (const zone of zones) z[zone.label] = positions.slice(zone.from - 1, zone.to).reduce((a, b) => a + b, 0);
      return { team, currentPoints: base[i]!.pts, currentRank: i + 1, expectedPoints: ptsSum[i]! / iterations, positions, title: positions[0] ?? 0, zones: z };
    }).sort((a, b) => b.expectedPoints - a.expectedPoints),
    notes: [
      `${iterations.toLocaleString('sv-SE')} simuleringar av ${remaining.length - skipped} återstående matcher med samma validerade modell som matchprognoserna.`,
      'Skador, transfers, tränarbyten och poängavdrag ingår inte. Lika poäng avgörs på målskillnad och gjorda mål, därefter slumpmässigt (inbördes möten simuleras inte).',
      ...(skipped ? [`${skipped} matcher kunde inte simuleras (lag utan matchhistorik) och ingår inte.`] : []),
    ],
  };
}

// ---------------------------------------------------------------------------
// Utslagsträd
// ---------------------------------------------------------------------------

const KO_ROUNDS: Array<{ re: RegExp; label: string; order: number }> = [
  { re: /round of 64|1\/32/i, label: '64-delsfinal', order: 1 },
  { re: /round of 32|1\/16|sextondels/i, label: 'Sextondelsfinal', order: 2 },
  { re: /round of 16|1\/8|åttondels/i, label: 'Åttondelsfinal', order: 3 },
  { re: /quarter|kvarts/i, label: 'Kvartsfinal', order: 4 },
  { re: /semi/i, label: 'Semifinal', order: 5 },
  { re: /^final$|^finalen?$/i, label: 'Final', order: 6 },
];
const THIRD_RE = /third|tredje|bronze|brons/i;

export interface BracketMatch {
  fixture: Fixture;
  /** Vinnarens lag-id när matchen är avgjord (straffar räknas). */
  winnerId?: string;
}

export interface Bracket {
  rounds: Array<{ label: string; matches: BracketMatch[] }>;
  thirdPlace?: BracketMatch;
  /** true om matcherna kunde ordnas så att vinnare möts i nästa omgång. */
  linked: boolean;
}

export function knockoutWinner(f: Fixture): string | undefined {
  if (!finished(f)) return undefined;
  const { home, away } = f.score;
  if (home! > away!) return f.home.id;
  if (away! > home!) return f.away.id;
  if (f.penalties && f.penalties.home !== null && f.penalties.away !== null) return f.penalties.home > f.penalties.away ? f.home.id : f.away.id;
  return undefined;
}

/**
 * Bygger utslagsträd från tävlingens slutspelsmatcher. Ordningen inom varje omgång härleds
 * bakifrån (finalen → vilka semifinaler dess lag kom från …) så att trädet går att rita.
 * Om lagen i senare omgångar ännu inte är kända används avsparkstid som ordning.
 */
export function knockoutBracket(fixtures: Fixture[]): Bracket | null {
  const byRound = new Map<number, BracketMatch[]>();
  let thirdPlace: BracketMatch | undefined;
  for (const f of [...fixtures].sort(byTime)) {
    const r = f.round ?? '';
    if (THIRD_RE.test(r)) { thirdPlace = { fixture: f, winnerId: knockoutWinner(f) }; continue; }
    const def = KO_ROUNDS.find((k) => k.re.test(r.trim()));
    if (!def) continue;
    const list = byRound.get(def.order) ?? [];
    list.push({ fixture: f, winnerId: knockoutWinner(f) });
    byRound.set(def.order, list);
  }
  if (byRound.size === 0) return null;
  const orders = [...byRound.keys()].sort((a, b) => a - b);

  // Ordna bakifrån: matcherna i omgång k sorteras efter var deras vinnare spelar i omgång k+1.
  let linked = true;
  for (let i = orders.length - 2; i >= 0; i--) {
    const next = byRound.get(orders[i + 1]!)!;
    const cur = byRound.get(orders[i]!)!;
    const slot = new Map<string, number>();
    next.forEach((m, j) => { slot.set(m.fixture.home.id, j * 2); slot.set(m.fixture.away.id, j * 2 + 1); });
    const pos = (m: BracketMatch) => slot.get(m.fixture.home.id) ?? slot.get(m.fixture.away.id);
    if (cur.length !== next.length * 2 || cur.some((m) => pos(m) === undefined)) { linked = false; continue; }
    cur.sort((a, b) => pos(a)! - pos(b)!);
  }
  return {
    rounds: orders.map((o) => ({ label: KO_ROUNDS.find((k) => k.order === o)!.label, matches: byRound.get(o)! })),
    thirdPlace,
    linked,
  };
}
