import { SwrCache } from './cache';
import { COMPETITIONS, competitionById, currentSeason } from './competitions';
import { backtest, type BacktestResult, fitModel, type MatchPrediction, observationsFromFixtures, predict } from './prediction';
import { type FootballProvider, ProviderError } from './providers/provider';
import { SearchIndex, type SearchDoc } from './search';
import { headToHead, teamForm, type TeamForm } from './stats';
import type {
  Capability, Fixture, MatchDetail, Player, Result, SeasonPlayerStats, Sourced, Standings, Team, Unavailable,
} from './types';
import { isUnavailable, LIVE_STATUSES } from './types';

const MIN = 60_000;

export interface PredictionResult {
  fixture: Fixture;
  /** null om modellen inte är validerad för tävlingen eller underlag saknas. */
  prediction: MatchPrediction | null;
  validation: BacktestResult | null;
  reason?: string;
  form: { home: TeamForm; away: TeamForm };
  h2h: { aWins: number; bWins: number; draws: number; games: Fixture[] };
}

/**
 * DataHub – appens gemensamma datalager. Väljer källa per kapabilitet (i prioritetsordning),
 * routar id-uppslag till ägande källa via prefix, cachar med stale-while-revalidate och
 * faller tillbaka till nästa källa vid fel. Returnerar alltid `Result<T>`: antingen data
 * med källinformation, eller en tydlig förklaring till varför datan saknas.
 */
export class DataHub {
  readonly cache = new SwrCache();
  readonly search = new SearchIndex();
  private backtests = new Map<string, Promise<BacktestResult | null>>();

  constructor(readonly providers: FootballProvider[], private now: () => number = Date.now) {
    this.search.add(COMPETITIONS.map((c) => ({ id: c.id, kind: 'competition' as const, title: c.name, subtitle: c.country?.name, weight: c.popularity, aliases: c.shortName ? [c.shortName] : [] })));
  }

  status() {
    return this.providers.map((p) => ({
      id: p.id, label: p.label, live: p.isLiveSource, capabilities: [...p.capabilities], attribution: p.attribution, liveRefreshMs: p.liveRefreshMs,
    }));
  }

  private byPrefix(id: string): FootballProvider | undefined {
    const prefix = id.split(':')[0];
    return this.providers.find((p) => p.prefix === prefix);
  }

  private unavailable(capability: Capability, reason: Unavailable['reason'], message: string): Unavailable {
    return { unavailable: true, capability, reason, message };
  }

  private wrap<T>(p: FootballProvider, data: T, note?: string): Sourced<T> {
    return { data, source: { provider: p.id, fetchedAt: new Date(this.now()).toISOString(), live: p.isLiveSource, note: note ?? (p.isLiveSource ? undefined : p.attribution) } };
  }

  /** Prova källorna i tur och ordning tills någon lyckas. */
  private async firstOf<T>(
    capability: Capability,
    candidates: FootballProvider[],
    key: (p: FootballProvider) => string,
    ttl: (p: FootballProvider) => number,
    run: (p: FootballProvider) => Promise<T> | undefined,
  ): Promise<Result<T>> {
    if (candidates.length === 0) {
      return this.unavailable(capability, 'not-configured', capabilityMessage(capability));
    }
    let lastErr: unknown;
    for (const p of candidates) {
      try {
        const t = ttl(p);
        const data = await this.cache.get(key(p), { ttlMs: t, staleTtlMs: t * 10 }, () => {
          const r = run(p);
          if (!r) throw new ProviderError(p.id, 'Stöds inte', undefined, 'plan');
          return r;
        });
        return this.wrap(p, data);
      } catch (e) {
        lastErr = e;
      }
    }
    const pe = lastErr instanceof ProviderError ? lastErr : undefined;
    return this.unavailable(
      capability,
      pe?.kind === 'plan' || pe?.kind === 'auth' ? 'not-in-plan' : pe?.kind === 'not-found' ? 'not-provided' : 'error',
      pe?.message ?? (lastErr as Error)?.message ?? 'Okänt fel',
    );
  }

  private with(cap: Capability, pred: (p: FootballProvider) => boolean = () => true) {
    return this.providers.filter((p) => p.capabilities.has(cap) && pred(p));
  }

  liveFixtures(): Promise<Result<Fixture[]>> {
    return this.firstOf('live', this.with('live', (p) => !!p.liveFixtures), (p) => `live:${p.id}`, (p) => p.liveRefreshMs ?? 30_000, (p) =>
      p.liveFixtures!().then((fs) => fs.filter((f) => LIVE_STATUSES.has(f.status))),
    );
  }

  fixturesByDate(date: string): Promise<Result<Fixture[]>> {
    const today = new Date(this.now()).toISOString().slice(0, 10);
    const ttl = (p: FootballProvider) => (date === today ? (p.liveRefreshMs ?? 5 * MIN) * 2 : date < today ? 60 * MIN : 15 * MIN);
    return this.firstOf('fixtures', this.with('fixtures', (p) => !!p.fixturesByDate), (p) => `date:${p.id}:${date}`, ttl, (p) =>
      p.fixturesByDate!(date).then((fs) => fs.sort(byKickoff)),
    );
  }

