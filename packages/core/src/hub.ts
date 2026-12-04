import { SwrCache } from './cache';
import { COMPETITIONS, competitionById, currentSeason } from './competitions';
import { backtest, type BacktestResult, fitModel, type MatchPrediction, observationsFromFixtures, predict } from './prediction';
import { type FootballProvider, ProviderError } from './providers/provider';
import { SearchIndex, type SearchDoc } from './search';
import { headToHead, teamForm, type TeamForm } from './stats';
import { type LinkedFixture, reconcileFixtures } from './linking';
import type {
  AvailabilityRecord, Capability, Fixture, MatchDetail, Player, PlayerProfile, Result, SeasonPlayerStats, Sourced, Standings, Team, Transfer, Unavailable,
} from './types';
import type { CatalogEntry } from './providers/provider';
import { rateMatch, type MatchRatings } from './ratings';
import { summarizeCompetition, type CompetitionSummary } from './analytics';
import { FINISHED_STATUSES, isUnavailable, LIVE_STATUSES } from './types';
import { computeStandings } from './standings';
import { type Bracket, resultsCoverage, fixtureDifficulty, type FixtureDifficulty, knockoutBracket, matchStreaks, positionHistory, type PositionHistory, simulateSeason, type SeasonSimulation, type Streak, teamStreaks } from './insights';
import type { ModelParams } from './prediction';

export type StandingsView = 'home' | 'away' | 'form' | 'live';

