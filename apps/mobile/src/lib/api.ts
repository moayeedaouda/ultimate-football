import type {
  AvailabilityRecord, BirthdayEntry, Briefing, Broadcast, CatalogEntry, CompetitionSummary, FormIndex, GraphEdge, GraphNode, Importance,
  MatchRatings, NewsCluster, PlayerProfile, SavedXI, TimelineItem, Transfer, TransferRadar, TvGuideEntry, XIAnalysis,
  BacktestResult, Fixture, compareCompetitions as CompareCompetitionsFn, compareTeams as CompareTeamsFn, teamSplits as TeamSplitsFn, MatchDetail, MatchPrediction, NewsItem, Player, PlayerComparison, Result, SearchDoc,
  SeasonPlayerStats, Sourced, Standings, StandingRow, Team, TeamForm, Unavailable, VideoItem,
  Bracket, FixtureDifficulty, PositionHistory, SeasonSimulation, StandingsView, Streak,
} from '@ufa/core';
import { keepPreviousData, useQuery, type UseQueryOptions } from '@tanstack/react-query';
import Constants from 'expo-constants';

/** Serverns adress, eller tom sträng i inbyggt läge (API:t körs i appen, se embedded.ts). */
export const API_URL: string =
  process.env.EXPO_PUBLIC_API_URL ?? (Constants.expoConfig?.extra as { apiUrl?: string } | undefined)?.apiUrl ?? '';
export const EMBEDDED = API_URL === '';

export class ApiError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    const req = { ...init, headers: { 'content-type': 'application/json', ...(init?.headers ?? {}) } };
    res = EMBEDDED
      ? await (require('./embedded') as typeof import('./embedded')).embeddedApp().request(path, req)
      : await fetch(`${API_URL}${path}`, req);
  } catch {
    throw new ApiError('Kunde inte nå servern. Kontrollera anslutningen.', 0);
  }
  const text = await res.text().catch(() => '');
  let body: unknown;
  try {
    body = text ? JSON.parse(text) : undefined;
  } catch {
    body = undefined;
  }
  if (!res.ok) throw new ApiError((body as { error?: string } | undefined)?.error ?? `Fel ${res.status}`, res.status);
  // Ett tomt eller trasigt svar är ett fel – det får aldrig visas som (tom) data.
  if (body === undefined || body === null) throw new ApiError('Tomt svar från datakällan.', res.status);
  return body as T;
}

const enc = encodeURIComponent;
/** Querystring utan tomma värden. */
export function qs(p: Record<string, string | undefined>): string {
  const parts = Object.entries(p).filter(([, v]) => v !== undefined && v !== '').map(([k, v]) => `${k}=${enc(v!)}`);
  return parts.length ? `?${parts.join('&')}` : '';
}

