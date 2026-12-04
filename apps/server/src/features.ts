import type Anthropic from '@anthropic-ai/sdk';
import {
  analyzeXI, applyLineups, bestXIFromRatings, buildTimeline, compareCompetitions, compareTeams, competitionById, COMPETITIONS, dailyBriefing,
  decodeXI, type AvailabilityRecord, type DataHub, type Fixture, findMatches, injuryRadar, isUnavailable, KnowledgeGraph, type NewsCategory,
  type NewsStatus, newsForMatch, type Player, type PlayerRating, reportedInjuriesFromNews, type Result, type SavedXI, type Standings,
  teamFormIndex, teamSplits, transferRadar, upcomingBirthdays, type XIPlayer, FINISHED_STATUSES, type Transfer, type Lineup,
} from '@ufa/core';
import type { Hono } from 'hono';
import { analyzeXIWithAI, summarizeCluster } from './ai/extra.js';
import type { NewsService } from './news.js';
import type { TvService } from './tv.js';

export interface FeatureServices {
  hub: DataHub;
  news: NewsService;
  tv: TvService;
  ai?: Pick<Anthropic, 'beta'>;
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const list = (v: string | undefined, max = 30) => (v ?? '').split(',').map((x) => x.trim()).filter(Boolean).slice(0, max);
const today = () => new Date().toISOString().slice(0, 10);
const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

function unavailable(capability: string, message: string) {
  return { unavailable: true, capability, reason: 'not-provided', message };
}

/** Samlar och cachar kopplingar mellan entiteter när de efterfrågas. */
class GraphService {
  readonly graph = new KnowledgeGraph();
  private loaded = new Set<string>();
  constructor(private s: FeatureServices) {}