  competitionFixtures(competitionId: string, season?: string): Promise<Result<Fixture[]>> {
    const s = season ?? this.season(competitionId);
    return this.firstOf('fixtures', this.with('fixtures', (p) => !!p.competitionFixtures && p.supportsCompetition(competitionId)),
      (p) => `cf:${p.id}:${competitionId}:${s}`, () => 10 * MIN, (p) => p.competitionFixtures!(competitionId, s).then((fs) => fs.sort(byKickoff)));
  }

  async standings(competitionId: string, season?: string): Promise<Result<Standings>> {
    const s = season ?? this.season(competitionId);
    const res = await this.firstOf('standings', this.with('standings', (p) => !!p.standings && p.supportsCompetition(competitionId)),
      (p) => `st:${p.id}:${competitionId}:${s}`, () => 5 * MIN, (p) => p.standings!(competitionId, s));
    if (!isUnavailable(res) && res.data.rows.some((r) => r.form.length === 0)) {
      const fx = await this.competitionFixtures(competitionId, s);
      if (!isUnavailable(fx) && fx.source.provider === res.source.provider) {
        for (const r of res.data.rows) if (r.form.length === 0) r.form = teamForm(r.team.id, fx.data).results;
      }
    }
    if (!isUnavailable(res)) this.indexTeams(res.data, competitionId);
    return res;
  }

  matchDetail(fixtureId: string): Promise<Result<MatchDetail>> {
    const p = this.byPrefix(fixtureId);
    return this.firstOf('events', p?.matchDetail ? [p] : [], () => `md:${fixtureId}`, () => 15_000, (x) => x.matchDetail!(fixtureId));
  }

  team(teamId: string): Promise<Result<{ team: Team; squad?: Player[] }>> {
    const p = this.byPrefix(teamId);
    return this.firstOf('teams', p?.team ? [p] : [], () => `team:${teamId}`, () => 6 * 60 * MIN, (x) => x.team!(teamId));
  }

  teamFixtures(teamId: string, season?: string): Promise<Result<Fixture[]>> {
    const p = this.byPrefix(teamId);
    const s = season ?? currentSeason({ seasonFormat: 'split' }, new Date(this.now()));
    return this.firstOf('fixtures', p?.teamFixtures ? [p] : [], () => `tf:${teamId}:${s}`, () => 10 * MIN, (x) => x.teamFixtures!(teamId, s).then((fs) => fs.sort(byKickoff)));
  }

  injuries(teamId: string, season?: string): Promise<Result<Player[]>> {
    const p = this.byPrefix(teamId);
    const s = season ?? currentSeason({ seasonFormat: 'split' }, new Date(this.now()));
    return this.firstOf('injuries', p?.injuries && p.capabilities.has('injuries') ? [p] : [], () => `inj:${teamId}:${s}`, () => 60 * MIN, (x) => x.injuries!(teamId, s));
  }

  player(playerId: string, season?: string): Promise<Result<{ player: Player; seasons: SeasonPlayerStats[] }>> {
    const p = this.byPrefix(playerId);
    const s = season ?? currentSeason({ seasonFormat: 'split' }, new Date(this.now()));
    return this.firstOf('players', p?.player ? [p] : [], () => `pl:${playerId}:${s}`, () => 6 * 60 * MIN, (x) => x.player!(playerId, s));
  }

  async topScorers(competitionId: string, season?: string): Promise<Result<SeasonPlayerStats[]>> {
    const s = season ?? this.season(competitionId);
    const r = await this.firstOf('topScorers', this.with('topScorers', (p) => !!p.topScorers && p.supportsCompetition(competitionId)),
      (p) => `ts:${p.id}:${competitionId}:${s}`, () => 30 * MIN, (p) => p.topScorers!(competitionId, s));
    if (!isUnavailable(r)) this.indexPlayers(r.data);
    return r;
  }

  topAssists(competitionId: string, season?: string): Promise<Result<SeasonPlayerStats[]>> {
    const s = season ?? this.season(competitionId);
    return this.firstOf('topAssists', this.with('topAssists', (p) => !!p.topAssists && p.supportsCompetition(competitionId)),
      (p) => `ta:${p.id}:${competitionId}:${s}`, () => 30 * MIN, (p) => p.topAssists!(competitionId, s));
  }

  async headToHead(a: string, b: string): Promise<Result<Fixture[]>> {
    const p = this.byPrefix(a);
    return this.firstOf('headToHead', p?.headToHead ? [p] : [], () => `h2h:${a}:${b}`, () => 60 * MIN, (x) => x.headToHead!(a, b));
  }

  season(competitionId: string): string {
    const def = competitionById(competitionId);
    return currentSeason(def ?? { seasonFormat: 'split' }, new Date(this.now()));
  }

  previousSeason(competitionId: string): string {
    const s = this.season(competitionId);
    const start = Number(s.slice(0, 4)) - 1;
    return s.length === 4 ? String(start) : `${start}-${String((start + 1) % 100).padStart(2, '0')}`;
  }