export const api = {
  sources: () => request<{ football: Array<{ id: string; label: string; live: boolean; capabilities: string[]; attribution: string; liveRefreshMs?: number }>; ai: boolean; news: boolean; video: boolean; newsSources?: Array<{ name: string; kind: string; language?: string; images: boolean }>; tv?: boolean; tvSources?: Array<{ name: string; kind: string; official: boolean; channels: string[] }>; demo?: boolean }>('/sources'),
  competitions: () => request<Array<{ id: string; name: string; country?: { name: string }; type: string; women: boolean; youth: boolean; popularity: number; season: string; covered: boolean }>>('/competitions'),
  live: () => request<Result<Fixture[]>>('/fixtures/live'),
  fixtures: (date: string) => request<Result<Fixture[]>>(`/fixtures?date=${date}`),
  match: (id: string) => request<Result<MatchDetail>>(`/matches/${enc(id)}`),
  prediction: (id: string) => request<Result<{ fixture: Fixture; prediction: MatchPrediction | null; validation: BacktestResult | null; reason?: string; form: { home: TeamForm; away: TeamForm }; h2h: { aWins: number; bWins: number; draws: number; games: Fixture[] } }>>(`/matches/${enc(id)}/prediction`),
  impact: (id: string) => request<Result<{ before: Standings; after: Standings; delta: Array<{ teamId: string; from: number; to: number; pointsDelta: number }>; note: string }>>(`/matches/${enc(id)}/impact`),
  standings: (id: string) => request<Result<Standings>>(`/competitions/${enc(id)}/standings`),
  compFixtures: (id: string) => request<Result<Fixture[]>>(`/competitions/${enc(id)}/fixtures`),
  scorers: (id: string) => request<Result<SeasonPlayerStats[]>>(`/competitions/${enc(id)}/scorers`),
  assists: (id: string) => request<Result<SeasonPlayerStats[]>>(`/competitions/${enc(id)}/assists`),
  model: (id: string) => request<BacktestResult | null>(`/competitions/${enc(id)}/model`),
  team: (id: string) => request<{ team: Result<{ team: Team; squad?: Player[] }>; fixtures: Result<Fixture[]>; form: TeamForm | null; recent: Fixture[]; upcoming: Fixture[]; injuries: Result<Player[]> }>(`/teams/${enc(id)}`),
  player: (id: string) => request<Result<{ player: Player; seasons: SeasonPlayerStats[] }>>(`/players/${enc(id)}`),
  compare: (a: string, b: string) => request<Result<{ a: SeasonPlayerStats; b: SeasonPlayerStats; comparison: PlayerComparison }>>(`/players/compare?a=${enc(a)}&b=${enc(b)}`),
  search: (q: string) => request<{ results: SearchDoc[]; fixtures: Fixture[]; news: NewsItem[] }>(`/search?q=${enc(q)}`),
  news: (tags: string[], categories: string[]) => request<Result<NewsItem[]>>(`/news?tags=${enc(tags.join(','))}&categories=${enc(categories.join(','))}`),
  videos: (teams?: string[]) => request<Result<VideoItem[]>>(`/videos${teams?.length ? `?teams=${enc(teams.join(','))}` : ''}`),
  ask: (body: { question: string; context?: Record<string, string>; history?: Array<{ role: 'user' | 'assistant'; content: string }> }) =>
    request<AnalystAnswer>('/ai/ask', { method: 'POST', body: JSON.stringify(body) }),
  // --- Insikter (fas 3) ---
  tableView: (id: string, view: StandingsView) => request<Result<Standings & { view: StandingsView; note: string; liveMatches?: number }>>(`/competitions/${enc(id)}/table?view=${view}`),
  positionHistory: (id: string) => request<Result<PositionHistory>>(`/competitions/${enc(id)}/history`),
  simulation: (id: string) => request<Result<SeasonSimulation>>(`/competitions/${enc(id)}/simulation`),
  bracket: (id: string) => request<Result<Bracket>>(`/competitions/${enc(id)}/bracket`),
  matchStreaks: (id: string) => request<Result<{ home: Streak[]; away: Streak[]; basis: string; asOf: string | null; missingResults: number }>>(`/matches/${enc(id)}/streaks`),
  teamInsights: (id: string) => request<Result<{ streaks: Streak[]; difficulty: FixtureDifficulty[]; asOf: string | null; missingResults: number }>>(`/teams/${enc(id)}/insights`),
  votes: (id: string, deviceId: string) => request<VoteResult | Unavailable>(`/matches/${enc(id)}/votes?deviceId=${enc(deviceId)}`),
  vote: (id: string, deviceId: string, choice: VoteChoice) => request<VoteResult>(`/matches/${enc(id)}/votes`, { method: 'POST', body: JSON.stringify({ deviceId, choice }) }),
  // --- Nya funktioner ---
  catalog: (p: Record<string, string | undefined>) => request<{ items: CatalogEntry[]; total: number; countries: string[] }>(`/catalog${qs(p)}`),
  tv: (date: string, p: { channels?: string; free?: boolean; only?: boolean } = {}) =>
    request<TvGuide | Unavailable>(`/tv${qs({ date, channels: p.channels, free: p.free ? '1' : undefined, only: p.only ? '1' : undefined })}`),
  tvWhere: (q: string) => request<{ query: string; results: TvGuideEntry[] } | Unavailable>(`/tv/where?q=${enc(q)}`),
  matchTv: (id: string) => request<TvGuideEntry | Unavailable>(`/matches/${enc(id)}/tv`),
  newsSources: () => request<{ sources: Array<{ name: string; kind: string; language?: string; images: boolean }> }>('/news/sources'),
  clusters: (p: Record<string, string | undefined>) => request<Result<NewsCluster[]>>(`/news/clusters${qs(p)}`),
  cluster: (id: string) => request<NewsCluster>(`/news/clusters/${enc(id)}`),
  clusterSummary: (id: string) => request<ClusterSummary>(`/news/clusters/${enc(id)}/summary`, { method: 'POST' }),
  ratings: (id: string) => request<Result<MatchRatings>>(`/matches/${enc(id)}/ratings`),
  matchNews: (id: string) => request<{ data: NewsCluster[] } | Unavailable>(`/matches/${enc(id)}/news`),
  analysis: (id: string) => request<Result<MatchAnalysis>>(`/matches/${enc(id)}/analysis`),
  profile: (id: string) => request<Result<PlayerProfile>>(`/players/${enc(id)}/profile`),
  availability: (id: string) => request<Result<AvailabilityRecord[]>>(`/teams/${enc(id)}/availability`),
  teamTransfers: (id: string) => request<{ radar: TransferRadar; confirmedUnavailable?: string }>(`/teams/${enc(id)}/transfers`),
  teamStats: (id: string, season?: string) => request<Result<{ splits: TeamSplits; formIndex: FormIndex }>>(`/teams/${enc(id)}/stats${qs({ season })}`),
  teamSearch: (q: string, national?: boolean) => request<{ results: Team[] }>(`/teams/search${qs({ q, national: national === undefined ? undefined : national ? '1' : '0' })}`),
  injuryRadar: (teams: string[]) => request<{ groups: Array<{ team?: { id: string; name: string; logo?: string }; records: AvailabilityRecord[] }>; unavailable: Array<{ team: string; message: string }> }>(`/radar/injuries?teams=${enc(teams.join(','))}`),
  transferRadar: (teams: string[]) => request<{ radar: TransferRadar; unavailable: Array<{ team: string; message: string }>; newsConfigured: boolean }>(`/radar/transfers?teams=${enc(teams.join(','))}`),
  birthdays: (p: { teams?: string[]; days?: number; from?: string }) => request<{ data: BirthdayEntry[]; source: { providers: string[]; fetchedAt: string; teams: number } } | Unavailable>(`/birthdays${qs({ teams: p.teams?.join(','), days: p.days ? String(p.days) : undefined, from: p.from })}`),
  national: () => request<{ tournaments: Array<{ id: string; name: string; women: boolean; youth: boolean; ageGroup?: string; season: string; covered: boolean }>; featured: Team[]; teamSearch: boolean; note?: string }>('/national'),
  compareTeams: (a: string, b: string, season?: string) => request<Result<TeamComparison>>(`/compare/teams${qs({ a, b, season })}`),
  compareCompetitions: (ids: string[], season?: string) => request<{ data: CompetitionComparison; sources: Array<{ label: string; provider: string; fetchedAt: string }>; missing: Array<{ id: string; message: string }> }>(`/compare/competitions${qs({ ids: ids.join(','), season })}`),
  compareSeasons: (id: string, seasons: string[]) => request<{ data: CompetitionComparison; missing: Array<{ season: string; message: string }> }>(`/compare/seasons${qs({ competition: id, seasons: seasons.join(',') })}`),
  competitionSummary: (id: string, season?: string) => request<Result<CompetitionSummary>>(`/competitions/${enc(id)}/summary${qs({ season })}`),
  teamOfPeriod: (id: string, kind: 'week' | 'month' | 'season') => request<Result<{ xi: SavedXI; matches: number; candidates: number; from: string; to: string }>>(`/competitions/${enc(id)}/team-of-period?kind=${kind}`),
  finder: (p: Record<string, string | undefined>) => request<{ data: Array<{ fixture: Fixture; broadcasts: Broadcast[]; importance: Importance }>; tvConfigured: boolean; unavailable?: Unavailable }>(`/finder${qs(p)}`),
  graph: (id: string) => request<{ node?: GraphNode; relations: Array<{ kind: string; label: string; items: Array<{ node: GraphNode; edge: GraphEdge }> }>; size: { nodes: number; edges: number } }>(`/graph/${enc(id)}`),
  feed: (body: { teams: string[]; players: string[]; competitions: string[] }) => request<{ briefing: Briefing; timeline: TimelineItem[] }>('/feed', { method: 'POST', body: JSON.stringify(body) }),
  analyzeXI: (xi: SavedXI, useAi: boolean) => request<{ analysis: XIAnalysis; ai: XIAiAnalysis | null; aiError?: string }>('/xi/analyze', { method: 'POST', body: JSON.stringify({ xi, ai: useAi }) }),
  registerDevice: (id: string, body: unknown) => request<{ ok: true }>(`/devices/${enc(id)}`, { method: 'PUT', body: JSON.stringify(body) }),
  unregisterDevice: (id: string) => request<{ ok: true }>(`/devices/${enc(id)}`, { method: 'DELETE' }),
};

