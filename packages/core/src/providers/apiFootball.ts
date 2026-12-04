import { classifyCompetitionName, competitionById, competitionByProviderId, COMPETITIONS, isDynamicCompetitionId } from '../competitions';
import type {
  AvailabilityRecord, CareerEntry, PlayerProfile, Transfer, TeamRef,
  Capability, Fixture, Lineup, LineupPlayer, MatchDetail, MatchEvent, MatchStats, MatchStatus, Player,
  PlayerMatchStats, Position, SeasonPlayerStats, Standings, StandingRow, Team, TeamMatchStatKey, TeamMatchStats,
} from '../types';
import { zoneFor } from '../competitions';
import { type CatalogEntry, type FetchLike, type FootballProvider, getJson, prefixed, ProviderError, unprefix } from './provider';

/**
 * API-Football v3 (api-sports.io / RapidAPI). Bred täckning inkl. Allsvenskan, Superettan,
 * Svenska cupen, damfotboll och ungdomslandslag. Live-uppdatering ca var 15:e sekund.
 * Docs: https://www.api-football.com/documentation-v3
 *
 * Kräver API-nyckel (API_FOOTBALL_KEY). xG levereras som "expected_goals" i matchstatistik
 * för vissa ligor; saknas det visas "levereras ej" i appen.
 */
const P = 'af';

const STATUS: Record<string, MatchStatus> = {
  TBD: 'scheduled', NS: 'scheduled', '1H': 'live-1h', HT: 'halftime', '2H': 'live-2h', ET: 'extra-time',
  BT: 'break', P: 'penalties', SUSP: 'suspended', INT: 'suspended', FT: 'finished', AET: 'finished-aet',
  PEN: 'finished-pen', PST: 'postponed', CANC: 'cancelled', ABD: 'abandoned', AWD: 'finished', WO: 'finished', LIVE: 'live-1h',
};

const POS: Record<string, Position> = { G: 'GK', D: 'DF', M: 'MF', F: 'FW', Goalkeeper: 'GK', Defender: 'DF', Midfielder: 'MF', Attacker: 'FW' };

const STAT_MAP: Record<string, TeamMatchStatKey> = {
  'Shots on Goal': 'shotsOnTarget', 'Shots off Goal': 'shotsOffTarget', 'Total Shots': 'shots', 'Blocked Shots': 'blockedShots',
  'Shots insidebox': 'shotsInsideBox', Fouls: 'fouls', 'Corner Kicks': 'corners', Offsides: 'offsides', 'Ball Possession': 'possession',
  'Yellow Cards': 'yellowCards', 'Red Cards': 'redCards', 'Goalkeeper Saves': 'saves', 'Total passes': 'passes',
  'Passes accurate': 'passesAccurate', 'Passes %': 'passAccuracy', expected_goals: 'xg',
};

// --- Råtyper (endast de fält vi använder) ---
interface AfTeam { id: number; name: string; logo?: string }
interface AfFixture {
  fixture: { id: number; referee: string | null; date: string; venue?: { name: string | null; city: string | null }; status: { short: string; elapsed: number | null; extra?: number | null } };
  league: { id: number; name: string; country?: string; logo?: string; flag?: string | null; season: number; round?: string };
  teams: { home: AfTeam; away: AfTeam };
  goals: { home: number | null; away: number | null };
  score: { halftime: { home: number | null; away: number | null }; penalty: { home: number | null; away: number | null } };
  events?: AfEvent[];
  lineups?: AfLineup[];
  statistics?: Array<{ team: AfTeam; statistics: Array<{ type: string; value: number | string | null }> }>;
  players?: Array<{ team: AfTeam; players: Array<{ player: { id: number; name: string; photo?: string }; statistics: AfPlayerMatchStat[] }> }>;
}
interface AfEvent { time: { elapsed: number; extra: number | null }; team: AfTeam; player: { id: number | null; name: string | null }; assist: { id: number | null; name: string | null }; type: string; detail: string; comments?: string | null }
interface AfLineup { team: AfTeam; formation: string | null; coach?: { id: number; name: string; photo?: string }; startXI: Array<{ player: AfLineupPlayer }>; substitutes: Array<{ player: AfLineupPlayer }> }
interface AfLineupPlayer { id: number; name: string; number: number | null; pos: string | null; grid: string | null }
interface AfPlayerMatchStat {
  games: { minutes: number | null; rating: string | null; position?: string | null };
  goals: { total: number | null; assists: number | null };
  shots: { total: number | null; on: number | null };
  passes: { total: number | null; key: number | null; accuracy: string | number | null };
  tackles: { total: number | null; interceptions: number | null };
  duels: { total: number | null; won: number | null };
  dribbles?: { success: number | null };
  fouls?: { committed: number | null };
}
interface AfPlayerSeason {
  player: { id: number; name: string; firstname?: string; lastname?: string; birth?: { date: string | null }; nationality?: string | null; height?: string | null; weight?: string | null; photo?: string; injured?: boolean };
  statistics: Array<{
    team: AfTeam; league: { id: number; name: string; season: number };
    games: { appearences: number | null; lineups: number | null; minutes: number | null; number?: number | null; position: string | null; rating: string | null };
    shots: { total: number | null; on: number | null };
    goals: { total: number | null; assists: number | null };
    passes: { total: number | null; key: number | null; accuracy: number | string | null };
    tackles: { total: number | null; interceptions: number | null };
    duels: { total: number | null; won: number | null };
    cards: { yellow: number | null; red: number | null };
  }>;
}

