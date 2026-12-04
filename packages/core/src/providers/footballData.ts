import { competitionById, competitionByProviderId, zoneFor } from '../competitions';
import type { Capability, Fixture, MatchDetail, MatchStatus, Player, Position, SeasonPlayerStats, Standings, Team } from '../types';
import { type FetchLike, type FootballProvider, getJson, prefixed, ProviderError, unprefix } from './provider';

/**
 * football-data.org v4. Gratisnivån täcker bl.a. PL, La Liga, Bundesliga, Serie A, Ligue 1
 * och Champions League (resultat, tabeller, skytteliga). Gratisnivån saknar händelser,
 * laguppställningar och statistik, och liveresultat kan vara fördröjda.
 * Docs: https://docs.football-data.org/general/v4/index.html
 */
const P = 'fd';

const STATUS: Record<string, MatchStatus> = {
  SCHEDULED: 'scheduled', TIMED: 'scheduled', IN_PLAY: 'live-1h', PAUSED: 'halftime', EXTRA_TIME: 'extra-time',
  PENALTY_SHOOTOUT: 'penalties', FINISHED: 'finished', AWARDED: 'finished', POSTPONED: 'postponed',
  SUSPENDED: 'suspended', CANCELLED: 'cancelled', LIVE: 'live-1h',
};

const POS: Record<string, Position> = { Goalkeeper: 'GK', Defence: 'DF', Defender: 'DF', Midfield: 'MF', Midfielder: 'MF', Offence: 'FW', Attacker: 'FW' };

interface FdTeam { id: number; name: string; shortName?: string; tla?: string; crest?: string }
interface FdMatch {
  id: number; utcDate: string; status: string; minute?: number | string | null; injuryTime?: number | null; matchday?: number | null; stage?: string;
  competition: { id: number; name: string; code: string; emblem?: string };
  area?: { name: string; code?: string; flag?: string };
  homeTeam: FdTeam; awayTeam: FdTeam;
  score: { duration?: string; fullTime: { home: number | null; away: number | null }; halfTime: { home: number | null; away: number | null }; penalties?: { home: number | null; away: number | null } };
  referees?: Array<{ name: string; type: string }>;
  venue?: string | null;
}

export interface FootballDataOptions {
  apiKey?: string;
  fetch?: FetchLike;
}

export class FootballDataProvider implements FootballProvider {
  readonly id = 'football-data' as const;
  readonly prefix = P;
  readonly label = 'football-data.org';
  readonly isLiveSource = true;
  readonly liveRefreshMs = 60_000;
  readonly attribution = 'Football data provided by the Football-Data.org API.';
  readonly capabilities: ReadonlySet<Capability> = new Set<Capability>(['fixtures', 'live', 'standings', 'topScorers', 'teams', 'squads', 'headToHead']);
  private headers: Record<string, string>;
  private fetchFn: FetchLike;
  private base = 'https://api.football-data.org/v4';

  constructor(opts: FootballDataOptions) {
    if (!opts.apiKey) throw new Error('FOOTBALL_DATA_KEY saknas');
    this.headers = { 'X-Auth-Token': opts.apiKey };
    this.fetchFn = opts.fetch ?? (globalThis.fetch as unknown as FetchLike);
  }

  supportsCompetition(id: string): boolean {
    return !!competitionById(id)?.ids['football-data'];
  }

  private get<T>(path: string): Promise<T> {
    return getJson(this.id, this.fetchFn, `${this.base}${path}`, this.headers) as Promise<T>;
  }

  private code(competitionId: string): string {
    const code = competitionById(competitionId)?.ids['football-data'];
    if (!code) throw new ProviderError(this.id, `${competitionId} ingår inte hos football-data.org`, 404, 'not-found');
    return code;
  }

  mapMatch(m: FdMatch): Fixture {
    const comp = competitionByProviderId('football-data', m.competition.code);
    let status = STATUS[m.status] ?? 'unknown';
    const minute = typeof m.minute === 'number' ? m.minute : m.minute ? parseInt(String(m.minute), 10) : undefined;
    if (status === 'live-1h' && minute !== undefined && minute > 45) status = minute > 90 ? 'extra-time' : 'live-2h';
    if (status === 'finished' && m.score.duration === 'EXTRA_TIME') status = 'finished-aet';
    if (status === 'finished' && m.score.duration === 'PENALTY_SHOOTOUT') status = 'finished-pen';
    return {
      id: prefixed(P, m.id),
      competition: { id: comp?.id ?? prefixed(P, m.competition.code), name: comp?.name ?? m.competition.name, logo: m.competition.emblem, country: m.area ? { name: m.area.name, flag: m.area.flag } : undefined },
      round: m.matchday ? `Omgång ${m.matchday}` : m.stage,
      kickoff: new Date(m.utcDate).toISOString(),
      timeKnown: true,
      status,
      minute: Number.isFinite(minute) ? minute : undefined,
      injuryTime: m.injuryTime ?? undefined,
      home: { id: prefixed(P, m.homeTeam.id), name: m.homeTeam.name, shortName: m.homeTeam.shortName, logo: m.homeTeam.crest },
      away: { id: prefixed(P, m.awayTeam.id), name: m.awayTeam.name, shortName: m.awayTeam.shortName, logo: m.awayTeam.crest },
      score: { home: m.score.fullTime.home, away: m.score.fullTime.away },
      halftime: m.score.halfTime.home !== null ? { ...m.score.halfTime } : undefined,
      penalties: m.score.penalties && m.score.penalties.home !== null ? { ...m.score.penalties } : undefined,
      venue: m.venue ?? undefined,
      referee: m.referees?.find((r) => r.type === 'REFEREE')?.name,
    };
  }

