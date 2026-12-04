import { COMPETITIONS, competitionById } from '../competitions';
import { computeStandings } from '../standings';
import type { Capability, Fixture, MatchDetail, MatchStatus, Standings, Team, TeamRef } from '../types';
import { shortClubName, slug } from '../text';
import { type FetchLike, type FootballProvider, getJson, prefixed, ProviderError, unprefix } from './provider';

/**
 * openfootball/football.json – fri, öppen data (CC0/public domain) som underhålls av
 * frivilliga. Innehåller spelschema och slutresultat för de stora ligorna.
 *
 * VIKTIGT: Detta är INTE en livekälla. Resultat läggs in i efterhand och kan släpa efter.
 * Matcher vars datum passerat men som saknar resultat får status 'unknown' – vi gissar inte.
 * Ingen spelar-, händelse- eller statistikdata finns.
 *
 * Används som nyckelfri reservkälla, för historik och för att träna/validera prognosmodellen.
 */
const P = 'of';
const BASE = 'https://raw.githubusercontent.com/openfootball/football.json/master';

interface OfMatch {
  round?: string;
  date: string;
  time?: string;
  team1: string;
  team2: string;
  score?: { ft?: [number, number]; ht?: [number, number]; et?: [number, number]; p?: [number, number] } | [number, number];
  ground?: string;
}

/** openfootball anger lokal tid utan tidszon. Ungefärlig UTC-offset per land (sommar/vintertid). */
function localToUtc(date: string, time: string | undefined, code: string): { iso: string; known: boolean } {
  if (!time) return { iso: `${date}T12:00:00.000Z`, known: false };
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  const [hh, mm] = time.split(':').map(Number) as [number, number];
  const country = code.split('.')[0];
  // Europeisk sommartid: sista söndagen i mars till sista söndagen i oktober.
  const lastSunday = (month: number) => {
    const last = new Date(Date.UTC(y, month + 1, 0));
    return last.getUTCDate() - last.getUTCDay();
  };
  const t = Date.UTC(y, m - 1, d);
  const dstStart = Date.UTC(y, 2, lastSunday(2));
  const dstEnd = Date.UTC(y, 9, lastSunday(9));
  const dst = t >= dstStart && t < dstEnd;
  const base = country === 'en' || country === 'pt' ? 0 : 1;
  const offset = base + (dst ? 1 : 0);
  return { iso: new Date(Date.UTC(y, m - 1, d, hh - offset, mm)).toISOString(), known: true };
}

export interface OpenFootballOptions {
  fetch?: FetchLike;
  now?: () => number;
}

export class OpenFootballProvider implements FootballProvider {
  readonly id = 'openfootball' as const;
  readonly prefix = P;
  readonly label = 'openfootball (öppen data)';
  readonly isLiveSource = false;
  readonly attribution = 'Öppen data från openfootball/football.json (public domain). Ej live – resultat kan släpa efter.';
  readonly capabilities: ReadonlySet<Capability> = new Set<Capability>(['fixtures', 'standings', 'teams', 'headToHead']);
  private fetchFn: FetchLike;
  private now: () => number;
  /** Lag som setts i laddad data, för lagsidor. */
  private teams = new Map<string, Team & { competitions: Set<string> }>();

  constructor(opts: OpenFootballOptions = {}) {
    this.fetchFn = opts.fetch ?? (globalThis.fetch as unknown as FetchLike);
    this.now = opts.now ?? Date.now;
  }

  supportsCompetition(id: string): boolean {
    return !!competitionById(id)?.ids.openfootball;
  }

  teamRef(name: string): TeamRef {
    return { id: prefixed(P, slug(name)), name, shortName: shortClubName(name) };
  }

  private mapMatch(competitionId: string, season: string, code: string, m: OfMatch): Fixture {
    const def = competitionById(competitionId)!;
    const { iso, known } = localToUtc(m.date, m.time, code);
    let ft: [number, number] | undefined;
    let ht: [number, number] | undefined;
    let pen: [number, number] | undefined;
    let et: [number, number] | undefined;
    if (Array.isArray(m.score)) ft = m.score;
    else if (m.score) { ft = m.score.ft; ht = m.score.ht; pen = m.score.p; et = m.score.et; }
    const final = et ?? ft;
    let status: MatchStatus;
    if (final) status = pen ? 'finished-pen' : et ? 'finished-aet' : 'finished';
    else if (Date.parse(iso) > this.now()) status = 'scheduled';
    else status = 'unknown'; // Datum passerat men inget resultat i källan – vi gissar inte.
    const home = this.teamRef(m.team1);
    const away = this.teamRef(m.team2);
    for (const t of [home, away]) {
      const e = this.teams.get(t.id) ?? { ...t, competitions: new Set<string>() };
      e.competitions.add(competitionId);
      this.teams.set(t.id, e);
    }
    return {
      id: prefixed(P, `${code}:${season}:${m.date}:${slug(m.team1)}:${slug(m.team2)}`),
      competition: { id: def.id, name: def.name, country: def.country },
      round: m.round?.replace(/^Matchday (\d+)$/, 'Omgång $1'),
      kickoff: iso,
      timeKnown: known,
      status,
      home,
      away,
      score: { home: final?.[0] ?? null, away: final?.[1] ?? null },
      halftime: ht ? { home: ht[0], away: ht[1] } : undefined,
      penalties: pen ? { home: pen[0], away: pen[1] } : undefined,
      venue: m.ground,
    };
  }

