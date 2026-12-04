import type Anthropic from '@anthropic-ai/sdk';
import {
  compareCompetitions, comparePlayers, COMPETITIONS, type DataHub, isUnavailable, type Result, teamForm, teamFormIndex, teamSplits,
  transferRadar, upcomingBirthdays, type Player,
} from '@ufa/core';
import type { NewsService } from '../news.js';
import type { TvService } from '../tv.js';

/** Allt verktygen kan läsa från. TV och nyheter är valfria (kräver konfiguration). */
export interface ToolContext {
  hub: DataHub;
  tv?: TvService;
  news?: NewsService;
}

/**
 * Verktyg som AI-analytikern får använda. Alla läser från DataHub (samma data som appen
 * visar) och returnerar källa + om datan är live, eller en tydlig "saknas"-förklaring.
 */
const obj = (properties: Record<string, unknown>, required: string[]) => ({ type: 'object' as const, properties, required, additionalProperties: false });
const str = (description: string) => ({ type: 'string', description });

export const ANALYST_TOOLS: Anthropic.Beta.BetaToolUnion[] = [
  { name: 'search_entities', description: 'Sök efter lag, spelare eller tävlingar och få deras id. Använd när användaren nämner ett namn.', strict: true, input_schema: obj({ query: str('Namn att söka på') }, ['query']) },
  { name: 'get_fixtures_by_date', description: 'Matcher ett visst datum (YYYY-MM-DD) med status och resultat.', strict: true, input_schema: obj({ date: str('YYYY-MM-DD') }, ['date']) },
  { name: 'get_live_fixtures', description: 'Pågående matcher just nu (endast om en livekälla är ansluten).', strict: true, input_schema: obj({}, []) },
  { name: 'get_match_detail', description: 'Fullständig matchdata: resultat, händelser, uppställningar, formationer, lagstatistik (inkl. xG om källan har det) och spelarbetyg.', strict: true, input_schema: obj({ fixture_id: str('Match-id') }, ['fixture_id']) },
  { name: 'get_standings', description: 'Tabell för en tävling (tävlings-id, t.ex. "allsvenskan", "premier-league").', strict: true, input_schema: obj({ competition_id: str('Tävlings-id') }, ['competition_id']) },
  { name: 'get_competition_fixtures', description: 'Alla matcher i en tävling för aktuell säsong (spelade och kommande).', strict: true, input_schema: obj({ competition_id: str('Tävlings-id') }, ['competition_id']) },
  { name: 'get_team', description: 'Lagprofil: trupp, tränare, senaste/kommande matcher, form (senaste 5), hemma/borta-statistik och verifierade skador om källan har dem.', strict: true, input_schema: obj({ team_id: str('Lag-id') }, ['team_id']) },
  { name: 'get_head_to_head', description: 'Inbördes möten mellan två lag.', strict: true, input_schema: obj({ team_a: str('Lag-id A'), team_b: str('Lag-id B') }, ['team_a', 'team_b']) },
  { name: 'get_prediction', description: 'Statistisk matchprognos (validerad Poisson-modell) för en kommande match, med valideringsresultat, form och inbördes möten. Returnerar inga sannolikheter om modellen inte är validerad.', strict: true, input_schema: obj({ fixture_id: str('Match-id') }, ['fixture_id']) },
  { name: 'get_player', description: 'Spelarprofil och säsongsstatistik per tävling.', strict: true, input_schema: obj({ player_id: str('Spelar-id') }, ['player_id']) },
  { name: 'compare_players', description: 'Rättvis jämförelse av två spelare per 90 minuter, med varningar för position, speltid och tävlingsnivå.', strict: true, input_schema: obj({ player_a: str('Spelar-id A'), player_b: str('Spelar-id B') }, ['player_a', 'player_b']) },
  { name: 'get_top_scorers', description: 'Skytteliga och assistliga för en tävling.', strict: true, input_schema: obj({ competition_id: str('Tävlings-id') }, ['competition_id']) },
  { name: 'get_tv_guide', description: 'Verifierade svenska TV- och streamingsändningar ett datum (YYYY-MM-DD): kanal, sändningsstart, studiostart och kommentatorer om tablån anger dem. Matcher utan verifierad uppgift har status unknown.', strict: true, input_schema: obj({ date: str('YYYY-MM-DD') }, ['date']) },
  { name: 'where_to_watch', description: 'Var sänds en match i Sverige? Sök på lag eller "Lag A - Lag B" (kommande 7 dagar).', strict: true, input_schema: obj({ query: str('Lagnamn eller match') }, ['query']) },
  { name: 'get_injuries', description: 'Skador, avstängningar och osäkra spelare för ett lag, med status (bekräftad/osäker/avstängd/tillbaka) och källa.', strict: true, input_schema: obj({ team_id: str('Lag-id') }, ['team_id']) },
  { name: 'get_transfers', description: 'Bekräftade övergångar för ett lag samt nyheter uppdelade i officiellt/uppgift/rykte.', strict: true, input_schema: obj({ team_id: str('Lag-id') }, ['team_id']) },
  { name: 'get_birthdays', description: 'Spelare i angivna lag som fyller år kommande dagar (kräver spelardata med födelsedatum).', strict: true, input_schema: obj({ team_ids: { type: 'array', items: { type: 'string' }, description: 'Lag-id:n' }, days: { type: 'integer', description: 'Antal dagar framåt (1–14)' } }, ['team_ids', 'days']) },
  { name: 'get_match_ratings', description: 'Appens transparenta spelarbetyg, lagbetyg och matchbetyg för en spelad match, med faktorerna bakom varje betyg.', strict: true, input_schema: obj({ fixture_id: str('Match-id') }, ['fixture_id']) },
  { name: 'compare_competitions', description: 'Jämför ligor (eller säsonger): mål per match, hemmasegrar, oavgjort, båda lagen gör mål, över 2,5 mål, mål per halvlek.', strict: true, input_schema: obj({ competition_ids: { type: 'array', items: { type: 'string' }, description: 'Tävlings-id:n' }, season: { type: ['string', 'null'], description: 'Säsong, t.ex. "2025-26" eller null för aktuell' } }, ['competition_ids', 'season']) },
  { name: 'get_team_stats', description: 'Lagets statistik: hemma/borta, senaste 5/10, halvlekar, Form Index (prestationsbaserat när matchstatistik finns) och snitt för skott/xG/bollinnehav i senaste matcherna om källan har dem.', strict: true, input_schema: obj({ team_id: str('Lag-id') }, ['team_id']) },
  { name: 'get_news', description: 'Senaste nyheterna grupperade per händelse, med källor, tid och status (confirmed/report/rumour). Endast rubriker och korta utdrag.', strict: true, input_schema: obj({ entity_ids: { type: 'array', items: { type: 'string' }, description: 'Lag/spelar-id:n att filtrera på (tom = alla)' } }, ['entity_ids']) },
  { name: 'get_season_simulation', description: 'Säsongssimulering för en liga (5000 Monte Carlo-körningar med den validerade prognosmodellen): förväntade poäng, chans till guld och till varje tabellzon (Europa, nedflyttning). Returnerar inget om modellen inte är validerad.', strict: true, input_schema: obj({ competition_id: str('Tävlings-id') }, ['competition_id']) },
  { name: 'get_streaks', description: 'Pågående sviter (segrar, obesegrade, hållna nollor, mål i rad, över 2,5 mål …) för ett lag, eller för båda lagen inför en match (räknat före avspark). Ange antingen team_id eller fixture_id.', strict: true, input_schema: obj({ team_id: { type: ['string', 'null'], description: 'Lag-id eller null' }, fixture_id: { type: ['string', 'null'], description: 'Match-id eller null' } }, ['team_id', 'fixture_id']) },
  { name: 'get_table_view', description: 'Hemmatabell, bortatabell, formtabell (senaste 5) eller livetabell för en liga, beräknad ur resultat.', strict: true, input_schema: obj({ competition_id: str('Tävlings-id'), view: { type: 'string', enum: ['home', 'away', 'form', 'live'], description: 'Vy' } }, ['competition_id', 'view']) },
];