const n = (v: unknown): number | undefined => {
  if (v === null || v === undefined || v === '') return undefined;
  const x = typeof v === 'number' ? v : parseFloat(String(v).replace('%', ''));
  return Number.isFinite(x) ? x : undefined;
};

export interface ApiFootballOptions {
  apiKey?: string;
  /** 'direct' = v3.football.api-sports.io, 'rapidapi' = via RapidAPI. */
  mode?: 'direct' | 'rapidapi';
  fetch?: FetchLike;
  timezone?: string;
}

export class ApiFootballProvider implements FootballProvider {
  readonly id = 'api-football' as const;
  readonly prefix = P;
  readonly label = 'API-Football';
  readonly isLiveSource = true;
  readonly liveRefreshMs = 15_000;
  readonly attribution = 'Data från API-Football (api-sports.io). Användning enligt leverantörens villkor.';
  readonly capabilities: ReadonlySet<Capability> = new Set<Capability>([
    'fixtures', 'live', 'events', 'lineups', 'matchStats', 'playerMatchStats', 'xg', 'standings', 'topScorers', 'topAssists',
    'teams', 'squads', 'players', 'injuries', 'headToHead', 'transfers', 'birthdays', 'careers', 'ratings',
  ]);
  private base: string;
  private headers: Record<string, string>;
  private fetchFn: FetchLike;
  private leagueIdCache = new Map<string, string>();

  constructor(private opts: ApiFootballOptions) {
    if (!opts.apiKey) throw new Error('API_FOOTBALL_KEY saknas');
    const rapid = opts.mode === 'rapidapi';
    this.base = rapid ? 'https://api-football-v1.p.rapidapi.com/v3' : 'https://v3.football.api-sports.io';
    this.headers = rapid
      ? { 'x-rapidapi-key': opts.apiKey, 'x-rapidapi-host': 'api-football-v1.p.rapidapi.com' }
      : { 'x-apisports-key': opts.apiKey };
    this.fetchFn = opts.fetch ?? (globalThis.fetch as unknown as FetchLike);
  }

  supportsCompetition(id: string): boolean {
    if (isDynamicCompetitionId(id)) return true;
    const c = competitionById(id);
    return !!c && (!!c.ids['api-football'] || !!c.lookup);
  }

  private async call<T>(path: string, params: Record<string, string | number | undefined>): Promise<T[]> {
    const qs = Object.entries(params).filter(([, v]) => v !== undefined).map(([k, v]) => `${k}=${encodeURIComponent(String(v))}`).join('&');
    const body = (await getJson(this.id, this.fetchFn, `${this.base}/${path}${qs ? `?${qs}` : ''}`, this.headers)) as { errors?: unknown; response?: T[] };
    const errs = body.errors;
    const hasErr = Array.isArray(errs) ? errs.length > 0 : errs && typeof errs === 'object' && Object.keys(errs).length > 0;
    if (hasErr) {
      const msg = JSON.stringify(errs);
      const kind = /token|key/i.test(msg) ? 'auth' : /limit|requests/i.test(msg) ? 'rate-limit' : /plan|subscription|access/i.test(msg) ? 'plan' : 'bad-response';
      throw new ProviderError(this.id, msg, undefined, kind);
    }
    return body.response ?? [];
  }