const MIN = 60_000;
/** Fler saknade resultat än så här → ingen säsongssimulering (tabellen är inaktuell). */
const MAX_MISSING_FOR_SIM = 3;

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

  /**
   * Dagens matcher. Den primära källan används först; övriga källor kompletterar med matcher
   * den saknar (bredare täckning) och jämförs för att upptäcka motstridiga uppgifter.
   */
  async fixturesByDate(date: string): Promise<Result<LinkedFixture[]>> {
    const today = new Date(this.now()).toISOString().slice(0, 10);
    const ttl = (p: FootballProvider) => (date === today ? (p.liveRefreshMs ?? 5 * MIN) * 2 : date < today ? 60 * MIN : 15 * MIN);
    const candidates = this.with('fixtures', (p) => !!p.fixturesByDate);
    const primary = await this.firstOf('fixtures', candidates, (p) => `date:${p.id}:${date}`, ttl, (p) => p.fixturesByDate!(date).then((fs) => fs.sort(byKickoff)));
    if (isUnavailable(primary)) return primary;
    const others = candidates.filter((p) => p.id !== primary.source.provider);
    if (!others.length) return primary;
    const extra = await Promise.all(others.map(async (p) => {
      try {
        const t = ttl(p);
        return { provider: p.id, fixtures: await this.cache.get(`date:${p.id}:${date}`, { ttlMs: t, staleTtlMs: t * 10 }, () => p.fixturesByDate!(date)) };
      } catch {
        return { provider: p.id, fixtures: [] as Fixture[] };
      }
    }));
    const merged = reconcileFixtures([{ provider: primary.source.provider, fixtures: primary.data }, ...extra]).sort(byKickoff);
    const added = merged.filter((f) => f.provider !== primary.source.provider).length;
    return { data: merged, source: { ...primary.source, note: added ? `${primary.source.note ?? ''} ${added} matcher kompletterade från reservkälla (markerade).`.trim() : primary.source.note } };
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

  async team(teamId: string): Promise<Result<{ team: Team; squad?: Player[] }>> {
    const p = this.byPrefix(teamId);
    const r = await this.firstOf('teams', p?.team ? [p] : [], () => `team:${teamId}`, () => 6 * 60 * MIN, (x) => x.team!(teamId));
    // Spelare i hämtade trupper blir sökbara (t.ex. för att välja spelare till en egen elva).
    if (!isUnavailable(r) && r.data.squad?.length) {
      this.search.add(r.data.squad.map((pl) => ({ id: pl.id, kind: 'player' as const, title: pl.name, subtitle: r.data.team.name, image: pl.photo, weight: 20 })));
    }
    return r;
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
    const start = Number(s.slice(0, 4)) - (competitionById(competitionId)?.cycle?.every ?? 1);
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

  // --- Utökade funktioner ---

  availability(teamId: string, season?: string): Promise<Result<AvailabilityRecord[]>> {
    const p = this.byPrefix(teamId);
    const s = season ?? currentSeason({ seasonFormat: 'split' }, new Date(this.now()));
    return this.firstOf('injuries', p?.availability && p.capabilities.has('injuries') ? [p] : [], () => `av:${teamId}:${s}`, () => 30 * MIN, (x) => x.availability!(teamId, s));
  }

  transfers(teamId: string): Promise<Result<Transfer[]>> {
    const p = this.byPrefix(teamId);
    return this.firstOf('transfers', p?.transfers ? [p] : [], () => `tr:${teamId}`, () => 6 * 60 * MIN, (x) => x.transfers!(teamId));
  }

  /** Komplett spelarprofil: grunddata + säsonger + karriär/övergångar/skadehistorik där källan har det. */
  async playerProfile(playerId: string, season?: string): Promise<Result<PlayerProfile>> {
    const base = await this.player(playerId, season);
    if (isUnavailable(base)) return base;
    const p = this.byPrefix(playerId);
    let extras: Omit<PlayerProfile, 'player' | 'seasons'> = { missing: ['careers', 'transfers'] };
    if (p?.playerExtras) {
      extras = await this.cache.get(`px:${playerId}`, { ttlMs: 12 * 60 * MIN, staleTtlMs: 48 * 60 * MIN }, () => p.playerExtras!(playerId)).catch(() => extras);
    }
    const national = base.data.seasons.filter((s) => /world|euro|nations|friendl|qualif|vm|em/i.test(s.competitionId ?? '') || ['world-cup', 'euro', 'nations-league', 'friendlies', 'wc-qual-europe'].includes(s.competitionId ?? ''));
    return { data: { ...base.data, ...extras, nationalTeam: national.length ? national : undefined }, source: base.source };
  }

  squadPlayers(teamId: string, season?: string): Promise<Result<Player[]>> {
    const p = this.byPrefix(teamId);
    const s = season ?? currentSeason({ seasonFormat: 'split' }, new Date(this.now()));
    return this.firstOf('birthdays', p?.squadPlayers ? [p] : [], () => `sq:${teamId}:${s}`, () => 24 * 60 * MIN, (x) => x.squadPlayers!(teamId, s));
  }

  /** Tävlingskatalog: kurerade tävlingar + leverantörens hela katalog med täckning. */
  async catalog(): Promise<CatalogEntry[]> {
    const fromProviders = await Promise.all(this.providers.filter((p) => p.catalog).map((p) =>
      this.cache.get(`catalog:${p.id}`, { ttlMs: 24 * 60 * MIN, staleTtlMs: 7 * 24 * 60 * MIN }, () => p.catalog!()).catch(() => [] as CatalogEntry[])));
    const byId = new Map<string, CatalogEntry>();
    for (const list of fromProviders) for (const e of list) if (!byId.has(e.id)) byId.set(e.id, e);
    for (const c of COMPETITIONS) {
      if (byId.has(c.id)) continue;
      const providers = this.providers.filter((p) => p.supportsCompetition(c.id));
      const caps = new Set(providers.flatMap((p) => [...p.capabilities]));
      const level: CatalogEntry['coverage']['level'] = !providers.length ? 'unknown' : caps.has('events') && caps.has('lineups') && caps.has('matchStats') ? 'full' : caps.has('events') || caps.has('live') ? 'partial' : 'basic';
      byId.set(c.id, {
        id: c.id, name: c.name, country: c.country, type: c.type, women: c.women, youth: c.youth, ageGroup: c.ageGroup, tier: c.tier,
        currentSeason: this.season(c.id),
        coverage: { level, capabilities: [...caps].filter((x) => ['fixtures', 'live', 'events', 'lineups', 'matchStats', 'standings', 'players', 'injuries', 'topScorers'].includes(x)), provider: providers[0]?.id },
      });
    }
    return [...byId.values()];
  }

  /** Betyg för en match: endast om källan levererar spelarstatistik. */
  async matchRatings(fixtureId: string): Promise<Result<MatchRatings>> {
    const md = await this.matchDetail(fixtureId);
    if (isUnavailable(md)) return md;
    if (!md.data.players?.length) {
      return this.unavailable('ratings', 'not-provided', 'Spelarbetyg kräver spelarstatistik per match, som den anslutna källan inte levererar för den här matchen.');
    }
    return { data: rateMatch(md.data), source: md.source };
  }

  async competitionSummary(competitionId: string, season?: string): Promise<Result<CompetitionSummary>> {
    const s = season ?? this.season(competitionId);
    const fx = await this.competitionFixtures(competitionId, s);
    if (isUnavailable(fx)) return fx;
    return { data: summarizeCompetition(competitionId, fx.data, s), source: fx.source };
  }

  /** Matchdetaljer för flera matcher (för Form Index/lagjämförelse), begränsat antal anrop. */
  async details(fixtureIds: string[], max = 10): Promise<MatchDetail[]> {
    const out = await Promise.all(fixtureIds.slice(0, max).map((id) => this.matchDetail(id)));
    return out.filter((r): r is Sourced<MatchDetail> => !isUnavailable(r)).map((r) => r.data);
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

  // --- Insikter ur matchresultat (sviter, tabellvyer, simulering, utslagsträd) ---

  private models = new Map<string, Promise<ModelParams | null>>();
  private sims = new Map<string, Promise<Result<SeasonSimulation>>>();

  /** Anpassad modell för tävlingen – bara om den klarat valideringen, annars null. Cachas per dygn. */
  validatedModel(competitionId: string): Promise<ModelParams | null> {
    const key = `${competitionId}:${Math.floor(this.now() / 86_400_000)}`;
    let p = this.models.get(key);
    if (!p) {
      p = (async () => {
        const v = await this.validation(competitionId);
        if (!v?.validated) return null;
        const obs = observationsFromFixtures(await this.history(competitionId));
        return obs.length ? fitModel(obs, this.now()) : null;
      })().catch(() => null);
      this.models.set(key, p);
    }
    return p;
  }

  /** Hemma-, borta-, form- (senaste 5) eller livetabell, beräknad ur matchresultaten. */
  async standingsView(competitionId: string, view: StandingsView, season?: string): Promise<Result<Standings & { view: StandingsView; note: string; liveMatches?: number; asOf: string | null; missingResults: number }>> {
    const def = competitionById(competitionId);
    if (def && def.type !== 'league') return this.unavailable('standings', 'not-provided', 'Tabellvyer finns bara för ligor.');
    const s = season ?? this.season(competitionId);
    const fx = await this.competitionFixtures(competitionId, s);
    if (isUnavailable(fx)) return fx;
    const liveMatches = fx.data.filter((f) => LIVE_STATUSES.has(f.status)).length;
    const table = computeStandings(competitionId, s, fx.data, view === 'live' ? { includeLive: true } : view === 'form' ? { lastN: 5 } : { venue: view });
    const note = {
      home: 'Hemmatabell: bara lagens hemmamatcher.',
      away: 'Bortatabell: bara lagens bortamatcher.',
      form: 'Formtabell: varje lags senaste 5 matcher.',
      live: liveMatches ? `Livetabell: inkluderar ställningen i ${liveMatches} pågående ${liveMatches === 1 ? 'match' : 'matcher'}. Ändras när målen kommer.` : 'Inga pågående matcher – livetabellen är samma som den beräknade tabellen.',
    }[view];
    const cov = resultsCoverage(fx.data, this.now());
    const missing = cov.missingResults ? ` ${cov.missingResults} spelade matcher saknar resultat i källan och ingår inte.` : '';
    return { data: { ...table, view, note: `${note} Beräknad ur matchresultat; den officiella tabellen kan ha andra särskiljningsregler.${missing}`, liveMatches, ...cov }, source: fx.source };
  }

  async positionHistory(competitionId: string, season?: string): Promise<Result<PositionHistory>> {
    const def = competitionById(competitionId);
    if (def && def.type !== 'league') return this.unavailable('standings', 'not-provided', 'Tabellkurvan finns bara för ligor.');
    const s = season ?? this.season(competitionId);
    const fx = await this.competitionFixtures(competitionId, s);
    if (isUnavailable(fx)) return fx;
    const h = positionHistory(competitionId, s, fx.data);
    if (h.steps.length === 0) return this.unavailable('standings', 'not-provided', 'Inga spelade matcher ännu den här säsongen.');
    const cov = resultsCoverage(fx.data, this.now());
    if (cov.missingResults) h.method += ` ${cov.missingResults} spelade matcher saknar resultat i källan – kurvan slutar vid senaste kända resultat.`;
    return { data: h, source: fx.source };
  }

  /** Säsongssimulering – endast med validerad modell. Cachas per timme. */
  simulation(competitionId: string): Promise<Result<SeasonSimulation>> {
    const key = `${competitionId}:${Math.floor(this.now() / 3_600_000)}`;
    let p = this.sims.get(key);
    if (!p) {
      p = (async (): Promise<Result<SeasonSimulation>> => {
        const def = competitionById(competitionId);
        if (def && def.type !== 'league') return this.unavailable('standings', 'not-provided', 'Säsongssimulering finns bara för ligor.');
        const s = this.season(competitionId);
        const fx = await this.competitionFixtures(competitionId, s);
        if (isUnavailable(fx)) return fx;
        const remaining = fx.data.filter((f) => !FINISHED_STATUSES.has(f.status) && f.status !== 'cancelled' && f.status !== 'abandoned');
        if (remaining.length === 0) return this.unavailable('standings', 'not-provided', 'Säsongen är färdigspelad – sluttabellen gäller.');
        // En simulering som utgår från en inaktuell tabell vore missvisande: kräv aktuella resultat.
        const cov = resultsCoverage(fx.data, this.now());
        if (cov.missingResults > MAX_MISSING_FOR_SIM) {
          const asOf = cov.asOf ? new Date(cov.asOf).toLocaleDateString('sv-SE', { day: 'numeric', month: 'long', timeZone: 'Europe/Stockholm' }) : 'okänt datum';
          return this.unavailable('standings', 'not-provided', `Källan saknar resultat för ${cov.missingResults} redan spelade matcher (senaste kända resultat: ${asOf}). En säsongsprognos från en inaktuell tabell vore missvisande och visas därför inte. Med en livekälla (t.ex. API_FOOTBALL_KEY) blir prognosen aktuell.`);
        }
        const v = await this.validation(competitionId);
        const model = await this.validatedModel(competitionId);
        if (!model) {
          return this.unavailable('standings', 'not-provided', v
            ? `Prognosmodellen är inte validerad för ${def?.name ?? fx.data[0]?.competition.name ?? competitionId} (${v.matches} testmatcher). Ingen simulering visas.`
            : 'För lite historik för att validera en modell. Ingen simulering visas.');
        }
        const sim = simulateSeason(competitionId, s, fx.data, model, { iterations: 5000, seed: Math.floor(this.now() / 3_600_000) });
        if (cov.missingResults > 0) sim.notes.push(`${cov.missingResults} spelade ${cov.missingResults === 1 ? 'match saknar' : 'matcher saknar'} resultat i källan och simuleras som om de inte vore spelade.`);
        return { data: sim, source: fx.source };
      })().catch((e) => this.unavailable('standings', 'error', `Simuleringen misslyckades: ${(e as Error).message}`));
      this.sims.set(key, p);
      if (this.sims.size > 50) this.sims.delete(this.sims.keys().next().value!);
    }
    return p;
  }

  async bracket(competitionId: string, season?: string): Promise<Result<Bracket>> {
    const s = season ?? this.season(competitionId);
    const fx = await this.competitionFixtures(competitionId, s);
    if (isUnavailable(fx)) return fx;
    const b = knockoutBracket(fx.data);
    if (!b) return this.unavailable('fixtures', 'not-provided', 'Tävlingen har inga utslagsmatcher i källan (ännu).');
    return { data: b, source: fx.source };
  }

  /** Sviter inför/efter en match, räknat i tävlingens matchdata. */
  async streaksForMatch(fixture: Fixture): Promise<Result<ReturnType<typeof matchStreaks>>> {
    const fx = await this.history(fixture.competition.id);
    if (fx.length === 0) return this.unavailable('fixtures', 'not-provided', 'Ingen matchhistorik tillgänglig för tävlingen.');
    const provider = this.byPrefix(fixture.id) ?? this.providers[0]!;
    return this.wrap(provider, matchStreaks(fixture, fx, this.now()));
  }

  /** Lagets sviter (alla tävlingar i källan) och svårighetsgrad för kommande matcher. */
  async teamInsights(teamId: string): Promise<Result<{ streaks: Streak[]; difficulty: FixtureDifficulty[]; asOf: string | null; missingResults: number }>> {
    const fx = await this.teamFixtures(teamId);
    if (isUnavailable(fx)) return fx;
    const streaks = teamStreaks(teamId, fx.data, { before: this.now() });
    const upcoming = fx.data.filter((f) => f.status === 'scheduled' && Date.parse(f.kickoff) >= this.now() - 3 * 3_600_000).slice(0, 5);
    const comps = [...new Set(upcoming.map((f) => f.competition.id))];
    const difficulty: FixtureDifficulty[] = [];
    for (const comp of comps) {
      const [model, table] = await Promise.all([
        this.validatedModel(comp),
        competitionById(comp)?.type === 'league' ? this.standings(comp) : Promise.resolve(undefined),
      ]);
      const compFixtures = upcoming.filter((f) => f.competition.id === comp);
      difficulty.push(...fixtureDifficulty(teamId, compFixtures, { model, standings: table && !isUnavailable(table) ? table.data : undefined, now: this.now() }));
    }
    difficulty.sort((a, b) => byKickoff(a.fixture, b.fixture));
    return { data: { streaks, difficulty, ...resultsCoverage(fx.data, this.now()) }, source: fx.source };
  }

  /** Värmer sökindexet med lag från de populäraste ligorna. */
  async warmSearch(limit = 8): Promise<void> {
    const comps = COMPETITIONS.filter((c) => c.type === 'league').sort((a, b) => b.popularity - a.popularity).slice(0, limit);
    await Promise.all(comps.map((c) => this.standings(c.id).catch(() => undefined)));
    // Lag som spelar idag blir också sökbara – även i tävlingar utanför topplistan.
    const today = await this.fixturesByDate(new Date(this.now()).toISOString().slice(0, 10)).catch(() => undefined);
    if (today && !isUnavailable(today)) {
      const teams = new Map(today.data.flatMap((f) => [[f.home.id, { team: f.home, comp: f.competition.name }], [f.away.id, { team: f.away, comp: f.competition.name }]] as const));
      this.search.add([...teams.values()].map(({ team, comp }) => ({ id: team.id, kind: 'team' as const, title: team.name, subtitle: comp, image: team.logo, weight: 10 })));
    }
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
    transfers: 'Övergångsdata kräver en licensierad källa (t.ex. API-Football).',
    birthdays: 'Födelsedatum kräver spelardata från en licensierad källa (t.ex. API-Football).',
    careers: 'Karriärhistorik kräver en licensierad källa (t.ex. API-Football).',
    ratings: 'Spelarbetyg kräver spelarstatistik per match från en licensierad källa.',
    tv: 'Ingen verifierad TV-tablå är ansluten. Sändningar visas bara från officiella tablåer eller rättighetsinnehavare.',
    topScorers: 'Skytteliga ingår inte i den anslutna källan för den här tävlingen.',
    topAssists: 'Assistliga ingår inte i den anslutna källan.',
    news: 'Inga nyhetskällor är konfigurerade.',
    video: 'Ingen licensierad videokälla är konfigurerad.',
  };
  return map[c] ?? `Funktionen (${c}) ingår inte i någon ansluten datakälla.`;
}