export interface AnalystAnswer {
  summary: string;
  facts: Array<{ text: string; source: string; asOf?: string }>;
  statistical: Array<{ text: string; basis: string }>;
  tactical: Array<{ text: string; basis: string }>;
  predictions: Array<{ text: string; uncertainty: string }>;
  /** Spekulation/rykten – alltid tydligt avskilt från fakta. */
  speculation?: Array<{ text: string; basis: string }>;
  dataGaps: string[];
  toolsUsed: string[];
}

export interface TvGuide {
  date: string;
  entries: TvGuideEntry[];
  channels: Broadcast['channel'][];
  errors: string[];
  sources: Array<{ name: string; kind: string; official: boolean; channels: string[] }>;
}

export interface ClusterSummary {
  sentences: Array<{ text: string; sources: number[] }>;
  perspectives: Array<{ source: string; angle: string }>;
  status: string;
  model: string;
  removed: number;
}
export interface XIAiAnalysis { summary: string; strengths: string[]; weaknesses: string[]; balance: string; suggestions: string[] }
export type TeamSplits = ReturnType<typeof TeamSplitsFn>;
export type CompetitionComparison = ReturnType<typeof CompareCompetitionsFn>;
export type TeamComparison = ReturnType<typeof CompareTeamsFn> & { formIndex: { a: FormIndex; b: FormIndex } };
export interface MatchAnalysis {
  fixture: Fixture;
  keyStats: Array<{ key: string; home: number; away: number }>;
  findings: string[];
  ratings: MatchRatings | null;
  ratingsUnavailable?: string;
  missing: string[];
  notes?: string[];
}