  private async leagueId(competitionId: string): Promise<string> {
    if (isDynamicCompetitionId(competitionId)) return competitionId.slice('af:league-'.length);
    const c = competitionById(competitionId);
    if (!c) throw new ProviderError(this.id, `Okänd tävling ${competitionId}`, 404, 'not-found');
    const known = c.ids['api-football'] ?? this.leagueIdCache.get(competitionId);
    if (known) return known;
    if (!c.lookup) throw new ProviderError(this.id, `Tävlingen ${c.name} saknas hos leverantören`, 404, 'not-found');
    const res = await this.call<{ league: { id: number; name: string } }>('leagues', { name: c.lookup.name, country: c.lookup.country });
    const id = res[0]?.league.id;
    if (!id) throw new ProviderError(this.id, `Hittade inte ${c.name}`, 404, 'not-found');
    this.leagueIdCache.set(competitionId, String(id));
    return String(id);
  }

  private season(competitionId: string, season: string): string {
    // API-Football använder startåret: "2026-27" → 2026, "2026" → 2026.
    void competitionId;
    return season.slice(0, 4);
  }

  mapFixture(f: AfFixture): Fixture {
    const comp = competitionByProviderId('api-football', String(f.league.id));
    const status = STATUS[f.fixture.status.short] ?? 'unknown';
    return {
      id: prefixed(P, f.fixture.id),
      competition: {
        id: comp?.id ?? prefixed(P, `league-${f.league.id}`),
        name: comp?.name ?? f.league.name,
        logo: f.league.logo,
        country: f.league.country ? { name: f.league.country, flag: f.league.flag ?? undefined } : undefined,
      },
      round: f.league.round,
      kickoff: new Date(f.fixture.date).toISOString(),
      timeKnown: f.fixture.status.short !== 'TBD',
      status,
      minute: f.fixture.status.elapsed ?? undefined,
      injuryTime: f.fixture.status.extra ?? undefined,
      home: { id: prefixed(P, f.teams.home.id), name: f.teams.home.name, logo: f.teams.home.logo },
      away: { id: prefixed(P, f.teams.away.id), name: f.teams.away.name, logo: f.teams.away.logo },
      score: { home: f.goals.home, away: f.goals.away },
      halftime: f.score.halftime.home !== null ? { home: f.score.halftime.home, away: f.score.halftime.away } : undefined,
      penalties: f.score.penalty.home !== null ? { home: f.score.penalty.home, away: f.score.penalty.away } : undefined,
      venue: [f.fixture.venue?.name, f.fixture.venue?.city].filter(Boolean).join(', ') || undefined,
      referee: f.fixture.referee ?? undefined,
    };
  }

  private mapEvent(fixtureId: number, e: AfEvent, i: number): MatchEvent | null {
    let type: MatchEvent['type'] | null = null;
    if (e.type === 'Goal') type = e.detail === 'Own Goal' ? 'own-goal' : e.detail === 'Penalty' ? 'penalty-goal' : e.detail === 'Missed Penalty' ? 'missed-penalty' : 'goal';
    else if (e.type === 'Card') type = e.detail === 'Red Card' ? 'red' : e.detail.startsWith('Second Yellow') ? 'second-yellow' : 'yellow';
    else if (e.type === 'subst') type = 'substitution';
    else if (e.type === 'Var') type = 'var';
    if (!type) return null;
    const person = (p: { id: number | null; name: string | null }) => (p.id || p.name ? { id: prefixed(P, p.id ?? `n-${p.name}`), name: p.name ?? '' } : undefined);
    return {
      // API-Football saknar händelse-id; vi bygger ett stabilt id av innehållet (inte index) så att dedup fungerar.
      id: `${fixtureId}-${e.time.elapsed}-${e.time.extra ?? 0}-${type}-${e.team.id}-${e.player.id ?? e.player.name ?? i}`,
      minute: e.time.elapsed,
      extraMinute: e.time.extra ?? undefined,
      type,
      teamId: prefixed(P, e.team.id),
      player: person(e.player),
      related: person(e.assist),
      detail: e.comments ?? e.detail,
    };
  }