  async ensure(id: string) {
    if (this.loaded.has(id)) return;
    this.loaded.add(id);
    const { hub } = this.s;
    const def = competitionById(id);
    if (def) {
      const st = await hub.standings(id);
      if (!isUnavailable(st)) this.graph.addStandings(st.data, def.name, st.source.provider);
    } else if (/team|^af:\d+$|^fd:\d+$|^of:[a-z0-9-]+$/.test(id) && !id.includes(':player')) {
      const [team, fx, tr] = await Promise.all([hub.team(id), hub.teamFixtures(id), hub.transfers(id)]);
      if (!isUnavailable(team)) this.graph.addSquad(id, team.data.team.name, team.data.squad ?? [], team.source.provider, team.data.team.coach);
      if (!isUnavailable(fx)) this.graph.addFixtures(fx.data.slice(-15), fx.source.provider);
      if (!isUnavailable(tr)) this.graph.addTransfers(tr.data.slice(0, 30));
    }
    if (!def) {
      const prof = await hub.playerProfile(id).catch(() => null);
      if (prof && !isUnavailable(prof)) {
        if (prof.data.player.team) this.graph.addSquad(prof.data.player.team.id, prof.data.player.team.name, [prof.data.player], prof.source.provider);
        if (prof.data.career) this.graph.addCareer(id, prof.data.player.name, prof.data.career, prof.source.provider);
        if (prof.data.transfers) this.graph.addTransfers(prof.data.transfers);
      }
    }
    if (this.s.news.configured) this.graph.addNews((await this.s.news.clusters()).slice(0, 100));
  }
}

export function registerFeatureRoutes(app: Hono, s: FeatureServices) {
  const { hub } = s;
  const graph = new GraphService(s);

  // --- Ligakatalog ---
  app.get('/catalog', async (c) => {
    const q = (c.req.query('q') ?? '').toLowerCase();
    const country = c.req.query('country');
    const women = c.req.query('women');
    const youth = c.req.query('youth');
    const type = c.req.query('type');
    const coverage = c.req.query('coverage');
    const tier = c.req.query('tier');
    let items = await hub.catalog();
    if (q) items = items.filter((x) => `${x.name} ${x.country?.name ?? ''}`.toLowerCase().includes(q));
    if (country) items = items.filter((x) => x.country?.name === country);
    if (women) items = items.filter((x) => !!x.women === (women === '1'));
    if (youth) items = items.filter((x) => !!x.youth === (youth === '1'));
    if (type) items = items.filter((x) => x.type === type);
    if (coverage) items = items.filter((x) => x.coverage.level === coverage);
    if (tier) items = items.filter((x) => x.tier === Number(tier));
    const pop = (id: string) => competitionById(id)?.popularity ?? 0;
    items.sort((a, b) => pop(b.id) - pop(a.id) || (a.country?.name ?? '').localeCompare(b.country?.name ?? '') || a.name.localeCompare(b.name));
    const countries = [...new Set((await hub.catalog()).map((x) => x.country?.name).filter(Boolean))].sort();
    return c.json({ items: items.slice(0, 500), total: items.length, countries });
  });

  // --- TV-guide ---
  app.get('/tv', async (c) => {
    const date = c.req.query('date') ?? today();
    if (!DATE_RE.test(date)) return c.json({ error: 'Ogiltigt datum' }, 400);
    if (!s.tv.configured) return c.json(unavailable('tv', 'Ingen verifierad TV-tablå är ansluten (TV_EPG_FEEDS, SPORTMONKS_TOKEN eller TV_EDITORIAL_FILE). Sändningar visas aldrig utan källa.'));
    return c.json(await s.tv.guide(date, { channelIds: list(c.req.query('channels')), freeOnly: c.req.query('free') === '1', onlyBroadcast: c.req.query('only') === '1' }));
  });
  app.get('/tv/where', async (c) => {
    const q = c.req.query('q') ?? '';
    if (q.trim().length < 2) return c.json({ error: 'Ange lag eller match' }, 400);
    if (!s.tv.configured) return c.json(unavailable('tv', 'Ingen verifierad TV-tablå är ansluten.'));
    return c.json({ query: q, results: await s.tv.whereToWatch(q) });
  });
  app.get('/matches/:id/tv', async (c) => {
    const md = await hub.matchDetail(c.req.param('id'));
    if (isUnavailable(md)) return c.json(md);
    if (!s.tv.configured) return c.json(unavailable('tv', 'Ingen verifierad TV-tablå är ansluten.'));
    return c.json(await s.tv.forFixture(md.data.fixture));
  });

  // --- Nyhetscentral ---
  app.get('/news/sources', (c) => c.json({ sources: s.news.sources() }));
  app.get('/news/clusters', async (c) => {
    if (!s.news.configured) return c.json(unavailable('news', 'Inga licensierade nyhetskällor är konfigurerade (NEWS_FEEDS).'));
    const clusters = await s.news.clusters(
      { tags: list(c.req.query('tags')), categories: list(c.req.query('categories')) as NewsCategory[], statuses: list(c.req.query('statuses')) as NewsStatus[], sources: list(c.req.query('sources')), query: c.req.query('q') },
      { tags: list(c.req.query('follow')), categories: [] },
    );
    return c.json({ data: clusters.slice(0, 60), source: { provider: 'rss', fetchedAt: new Date().toISOString(), live: false } });
  });
  app.get('/news/clusters/:id', async (c) => {
    const cl = await s.news.cluster(c.req.param('id'));
    return cl ? c.json(cl) : c.json({ error: 'Hittades inte' }, 404);
  });
  app.post('/news/clusters/:id/summary', async (c) => {
    if (!s.ai) return c.json({ error: 'AI är inte konfigurerad (ANTHROPIC_API_KEY eller AI_MODEL saknas).', code: 'not-configured' }, 503);
    const cl = await s.news.cluster(c.req.param('id'));
    if (!cl) return c.json({ error: 'Hittades inte' }, 404);
    try {
      return c.json(await summarizeCluster(s.ai, cl));
    } catch (e) {
      return c.json({ error: (e as Error).message }, 502);
    }
  });

  // --- Matchcenter: betyg, nyheter, eftermatchanalys ---
  app.get('/matches/:id/ratings', async (c) => c.json(await hub.matchRatings(c.req.param('id'))));
  app.get('/matches/:id/news', async (c) => {
    const md = await hub.matchDetail(c.req.param('id'));
    if (isUnavailable(md)) return c.json(md);
    if (!s.news.configured) return c.json(unavailable('news', 'Inga licensierade nyhetskällor är konfigurerade.'));
    const f = md.data.fixture;
    return c.json({ data: newsForMatch(await s.news.clusters(), [f.home.id, f.away.id], [f.home.name, f.away.name]) });
  });
  app.get('/matches/:id/analysis', async (c) => {
    const md = await hub.matchDetail(c.req.param('id'));
    if (isUnavailable(md)) return c.json(md);
    const f = md.data.fixture;
    if (!FINISHED_STATUSES.has(f.status)) return c.json(unavailable('matchStats', 'Eftermatchanalys visas när matchen är färdigspelad.'));
    const ratings = await hub.matchRatings(f.id);
    const st = md.data.stats;
    const keyStats = st ? (['possession', 'shots', 'shotsOnTarget', 'xg', 'corners', 'passAccuracy'] as const).filter((k) => st.home[k] !== undefined && st.away[k] !== undefined).map((k) => ({ key: k, home: st.home[k]!, away: st.away[k]! })) : [];
    const findings: string[] = [];
    if (st?.home.xg !== undefined && st.away.xg !== undefined) {
      const winnerByXg = st.home.xg > st.away.xg ? f.home.name : f.away.name;
      const winner = f.score.home! > f.score.away! ? f.home.name : f.score.home! < f.score.away! ? f.away.name : null;
      findings.push(winner && winner !== winnerByXg ? `${winner} vann trots lägre xG (${st.home.xg.toFixed(2)}–${st.away.xg.toFixed(2)}) – effektivitet eller målvaktsspel avgjorde.` : `xG ${st.home.xg.toFixed(2)}–${st.away.xg.toFixed(2)} speglar resultatet.`);
    }
    if (st?.home.shots !== undefined && st.away.shots !== undefined) findings.push(`Avslut ${st.home.shots}–${st.away.shots} (på mål ${st.home.shotsOnTarget ?? '–'}–${st.away.shotsOnTarget ?? '–'}).`);
    const goals = (md.data.events ?? []).filter((e) => ['goal', 'penalty-goal', 'own-goal'].includes(e.type));
    if (goals.length) findings.push(`Avgörande mål: ${goals.map((g) => `${g.minute}' ${g.player?.name ?? ''}`).join(', ')}.`);
    return c.json({
      data: { fixture: f, keyStats, findings, ratings: isUnavailable(ratings) ? null : ratings.data, ratingsUnavailable: isUnavailable(ratings) ? ratings.message : undefined, missing: md.data.missing, notes: md.data.notes },
      source: md.source,
    });
  });

  // --- Spelare och lag ---
  app.get('/players/:id/profile', async (c) => c.json(await hub.playerProfile(c.req.param('id'), c.req.query('season'))));

  app.get('/teams/:id/availability', async (c) => {
    const id = c.req.param('id');
    const r = await hub.availability(id);
    if (isUnavailable(r)) return c.json(r);
    return c.json({ data: await withLineups(hub, id, r.data), source: r.source });
  });
  app.get('/teams/:id/transfers', async (c) => {
    const id = c.req.param('id');
    const [t, news] = await Promise.all([hub.transfers(id), s.news.configured ? s.news.all() : Promise.resolve([])]);
    return c.json({ radar: transferRadar(isUnavailable(t) ? [] : t.data, news, { teamIds: [id] }), confirmedUnavailable: isUnavailable(t) ? t.message : undefined, source: isUnavailable(t) ? undefined : t.source });
  });
  app.get('/teams/:id/stats', async (c) => {
    const id = c.req.param('id');
    const fx = await hub.teamFixtures(id, c.req.query('season'));
    if (isUnavailable(fx)) return c.json(fx);
    const played = fx.data.filter((f) => FINISHED_STATUSES.has(f.status)).slice(-6);
    const owner = hub.providers.find((p) => id.startsWith(`${p.prefix}:`));
    const details = owner?.capabilities.has('matchStats') ? await hub.details(played.map((f) => f.id), 6) : [];
    return c.json({ data: { splits: teamSplits(id, fx.data), formIndex: teamFormIndex(id, fx.data, details) }, source: fx.source });
  });
  app.get('/teams/search', async (c) => {
    const q = c.req.query('q') ?? '';
    const national = c.req.query('national');
    const results = (await Promise.all(hub.providers.filter((p) => p.searchTeams).map((p) => p.searchTeams!(q).catch(() => [])))).flat();
    return c.json({ results: national ? results.filter((r) => !!r.national === (national === '1')) : results });
  });

  // --- Radar: skador och övergångar för flera lag ---
  app.get('/radar/injuries', async (c) => {
    const teams = list(c.req.query('teams'), 20);
    if (!teams.length) return c.json({ error: 'Ange lag (teams=…)' }, 400);
    const res = await Promise.all(teams.map((t) => hub.availability(t)));
    const ok = (await Promise.all(res.map((r, i) => (isUnavailable(r) ? [] : withLineups(hub, teams[i]!, r.data))))).flat();
    let reported: AvailabilityRecord[] = [];
    if (s.news.configured) {
      const squads = await Promise.all(teams.map((t) => hub.team(t)));
      const players = squads.flatMap((x) => (isUnavailable(x) ? [] : (x.data.squad ?? []).map((p) => ({ id: p.id, name: p.name, team: { id: x.data.team.id, name: x.data.team.name } }))));
      reported = reportedInjuriesFromNews(await s.news.all(), players);
    }
    return c.json({
      groups: injuryRadar([...ok, ...reported]),
      unavailable: res.map((r, i) => (isUnavailable(r) ? { team: teams[i], message: r.message } : null)).filter(Boolean),
    });
  });
  app.get('/radar/transfers', async (c) => {
    const teams = list(c.req.query('teams'), 20);
    const res = await Promise.all(teams.map((t) => hub.transfers(t)));
    const confirmed: Transfer[] = res.flatMap((r) => (isUnavailable(r) ? [] : r.data));
    const news = s.news.configured ? await s.news.all() : [];
    return c.json({
      radar: transferRadar(confirmed, news, { teamIds: teams.length ? teams : undefined }),
      unavailable: res.map((r, i) => (isUnavailable(r) ? { team: teams[i], message: r.message } : null)).filter(Boolean),
      newsConfigured: s.news.configured,
    });
  });

  // --- Födelsedagskalender ---
  app.get('/birthdays', async (c) => {
    const days = Math.max(1, Math.min(30, Number(c.req.query('days') ?? 7)));
    let teams = list(c.req.query('teams'), 30);
    if (!teams.length) {
      // Standard: lagen i de populäraste ligorna där källan har spelardata.
      const comps = COMPETITIONS.filter((x) => x.type === 'league').sort((a, b) => b.popularity - a.popularity).slice(0, 3);
      const st = await Promise.all(comps.map((x) => hub.standings(x.id)));
      teams = st.flatMap((x) => (isUnavailable(x) ? [] : x.data.rows.map((r) => r.team.id))).filter((id) => hub.providers.some((p) => id.startsWith(`${p.prefix}:`) && p.squadPlayers)).slice(0, 30);
      for (const p of hub.providers) if (p.id === 'demo') teams.push(...Array.from({ length: 8 }, (_, i) => `demo:team-${i}`));
    }
    const squads = await Promise.all(teams.map((t) => hub.squadPlayers(t)));
    const players: Player[] = squads.flatMap((r) => (isUnavailable(r) ? [] : r.data));
    if (!players.length) return c.json(unavailable('birthdays', squads.find(isUnavailable)?.message ?? 'Födelsedatum kräver spelardata från en licensierad källa (t.ex. API-Football).'));
    const from = c.req.query('from') && DATE_RE.test(c.req.query('from')!) ? new Date(`${c.req.query('from')}T12:00:00Z`) : new Date();
    const providers = [...new Set(squads.flatMap((r) => (isUnavailable(r) ? [] : [r.source.provider])))];
    return c.json({ data: upcomingBirthdays(players, from, days), source: { providers, fetchedAt: new Date().toISOString(), teams: teams.length } });
  });

  // --- Landslag ---
  app.get('/national', async (c) => {
    const tournaments = COMPETITIONS.filter((x) => x.type === 'international' || ['euro', 'world-cup'].includes(x.id)).map((x) => ({
      id: x.id, name: x.name, women: !!x.women, youth: !!x.youth, ageGroup: x.ageGroup, season: hub.season(x.id), covered: hub.providers.some((p) => p.supportsCompetition(x.id)),
    }));
    const searchable = hub.providers.some((p) => p.searchTeams);
    const featured = searchable ? (await Promise.all(['Sweden', 'Sweden W', 'Sweden U21', 'Sweden U19'].map(async (q) => (await Promise.all(hub.providers.filter((p) => p.searchTeams).map((p) => p.searchTeams!(q).catch(() => [])))).flat().find((t) => t.national && t.name.toLowerCase() === q.toLowerCase())))).filter(Boolean) : [];
    return c.json({ tournaments, featured, teamSearch: searchable, note: searchable ? undefined : 'Landslagstrupper och lagsök kräver API-Football. Mästerskapens matcher och resultat visas från öppen data där den finns (VM, EM).' });
  });

  // --- Jämförelser ---
  app.get('/compare/teams', async (c) => {
    const a = c.req.query('a'), b = c.req.query('b');
    if (!a || !b) return c.json({ error: 'Ange a och b' }, 400);
    const season = c.req.query('season') || undefined;
    const [fa, fb] = await Promise.all([hub.teamFixtures(a, season), hub.teamFixtures(b, season)]);
    if (isUnavailable(fa)) return c.json(fa);
    if (isUnavailable(fb)) return c.json(fb);
    const all = [...fa.data, ...fb.data.filter((x) => !fa.data.some((y) => y.id === x.id))];
    return c.json({ data: { ...compareTeams(a, b, all), formIndex: { a: teamFormIndex(a, all), b: teamFormIndex(b, all) } }, source: fa.source });
  });
  app.get('/compare/competitions', async (c) => {
    const ids = list(c.req.query('ids'), 8);
    const season = c.req.query('season') || undefined;
    const sums = await Promise.all(ids.map(async (id) => ({ id, r: await hub.competitionSummary(id, season) })));
    const ok = sums.flatMap((x) => (isUnavailable(x.r) ? [] : [{ label: competitionById(x.id)?.name ?? x.id, summary: x.r.data, source: x.r.source }]));
    return c.json({ data: compareCompetitions(ok), sources: ok.map((x) => ({ label: x.label, ...x.source })), missing: sums.flatMap((x) => (isUnavailable(x.r) ? [{ id: x.id, message: x.r.message }] : [])) });
  });
  app.get('/compare/seasons', async (c) => {
    const comp = c.req.query('competition') ?? '';
    const seasons = list(c.req.query('seasons'), 6);
    const sums = await Promise.all(seasons.map(async (season) => ({ season, r: await hub.competitionSummary(comp, season) })));
    const ok = sums.flatMap((x) => (isUnavailable(x.r) ? [] : [{ label: x.season, summary: x.r.data }]));
    return c.json({ data: compareCompetitions(ok), missing: sums.flatMap((x) => (isUnavailable(x.r) ? [{ season: x.season, message: x.r.message }] : [])) });
  });
  app.get('/competitions/:id/summary', async (c) => c.json(await hub.competitionSummary(c.req.param('id'), c.req.query('season'))));

  /** Veckans/månadens/säsongens elva ur appens betyg för spelade matcher i perioden. */
  app.get('/competitions/:id/team-of-period', async (c) => {
    const id = c.req.param('id');
    const kind = (c.req.query('kind') ?? 'week') as 'week' | 'month' | 'season';
    const to = c.req.query('to') && DATE_RE.test(c.req.query('to')!) ? c.req.query('to')! : today();
    const from = c.req.query('from') && DATE_RE.test(c.req.query('from')!) ? c.req.query('from')! : addDays(to, kind === 'week' ? -7 : kind === 'month' ? -30 : -365);
    const fx = await hub.competitionFixtures(id);
    if (isUnavailable(fx)) return c.json(fx);
    const played = fx.data.filter((f) => FINISHED_STATUSES.has(f.status) && f.kickoff.slice(0, 10) >= from && f.kickoff.slice(0, 10) <= to).slice(-40);
    if (!played.length) return c.json(unavailable('ratings', `Inga spelade matcher mellan ${from} och ${to}.`));
    const rated = await Promise.all(played.map(async (f) => ({ f, r: await hub.matchRatings(f.id) })));
    const ok = rated.filter((x) => !isUnavailable(x.r));
    if (!ok.length) return c.json(unavailable('ratings', (rated[0]!.r as { message: string }).message));
    const agg = new Map<string, { sum: number; n: number; last: PlayerRating; team: { id: string; name: string } }>();
    for (const { f, r } of ok) {
      if (isUnavailable(r)) continue;
      for (const p of r.data.players) {
        if (p.rating === null) continue;
        const team = p.teamId === f.home.id ? f.home : f.away;
        const a = agg.get(p.playerId) ?? { sum: 0, n: 0, last: p, team };
        a.sum += p.rating; a.n++; a.last = p;
        agg.set(p.playerId, a);
      }
    }
    const minMatches = kind === 'week' ? 1 : kind === 'month' ? 2 : 5;
    const candidates = [...agg.values()].filter((a) => a.n >= minMatches).map((a) => ({
      rating: { ...a.last, rating: Math.round((a.sum / a.n) * 10) / 10 },
      player: { id: a.last.playerId, name: a.last.name, position: a.last.position, team: a.team } as XIPlayer,
      matches: a.n,
    }));
    const label = kind === 'week' ? 'Veckans elva' : kind === 'month' ? 'Månadens elva' : 'Säsongens elva';
    const xi = bestXIFromRatings(candidates, c.req.query('formation') ?? '4-3-3', { name: `${label} – ${competitionById(id)?.name ?? played[0]?.competition.name ?? id}`, kind, period: `${from}–${to}`, source: isUnavailable(ok[0]!.r) ? '' : ok[0]!.r.source.provider });
    if (!xi) return c.json(unavailable('ratings', 'För få spelare med betyg för att fylla alla positioner.'));
    return c.json({ data: { xi, matches: ok.length, candidates: candidates.length, from, to }, source: isUnavailable(ok[0]!.r) ? undefined : ok[0]!.r.source });
  });

  // --- Smart Match Finder ---
  app.get('/finder', async (c) => {
    const date = c.req.query('date') ?? today();
    if (!DATE_RE.test(date)) return c.json({ error: 'Ogiltigt datum' }, 400);
    const days = Math.max(1, Math.min(7, Number(c.req.query('days') ?? 1)));
    const dates = Array.from({ length: days }, (_, i) => addDays(date, i));
    const fxs = await Promise.all(dates.map((d) => hub.fixturesByDate(d)));
    const fixtures: Fixture[] = fxs.flatMap((r) => (isUnavailable(r) ? [] : r.data));
    const tvData = s.tv.configured ? await Promise.all(dates.map((d) => s.tv.broadcasts(d))) : [];
    const compIds = [...new Set(fixtures.map((f) => f.competition.id))].filter((id) => competitionById(id)?.type === 'league').slice(0, 8);
    const standings = new Map<string, Standings>();
    await Promise.all(compIds.map(async (id) => { const st = await hub.standings(id); if (!isUnavailable(st)) standings.set(id, st.data); }));
    const results = findMatches(fixtures, {
      teamIds: list(c.req.query('teams')), competitionIds: list(c.req.query('competitions')), onTv: c.req.query('tv') === '1', freeTv: c.req.query('free') === '1',
      channelIds: list(c.req.query('channels')), fromTime: c.req.query('from') || undefined, toTime: c.req.query('to') || undefined,
      status: (c.req.query('status') || undefined) as 'live' | 'upcoming' | 'finished' | undefined, minImportance: c.req.query('min') ? Number(c.req.query('min')) : undefined,
    }, { broadcasts: tvData.flatMap((x) => x.broadcasts), standings, followedTeamIds: list(c.req.query('follow')), popularity: (id) => competitionById(id)?.popularity ?? 30 });
    return c.json({ data: results.slice(0, 100), tvConfigured: s.tv.configured, unavailable: fxs.find(isUnavailable) });
  });

  // --- Kunskapsgraf ---
  app.get('/graph/:id', async (c) => {
    const id = c.req.param('id');
    await graph.ensure(id).catch(() => undefined);
    const other = c.req.query('to');
    if (other) {
      await graph.ensure(other).catch(() => undefined);
      return c.json({ path: graph.graph.path(id, other), size: graph.graph.size });
    }
    return c.json({ ...graph.graph.neighbours(id), size: graph.graph.size });
  });

  // --- Personligt flöde: tidslinje och daily briefing ---
  app.post('/feed', async (c) => {
    const body = (await c.req.json().catch(() => null)) as { teams?: string[]; players?: string[]; competitions?: string[] } | null;
    const follow = { teamIds: (body?.teams ?? []).slice(0, 30), playerIds: (body?.players ?? []).slice(0, 30), competitionIds: (body?.competitions ?? []).slice(0, 20) };
    const d = today();
    const [y, t0, t1] = await Promise.all([hub.fixturesByDate(addDays(d, -1)), hub.fixturesByDate(d), hub.fixturesByDate(addDays(d, 1))]);
    const teamFx = await Promise.all(follow.teamIds.slice(0, 10).map((id) => hub.teamFixtures(id)));
    const fixtures = [...[y, t0, t1].flatMap((r) => (isUnavailable(r) ? [] : r.data)), ...teamFx.flatMap((r) => (isUnavailable(r) ? [] : r.data.filter((f) => Math.abs(Date.parse(f.kickoff) - Date.now()) < 8 * 86_400_000)))];
    const uniq = [...new Map(fixtures.map((f) => [f.id, f])).values()];
    const [clusters, avail, transfers, squads, tv] = await Promise.all([
      s.news.configured ? s.news.clusters() : Promise.resolve([]),
      Promise.all(follow.teamIds.slice(0, 10).map((id) => hub.availability(id))),
      Promise.all(follow.teamIds.slice(0, 10).map((id) => hub.transfers(id))),
      Promise.all(follow.teamIds.slice(0, 10).map((id) => hub.squadPlayers(id))),
      s.tv.configured ? s.tv.broadcasts(d) : Promise.resolve({ broadcasts: [] }),
    ]);
    const input = {
      fixtures: uniq,
      clusters,
      availability: avail.flatMap((r) => (isUnavailable(r) ? [] : r.data)),
      transfers: transfers.flatMap((r) => (isUnavailable(r) ? [] : r.data.slice(0, 10))),
      birthdays: upcomingBirthdays(squads.flatMap((r) => (isUnavailable(r) ? [] : r.data)), new Date(), 7),
      broadcasts: tv.broadcasts,
      sources: { fixtures: isUnavailable(t0) ? undefined : t0.source.provider },
    };
    return c.json({ briefing: dailyBriefing(input, follow), timeline: buildTimeline(input, follow).slice(0, 100) });
  });

  // --- Build Your XI ---
  app.post('/xi/analyze', async (c) => {
    const body = (await c.req.json().catch(() => null)) as { xi?: SavedXI; ai?: boolean } | null;
    if (!body?.xi?.formation || typeof body.xi.players !== 'object') return c.json({ error: 'Ogiltig elva' }, 400);
    const analysis = analyzeXI(body.xi);
    let ai = null, aiError: string | undefined;
    if (body.ai) {
      if (!s.ai) aiError = 'AI är inte konfigurerad (ANTHROPIC_API_KEY eller AI_MODEL saknas).';
      else ai = await analyzeXIWithAI(s.ai, body.xi, analysis).catch((e) => { aiError = (e as Error).message; return null; });
    }
    return c.json({ analysis, ai, aiError });
  });
  app.get('/xi/decode', (c) => {
    try {
      return c.json(decodeXI(c.req.query('code') ?? ''));
    } catch {
      return c.json({ error: 'Ogiltig delningskod' }, 400);
    }
  });
}

/** Lägger till "tillbaka i matchtruppen" när en frånvarande spelare finns i en senare publicerad trupp. */
async function withLineups(hub: DataHub, teamId: string, records: AvailabilityRecord[]): Promise<AvailabilityRecord[]> {
  const fx = await hub.teamFixtures(teamId);
  if (isUnavailable(fx)) return records;
  const recent = fx.data.filter((f) => Date.parse(f.kickoff) <= Date.now() + 2 * 3_600_000).slice(-2);
  const details = await hub.details(recent.map((f) => f.id), 2);
  const lineups = details.flatMap((d) => (d.lineups ?? []).filter((l) => l.teamId === teamId).map((lineup: Lineup) => ({ lineup, fixtureId: d.fixture.id, kickoff: d.fixture.kickoff })));
  return applyLineups(records, lineups);
}

export type { Result };