export function unavailable<T>(r: T | Unavailable | undefined): r is Unavailable {
  return !!r && (r as Unavailable).unavailable === true;
}
export function dataOf<T>(r: Result<T> | undefined): T | undefined {
  return r && !unavailable(r) ? (r as Sourced<T>).data : undefined;
}

type Opts<T> = Omit<UseQueryOptions<T, Error, T, readonly unknown[]>, 'queryKey' | 'queryFn'>;
const q = <T,>(key: readonly unknown[], fn: () => Promise<T>, opts: Opts<T> = {}) => useQuery({ queryKey: key, queryFn: fn, placeholderData: keepPreviousData, ...opts });

/** Live-polling: följer källans uppdateringsfrekvens. Pausas automatiskt när appen ligger i bakgrunden. */
export const LIVE_POLL_MS = 15_000;

export const useSources = () => q(['sources'], api.sources, { staleTime: 10 * 60_000 });
export const useCompetitions = () => q(['competitions'], api.competitions, { staleTime: 60 * 60_000 });
export const useLive = () => q(['live'], api.live, { refetchInterval: (query) => (unavailable(query.state.data) ? false : LIVE_POLL_MS) });
export const useFixtures = (date: string, live = false) => q(['fixtures', date], () => api.fixtures(date), { refetchInterval: live ? LIVE_POLL_MS * 2 : false, staleTime: 30_000 });
export const useMatch = (id: string) =>
  q(['match', id], () => api.match(id), {
    refetchInterval: (query) => {
      const d = dataOf(query.state.data);
      return d && ['live-1h', 'live-2h', 'halftime', 'extra-time', 'penalties', 'break'].includes(d.fixture.status) ? LIVE_POLL_MS : false;
    },
  });
