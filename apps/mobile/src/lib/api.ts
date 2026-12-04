import type {
  BacktestResult, Fixture, MatchDetail, MatchPrediction, NewsItem, Player, PlayerComparison, Result, SearchDoc,
  SeasonPlayerStats, Sourced, Standings, StandingRow, Team, TeamForm, Unavailable, VideoItem,
} from '@ufa/core';
import { keepPreviousData, useQuery, type UseQueryOptions } from '@tanstack/react-query';
import Constants from 'expo-constants';

export const API_URL: string =
  process.env.EXPO_PUBLIC_API_URL ?? (Constants.expoConfig?.extra as { apiUrl?: string } | undefined)?.apiUrl ?? 'http://localhost:8787';

export class ApiError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${API_URL}${path}`, { ...init, headers: { 'content-type': 'application/json', ...(init?.headers ?? {}) } });
  } catch {
    throw new ApiError('Kunde inte nå servern. Kontrollera anslutningen.', 0);
  }
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError((body as { error?: string }).error ?? `Fel ${res.status}`, res.status);
  return body as T;
}

const enc = encodeURIComponent;

export const api = {
  sources: () => request<{ football: Array<{ id: string; label: string; live: boolean; capabilities: string[]; attribution: string; liveRefreshMs?: number }>; ai: boolean; news: boolean; video: boolean }>('/sources'),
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
  registerDevice: (id: string, body: unknown) => request<{ ok: true }>(`/devices/${enc(id)}`, { method: 'PUT', body: JSON.stringify(body) }),
  unregisterDevice: (id: string) => request<{ ok: true }>(`/devices/${enc(id)}`, { method: 'DELETE' }),
};

export interface AnalystAnswer {
  summary: string;
  facts: Array<{ text: string; source: string }>;
  statistical: Array<{ text: string; basis: string }>;
  tactical: Array<{ text: string; basis: string }>;
  predictions: Array<{ text: string; uncertainty: string }>;
  dataGaps: string[];
  toolsUsed: string[];
}

export function unavailable<T>(r: Result<T> | undefined): r is Unavailable {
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
export const useVideos = (teams?: string[]) => q(['videos', teams], () => api.videos(teams), { staleTime: 10 * 60_000 });

export type { Fixture, MatchDetail, StandingRow, Standings, SeasonPlayerStats, NewsItem, Player, Team };