  async competitionFixtures(competitionId: string, season: string): Promise<Fixture[]> {
    const code = competitionById(competitionId)?.ids.openfootball;
    if (!code) throw new ProviderError(this.id, `${competitionId} finns inte i openfootball`, 404, 'not-found');
    const body = (await getJson(this.id, this.fetchFn, `${BASE}/${season}/${code}.json`, {})) as { matches?: OfMatch[] };
    if (!Array.isArray(body.matches)) throw new ProviderError(this.id, 'Oväntat format', undefined, 'bad-response');
    return body.matches.map((m) => this.mapMatch(competitionId, season, code, m));
  }

  async fixturesByDate(date: string, season?: string): Promise<Fixture[]> {
    const comps = COMPETITIONS.filter((c) => c.ids.openfootball);
    const results = await Promise.all(
      comps.map((c) => this.competitionFixtures(c.id, season ?? seasonForDate(date)).catch(() => [] as Fixture[])),
    );
    return results.flat().filter((f) => f.kickoff.slice(0, 10) === date || (f.timeKnown === false && f.kickoff.startsWith(date)));
  }

  async standings(competitionId: string, season: string): Promise<Standings> {
    return computeStandings(competitionId, season, await this.competitionFixtures(competitionId, season));
  }

  async matchDetail(fixtureId: string): Promise<MatchDetail> {
    const [code, season] = unprefix(P, fixtureId).split(':') as [string, string];
    const comp = COMPETITIONS.find((c) => c.ids.openfootball === code);
    if (!comp) throw new ProviderError(this.id, 'Okänd tävling', 404, 'not-found');
    const f = (await this.competitionFixtures(comp.id, season)).find((x) => x.id === fixtureId);
    if (!f) throw new ProviderError(this.id, 'Matchen hittades inte', 404, 'not-found');
    return { fixture: f, missing: ['events', 'lineups', 'matchStats', 'playerMatchStats', 'xg'] };
  }

  async teamFixtures(teamId: string, season: string): Promise<Fixture[]> {
    const comps = COMPETITIONS.filter((c) => c.ids.openfootball);
    const all = await Promise.all(comps.map((c) => this.competitionFixtures(c.id, season).catch(() => [] as Fixture[])));
    return all.flat().filter((f) => f.home.id === teamId || f.away.id === teamId);
  }

  async headToHead(a: string, b: string): Promise<Fixture[]> {
    const seasons = recentSeasons(new Date(this.now()), 3);
    const comps = COMPETITIONS.filter((c) => c.ids.openfootball);
    const all = await Promise.all(seasons.flatMap((s) => comps.map((c) => this.competitionFixtures(c.id, s).catch(() => [] as Fixture[]))));
    return all.flat().filter((f) => (f.home.id === a && f.away.id === b) || (f.home.id === b && f.away.id === a));
  }

  async team(teamId: string): Promise<{ team: Team }> {
    let t = this.teams.get(teamId);
    if (!t) {
      await Promise.all(COMPETITIONS.filter((c) => c.ids.openfootball).map((c) => this.competitionFixtures(c.id, recentSeasons(new Date(this.now()), 1)[0]!).catch(() => [])));
      t = this.teams.get(teamId);
    }
    if (!t) throw new ProviderError(this.id, 'Laget hittades inte', 404, 'not-found');
    const { competitions: _c, ...team } = t;
    return { team };
  }

  /** Alla kända lag (för sökindex). */
  knownTeams(): Array<TeamRef & { competitions: string[] }> {
    return [...this.teams.values()].map((t) => ({ id: t.id, name: t.name, shortName: t.shortName, competitions: [...t.competitions] }));
  }
}

export function seasonForDate(date: string): string {
  const d = new Date(`${date}T00:00:00Z`);
  const y = d.getUTCFullYear();
  const start = d.getUTCMonth() >= 6 ? y : y - 1;
  return `${start}-${String((start + 1) % 100).padStart(2, '0')}`;
}

export function recentSeasons(now: Date, count: number): string[] {
  const cur = seasonForDate(now.toISOString().slice(0, 10));
  const start = Number(cur.slice(0, 4));
  return Array.from({ length: count }, (_, i) => `${start - i}-${String((start - i + 1) % 100).padStart(2, '0')}`);
}
