import { computeStandings } from './standings';
import { teamForm } from './stats';
import type { Broadcast, Fixture, MatchDetail, Standings } from './types';
import { FINISHED_STATUSES, LIVE_STATUSES } from './types';

/**
 * Statistik- och jämförelseverktyg som bygger på färdigspelade matcher. Allt räknas ut ur
 * källdatan; nyckeltal som kräver data källan inte har (t.ex. xG) utelämnas och märks som saknade.
 */

const done = (f: Fixture) => FINISHED_STATUSES.has(f.status) && f.score.home !== null && f.score.away !== null;
const pct = (a: number, b: number) => (b ? Math.round((a / b) * 1000) / 10 : null);
const r2 = (x: number) => Math.round(x * 100) / 100;

export interface CompetitionSummary {
  competitionId: string;
  season?: string;
  matches: number;
  goals: number;
  goalsPerMatch: number | null;
  homeWinPct: number | null;
  drawPct: number | null;
  awayWinPct: number | null;
  bttsPct: number | null;
  over25Pct: number | null;
  cleanSheetPct: number | null;
  /** Mål i första resp. andra halvlek – endast matcher där källan anger halvtidsresultat. */
  halves: { firstHalfGoals: number; secondHalfGoals: number; matchesWithHalftime: number; secondHalfShare: number | null };
  biggestWin?: Fixture;
  highestScoring?: Fixture;
}

export function summarizeCompetition(competitionId: string, fixtures: Fixture[], season?: string): CompetitionSummary {
  const fx = fixtures.filter(done);
  let goals = 0, home = 0, draw = 0, away = 0, btts = 0, over = 0, cs = 0, h1 = 0, h2 = 0, ht = 0;
  let biggest: Fixture | undefined, highest: Fixture | undefined;
  for (const f of fx) {
    const h = f.score.home!, a = f.score.away!;
    goals += h + a;
    if (h > a) home++; else if (h === a) draw++; else away++;
    if (h > 0 && a > 0) btts++;
    if (h + a > 2.5) over++;
    if (h === 0) cs++;
    if (a === 0) cs++;
    if (f.halftime && f.halftime.home !== null && f.halftime.away !== null && f.status === 'finished') {
      ht++;
      const first = f.halftime.home + f.halftime.away;
      h1 += first;
      h2 += h + a - first;
    }
    if (!biggest || Math.abs(h - a) > Math.abs(biggest.score.home! - biggest.score.away!)) biggest = f;
    if (!highest || h + a > highest.score.home! + highest.score.away!) highest = f;
  }
  const n = fx.length;
  return {
    competitionId, season, matches: n, goals,
    goalsPerMatch: n ? r2(goals / n) : null,
    homeWinPct: pct(home, n), drawPct: pct(draw, n), awayWinPct: pct(away, n),
    bttsPct: pct(btts, n), over25Pct: pct(over, n), cleanSheetPct: pct(cs, n * 2),
    halves: { firstHalfGoals: h1, secondHalfGoals: h2, matchesWithHalftime: ht, secondHalfShare: pct(h2, h1 + h2) },
    biggestWin: biggest, highestScoring: highest,
  };
}

/** Liga mot liga, eller säsong mot säsong (samma funktion – olika underlag). */
export function compareCompetitions(items: Array<{ label: string; summary: CompetitionSummary }>) {
  const keys: Array<[keyof CompetitionSummary, string, boolean]> = [
    ['goalsPerMatch', 'Mål per match', true], ['homeWinPct', 'Hemmasegrar %', true], ['drawPct', 'Oavgjort %', true],
    ['awayWinPct', 'Bortasegrar %', true], ['bttsPct', 'Båda lagen gör mål %', true], ['over25Pct', 'Över 2,5 mål %', true],
  ];
  return {
    columns: items.map((i) => ({ label: i.label, matches: i.summary.matches })),
    rows: keys.map(([k, label]) => ({ key: k, label, values: items.map((i) => i.summary[k] as number | null) })),
    halves: items.map((i) => ({ label: i.label, ...i.summary.halves })),
    ranking: [...items].filter((i) => i.summary.goalsPerMatch !== null).sort((a, b) => b.summary.goalsPerMatch! - a.summary.goalsPerMatch!).map((i) => ({ label: i.label, goalsPerMatch: i.summary.goalsPerMatch })),
  };
}