  private mapLineup(l: AfLineup): Lineup {
    const lp = (p: AfLineupPlayer): LineupPlayer => ({
      player: { id: prefixed(P, p.id), name: p.name },
      number: p.number ?? undefined,
      position: p.pos ? POS[p.pos] : undefined,
      grid: p.grid ?? undefined,
    });
    return {
      teamId: prefixed(P, l.team.id),
      formation: l.formation ?? undefined,
      coach: l.coach ? { id: prefixed(P, `coach-${l.coach.id}`), name: l.coach.name, photo: l.coach.photo } : undefined,
      startXI: l.startXI.map((x) => lp(x.player)),
      substitutes: l.substitutes.map((x) => lp(x.player)),
    };
  }

  private mapStats(f: AfFixture): MatchStats | undefined {
    if (!f.statistics || f.statistics.length < 2) return undefined;
    const side = (i: number): TeamMatchStats => {
      const out: TeamMatchStats = {};
      for (const s of f.statistics![i]!.statistics) {
        const k = STAT_MAP[s.type];
        const v = n(s.value);
        if (k && v !== undefined) out[k] = v;
      }
      return out;
    };
    const homeIdx = f.statistics[0]!.team.id === f.teams.home.id ? 0 : 1;
    return { home: side(homeIdx), away: side(1 - homeIdx) };
  }

  async fixturesByDate(date: string): Promise<Fixture[]> {
    return (await this.call<AfFixture>('fixtures', { date, timezone: this.opts.timezone ?? 'Europe/Stockholm' })).map((f) => this.mapFixture(f));
  }

  async liveFixtures(): Promise<Fixture[]> {
    return (await this.call<AfFixture>('fixtures', { live: 'all' })).map((f) => this.mapFixture(f));
  }

  async competitionFixtures(competitionId: string, season: string): Promise<Fixture[]> {
    const league = await this.leagueId(competitionId);
    return (await this.call<AfFixture>('fixtures', { league, season: this.season(competitionId, season) })).map((f) => this.mapFixture(f));
  }

  async teamFixtures(teamId: string, season: string): Promise<Fixture[]> {
    return (await this.call<AfFixture>('fixtures', { team: unprefix(P, teamId), season: season.slice(0, 4) })).map((f) => this.mapFixture(f));
  }

  async headToHead(a: string, b: string): Promise<Fixture[]> {
    return (await this.call<AfFixture>('fixtures/headtohead', { h2h: `${unprefix(P, a)}-${unprefix(P, b)}`, last: 10 })).map((f) => this.mapFixture(f));
  }

  async matchDetail(fixtureId: string): Promise<MatchDetail> {
    const raw = (await this.call<AfFixture>('fixtures', { id: unprefix(P, fixtureId) }))[0];
    if (!raw) throw new ProviderError(this.id, 'Matchen hittades inte', 404, 'not-found');
    const missing: Capability[] = [];
    const events = raw.events?.map((e, i) => this.mapEvent(raw.fixture.id, e, i)).filter((e): e is MatchEvent => !!e);
    const lineups = raw.lineups?.length ? raw.lineups.map((l) => this.mapLineup(l)) : undefined;
    const stats = this.mapStats(raw);
    const players: PlayerMatchStats[] | undefined = raw.players?.flatMap((t) =>
      t.players.map(({ player, statistics }) => {
        const s = statistics[0];
        return {
          player: { id: prefixed(P, player.id), name: player.name, photo: player.photo },
          teamId: prefixed(P, t.team.id),
          minutes: n(s?.games.minutes),
          rating: n(s?.games.rating),
          goals: n(s?.goals.total),
          assists: n(s?.goals.assists),
          shots: n(s?.shots.total),
          shotsOnTarget: n(s?.shots.on),
          passes: n(s?.passes.total),
          keyPasses: n(s?.passes.key),
          passAccuracy: n(s?.passes.accuracy),
          tackles: n(s?.tackles.total),
          interceptions: n(s?.tackles.interceptions),
          duels: n(s?.duels.total),
          duelsWon: n(s?.duels.won),
          dribbles: n(s?.dribbles?.success),
          foulsCommitted: n(s?.fouls?.committed),
        };
      }),
    );
    const status = STATUS[raw.fixture.status.short] ?? 'unknown';
    if (status !== 'scheduled') {
      if (!events?.length) missing.push('events');
      if (!stats) missing.push('matchStats');
      if (stats && stats.home.xg === undefined) missing.push('xg');
      if (!players?.length) missing.push('playerMatchStats');
    }
    if (!lineups) missing.push('lineups');
    return { fixture: this.mapFixture(raw), events, lineups, stats, players: players?.length ? players : undefined, missing };
  }

