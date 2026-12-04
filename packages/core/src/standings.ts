import { competitionById, zoneFor } from './competitions';
import type { Fixture, StandingRow, Standings } from './types';
import { FINISHED_STATUSES } from './types';

export interface StandingsOptions {
  includeLive?: boolean;
  /** Hemmatabell (bara hemmamatcher) eller bortatabell. */
  venue?: 'home' | 'away';
  /** Formtabell: bara varje lags senaste N matcher (efter venue-filtret). */
  lastN?: number;
}

/**
 * Beräknar tabell från spelade matcher. Används för källor som saknar tabell-endpoint
 * (t.ex. openfootball) och för "tabellpåverkan" (live-tabell / vad-händer-om).
 *
 * Sortering: poäng, målskillnad, gjorda mål, sedan inbördes poäng mellan lag på samma
 * poäng (förenkling: tiebreak-reglerna skiljer sig mellan ligor; källans officiella tabell
 * har alltid företräde när den finns).
 */
export function computeStandings(competitionId: string, season: string, fixtures: Fixture[], opts: StandingsOptions = {}): Standings {
  const rows = new Map<string, StandingRow>();
  const results: Array<{ t: number; home: string; away: string; hg: number; ag: number }> = [];

  const row = (f: Fixture, side: 'home' | 'away'): StandingRow => {
    const team = f[side];
    let r = rows.get(team.id);
    if (!r) {
      r = { rank: 0, team, played: 0, won: 0, drawn: 0, lost: 0, goalsFor: 0, goalsAgainst: 0, goalDiff: 0, points: 0, form: [] };
      rows.set(team.id, r);
    }
    return r;
  };

  for (const f of fixtures) {
    row(f, 'home');
    row(f, 'away');
    const counts = FINISHED_STATUSES.has(f.status) || (opts.includeLive && f.status !== 'scheduled' && f.score.home !== null);
    if (!counts || f.score.home === null || f.score.away === null) continue;
    results.push({ t: Date.parse(f.kickoff), home: f.home.id, away: f.away.id, hg: f.score.home, ag: f.score.away });
  }
  results.sort((a, b) => a.t - b.t);

  // Vilka (match, sida) som räknas: venue-filter först, sedan lagets senaste N.
  const counts = (side: 'home' | 'away') => (opts.venue ? opts.venue === side : true);
  const included = new Set<string>();
  const perTeam = new Map<string, string[]>();
  results.forEach((r, i) => {
    for (const side of ['home', 'away'] as const) {
      if (!counts(side)) continue;
      const key = `${i}:${side}`;
      const list = perTeam.get(r[side]) ?? [];
      list.push(key);
      perTeam.set(r[side], list);
    }
  });
  for (const list of perTeam.values()) for (const k of opts.lastN ? list.slice(-opts.lastN) : list) included.add(k);

  const apply = (row: StandingRow, gf: number, ga: number) => {
    row.played++;
    row.goalsFor += gf; row.goalsAgainst += ga;
    if (gf > ga) { row.won++; row.points += 3; row.form.unshift('W'); }
    else if (gf < ga) { row.lost++; row.form.unshift('L'); }
    else { row.drawn++; row.points++; row.form.unshift('D'); }
  };
  results.forEach((r, i) => {
    if (included.has(`${i}:home`)) apply(rows.get(r.home)!, r.hg, r.ag);
    if (included.has(`${i}:away`)) apply(rows.get(r.away)!, r.ag, r.hg);
  });

  const h2hPoints = (teamId: string, group: Set<string>) =>
    results.reduce((p, r, i) => {
      if (!included.has(`${i}:home`) && !included.has(`${i}:away`)) return p;
      if (!group.has(r.home) || !group.has(r.away)) return p;
      if (r.home === teamId) return p + (r.hg > r.ag ? 3 : r.hg === r.ag ? 1 : 0);
      if (r.away === teamId) return p + (r.ag > r.hg ? 3 : r.hg === r.ag ? 1 : 0);
      return p;
    }, 0);

  const list = [...rows.values()];
  for (const r of list) {
    r.goalDiff = r.goalsFor - r.goalsAgainst;
    r.form = r.form.slice(0, 5);
  }
  list.sort((a, b) => {
    if (b.points !== a.points) return b.points - a.points;
    if (b.goalDiff !== a.goalDiff) return b.goalDiff - a.goalDiff;
    if (b.goalsFor !== a.goalsFor) return b.goalsFor - a.goalsFor;
    const group = new Set(list.filter((x) => x.points === a.points).map((x) => x.team.id));
    const d = h2hPoints(b.team.id, group) - h2hPoints(a.team.id, group);
    return d !== 0 ? d : a.team.name.localeCompare(b.team.name);
  });

  const def = competitionById(competitionId);
  const partial = !!(opts.venue || opts.lastN);
  list.forEach((r, i) => {
    r.rank = i + 1;
    // Zoner (CL, nedflyttning …) gäller bara den riktiga tabellen, inte hemma/borta/form.
    const z = partial ? undefined : zoneFor(def, r.rank);
    if (z) { r.zone = z.zone; r.zoneLabel = z.label; }
  });
  return { competitionId, season, rows: list };
}

/** Diff mellan två tabeller: positionsförändring per lag ("tabellpåverkan"). */
export function standingsDelta(before: Standings, after: Standings): Array<{ teamId: string; from: number; to: number; pointsDelta: number }> {
  const b = new Map(before.rows.map((r) => [r.team.id, r]));
  return after.rows
    .map((r) => {
      const prev = b.get(r.team.id);
      return { teamId: r.team.id, from: prev?.rank ?? r.rank, to: r.rank, pointsDelta: r.points - (prev?.points ?? 0) };
    })
    .filter((d) => d.from !== d.to || d.pointsDelta !== 0);
}