  async fixturesByDate(date: string): Promise<Fixture[]> {
    const next = new Date(Date.parse(`${date}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
    const r = await this.get<{ matches: FdMatch[] }>(`/matches?dateFrom=${date}&dateTo=${next}`);
    return r.matches.map((m) => this.mapMatch(m)).filter((f) => f.kickoff.startsWith(date));
  }

  async liveFixtures(): Promise<Fixture[]> {
    const r = await this.get<{ matches: FdMatch[] }>('/matches?status=LIVE');
    return r.matches.map((m) => this.mapMatch(m));
  }

  async competitionFixtures(competitionId: string, season: string): Promise<Fixture[]> {
    const r = await this.get<{ matches: FdMatch[] }>(`/competitions/${this.code(competitionId)}/matches?season=${season.slice(0, 4)}`);
    return r.matches.map((m) => this.mapMatch(m));
  }

  async teamFixtures(teamId: string, season: string): Promise<Fixture[]> {
    const r = await this.get<{ matches: FdMatch[] }>(`/teams/${unprefix(P, teamId)}/matches?season=${season.slice(0, 4)}`);
    return r.matches.map((m) => this.mapMatch(m));
  }

  async headToHead(a: string, b: string): Promise<Fixture[]> {
    // football-data har h2h per match; hitta nästa/senaste match mellan lagen via lag A:s schema.
    const r = await this.get<{ matches: FdMatch[] }>(`/teams/${unprefix(P, a)}/matches?limit=100`);
    const bid = Number(unprefix(P, b));
    return r.matches.filter((m) => m.homeTeam.id === bid || m.awayTeam.id === bid).map((m) => this.mapMatch(m));
  }

  async matchDetail(fixtureId: string): Promise<MatchDetail> {
    const m = await this.get<FdMatch>(`/matches/${unprefix(P, fixtureId)}`);
    // Händelser, uppställningar och statistik ingår inte i gratisnivån.
    return { fixture: this.mapMatch(m), missing: ['events', 'lineups', 'matchStats', 'playerMatchStats', 'xg'] };
  }

  async standings(competitionId: string, season: string): Promise<Standings> {
    const r = await this.get<{ standings: Array<{ type: string; group?: string | null; table: Array<{
      position: number; team: FdTeam; playedGames: number; form?: string | null; won: number; draw: number; lost: number; points: number; goalsFor: number; goalsAgainst: number; goalDifference: number;
    }> }> }>(`/competitions/${this.code(competitionId)}/standings?season=${season.slice(0, 4)}`);
    const def = competitionById(competitionId);
    const totals = r.standings.filter((s) => s.type === 'TOTAL');
    return {
      competitionId, season,
      rows: totals.flatMap((s) => s.table.map((t) => {
        const z = totals.length === 1 ? zoneFor(def, t.position) : undefined;
        return {
          rank: t.position, team: { id: prefixed(P, t.team.id), name: t.team.name, shortName: t.team.shortName, logo: t.team.crest },
          played: t.playedGames, won: t.won, drawn: t.draw, lost: t.lost, goalsFor: t.goalsFor, goalsAgainst: t.goalsAgainst,
          goalDiff: t.goalDifference, points: t.points,
          // Ordningen i football-datas formsträng är inte entydigt dokumenterad, så vi använder den
          // inte. DataHub räknar fram formen från matchresultaten i stället.
          form: [],
          zone: z?.zone, zoneLabel: z?.label, group: s.group ?? undefined,
        };
      })),
    };
  }

  async topScorers(competitionId: string, season: string): Promise<SeasonPlayerStats[]> {
    const r = await this.get<{ scorers: Array<{ player: { id: number; name: string; nationality?: string; position?: string; dateOfBirth?: string }; team: FdTeam; playedMatches?: number; goals: number; assists: number | null }> }>(
      `/competitions/${this.code(competitionId)}/scorers?season=${season.slice(0, 4)}&limit=20`,
    );
    return r.scorers.map((s) => ({
      player: { id: prefixed(P, s.player.id), name: s.player.name, nationality: s.player.nationality, birthDate: s.player.dateOfBirth, position: s.player.position ? POS[s.player.position] : undefined },
      team: { id: prefixed(P, s.team.id), name: s.team.name, logo: s.team.crest },
      competitionId, season,
      appearances: s.playedMatches, goals: s.goals, assists: s.assists ?? undefined,
    }));
  }

  async team(teamId: string): Promise<{ team: Team; squad?: Player[] }> {
    const t = await this.get<FdTeam & { area?: { name: string }; founded?: number; venue?: string; coach?: { id: number; name: string }; squad?: Array<{ id: number; name: string; position?: string; dateOfBirth?: string; nationality?: string; shirtNumber?: number }> }>(
      `/teams/${unprefix(P, teamId)}`,
    );
    return {
      team: {
        id: teamId, name: t.name, shortName: t.shortName, logo: t.crest, country: t.area?.name, founded: t.founded,
        venue: t.venue ? { name: t.venue } : undefined,
        coach: t.coach?.id ? { id: prefixed(P, `coach-${t.coach.id}`), name: t.coach.name } : undefined,
      },
      squad: t.squad?.map((p) => ({
        id: prefixed(P, p.id), name: p.name, birthDate: p.dateOfBirth, nationality: p.nationality, shirtNumber: p.shirtNumber,
        position: p.position ? POS[p.position] : undefined, team: { id: teamId, name: t.name },
      })),
    };
  }
}