  async standings(competitionId: string, season: string): Promise<Standings> {
    const league = await this.leagueId(competitionId);
    const res = await this.call<{ league: { standings: Array<Array<{
      rank: number; team: AfTeam; points: number; goalsDiff: number; group: string; form: string | null; description: string | null;
      all: { played: number; win: number; draw: number; lose: number; goals: { for: number; against: number } };
    }>> } }>('standings', { league, season: this.season(competitionId, season) });
    const groups = res[0]?.league.standings ?? [];
    const def = competitionById(competitionId);
    const rows: StandingRow[] = groups.flatMap((g) =>
      g.map((r) => {
        const z = zoneFor(def, r.rank);
        return {
          rank: r.rank,
          team: { id: prefixed(P, r.team.id), name: r.team.name, logo: r.team.logo },
          played: r.all.played, won: r.all.win, drawn: r.all.draw, lost: r.all.lose,
          goalsFor: r.all.goals.for, goalsAgainst: r.all.goals.against, goalDiff: r.goalsDiff, points: r.points,
          // API-Football: form är äldst→senast; vi lagrar senast först.
          form: (r.form ?? '').split('').filter((c): c is 'W' | 'D' | 'L' => c === 'W' || c === 'D' || c === 'L').reverse().slice(0, 5),
          // Leverantörens beskrivning (officiell) har företräde framför vår standardregel.
          zone: z?.zone,
          zoneLabel: r.description ?? z?.label,
          group: groups.length > 1 ? r.group : undefined,
        };
      }),
    );
    return { competitionId, season, rows };
  }

  async team(teamId: string): Promise<{ team: Team; squad?: Player[] }> {
    const id = unprefix(P, teamId);
    const [t, squads, coaches] = await Promise.all([
      this.call<{ team: AfTeam & { country?: string; founded?: number }; venue?: { name: string; city?: string; capacity?: number } }>('teams', { id }),
      this.call<{ players: Array<{ id: number; name: string; age?: number; number?: number | null; position?: string; photo?: string }> }>('players/squads', { team: id }).catch(() => []),
      this.call<{ id: number; name: string; photo?: string; career?: Array<{ team: { id: number }; end: string | null }> }>('coachs', { team: id }).catch(() => []),
    ]);
    const raw = t[0];
    if (!raw) throw new ProviderError(this.id, 'Laget hittades inte', 404, 'not-found');
    const coach = coaches.find((c) => c.career?.some((x) => x.team.id === Number(id) && x.end === null));
    return {
      team: {
        id: teamId, name: raw.team.name, logo: raw.team.logo, country: raw.team.country, founded: raw.team.founded,
        venue: raw.venue ? { name: raw.venue.name, city: raw.venue.city, capacity: raw.venue.capacity } : undefined,
        coach: coach ? { id: prefixed(P, `coach-${coach.id}`), name: coach.name, photo: coach.photo } : undefined,
      },
      squad: squads[0]?.players.map((p) => ({
        id: prefixed(P, p.id), name: p.name, photo: p.photo, shirtNumber: p.number ?? undefined,
        position: p.position ? POS[p.position] : undefined, team: { id: teamId, name: raw.team.name },
      })),
    };
  }

  private mapSeasonPlayer(p: AfPlayerSeason, s: AfPlayerSeason['statistics'][number]): SeasonPlayerStats {
    const comp = competitionByProviderId('api-football', String(s.league.id));
    return {
      player: this.mapPlayer(p, s),
      team: { id: prefixed(P, s.team.id), name: s.team.name, logo: s.team.logo },
      competitionId: comp?.id ?? prefixed(P, `league-${s.league.id}`),
      season: String(s.league.season),
      appearances: n(s.games.appearences), starts: n(s.games.lineups), minutes: n(s.games.minutes),
      goals: n(s.goals.total) ?? 0, assists: n(s.goals.assists) ?? 0,
      shots: n(s.shots.total), shotsOnTarget: n(s.shots.on), passes: n(s.passes.total), keyPasses: n(s.passes.key),
      passAccuracy: n(s.passes.accuracy), tackles: n(s.tackles.total), interceptions: n(s.tackles.interceptions),
      duels: n(s.duels.total), duelsWon: n(s.duels.won), rating: n(s.games.rating), yellow: n(s.cards.yellow), red: n(s.cards.red),
    };
  }

