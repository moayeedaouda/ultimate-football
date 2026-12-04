import type {
  Capability, Fixture, MatchDetail, Player, ProviderId, SeasonPlayerStats, Standings, Team,
} from '../types';

/**
 * Gränssnitt som varje fotbollsdataleverantör implementerar. Metoder som leverantören inte
 * stödjer utelämnas, och `capabilities` deklarerar exakt vad som levereras – DataHub använder
 * det för att välja källa och för att tala om för UI:t när något saknas.
 *
 * Id:n är prefixade med leverantör (t.ex. "af:33", "fd:57", "of:arsenal") så att DataHub
 * kan routa uppslag till rätt källa och id:n aldrig krockar.
 */
export interface FootballProvider {
  readonly id: ProviderId;
  readonly prefix: string;
  readonly label: string;
  readonly capabilities: ReadonlySet<Capability>;
  /** Rekommenderat intervall för live-polling enligt leverantörens uppdateringsfrekvens. */
  readonly liveRefreshMs?: number;
  /** Kort licens/villkorsnotis som visas i appen. */
  readonly attribution: string;
  readonly isLiveSource: boolean;

  /** Tävlings-id:n (våra interna) som källan täcker. */
  supportsCompetition(competitionId: string): boolean;

  fixturesByDate?(date: string): Promise<Fixture[]>;
  liveFixtures?(): Promise<Fixture[]>;
  competitionFixtures?(competitionId: string, season: string): Promise<Fixture[]>;
  teamFixtures?(teamId: string, season: string): Promise<Fixture[]>;
  matchDetail?(fixtureId: string): Promise<MatchDetail>;
  headToHead?(teamA: string, teamB: string): Promise<Fixture[]>;
  standings?(competitionId: string, season: string): Promise<Standings>;
  team?(teamId: string): Promise<{ team: Team; squad?: Player[] }>;
  player?(playerId: string, season: string): Promise<{ player: Player; seasons: SeasonPlayerStats[] }>;
  topScorers?(competitionId: string, season: string): Promise<SeasonPlayerStats[]>;
  topAssists?(competitionId: string, season: string): Promise<SeasonPlayerStats[]>;
  searchPlayers?(query: string): Promise<Player[]>;
  injuries?(teamId: string, season: string): Promise<Player[]>;
}

export class ProviderError extends Error {
  constructor(
    public readonly provider: ProviderId,
    message: string,
    public readonly status?: number,
    public readonly kind: 'auth' | 'rate-limit' | 'not-found' | 'plan' | 'network' | 'bad-response' = 'bad-response',
  ) {
    super(`[${provider}] ${message}`);
  }
}

export type FetchLike = (input: string, init?: { headers?: Record<string, string>; signal?: AbortSignal }) => Promise<{
  ok: boolean;
  status: number;
  headers: { get(name: string): string | null };
  json(): Promise<unknown>;
  text(): Promise<string>;
}>;

export async function getJson(provider: ProviderId, fetchFn: FetchLike, url: string, headers: Record<string, string>, timeoutMs = 10_000): Promise<unknown> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  let res;
  try {
    res = await fetchFn(url, { headers, signal: ctrl.signal });
  } catch (e) {
    throw new ProviderError(provider, `Nätverksfel: ${(e as Error).message}`, undefined, 'network');
  } finally {
    clearTimeout(timer);
  }
  if (res.status === 401 || res.status === 403) throw new ProviderError(provider, 'Ogiltig eller saknad API-nyckel / ingår ej i avtalet', res.status, 'auth');
  if (res.status === 429) throw new ProviderError(provider, 'API-kvoten är slut (rate limit)', 429, 'rate-limit');
  if (res.status === 404) throw new ProviderError(provider, 'Hittades inte', 404, 'not-found');
  if (!res.ok) throw new ProviderError(provider, `HTTP ${res.status}`, res.status);
  return res.json();
}

export function prefixed(prefix: string, id: string | number): string {
  return `${prefix}:${id}`;
}

export function unprefix(prefix: string, id: string): string {
  if (!id.startsWith(`${prefix}:`)) throw new Error(`Id ${id} tillhör inte ${prefix}`);
  return id.slice(prefix.length + 1);
}
