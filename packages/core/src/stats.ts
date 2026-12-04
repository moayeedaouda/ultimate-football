import type { Fixture, Position, SeasonPlayerStats } from './types';
import { FINISHED_STATUSES } from './types';

export type Per90Key = 'goals' | 'assists' | 'shots' | 'shotsOnTarget' | 'xg' | 'xa' | 'passes' | 'keyPasses' | 'tackles' | 'interceptions' | 'duelsWon' | 'aerialDuelsWon' | 'recoveries';

/** Minsta speltid innan per-90-värden visas – små urval ger missvisande siffror. */
export const MIN_MINUTES_FOR_PER90 = 450;

export function per90(stats: SeasonPlayerStats, key: Per90Key): number | null {
  const v = stats[key];
  if (v === undefined || v === null || !stats.minutes || stats.minutes < MIN_MINUTES_FOR_PER90) return null;
  return round((v / stats.minutes) * 90, 2);
}

export function round(n: number, d = 1): number {
  const f = 10 ** d;
  return Math.round(n * f) / f;
}

/** Vilka mått som är rättvisa att jämföra för en position (undviker att jämföra en back på skott). */
export const POSITION_METRICS: Record<Position, Per90Key[]> = {
  GK: ['passes', 'recoveries'],
  DF: ['tackles', 'interceptions', 'duelsWon', 'aerialDuelsWon', 'passes', 'recoveries', 'keyPasses', 'goals'],
  MF: ['keyPasses', 'passes', 'assists', 'xa', 'tackles', 'interceptions', 'goals', 'xg', 'recoveries'],
  FW: ['goals', 'xg', 'shots', 'shotsOnTarget', 'assists', 'xa', 'keyPasses', 'duelsWon'],
};

export interface ComparisonRow {
  key: Per90Key;
  a: number | null;
  b: number | null;
  /** Andel 0..1 av max(a,b) för stapeldiagram. */
  aShare: number;
  bShare: number;
  leader: 'a' | 'b' | 'equal' | 'n/a';
}

export interface PlayerComparison {
  rows: ComparisonRow[];
  warnings: string[];
}

/**
 * Rättvis jämförelse: per 90 minuter, endast mått som båda har data för, och varningar om
 * positionsskillnad, låg speltid eller olika tävlingsnivå.
 */
export function comparePlayers(a: SeasonPlayerStats, b: SeasonPlayerStats, competitionStrength?: Record<string, number>): PlayerComparison {
  const warnings: string[] = [];
  const posA = a.player.position;
  const posB = b.player.position;
  if (posA && posB && posA !== posB) warnings.push(`Olika positioner (${posA} vs ${posB}) – jämför med försiktighet.`);
  for (const s of [a, b]) {
    if (!s.minutes || s.minutes < MIN_MINUTES_FOR_PER90) warnings.push(`${s.player.name} har under ${MIN_MINUTES_FOR_PER90} minuter – per-90-värden visas inte.`);
  }
  if (a.competitionId && b.competitionId && a.competitionId !== b.competitionId) {
    const sa = competitionStrength?.[a.competitionId];
    const sb = competitionStrength?.[b.competitionId];
    warnings.push(
      sa && sb
        ? `Olika tävlingar (styrkeindex ${sa} vs ${sb}). Siffrorna är inte justerade för nivå.`
        : 'Olika tävlingar – siffrorna är inte justerade för tävlingsnivå.',
    );
  }
  const metrics = posA ? POSITION_METRICS[posA] : POSITION_METRICS.MF;
  const rows: ComparisonRow[] = metrics.map((key) => {
    const va = per90(a, key);
    const vb = per90(b, key);
    const max = Math.max(va ?? 0, vb ?? 0);
    return {
      key,
      a: va,
      b: vb,
      aShare: max > 0 && va !== null ? va / max : 0,
      bShare: max > 0 && vb !== null ? vb / max : 0,
      leader: va === null || vb === null ? 'n/a' : va > vb ? 'a' : vb > va ? 'b' : 'equal',
    };
  });
  return { rows, warnings };
}

export interface TeamForm {
  teamId: string;
  matches: number;
  results: Array<'W' | 'D' | 'L'>;
  points: number;
  goalsFor: number;
  goalsAgainst: number;
  home: { played: number; points: number; goalsFor: number; goalsAgainst: number };
  away: { played: number; points: number; goalsFor: number; goalsAgainst: number };
  cleanSheets: number;
  failedToScore: number;
}

/** Form och hemma/borta-uppdelning baserat endast på färdigspelade matcher. */
export function teamForm(teamId: string, fixtures: Fixture[], lastN = 5): TeamForm {
  const played = fixtures
    .filter((f) => FINISHED_STATUSES.has(f.status) && (f.home.id === teamId || f.away.id === teamId) && f.score.home !== null && f.score.away !== null)
    .sort((x, y) => Date.parse(y.kickoff) - Date.parse(x.kickoff));
  const home = { played: 0, points: 0, goalsFor: 0, goalsAgainst: 0 };
  const away = { played: 0, points: 0, goalsFor: 0, goalsAgainst: 0 };
  for (const f of played) {
    const isHome = f.home.id === teamId;
    const gf = (isHome ? f.score.home : f.score.away)!;
    const ga = (isHome ? f.score.away : f.score.home)!;
    const bucket = isHome ? home : away;
    bucket.played++; bucket.goalsFor += gf; bucket.goalsAgainst += ga;
    bucket.points += gf > ga ? 3 : gf === ga ? 1 : 0;
  }
  const recent = played.slice(0, lastN);
  let points = 0, gf = 0, ga = 0, cs = 0, fts = 0;
  const results = recent.map((f) => {
    const isHome = f.home.id === teamId;
    const s = (isHome ? f.score.home : f.score.away)!;
    const c = (isHome ? f.score.away : f.score.home)!;
    gf += s; ga += c;
    if (c === 0) cs++;
    if (s === 0) fts++;
    const r = s > c ? 'W' : s === c ? 'D' : 'L';
    points += r === 'W' ? 3 : r === 'D' ? 1 : 0;
    return r as 'W' | 'D' | 'L';
  });
  return { teamId, matches: recent.length, results, points, goalsFor: gf, goalsAgainst: ga, home, away, cleanSheets: cs, failedToScore: fts };
}

export function headToHead(aId: string, bId: string, fixtures: Fixture[]) {
  const games = fixtures
    .filter((f) => FINISHED_STATUSES.has(f.status) && ((f.home.id === aId && f.away.id === bId) || (f.home.id === bId && f.away.id === aId)))
    .sort((x, y) => Date.parse(y.kickoff) - Date.parse(x.kickoff));
  let aWins = 0, bWins = 0, draws = 0;
  for (const f of games) {
    const aGoals = f.home.id === aId ? f.score.home! : f.score.away!;
    const bGoals = f.home.id === aId ? f.score.away! : f.score.home!;
    if (aGoals > bGoals) aWins++; else if (bGoals > aGoals) bWins++; else draws++;
  }
  return { games, aWins, bWins, draws };
}