export interface TeamSplit {
  played: number; won: number; drawn: number; lost: number; goalsFor: number; goalsAgainst: number; points: number; ppg: number | null;
}

function split(teamId: string, list: Fixture[]): TeamSplit {
  const s: TeamSplit = { played: 0, won: 0, drawn: 0, lost: 0, goalsFor: 0, goalsAgainst: 0, points: 0, ppg: null };
  for (const f of list) {
    const isHome = f.home.id === teamId;
    const gf = (isHome ? f.score.home : f.score.away)!, ga = (isHome ? f.score.away : f.score.home)!;
    s.played++; s.goalsFor += gf; s.goalsAgainst += ga;
    if (gf > ga) { s.won++; s.points += 3; } else if (gf === ga) { s.drawn++; s.points++; } else s.lost++;
  }
  s.ppg = s.played ? r2(s.points / s.played) : null;
  return s;
}

/** Lagprofil i siffror: hemma/borta, senaste 5/10, halvlekar. */
export function teamSplits(teamId: string, fixtures: Fixture[]) {
  const fx = fixtures.filter((f) => done(f) && (f.home.id === teamId || f.away.id === teamId)).sort((a, b) => Date.parse(b.kickoff) - Date.parse(a.kickoff));
  let h1f = 0, h1a = 0, h2f = 0, h2a = 0, withHt = 0;
  for (const f of fx) {
    if (!f.halftime || f.halftime.home === null || f.halftime.away === null || f.status !== 'finished') continue;
    withHt++;
    const isHome = f.home.id === teamId;
    const hf = isHome ? f.halftime.home : f.halftime.away, ha = isHome ? f.halftime.away : f.halftime.home;
    const ff = (isHome ? f.score.home : f.score.away)!, fa = (isHome ? f.score.away : f.score.home)!;
    h1f += hf; h1a += ha; h2f += ff - hf; h2a += fa - ha;
  }
  return {
    teamId,
    total: split(teamId, fx),
    home: split(teamId, fx.filter((f) => f.home.id === teamId)),
    away: split(teamId, fx.filter((f) => f.away.id === teamId)),
    last5: split(teamId, fx.slice(0, 5)),
    last10: split(teamId, fx.slice(0, 10)),
    halves: withHt ? { matches: withHt, firstHalf: { for: h1f, against: h1a }, secondHalf: { for: h2f, against: h2a } } : null,
  };
}

/** Lag mot lag: sida vid sida-statistik ur samma underlag. */
export function compareTeams(aId: string, bId: string, fixtures: Fixture[], details: MatchDetail[] = []) {
  const a = teamSplits(aId, fixtures), b = teamSplits(bId, fixtures);
  const adv = (teamId: string) => {
    const rows = details.filter((d) => d.stats && (d.fixture.home.id === teamId || d.fixture.away.id === teamId));
    if (!rows.length) return null;
    const pick = (d: MatchDetail) => (d.fixture.home.id === teamId ? d.stats!.home : d.stats!.away);
    const avg = (k: 'shots' | 'shotsOnTarget' | 'possession' | 'xg' | 'corners' | 'passAccuracy') => {
      const vals = rows.map(pick).map((s) => s[k]).filter((v): v is number => v !== undefined);
      return vals.length ? r2(vals.reduce((x, y) => x + y, 0) / vals.length) : null;
    };
    return { matches: rows.length, shots: avg('shots'), shotsOnTarget: avg('shotsOnTarget'), possession: avg('possession'), xg: avg('xg'), corners: avg('corners'), passAccuracy: avg('passAccuracy') };
  };
  return { a, b, advanced: { a: adv(aId), b: adv(bId) } };
}

// ---------------------------------------------------------------------------
// Form Index
// ---------------------------------------------------------------------------

export interface FormIndex {
  teamId: string;
  /** 0–100. */
  index: number | null;
  basis: 'prestation' | 'resultat';
  components: Array<{ label: string; value: string; weight: number; score: number }>;
  matches: number;
  note: string;
}

/**
 * Form Index: väger in hur laget faktiskt presterat, inte bara resultat. När matchstatistik finns
 * (skott, skott på mål, xG) används den; annars faller indexet tillbaka på resultat och målskillnad
 * mot motståndarnas styrka – och märks då "resultatbaserat".
 */