  private mapPlayer(p: AfPlayerSeason, s?: AfPlayerSeason['statistics'][number]): Player {
    return {
      id: prefixed(P, p.player.id), name: p.player.name, firstName: p.player.firstname, lastName: p.player.lastname,
      birthDate: p.player.birth?.date ?? undefined, nationality: p.player.nationality ?? undefined, photo: p.player.photo,
      heightCm: n(p.player.height), weightKg: n(p.player.weight),
      position: s?.games.position ? POS[s.games.position] : undefined, shirtNumber: n(s?.games.number),
      team: s ? { id: prefixed(P, s.team.id), name: s.team.name, logo: s.team.logo } : undefined,
    };
  }

  async player(playerId: string, season: string): Promise<{ player: Player; seasons: SeasonPlayerStats[] }> {
    const res = await this.call<AfPlayerSeason>('players', { id: unprefix(P, playerId), season: season.slice(0, 4) });
    const p = res[0];
    if (!p) throw new ProviderError(this.id, 'Spelaren hittades inte', 404, 'not-found');
    const main = [...p.statistics].sort((a, b) => (n(b.games.minutes) ?? 0) - (n(a.games.minutes) ?? 0))[0];
    return { player: this.mapPlayer(p, main), seasons: p.statistics.map((s) => this.mapSeasonPlayer(p, s)) };
  }

  async topScorers(competitionId: string, season: string): Promise<SeasonPlayerStats[]> {
    const league = await this.leagueId(competitionId);
    return (await this.call<AfPlayerSeason>('players/topscorers', { league, season: this.season(competitionId, season) })).map((p) => this.mapSeasonPlayer(p, p.statistics[0]!));
  }

  async topAssists(competitionId: string, season: string): Promise<SeasonPlayerStats[]> {
    const league = await this.leagueId(competitionId);
    return (await this.call<AfPlayerSeason>('players/topassists', { league, season: this.season(competitionId, season) })).map((p) => this.mapSeasonPlayer(p, p.statistics[0]!));
  }

  async searchPlayers(query: string): Promise<Player[]> {
    // API-Football kräver league eller team vid namnsökning; vi söker i de populäraste ligorna.
    const leagues = COMPETITIONS.filter((c) => c.ids['api-football'] && c.type === 'league').sort((a, b) => b.popularity - a.popularity).slice(0, 4);
    const season = String(new Date().getUTCFullYear() - (new Date().getUTCMonth() < 6 ? 1 : 0));
    const results = await Promise.all(leagues.map((l) => this.call<AfPlayerSeason>('players', { search: query, league: l.ids['api-football'], season }).catch(() => [])));
    return results.flat().map((p) => this.mapPlayer(p, p.statistics[0]));
  }

  async injuries(teamId: string, season: string): Promise<Player[]> {
    const res = await this.call<{ player: { id: number; name: string; photo?: string; type: string; reason: string }; fixture: { date: string } }>('injuries', { team: unprefix(P, teamId), season: season.slice(0, 4) });
    const latest = new Map<number, (typeof res)[number]>();
    for (const r of res) {
      const prev = latest.get(r.player.id);
      if (!prev || Date.parse(r.fixture.date) > Date.parse(prev.fixture.date)) latest.set(r.player.id, r);
    }
    return [...latest.values()].map((r) => ({
      id: prefixed(P, r.player.id), name: r.player.name, photo: r.player.photo,
      injury: { type: r.player.type, reason: r.player.reason, since: r.fixture.date, source: 'api-football' },
    }));
  }

  // --- Utökade funktioner: frånvaro, övergångar, karriär, födelsedagar, katalog ---

