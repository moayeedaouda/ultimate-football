import { COMPETITIONS, competitionById, currentSeason } from '../competitions';
import { computeStandings } from '../standings';
import type { Capability, Fixture, MatchDetail, MatchEvent, MatchStatus, Standings, Team, TeamRef } from '../types';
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
const RAW = 'https://raw.githubusercontent.com/openfootball';

/** Filens URL för en tävlingskod och säsong. Mästerskap ligger i egna repon. */
export function openFootballUrl(code: string, season: string): string {
  if (code === 'worldcup') return `${RAW}/worldcup.json/master/${season}/worldcup.json`;
  if (code === 'euro') return `${RAW}/euro.json/master/${season}/euro.json`;
  return `${RAW}/football.json/master/${season}/${code}.json`;
}

interface OfGoal { name: string; minute: string | number; offset?: number; penalty?: boolean; owngoal?: boolean }

interface OfMatch {
  round?: string;
  date: string;
  time?: string;
  team1: string;
  team2: string;
  score?: { ft?: [number, number]; ht?: [number, number]; et?: [number, number]; p?: [number, number] } | [number, number];
  ground?: string;
  group?: string;
  goals1?: OfGoal[];
  goals2?: OfGoal[];
}

/**
 * openfootball anger oftast lokal tid utan tidszon ("20:00"); vissa filer anger explicit
 * offset ("13:00 UTC-6"). Utan offset används landets normaltid + europeisk sommartid där den gäller.
 */
export function localToUtc(date: string, time: string | undefined, code: string): { iso: string; known: boolean } {
  if (!time) return { iso: `${date}T12:00:00.000Z`, known: false };
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  const tm = time.match(/^(\d{1,2}):(\d{2})(?:\s*UTC([+-]\d{1,2})(?::?(\d{2}))?)?/);
  if (!tm) return { iso: `${date}T12:00:00.000Z`, known: false };
  const hh = Number(tm[1]), mm = Number(tm[2]);
  let offsetMin: number;
  if (tm[3] !== undefined) {
    const h = Number(tm[3]);
    offsetMin = h * 60 + Math.sign(h || 1) * Number(tm[4] ?? 0);
  } else {
    const country = code.split('.')[0]!;
    const lastSunday = (month: number) => {
      const last = new Date(Date.UTC(y, month + 1, 0));
      return last.getUTCDate() - last.getUTCDay();
    };
    const t = Date.UTC(y, m - 1, d);
    const dst = t >= Date.UTC(y, 2, lastSunday(2)) && t < Date.UTC(y, 9, lastSunday(9));
    const fixed: Record<string, number> = { tr: 3, br: -3, ar: -3 };
    const base: Record<string, number> = { en: 0, pt: 0, sco: 0, gr: 2 };
    offsetMin = (fixed[country] ?? (base[country] ?? 1) + (dst ? 1 : 0)) * 60;
  }
  return { iso: new Date(Date.UTC(y, m - 1, d, hh, mm) - offsetMin * 60_000).toISOString(), known: true };
}