export function teamFormIndex(teamId: string, fixtures: Fixture[], details: MatchDetail[] = [], lastN = 6): FormIndex {
  const fx = fixtures.filter((f) => done(f) && (f.home.id === teamId || f.away.id === teamId)).sort((a, b) => Date.parse(b.kickoff) - Date.parse(a.kickoff)).slice(0, lastN);
  if (fx.length < 3) return { teamId, index: null, basis: 'resultat', components: [], matches: fx.length, note: 'För få spelade matcher (minst 3).' };
  const table = computeStandings('form', 'form', fixtures);
  const size = table.rows.length || 20;
  const rankOf = (id: string) => table.rows.find((r) => r.team.id === id)?.rank ?? Math.ceil(size / 2);
  const comps: FormIndex['components'] = [];
  // 1. Poäng per match, viktat för motståndarens tabellplacering (svårare motstånd ger mer).
  let wp = 0, wsum = 0, gd = 0;
  fx.forEach((f, i) => {
    const isHome = f.home.id === teamId;
    const opp = isHome ? f.away.id : f.home.id;
    const gf = (isHome ? f.score.home : f.score.away)!, ga = (isHome ? f.score.away : f.score.home)!;
    const pts = gf > ga ? 3 : gf === ga ? 1 : 0;
    const strength = 1 + (size - rankOf(opp)) / size * 0.5; // 1.0–1.5
    const recency = 1 - i * 0.08;
    wp += pts * strength * recency;
    wsum += 3 * 1.25 * recency;
    gd += gf - ga;
  });
  const resultScore = Math.min(100, (wp / wsum) * 100);
  comps.push({ label: 'Resultat mot motståndets styrka', value: teamForm(teamId, fx, lastN).results.join(''), weight: 0.5, score: Math.round(resultScore) });
  const gdScore = Math.max(0, Math.min(100, 50 + (gd / fx.length) * 20));
  comps.push({ label: 'Målskillnad per match', value: (gd / fx.length).toFixed(2), weight: 0.2, score: Math.round(gdScore) });
  // 2. Prestation ur matchstatistik.
  const ds = details.filter((d) => fx.some((f) => f.id === d.fixture.id) && d.stats);
  let basis: FormIndex['basis'] = 'resultat';
  if (ds.length >= Math.ceil(fx.length / 2)) {
    let sFor = 0, sAg = 0, xFor = 0, xAg = 0, xN = 0;
    for (const d of ds) {
      const isHome = d.fixture.home.id === teamId;
      const me = isHome ? d.stats!.home : d.stats!.away, them = isHome ? d.stats!.away : d.stats!.home;
      sFor += me.shotsOnTarget ?? 0; sAg += them.shotsOnTarget ?? 0;
      if (me.xg !== undefined && them.xg !== undefined) { xFor += me.xg; xAg += them.xg; xN++; }
    }
    basis = 'prestation';
    const sotShare = sFor + sAg ? sFor / (sFor + sAg) : 0.5;
    comps.push({ label: 'Andel skott på mål', value: `${Math.round(sotShare * 100)} %`, weight: 0.15, score: Math.round(sotShare * 100) });
    if (xN) {
      const xShare = xFor / (xFor + xAg || 1);
      comps.push({ label: 'xG-andel', value: `${xFor.toFixed(1)}–${xAg.toFixed(1)}`, weight: 0.15, score: Math.round(xShare * 100) });
    }
  }
  const wTot = comps.reduce((a, c) => a + c.weight, 0);
  const index = Math.round(comps.reduce((a, c) => a + c.score * c.weight, 0) / wTot);
  return {
    teamId, index, basis, components: comps, matches: fx.length,
    note: basis === 'prestation' ? 'Bygger på resultat, motståndets styrka och matchstatistik.' : 'Resultatbaserat: matchstatistik (skott/xG) saknas i källan.',
  };
}

// ---------------------------------------------------------------------------
// Matchens betydelse och Smart Match Finder
// ---------------------------------------------------------------------------

export interface Importance {
  score: number;
  reasons: string[];
}