  /**
   * API-Football /injuries: "Missing Fixture" = spelaren saknas till matchen enligt leverantörens
   * frånvarolista, "Questionable" = osäker. Avstängningar känns igen på orsaken.
   */
  async availability(teamId: string, season: string): Promise<AvailabilityRecord[]> {
    const res = await this.call<{ player: { id: number; name: string; photo?: string; type: string; reason: string }; team: AfTeam; fixture: { id: number; date: string } }>('injuries', { team: unprefix(P, teamId), season: season.slice(0, 4) });
    const now = Date.now();
    // Senaste posten per spelare, men endast kommande eller nyss spelade matcher räknas som aktuell status.
    const latest = new Map<number, (typeof res)[number]>();
    for (const r of res) {
      const prev = latest.get(r.player.id);
      if (!prev || Date.parse(r.fixture.date) > Date.parse(prev.fixture.date)) latest.set(r.player.id, r);
    }
    return [...latest.values()]
      .filter((r) => Date.parse(r.fixture.date) > now - 7 * 86_400_000)
      .map((r) => ({
        id: `af:inj:${r.player.id}:${r.fixture.id}`,
        player: { id: prefixed(P, r.player.id), name: r.player.name, photo: r.player.photo },
        team: { id: prefixed(P, r.team.id), name: r.team.name, logo: r.team.logo },
        status: mapAvailability(r.player.type, r.player.reason),
        type: /suspend|card/i.test(r.player.reason) ? undefined : r.player.reason,
        reason: r.player.reason,
        fixture: { id: prefixed(P, r.fixture.id), kickoff: new Date(r.fixture.date).toISOString() },
        updatedAt: new Date(now).toISOString(),
        source: { name: 'API-Football (frånvarolista)', kind: 'provider' as const },
      }));
  }

  async transfers(teamId: string): Promise<Transfer[]> {
    const res = await this.call<{ player: { id: number; name: string }; update: string; transfers: Array<{ date: string; type: string | null; teams: { in: AfTeam; out: AfTeam } }> }>('transfers', { team: unprefix(P, teamId) });
    const fetchedAt = new Date().toISOString();
    return res.flatMap((r) => r.transfers.map((t) => ({
      id: `af:tr:${r.player.id}:${t.date}:${t.teams.out.id}:${t.teams.in.id}`,
      player: { id: prefixed(P, r.player.id), name: r.player.name },
      from: t.teams.out?.id ? { id: prefixed(P, t.teams.out.id), name: t.teams.out.name, logo: t.teams.out.logo } : undefined,
      to: t.teams.in?.id ? { id: prefixed(P, t.teams.in.id), name: t.teams.in.name, logo: t.teams.in.logo } : undefined,
      date: t.date, type: t.type ?? undefined, status: 'confirmed' as const,
      source: { name: 'API-Football', kind: 'provider' as const, fetchedAt },
    }))).sort((a, b) => (b.date ?? '').localeCompare(a.date ?? ''));
  }

  async playerExtras(playerId: string): Promise<Omit<PlayerProfile, 'player' | 'seasons'>> {
    const id = unprefix(P, playerId);
    const [teams, transfers, sidelined, trophies] = await Promise.all([
      this.call<{ team: AfTeam; seasons: number[] }>('players/teams', { player: id }).catch(() => null),
      this.call<{ player: { id: number; name: string }; transfers: Array<{ date: string; type: string | null; teams: { in: AfTeam; out: AfTeam } }> }>('transfers', { player: id }).catch(() => null),
      this.call<{ type: string; start: string | null; end: string | null }>('sidelined', { player: id }).catch(() => null),
      this.call<{ league: string; country: string; season: string; place: string }>('trophies', { player: id }).catch(() => null),
    ]);
    const missing: Capability[] = [];
    const career: CareerEntry[] | undefined = teams?.map((t) => ({
      team: { id: prefixed(P, t.team.id), name: t.team.name, logo: t.team.logo },
      from: t.seasons.length ? String(Math.min(...t.seasons)) : undefined,
      to: t.seasons.length ? String(Math.max(...t.seasons)) : undefined,
    }));
    if (!career) missing.push('careers');
    const fetchedAt = new Date().toISOString();
    const tr: Transfer[] | undefined = transfers?.flatMap((r) => r.transfers.map((t) => ({
      id: `af:tr:${r.player.id}:${t.date}:${t.teams.out.id}:${t.teams.in.id}`,
      player: { id: playerId, name: r.player.name },
      from: t.teams.out?.id ? { id: prefixed(P, t.teams.out.id), name: t.teams.out.name, logo: t.teams.out.logo } : undefined,
      to: t.teams.in?.id ? { id: prefixed(P, t.teams.in.id), name: t.teams.in.name, logo: t.teams.in.logo } : undefined,
      date: t.date, type: t.type ?? undefined, status: 'confirmed' as const,
      source: { name: 'API-Football', kind: 'provider' as const, fetchedAt },
    })));
    if (!tr) missing.push('transfers');
    if (!sidelined) missing.push('injuries');
    return {
      career, transfers: tr,
      sidelined: sidelined?.map((x) => ({ type: x.type, start: x.start ?? undefined, end: x.end ?? undefined })),
      trophies: trophies ?? undefined,
      missing,
    };
  }