function goalMinute(g: OfGoal): { minute: number; extra?: number } {
  if (typeof g.minute === 'number') return { minute: g.minute, extra: g.offset };
  const [a, b] = String(g.minute).split('+');
  return { minute: Number(a), extra: b ? Number(b) : g.offset };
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
      round: m.group ? `${m.group.replace(/^Group/, 'Grupp')}, ${m.round?.replace(/^Matchday (\d+)$/, 'omgång $1') ?? ''}`.replace(/, $/, '') : m.round?.replace(/^Matchday (\d+)$/, 'Omgång $1'),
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

  /** Mål ur källan (finns för t.ex. VM/EM). Kort och byten finns inte i openfootball. */
  private goalEvents(f: Fixture, m: OfMatch): MatchEvent[] | undefined {
    if (!m.goals1 && !m.goals2) return undefined;
    const out: MatchEvent[] = [];
    const add = (goals: OfGoal[] | undefined, team: TeamRef, side: number) => {
      for (const g of goals ?? []) {
        const { minute, extra } = goalMinute(g);
        out.push({
          id: `${f.id}:g${side}:${minute}:${extra ?? 0}:${slug(g.name)}`,
          minute, extraMinute: extra,
          type: g.owngoal ? 'own-goal' : g.penalty ? 'penalty-goal' : 'goal',
          // Lag = laget som tilldelas målet. Vid självmål tillhör spelaren motståndarlaget.
          teamId: team.id,
          player: { id: prefixed(P, `player-${slug(g.name)}`), name: g.name },
        });
      }
    };
    add(m.goals1, f.home, 1);
    add(m.goals2, f.away, 2);
    return out.sort((a, b) => a.minute - b.minute || (a.extraMinute ?? 0) - (b.extraMinute ?? 0));
  }

  private raw = new Map<string, OfMatch>();
  /** Samma säsongsfil efterfrågas av flera vyer samtidigt: en hämtning åt gången, återanvänd i 5 min. */
  private bodies = new Map<string, { at: number; body: Promise<unknown> }>();
  private static readonly BODY_TTL_MS = 5 * 60_000;

  private load(url: string): Promise<unknown> {
    const hit = this.bodies.get(url);
    if (hit && Date.now() - hit.at < OpenFootballProvider.BODY_TTL_MS) return hit.body;
    const body = getJson(this.id, this.fetchFn, url, {});
    this.bodies.set(url, { at: Date.now(), body });
    body.catch(() => { if (this.bodies.get(url)?.body === body) this.bodies.delete(url); });
    return body;
  }

  async competitionFixtures(competitionId: string, season: string): Promise<Fixture[]> {
    const code = competitionById(competitionId)?.ids.openfootball;
    if (!code) throw new ProviderError(this.id, `${competitionId} finns inte i openfootball`, 404, 'not-found');
    const body = (await this.load(openFootballUrl(code, season))) as { matches?: OfMatch[]; rounds?: Array<{ name: string; matches: OfMatch[] }> };
    const matches = Array.isArray(body.matches) ? body.matches : Array.isArray(body.rounds) ? body.rounds.flatMap((r) => r.matches.map((m) => ({ ...m, round: m.round ?? r.name }))) : null;
    if (!matches) throw new ProviderError(this.id, 'Oväntat format', undefined, 'bad-response');
    return matches.map((m) => {
      const f = this.mapMatch(competitionId, season, code, m);
      this.raw.set(f.id, m);
      return f;
    });
  }

  async fixturesByDate(date: string, season?: string): Promise<Fixture[]> {
    const comps = COMPETITIONS.filter((c) => c.ids.openfootball);
    const results = await Promise.all(
      comps.map((c) => this.competitionFixtures(c.id, season ?? currentSeason(c, new Date(`${date}T12:00:00Z`))).catch(() => [] as Fixture[])),
    );
    return results.flat().filter((f) => f.kickoff.slice(0, 10) === date || (f.timeKnown === false && f.kickoff.startsWith(date)));
  }

  async standings(competitionId: string, season: string): Promise<Standings> {
    const fixtures = await this.competitionFixtures(competitionId, season);
    const def = competitionById(competitionId);
    if (def?.type === 'league') return computeStandings(competitionId, season, fixtures);
    // Turneringar: en tabell per grupp, bara gruppspelsmatcher. Utslagsmatcher räknas aldrig in.
    const groups = new Map<string, Fixture[]>();
    for (const f of fixtures) {
      const g = /^(Grupp [A-Z0-9]+)/.exec(f.round ?? '')?.[1];
      if (g) groups.set(g, [...(groups.get(g) ?? []), f]);
    }
    if (!groups.size) throw new ProviderError(this.id, 'Tävlingen spelas som utslagsturnering och har ingen tabell.', 404, 'not-found');
    const rows = [...groups.entries()].sort(([a], [b]) => a.localeCompare(b)).flatMap(([group, list]) =>
      computeStandings(competitionId, season, list).rows.map((r) => ({ ...r, group, zone: undefined, zoneLabel: undefined })));
    return { competitionId, season, rows };
  }

  async matchDetail(fixtureId: string): Promise<MatchDetail> {
    const [code, season] = unprefix(P, fixtureId).split(':') as [string, string];
    const comp = COMPETITIONS.find((c) => c.ids.openfootball === code);
    if (!comp) throw new ProviderError(this.id, 'Okänd tävling', 404, 'not-found');
    const f = (await this.competitionFixtures(comp.id, season)).find((x) => x.id === fixtureId);
    if (!f) throw new ProviderError(this.id, 'Matchen hittades inte', 404, 'not-found');
    const raw = this.raw.get(fixtureId);
    const events = raw ? this.goalEvents(f, raw) : undefined;
    return {
      fixture: f,
      events,
      missing: events ? ['lineups', 'matchStats', 'playerMatchStats', 'xg'] : ['events', 'lineups', 'matchStats', 'playerMatchStats', 'xg'],
      notes: events ? ['Källan innehåller endast mål (målskytt och minut). Kort, byten och assist saknas.'] : undefined,
    };
  }

  async teamFixtures(teamId: string, season: string): Promise<Fixture[]> {
    const comps = COMPETITIONS.filter((c) => c.ids.openfootball);
    const all = await Promise.all(comps.map((c) => this.competitionFixtures(c.id, c.seasonFormat === 'calendar' ? currentSeason(c, new Date(this.now())) : season).catch(() => [] as Fixture[])));
    return all.flat().filter((f) => f.home.id === teamId || f.away.id === teamId);
  }

  async headToHead(a: string, b: string): Promise<Fixture[]> {
    const now = new Date(this.now());
    const comps = COMPETITIONS.filter((c) => c.ids.openfootball);
    const all = await Promise.all(comps.flatMap((c) => seasonsBack(c, now, 3).map((s) => this.competitionFixtures(c.id, s).catch(() => [] as Fixture[]))));
    return all.flat().filter((f) => (f.home.id === a && f.away.id === b) || (f.home.id === b && f.away.id === a));
  }

  async team(teamId: string): Promise<{ team: Team }> {
    let t = this.teams.get(teamId);
    if (!t) {
      await Promise.all(COMPETITIONS.filter((c) => c.ids.openfootball).map((c) => this.competitionFixtures(c.id, currentSeason(c, new Date(this.now()))).catch(() => [])));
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

/** De senaste `count` säsongerna för en tävling, i dess eget format (split, kalenderår eller mästerskapscykel). */
export function seasonsBack(def: Parameters<typeof currentSeason>[0], now: Date, count: number): string[] {
  const cur = currentSeason(def, now);
  const start = Number(cur.slice(0, 4));
  const step = def.cycle?.every ?? 1;
  return Array.from({ length: count }, (_, i) => {
    const y = start - i * step;
    return cur.length === 4 ? String(y) : `${y}-${String((y + 1) % 100).padStart(2, '0')}`;
  });
}
