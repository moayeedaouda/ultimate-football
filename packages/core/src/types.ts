/**
 * Normaliserad domänmodell. Alla dataleverantörer mappas till dessa typer så att
 * appen och AI-analytikern aldrig behöver känna till en specifik leverantörs format.
 *
 * Princip: ett fält som leverantören inte levererar är `undefined`/`null` – vi
 * fyller ALDRIG i gissade värden. `Sourced<T>` bär med sig var datan kommer ifrån.
 */

export type ProviderId = 'api-football' | 'football-data' | 'openfootball' | 'sportmonks' | 'rss' | 'scorebat';

/** Vad en datakälla kan leverera. Används för att välja källa och för att visa "ingår ej". */
export type Capability =
  | 'fixtures'
  | 'live'
  | 'events'
  | 'lineups'
  | 'matchStats'
  | 'playerMatchStats'
  | 'xg'
  | 'standings'
  | 'topScorers'
  | 'topAssists'
  | 'teams'
  | 'squads'
  | 'players'
  | 'injuries'
  | 'headToHead'
  | 'news'
  | 'video';

export interface SourceInfo {
  provider: ProviderId;
  /** ISO-tid då datan hämtades från leverantören. */
  fetchedAt: string;
  /** True om datan uppdateras i realtid (polling/push) av leverantören. */
  live: boolean;
  /** Valfri anmärkning, t.ex. "community-data, kan släpa efter". */
  note?: string;
}

export interface Sourced<T> {
  data: T;
  source: SourceInfo;
}

/** Svar när en funktion saknas i den anslutna källans täckning/avtal. */
export interface Unavailable {
  unavailable: true;
  capability: Capability;
  reason: 'not-configured' | 'not-in-plan' | 'not-provided' | 'error';
  message: string;
}

export type Result<T> = Sourced<T> | Unavailable;

export function isUnavailable<T>(r: Result<T>): r is Unavailable {
  return (r as Unavailable).unavailable === true;
}

export interface Country {
  name: string;
  code?: string;
  flag?: string;
}

export type CompetitionType = 'league' | 'cup' | 'international';

export interface Competition {
  id: string;
  name: string;
  shortName?: string;
  country?: Country;
  type: CompetitionType;
  logo?: string;
  season?: string;
  women?: boolean;
  youth?: boolean;
}

export interface TeamRef {
  id: string;
  name: string;
  shortName?: string;
  logo?: string;
}

export interface Team extends TeamRef {
  country?: string;
  founded?: number;
  venue?: { name: string; city?: string; capacity?: number };
  coach?: PersonRef;
}

export interface PersonRef {
  id: string;
  name: string;
  photo?: string;
}

export type Position = 'GK' | 'DF' | 'MF' | 'FW';

export interface Player extends PersonRef {
  firstName?: string;
  lastName?: string;
  birthDate?: string;
  nationality?: string;
  position?: Position;
  shirtNumber?: number;
  heightCm?: number;
  weightKg?: number;
  foot?: 'left' | 'right' | 'both';
  team?: TeamRef;
  /** Endast om licensierad data finns. */
  contractUntil?: string;
  /** Endast verifierade uppgifter från leverantör. */
  injury?: { type: string; reason?: string; since?: string; source: ProviderId };
}

export type MatchStatus =
  | 'scheduled'
  | 'live-1h'
  | 'halftime'
  | 'live-2h'
  | 'extra-time'
  | 'penalties'
  | 'break'
  | 'finished'
  | 'finished-aet'
  | 'finished-pen'
  | 'postponed'
  | 'cancelled'
  | 'suspended'
  | 'abandoned'
  | 'unknown';

export const LIVE_STATUSES: ReadonlySet<MatchStatus> = new Set([
  'live-1h',
  'halftime',
  'live-2h',
  'extra-time',
  'penalties',
  'break',
]);
export const FINISHED_STATUSES: ReadonlySet<MatchStatus> = new Set(['finished', 'finished-aet', 'finished-pen']);

export interface Score {
  home: number | null;
  away: number | null;
}

export interface Fixture {
  id: string;
  competition: Pick<Competition, 'id' | 'name' | 'logo' | 'country'>;
  round?: string;
  /** ISO 8601. Om källan saknar klockslag sätts `timeKnown=false`. */
  kickoff: string;
  timeKnown: boolean;
  status: MatchStatus;
  /** Matchminut, endast när källan levererar den. */
  minute?: number;
  injuryTime?: number;
  home: TeamRef;
  away: TeamRef;
  score: Score;
  halftime?: Score;
  penalties?: Score;
  venue?: string;
  referee?: string;
}