export const usePrediction = (id: string, enabled = true) => q(['prediction', id], () => api.prediction(id), { enabled, staleTime: 30 * 60_000 });
export const useImpact = (id: string, enabled = true) => q(['impact', id], () => api.impact(id), { enabled });
export const useStandings = (id: string) => q(['standings', id], () => api.standings(id), { staleTime: 60_000 });
export const useCompFixtures = (id: string) => q(['compFixtures', id], () => api.compFixtures(id), { staleTime: 60_000 });
export const useScorers = (id: string) => q(['scorers', id], () => api.scorers(id), { staleTime: 10 * 60_000 });
export const useAssists = (id: string) => q(['assists', id], () => api.assists(id), { staleTime: 10 * 60_000 });
export const useModel = (id: string) => q(['model', id], () => api.model(id), { staleTime: 6 * 60 * 60_000 });
export const useTeam = (id: string) => q(['team', id], () => api.team(id), { staleTime: 5 * 60_000 });
export const usePlayer = (id: string) => q(['player', id], () => api.player(id), { staleTime: 30 * 60_000 });
export const useCompare = (a?: string, b?: string) => q(['compare', a, b], () => api.compare(a!, b!), { enabled: !!a && !!b });
export const useSearch = (text: string) => q(['search', text], () => api.search(text), { enabled: text.trim().length >= 2, staleTime: 60_000 });
export const useNews = (tags: string[], cats: string[]) => q(['news', tags, cats], () => api.news(tags, cats), { staleTime: 5 * 60_000 });
export const useCatalog = (p: Record<string, string | undefined>) => q(['catalog', p], () => api.catalog(p), { staleTime: 60 * 60_000 });
export const useTv = (date: string, p: { channels?: string; free?: boolean; only?: boolean } = {}) => q(['tv', date, p], () => api.tv(date, p), { staleTime: 5 * 60_000 });
export const useTvWhere = (text: string) => q(['tvWhere', text], () => api.tvWhere(text), { enabled: text.trim().length >= 2 });
export const useMatchTv = (id: string, enabled = true) => q(['matchTv', id], () => api.matchTv(id), { enabled });
export const useClusters = (p: Record<string, string | undefined>) => q(['clusters', p], () => api.clusters(p), { staleTime: 5 * 60_000 });
export const useCluster = (id: string) => q(['cluster', id], () => api.cluster(id));
export const useRatings = (id: string, enabled = true) => q(['ratings', id], () => api.ratings(id), { enabled });
export const useMatchNews = (id: string, enabled = true) => q(['matchNews', id], () => api.matchNews(id), { enabled });
export const useAnalysis = (id: string, enabled = true) => q(['analysis', id], () => api.analysis(id), { enabled });
export const useProfile = (id: string) => q(['profile', id], () => api.profile(id), { staleTime: 30 * 60_000 });
export const useAvailability = (id: string) => q(['availability', id], () => api.availability(id), { staleTime: 10 * 60_000 });
export const useTeamTransfers = (id: string) => q(['teamTransfers', id], () => api.teamTransfers(id), { staleTime: 30 * 60_000 });
export const useTeamStats = (id: string) => q(['teamStats', id], () => api.teamStats(id), { staleTime: 30 * 60_000 });
export const useTeamSearch = (text: string, national?: boolean) => q(['teamSearch', text, national], () => api.teamSearch(text, national), { enabled: text.trim().length >= 2 });
export const useInjuryRadar = (teams: string[]) => q(['injuryRadar', teams], () => api.injuryRadar(teams), { enabled: teams.length > 0, staleTime: 10 * 60_000 });
export const useTransferRadar = (teams: string[]) => q(['transferRadar', teams], () => api.transferRadar(teams), { staleTime: 10 * 60_000 });
export const useBirthdays = (p: { teams?: string[]; days?: number }) => q(['birthdays', p], () => api.birthdays(p), { staleTime: 60 * 60_000 });
export const useNational = () => q(['national'], api.national, { staleTime: 60 * 60_000 });
export const useCompetitionSummary = (id: string, season?: string) => q(['compSummary', id, season], () => api.competitionSummary(id, season), { staleTime: 30 * 60_000 });
export const useTeamOfPeriod = (id: string, kind: 'week' | 'month' | 'season', enabled = true) => q(['teamOfPeriod', id, kind], () => api.teamOfPeriod(id, kind), { enabled, staleTime: 60 * 60_000 });
export const useFinder = (p: Record<string, string | undefined>) => q(['finder', p], () => api.finder(p), { staleTime: 60_000 });
export const useGraph = (id: string) => q(['graph', id], () => api.graph(id), { staleTime: 30 * 60_000 });
export const useFeed = (body: { teams: string[]; players: string[]; competitions: string[] }) => q(['feed', body], () => api.feed(body), { staleTime: 5 * 60_000 });
export const useVideos = (teams?: string[]) => q(['videos', teams], () => api.videos(teams), { staleTime: 10 * 60_000 });

