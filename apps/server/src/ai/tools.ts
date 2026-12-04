import type Anthropic from '@anthropic-ai/sdk';
import { comparePlayers, type DataHub, isUnavailable, type Result, teamForm } from '@ufa/core';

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
];

function out<T>(r: Result<T>, shape?: (d: T) => unknown) {
  if (isUnavailable(r)) return { available: false, reason: r.message };
  return { available: true, source: r.source.provider, live: r.source.live, fetchedAt: r.source.fetchedAt, note: r.source.note, data: shape ? shape(r.data) : r.data };
}

export async function runTool(hub: DataHub, name: string, input: Record<string, unknown>): Promise<unknown> {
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
    default:
      throw new Error(`Okänt verktyg ${name}`);
  }
}