  /** Hämtar matcher för nuvarande + föregående säsong från samma källa (för modell och form). */
  private async history(competitionId: string): Promise<Fixture[]> {
    const [cur, prev] = await Promise.all([
      this.competitionFixtures(competitionId),
      this.competitionFixtures(competitionId, this.previousSeason(competitionId)),
    ]);
    return [...(isUnavailable(prev) ? [] : prev.data), ...(isUnavailable(cur) ? [] : cur.data)];
  }

  /** Validerar modellen för en tävling via walk-forward-backtest (cachas per dygn). */
  validation(competitionId: string): Promise<BacktestResult | null> {
    const day = Math.floor(this.now() / 86_400_000);
    const key = `${competitionId}:${day}`;
    let p = this.backtests.get(key);
    if (!p) {
      p = this.history(competitionId).then((fx) => {
        const obs = observationsFromFixtures(fx);
        return obs.length ? backtest(obs) : null;
      }).catch(() => null);
      this.backtests.set(key, p);
    }
    return p;
  }

  async prediction(fixture: Fixture): Promise<Result<PredictionResult>> {
    const compId = fixture.competition.id;
    const fx = await this.history(compId);
    if (fx.length === 0) return this.unavailable('fixtures', 'not-provided', 'Ingen matchhistorik tillgänglig för tävlingen.');
    const form = { home: teamForm(fixture.home.id, fx), away: teamForm(fixture.away.id, fx) };
    const h2h = headToHead(fixture.home.id, fixture.away.id, fx);
    const validation = await this.validation(compId);
    let prediction: MatchPrediction | null = null;
    let reason: string | undefined;
    if (!validation?.validated) {
      reason = validation
        ? `Modellen är inte validerad för ${fixture.competition.name} (${validation.matches} testmatcher; RPS ${validation.model.rps.toFixed(3)} mot baslinje ${validation.baseline.rps.toFixed(3)}). Inga sannolikheter visas.`
        : 'För lite historik för att validera en modell. Inga sannolikheter visas.';
    } else {
      const params = fitModel(observationsFromFixtures(fx), Date.parse(fixture.kickoff));
      prediction = predict(params, fixture.home.id, fixture.away.id);
      if (!prediction) reason = 'Minst ett av lagen saknar matcher i underlaget (t.ex. nyuppflyttat utan historik).';
    }
    const provider = this.byPrefix(fixture.id) ?? this.providers[0]!;
    return this.wrap(provider, { fixture, prediction, validation, reason, form, h2h });
  }

  private indexTeams(st: Standings, competitionId: string) {
    const comp = competitionById(competitionId);
    this.search.add(st.rows.map((r) => ({ id: r.team.id, kind: 'team' as const, title: r.team.name, subtitle: comp?.name, image: r.team.logo, aliases: r.team.shortName ? [r.team.shortName] : [], weight: comp ? comp.popularity / 2 : 0 })));
  }

  indexPlayers(list: SeasonPlayerStats[]) {
    this.search.add(list.map((s) => ({ id: s.player.id, kind: 'player' as const, title: s.player.name, subtitle: s.team?.name, image: s.player.photo, weight: 40 })));
  }

  indexDocs(docs: SearchDoc[]) {
    this.search.add(docs);
  }

  /** Värmer sökindexet med lag från de populäraste ligorna. */
  async warmSearch(limit = 8): Promise<void> {
    const comps = COMPETITIONS.filter((c) => c.type === 'league').sort((a, b) => b.popularity - a.popularity).slice(0, limit);
    await Promise.all(comps.map((c) => this.standings(c.id).catch(() => undefined)));
  }
}

function byKickoff(a: Fixture, b: Fixture): number {
  return Date.parse(a.kickoff) - Date.parse(b.kickoff);
}

export function capabilityMessage(c: Capability): string {
  const map: Partial<Record<Capability, string>> = {
    live: 'Ingen livekälla är ansluten. Lägg till API_FOOTBALL_KEY eller FOOTBALL_DATA_KEY för liveresultat.',
    events: 'Matchhändelser kräver en licensierad källa (t.ex. API-Football).',
    lineups: 'Laguppställningar ingår inte i den anslutna källan.',
    matchStats: 'Matchstatistik ingår inte i den anslutna källan.',
    xg: 'xG levereras inte av den anslutna källan för den här tävlingen.',
    players: 'Spelardata kräver en licensierad källa (t.ex. API-Football).',
    injuries: 'Skadeinformation visas endast från verifierad leverantörsdata och ingår inte i den anslutna källan.',
    topScorers: 'Skytteliga ingår inte i den anslutna källan för den här tävlingen.',
    topAssists: 'Assistliga ingår inte i den anslutna källan.',
    news: 'Inga nyhetskällor är konfigurerade.',
    video: 'Ingen licensierad videokälla är konfigurerad.',
  };
  return map[c] ?? `Funktionen (${c}) ingår inte i någon ansluten datakälla.`;
}