export type EventType = 'goal' | 'own-goal' | 'penalty-goal' | 'missed-penalty' | 'yellow' | 'second-yellow' | 'red' | 'substitution' | 'var';

export interface MatchEvent {
  id: string;
  minute: number;
  extraMinute?: number;
  type: EventType;
  teamId: string;
  player?: PersonRef;
  /** Assist vid mål, inbytt spelare vid byte. */
  related?: PersonRef;
  detail?: string;
}

export interface LineupPlayer {
  player: PersonRef;
  number?: number;
  position?: Position;
  /** Rutnätsposition "rad:kolumn" enligt leverantören (t.ex. API-Football "2:3"). */
  grid?: string;
}

export interface Lineup {
  teamId: string;
  formation?: string;
  coach?: PersonRef;
  startXI: LineupPlayer[];
  substitutes: LineupPlayer[];
}

/** Statistik per lag i en match. Saknade nycklar betyder "levereras ej". */
export type TeamMatchStatKey =
  | 'possession'
  | 'shots'
  | 'shotsOnTarget'
  | 'shotsOffTarget'
  | 'blockedShots'
  | 'shotsInsideBox'
  | 'corners'
  | 'fouls'
  | 'offsides'
  | 'yellowCards'
  | 'redCards'
  | 'saves'
  | 'passes'
  | 'passesAccurate'
  | 'passAccuracy'
  | 'tackles'
  | 'duelsWon'
  | 'freeKicks'
  | 'xg';

export type TeamMatchStats = Partial<Record<TeamMatchStatKey, number>>;

export interface MatchStats {
  home: TeamMatchStats;
  away: TeamMatchStats;
}

export interface PlayerMatchStats {
  player: PersonRef;
  teamId: string;
  minutes?: number;
  rating?: number;
  goals?: number;
  assists?: number;
  shots?: number;
  shotsOnTarget?: number;
  passes?: number;
  keyPasses?: number;
  passAccuracy?: number;
  tackles?: number;
  interceptions?: number;
  duels?: number;
  duelsWon?: number;
  dribbles?: number;
  foulsCommitted?: number;
  xg?: number;
  xa?: number;
}

export interface MatchDetail {
  fixture: Fixture;
  events?: MatchEvent[];
  lineups?: Lineup[];
  stats?: MatchStats;
  players?: PlayerMatchStats[];
  /** Kapabiliteter som INTE levererades för den här matchen, så UI kan visa varför. */
  missing: Capability[];
}

export type Zone = 'champions' | 'promotion' | 'promotion-playoff' | 'europe' | 'europe-qualifier' | 'relegation-playoff' | 'relegation' | 'playoff';

export interface StandingRow {
  rank: number;
  team: TeamRef;
  played: number;
  won: number;
  drawn: number;
  lost: number;
  goalsFor: number;
  goalsAgainst: number;
  goalDiff: number;
  points: number;
  /** Senaste först, t.ex. ['W','D','L']. */
  form: Array<'W' | 'D' | 'L'>;
  zone?: Zone;
  zoneLabel?: string;
  group?: string;
}

export interface Standings {
  competitionId: string;
  season: string;
  rows: StandingRow[];
}

export interface SeasonPlayerStats {
  player: Player;
  team?: TeamRef;
  competitionId?: string;
  season?: string;
  appearances?: number;
  starts?: number;
  minutes?: number;
  goals?: number;
  assists?: number;
  shots?: number;
  shotsOnTarget?: number;
  xg?: number;
  xa?: number;
  passes?: number;
  keyPasses?: number;
  passAccuracy?: number;
  tackles?: number;
  interceptions?: number;
  duels?: number;
  duelsWon?: number;
  aerialDuelsWon?: number;
  recoveries?: number;
  rating?: number;
  yellow?: number;
  red?: number;
}

export interface NewsItem {
  id: string;
  title: string;
  /** Kort utdrag (max ~280 tecken) – aldrig hela artikeln. */
  summary?: string;
  url: string;
  source: string;
  publishedAt: string;
  image?: string;
  categories: NewsCategory[];
  /** Entiteter som nämns (lag/ligor/spelare) för personligt flöde. */
  tags: string[];
}

export type NewsCategory =
  | 'transfers'
  | 'swedish'
  | 'international'
  | 'champions-league'
  | 'allsvenskan'
  | 'premier-league'
  | 'womens'
  | 'managers'
  | 'injuries'
  | 'clubs';

export interface VideoItem {
  id: string;
  title: string;
  embedUrl: string;
  thumbnail?: string;
  provider: ProviderId;
  fixtureId?: string;
  teamIds: string[];
  publishedAt: string;
}