/** Hur viktig är matchen? Förklaras alltid med skäl (tabelläge, cupomgång, derby enligt följda lag). */
export function matchImportance(f: Fixture, standings?: Standings, opts: { followedTeamIds?: string[]; popularity?: number } = {}): Importance {
  const reasons: string[] = [];
  let score = (opts.popularity ?? 50) / 10;
  if (opts.followedTeamIds?.some((id) => id === f.home.id || id === f.away.id)) { score += 5; reasons.push('Ett av dina lag spelar'); }
  if (LIVE_STATUSES.has(f.status)) { score += 2; reasons.push('Pågår nu'); }
  const round = (f.round ?? '').toLowerCase();
  if (/final/.test(round) && !/semi|quarter|kvarts|åttondel|1\/8|round of/.test(round)) { score += 6; reasons.push('Final'); }
  else if (/semi|semifinal/.test(round)) { score += 4; reasons.push('Semifinal'); }
  else if (/quarter|kvartsfinal/.test(round)) { score += 3; reasons.push('Kvartsfinal'); }
  if (standings?.rows.length) {
    const h = standings.rows.find((r) => r.team.id === f.home.id), a = standings.rows.find((r) => r.team.id === f.away.id);
    const n = standings.rows.length;
    if (h && a) {
      if (h.rank <= 3 && a.rank <= 3) { score += 4; reasons.push(`Topmöte (${h.rank}:a mot ${a.rank}:a)`); }
      else if (Math.abs(h.points - a.points) <= 3 && Math.min(h.rank, a.rank) <= 6) { score += 2; reasons.push('Jämnt i toppen'); }
      if (h.rank >= n - 3 && a.rank >= n - 3) { score += 3; reasons.push('Bottenstrid'); }
    }
  }
  return { score: Math.round(score * 10) / 10, reasons };
}

export interface FinderQuery {
  teamIds?: string[];
  competitionIds?: string[];
  /** Endast matcher med bekräftad svensk sändning. */
  onTv?: boolean;
  channelIds?: string[];
  freeTv?: boolean;
  /** Avspark mellan (lokal tid "HH:MM") – jämförs i Europe/Stockholm. */
  fromTime?: string;
  toTime?: string;
  status?: 'live' | 'upcoming' | 'finished';
  minImportance?: number;
}

/** Klockslag i svensk tid för en ISO-tid. */
export function stockholmTime(iso: string): string {
  return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Stockholm', hour: '2-digit', minute: '2-digit' }).format(new Date(iso));
}

export function findMatches(
  fixtures: Fixture[],
  q: FinderQuery,
  ctx: { broadcasts?: Broadcast[]; standings?: Map<string, Standings>; followedTeamIds?: string[]; popularity?: (competitionId: string) => number },
) {
  return fixtures
    .filter((f) => !q.teamIds?.length || q.teamIds.includes(f.home.id) || q.teamIds.includes(f.away.id))
    .filter((f) => !q.competitionIds?.length || q.competitionIds.includes(f.competition.id))
    .filter((f) => !q.status || (q.status === 'live' ? LIVE_STATUSES.has(f.status) : q.status === 'finished' ? FINISHED_STATUSES.has(f.status) : f.status === 'scheduled'))
    .filter((f) => {
      if (!q.fromTime && !q.toTime) return true;
      if (!f.timeKnown) return false;
      const t = stockholmTime(f.kickoff);
      return (!q.fromTime || t >= q.fromTime) && (!q.toTime || t <= q.toTime);
    })
    .map((f) => {
      const b = (ctx.broadcasts ?? []).filter((x) => x.fixtureId === f.id && x.status === 'confirmed');
      return { fixture: f, broadcasts: b, importance: matchImportance(f, ctx.standings?.get(f.competition.id), { followedTeamIds: ctx.followedTeamIds, popularity: ctx.popularity?.(f.competition.id) }) };
    })
    .filter((x) => !q.onTv || x.broadcasts.length > 0)
    .filter((x) => !q.channelIds?.length || x.broadcasts.some((b) => q.channelIds!.includes(b.channel.id)))
    .filter((x) => !q.freeTv || x.broadcasts.some((b) => b.channel.access === 'free'))
    .filter((x) => q.minImportance === undefined || x.importance.score >= q.minImportance)
    .sort((a, b) => b.importance.score - a.importance.score || Date.parse(a.fixture.kickoff) - Date.parse(b.fixture.kickoff));
}