  async squadPlayers(teamId: string, season: string): Promise<Player[]> {
    const out: Player[] = [];
    for (let page = 1; page <= 3; page++) {
      const body = (await getJson(this.id, this.fetchFn, `${this.base}/players?team=${unprefix(P, teamId)}&season=${season.slice(0, 4)}&page=${page}`, this.headers)) as { response?: AfPlayerSeason[]; paging?: { current: number; total: number } };
      for (const p of body.response ?? []) out.push(this.mapPlayer(p, p.statistics.find((s) => String(s.team.id) === unprefix(P, teamId)) ?? p.statistics[0]));
      if (!body.paging || body.paging.current >= body.paging.total) break;
    }
    return out;
  }

  async catalog(): Promise<CatalogEntry[]> {
    const res = await this.call<{
      league: { id: number; name: string; type: string; logo?: string };
      country: { name: string; code: string | null; flag: string | null };
      seasons: Array<{ year: number; current: boolean; coverage?: { fixtures?: { events?: boolean; lineups?: boolean; statistics_fixtures?: boolean; statistics_players?: boolean }; standings?: boolean; players?: boolean; top_scorers?: boolean; top_assists?: boolean; injuries?: boolean } }>;
    }>('leagues', { current: 'true' });
    return res.map((r) => {
      const known = competitionByProviderId('api-football', String(r.league.id));
      const season = r.seasons.find((x) => x.current) ?? r.seasons[r.seasons.length - 1];
      const cov = season?.coverage;
      const caps: Capability[] = ['fixtures'];
      if (cov?.fixtures?.events) caps.push('events');
      if (cov?.fixtures?.lineups) caps.push('lineups');
      if (cov?.fixtures?.statistics_fixtures) caps.push('matchStats');
      if (cov?.fixtures?.statistics_players) caps.push('playerMatchStats', 'ratings');
      if (cov?.standings) caps.push('standings');
      if (cov?.players) caps.push('players');
      if (cov?.top_scorers) caps.push('topScorers');
      if (cov?.top_assists) caps.push('topAssists');
      if (cov?.injuries) caps.push('injuries');
      const full = ['events', 'lineups', 'matchStats', 'playerMatchStats'].every((c) => caps.includes(c as Capability));
      const cls = classifyCompetitionName(`${r.league.name} ${r.country.name}`);
      return {
        id: known?.id ?? prefixed(P, `league-${r.league.id}`),
        name: known?.name ?? r.league.name,
        country: { name: r.country.name, code: r.country.code ?? undefined, flag: r.country.flag ?? undefined },
        type: r.country.name === 'World' ? 'international' : r.league.type === 'Cup' ? 'cup' : 'league',
        logo: r.league.logo,
        women: known?.women ?? cls.women,
        youth: known?.youth ?? cls.youth,
        ageGroup: known?.ageGroup ?? cls.ageGroup,
        tier: known?.tier,
        currentSeason: season ? String(season.year) : undefined,
        coverage: { level: full ? 'full' : caps.includes('events') || caps.includes('standings') ? 'partial' : 'basic', capabilities: caps, provider: 'api-football' },
      } satisfies CatalogEntry;
    });
  }

  async searchTeams(query: string): Promise<Array<TeamRef & { national?: boolean; country?: string }>> {
    if (query.trim().length < 3) return [];
    const res = await this.call<{ team: AfTeam & { national?: boolean; country?: string } }>('teams', { search: query.trim() });
    return res.map((r) => ({ id: prefixed(P, r.team.id), name: r.team.name, logo: r.team.logo, national: r.team.national, country: r.team.country }));
  }
}

/** Översätter API-Footballs frånvarotyp till appens status. Osäker = "Questionable". */
export function mapAvailability(type: string, reason: string): AvailabilityRecord['status'] {
  if (/suspend|red card|yellow card|card/i.test(reason)) return 'suspended';
  if (/questionable|doubt/i.test(type)) return 'doubtful';
  return 'injured';
}