function out<T>(r: Result<T>, shape?: (d: T) => unknown) {
  if (isUnavailable(r)) return { available: false, reason: r.message };
  return { available: true, source: r.source.provider, live: r.source.live, fetchedAt: r.source.fetchedAt, note: r.source.note, data: shape ? shape(r.data) : r.data };
}

export async function runTool(ctxOrHub: ToolContext | DataHub, name: string, input: Record<string, unknown>): Promise<unknown> {
  const ctx: ToolContext = 'hub' in ctxOrHub ? ctxOrHub : { hub: ctxOrHub };
  const hub = ctx.hub;
  const s = (k: string) => {
    const v = input[k];
    if (typeof v !== 'string' || !v) throw new Error(`Parametern ${k} saknas`);
    return v;
  };
  switch (name) {
    case 'search_entities':
      return hub.search.search(s('query'), { limit: 10 });
    case 'get_fixtures_by_date':
      return out(await hub.fixturesByDate(s('date')), (fs) => fs.slice(0, 80));
    case 'get_live_fixtures':
      return out(await hub.liveFixtures());
    case 'get_match_detail':
      return out(await hub.matchDetail(s('fixture_id')));
    case 'get_standings':
      return out(await hub.standings(s('competition_id')));
    case 'get_competition_fixtures':
      return out(await hub.competitionFixtures(s('competition_id')), (fs) => fs.map((f) => ({ id: f.id, kickoff: f.kickoff, round: f.round, status: f.status, home: f.home.name, homeId: f.home.id, away: f.away.name, awayId: f.away.id, score: f.score })));
    case 'get_team': {
      const id = s('team_id');
      const [team, fixtures, injuries] = await Promise.all([hub.team(id), hub.teamFixtures(id), hub.injuries(id)]);
      const fx = isUnavailable(fixtures) ? [] : fixtures.data;
      const now = Date.now();
      return {
        team: out(team),
        form: fx.length ? teamForm(id, fx) : { available: false, reason: 'Inga matcher tillgängliga' },
        recent: fx.filter((f) => Date.parse(f.kickoff) < now).slice(-5),
        upcoming: fx.filter((f) => Date.parse(f.kickoff) >= now).slice(0, 5),
        injuries: out(injuries),
      };
    }
    case 'get_head_to_head':
      return out(await hub.headToHead(s('team_a'), s('team_b')), (fs) => fs.slice(-10));
    case 'get_prediction': {
      const md = await hub.matchDetail(s('fixture_id'));
      if (isUnavailable(md)) return out(md);
      return out(await hub.prediction(md.data.fixture), (p) => ({ ...p, h2h: { ...p.h2h, games: p.h2h.games.slice(0, 5) } }));
    }
    case 'get_player':
      return out(await hub.player(s('player_id')));
    case 'compare_players': {
      const [a, b] = await Promise.all([hub.player(s('player_a')), hub.player(s('player_b'))]);
      if (isUnavailable(a)) return out(a);
      if (isUnavailable(b)) return out(b);
      const main = (x: typeof a.data) => [...x.seasons].sort((p, q) => (q.minutes ?? 0) - (p.minutes ?? 0))[0];
      const sa = main(a.data), sb = main(b.data);
      if (!sa || !sb) return { available: false, reason: 'Säsongsstatistik saknas för minst en av spelarna.' };
      return { available: true, source: a.source.provider, a: sa, b: sb, comparison: comparePlayers(sa, sb) };
    }
    case 'get_top_scorers': {
      const id = s('competition_id');
      const [g, a] = await Promise.all([hub.topScorers(id), hub.topAssists(id)]);
      return { scorers: out(g, (l) => l.slice(0, 15)), assists: out(a, (l) => l.slice(0, 15)) };
    }
    case 'get_tv_guide': {
      if (!ctx.tv?.configured) return { available: false, reason: 'Ingen verifierad TV-tablå är ansluten – svara att sändningsuppgift saknas, gissa aldrig kanal.' };
      const g = await ctx.tv.guide(s('date'));
      return { available: true, date: g.date, sources: g.sources, entries: g.entries.slice(0, 60).map((e) => ({ fixtureId: e.fixture.id, match: `${e.fixture.home.name} – ${e.fixture.away.name}`, competition: e.fixture.competition.name, kickoff: e.fixture.kickoff, status: e.status, broadcasts: e.broadcasts })) };
    }
    case 'where_to_watch': {
      if (!ctx.tv?.configured) return { available: false, reason: 'Ingen verifierad TV-tablå är ansluten.' };
      return { available: true, results: (await ctx.tv.whereToWatch(s('query'))).map((e) => ({ match: `${e.fixture.home.name} – ${e.fixture.away.name}`, kickoff: e.fixture.kickoff, status: e.status, broadcasts: e.broadcasts })) };
    }
    case 'get_injuries':
      return out(await hub.availability(s('team_id')));
    case 'get_transfers': {
      const id = s('team_id');
      const [t, news] = await Promise.all([hub.transfers(id), ctx.news?.configured ? ctx.news.all() : Promise.resolve([])]);
      const radar = transferRadar(isUnavailable(t) ? [] : t.data, news, { teamIds: [id] });
      return { confirmed: isUnavailable(t) ? { available: false, reason: t.message } : { available: true, source: t.source.provider, data: radar.confirmed.slice(0, 20) }, officialNews: radar.official.slice(0, 5), reports: radar.reports.slice(0, 5), rumours: radar.rumours.slice(0, 5), note: 'Rykten och uppgifter är inte bekräftade och får aldrig presenteras som fakta.' };
    }
    case 'get_birthdays': {
      const ids = Array.isArray(input.team_ids) ? (input.team_ids as unknown[]).filter((x): x is string => typeof x === 'string').slice(0, 10) : [];
      const days = Math.max(1, Math.min(14, Number(input.days) || 7));
      const squads = await Promise.all(ids.map((id) => hub.squadPlayers(id)));
      const ok = squads.filter((r) => !isUnavailable(r)) as Array<{ data: Player[]; source: { provider: string } }>;
      if (!ok.length) return { available: false, reason: squads.find(isUnavailable)?.message ?? 'Inga lag angivna.' };
      return { available: true, source: ok[0]!.source.provider, data: upcomingBirthdays(ok.flatMap((x) => x.data), new Date(), days) };
    }
    case 'get_match_ratings':
      return out(await hub.matchRatings(s('fixture_id')), (r) => ({ ...r, players: r.players.filter((p) => p.rating !== null).sort((a, b) => b.rating! - a.rating!).slice(0, 22) }));
    case 'compare_competitions': {
      const ids = (Array.isArray(input.competition_ids) ? input.competition_ids as string[] : []).slice(0, 8);
      const season = typeof input.season === 'string' ? input.season : undefined;
      const sums = await Promise.all(ids.map(async (id) => ({ id, r: await hub.competitionSummary(id, season) })));
      const ok = sums.flatMap((x) => (isUnavailable(x.r) ? [] : [{ id: x.id, data: x.r.data, source: x.r.source }]));
      const missing = sums.flatMap((x) => (isUnavailable(x.r) ? [`${x.id}: ${x.r.message}`] : []));
      return {
        comparison: compareCompetitions(ok.map((x) => ({ label: COMPETITIONS.find((c) => c.id === x.id)?.name ?? x.id, summary: x.data }))),
        sources: ok.map((x) => ({ id: x.id, source: x.source })),
        missing,
      };
    }
    case 'get_team_stats': {
      const id = s('team_id');
      const fx = await hub.teamFixtures(id);
      if (isUnavailable(fx)) return out(fx);
      const done = fx.data.filter((f) => f.score.home !== null && Date.parse(f.kickoff) < Date.now()).slice(-6);
      const details = hub.providers.find((p) => id.startsWith(`${p.prefix}:`))?.capabilities.has('matchStats') ? await hub.details(done.map((f) => f.id), 6) : [];
      return { available: true, source: fx.source.provider, fetchedAt: fx.source.fetchedAt, splits: teamSplits(id, fx.data), formIndex: teamFormIndex(id, fx.data, details) };
    }
    case 'get_news': {
      if (!ctx.news?.configured) return { available: false, reason: 'Inga licensierade nyhetskällor är konfigurerade.' };
      const ids = Array.isArray(input.entity_ids) ? (input.entity_ids as string[]) : [];
      const cl = await ctx.news.clusters(ids.length ? { tags: ids } : {});
      return { available: true, clusters: cl.slice(0, 10).map((c) => ({ id: c.id, headline: c.headline, status: c.status, sources: c.sources, updatedAt: c.updatedAt, items: c.items.slice(0, 4).map((i) => ({ title: i.title, summary: i.summary, source: i.source, url: i.url, publishedAt: i.publishedAt, status: i.status })) })) };
    }
    case 'get_season_simulation':
      return out(await hub.simulation(s('competition_id')), (d) => ({ ...d, teams: d.teams.map(({ positions: _p, ...t }) => ({ ...t, team: t.team.name, teamId: t.team.id })) }));
    case 'get_streaks': {
      if (typeof input.fixture_id === 'string' && input.fixture_id) {
        const md = await hub.matchDetail(input.fixture_id);
        if (isUnavailable(md)) return out(md);
        return out(await hub.streaksForMatch(md.data.fixture));
      }
      return out(await hub.teamInsights(s('team_id')), (d) => ({ streaks: d.streaks.map(({ fixtureIds: _f, ...x }) => x), upcomingDifficulty: d.difficulty.map((x) => ({ opponent: x.opponent.name, home: x.home, kickoff: x.fixture.kickoff, difficulty: x.difficulty, reason: x.reason })) }));
    }
    case 'get_table_view': {
      const view = s('view');
      if (!['home', 'away', 'form', 'live'].includes(view)) throw new Error('Ogiltig vy');
      return out(await hub.standingsView(s('competition_id'), view as 'home'));
    }
    default:
      throw new Error(`Okänt verktyg ${name}`);
  }
}