export type VoteChoice = 'home' | 'draw' | 'away';
export interface VoteResult { fixtureId: string; open: boolean; total: number; counts: Record<VoteChoice, number>; shares: Record<VoteChoice, number> | null; mine: VoteChoice | null; note: string }

/** Prenumerationslänk för kalendern (webcal på mobil, https på webben). */
export const calendarUrl = (path: string, webcal: boolean) => {
  const url = `${API_URL}${path}`;
  return webcal ? url.replace(/^https?:/, 'webcal:') : url;
};

export const useTableView = (id: string, view: StandingsView | null) => q(['tableView', id, view], () => api.tableView(id, view!), { enabled: !!view, staleTime: view === 'live' ? 15_000 : 5 * 60_000, refetchInterval: view === 'live' ? LIVE_POLL_MS : false });
export const usePositionHistory = (id: string, enabled = true) => q(['posHistory', id], () => api.positionHistory(id), { enabled, staleTime: 30 * 60_000 });
export const useSimulation = (id: string, enabled = true) => q(['simulation', id], () => api.simulation(id), { enabled, staleTime: 60 * 60_000 });
export const useBracket = (id: string, enabled = true) => q(['bracket', id], () => api.bracket(id), { enabled, staleTime: 10 * 60_000 });
export const useMatchStreaks = (id: string, enabled = true) => q(['matchStreaks', id], () => api.matchStreaks(id), { enabled, staleTime: 30 * 60_000 });
export const useTeamInsights = (id: string) => q(['teamInsights', id], () => api.teamInsights(id), { staleTime: 30 * 60_000 });
export const useVotes = (id: string, deviceId: string, enabled = true) => q(['votes', id], () => api.votes(id, deviceId), { enabled, staleTime: 30_000 });

export type { Fixture, MatchDetail, StandingRow, Standings, SeasonPlayerStats, NewsItem, Player, Team };
