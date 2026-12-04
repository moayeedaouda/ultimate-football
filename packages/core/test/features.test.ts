import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { compareCompetitions, findMatches, matchImportance, summarizeCompetition, teamFormIndex, teamSplits } from '../src/analytics';
import { classifyCompetitionName, currentSeason, competitionById } from '../src/competitions';
import { buildTimeline, dailyBriefing, KnowledgeGraph } from '../src/feed';
import { analyzeXI, assign, bestXIFromRatings, changeFormation, compareXI, decodeXI, emptyXI, encodeXI, FORMATIONS } from '../src/lineup';
import { reconcileFixtures, sameTeam } from '../src/linking';
import { classifyNews, clusterNews, filterNews } from '../src/news';
import { availabilityAlerts, newsAlerts, nextMatchAlerts, tvAlerts } from '../src/notifications';
import { applyLineups, diffAvailability, injuryRadar, reportedInjuriesFromNews, transferRadar, upcomingBirthdays } from '../src/people';
import { mapAvailability } from '../src/providers/apiFootball';
import { localToUtc, OpenFootballProvider, seasonsBack } from '../src/providers/openFootball';
import type { FetchLike } from '../src/providers/provider';
import { MIN_MINUTES_FOR_RATING, rateMatch, ratePlayer } from '../src/ratings';
import { type EpgFeed, matchEpgToFixtures, splitMatchTitle, tvGuide, validateEditorial, editorialToBroadcasts, whereToWatch } from '../src/tv';
import type { AvailabilityRecord, Fixture, MatchDetail, NewsItem, Player, PlayerMatchStats, Transfer, TvChannel } from '../src/types';

const file = (name: string) => JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8'));
const fetchFiles = (map: Record<string, string>): FetchLike => async (url) => {
  const key = Object.keys(map).find((k) => url.includes(k));
  const body = key ? file(map[key]!) : undefined;
  return { ok: !!key, status: key ? 200 : 404, headers: { get: () => null }, json: async () => body, text: async () => JSON.stringify(body) };
};

const fx = (id: string, h: string, a: string, hg: number | null, ag: number | null, kickoff: string, extra: Partial<Fixture> = {}): Fixture => ({
  id, competition: { id: 'premier-league', name: 'Premier League' }, kickoff, timeKnown: true,
  status: hg === null ? 'scheduled' : 'finished', home: { id: `t:${h}`, name: h }, away: { id: `t:${a}`, name: a }, score: { home: hg, away: ag }, ...extra,
});

describe('openfootball – mästerskap och tidszoner (riktig data: VM 2026)', () => {
  it('tolkar explicit UTC-offset och landets normaltid', () => {
    expect(localToUtc('2026-06-11', '13:00 UTC-6', 'worldcup').iso).toBe('2026-06-11T19:00:00.000Z');
    expect(localToUtc('2025-12-07', '16:00', 'br.1').iso).toBe('2025-12-07T19:00:00.000Z');
    expect(localToUtc('2026-01-10', '15:00', 'en.1').iso).toBe('2026-01-10T15:00:00.000Z');
    expect(localToUtc('2026-08-10', '20:00', 'tr.1').iso).toBe('2026-08-10T17:00:00.000Z');
  });

  it('VM-säsong följer mästerskapscykeln', () => {
    const wc = competitionById('world-cup')!;
    expect(currentSeason(wc, new Date('2026-12-04'))).toBe('2026');
    expect(currentSeason(competitionById('euro')!, new Date('2026-12-04'))).toBe('2024');
    expect(seasonsBack(wc, new Date('2026-12-04'), 2)).toEqual(['2026', '2022']);
  });

  it('läser VM 2026 med målskyttar, förlängning och straffar', async () => {
    const p = new OpenFootballProvider({ fetch: fetchFiles({ 'worldcup.json/master/2026': 'of-worldcup-2026.json' }), now: () => Date.parse('2026-12-04') });
    const fixtures = await p.competitionFixtures('world-cup', '2026');
    expect(fixtures).toHaveLength(104);
    const opener = fixtures[0]!;
    expect(opener.home.name).toBe('Mexico');
    expect(opener.kickoff).toBe('2026-06-11T19:00:00.000Z');
    expect(opener.round).toBe('Grupp A, omgång 1');
    const md = await p.matchDetail(opener.id);
    expect(md.events?.map((e) => [e.minute, e.player?.name])).toEqual([[9, 'Julián Quiñones'], [67, 'Raúl Jiménez']]);
    expect(md.missing).not.toContain('events');
    expect(md.notes?.[0]).toMatch(/endast mål/);
    const final = fixtures[103]!;
    expect(final.status).toBe('finished-aet');
    expect(final.score).toEqual({ home: 1, away: 0 });
    const pens = fixtures.find((f) => f.penalties)!;
    expect(pens.status).toBe('finished-pen');
  });

  it('VM 2026 som underlag för statistik: mål per match och halvlekar', async () => {
    const p = new OpenFootballProvider({ fetch: fetchFiles({ 'worldcup.json/master/2026': 'of-worldcup-2026.json' }), now: () => Date.parse('2026-12-04') });
    const s = summarizeCompetition('world-cup', await p.competitionFixtures('world-cup', '2026'));
    expect(s.matches).toBe(104);
    expect(s.goalsPerMatch).toBeGreaterThan(1.5);
    expect(s.halves.matchesWithHalftime).toBeGreaterThan(50);
  });
});

describe('statistik ur riktig data (Premier League 2024/25)', () => {
  const pl = async () => new OpenFootballProvider({ fetch: fetchFiles({ '2024-25/en.1': 'of-en1-2024-25.json' }), now: () => Date.parse('2025-08-01') }).competitionFixtures('premier-league', '2024-25');

  it('ligasammanfattning stämmer med källan: 1115 mål på 380 matcher', async () => {
    const s = summarizeCompetition('premier-league', await pl(), '2024-25');
    expect(s.matches).toBe(380);
    expect(s.goals).toBe(1115);
    expect(s.goalsPerMatch).toBe(2.93);
    expect(s.homeWinPct).toBe(40.8);
    expect(s.halves.firstHalfGoals).toBe(518);
    expect(s.halves.secondHalfGoals).toBe(597);
    const cmp = compareCompetitions([{ label: 'PL', summary: s }, { label: 'Tom', summary: summarizeCompetition('x', []) }]);
    expect(cmp.ranking[0]!.label).toBe('PL');
    expect(cmp.rows.find((r) => r.key === 'goalsPerMatch')!.values).toEqual([2.93, null]);
  });

  it('lagsplit och Form Index är resultatbaserat när matchstatistik saknas', async () => {
    const fixtures = await pl();
    const liv = fixtures.find((f) => f.home.name.startsWith('Liverpool'))!.home.id;
    const sp = teamSplits(liv, fixtures);
    expect(sp.total.played).toBe(38);
    expect(sp.total.points).toBe(84);
    expect(sp.home.played + sp.away.played).toBe(38);
    const fi = teamFormIndex(liv, fixtures);
    expect(fi.basis).toBe('resultat');
    expect(fi.note).toMatch(/saknas/);
    expect(fi.index).toBeGreaterThanOrEqual(0);
    expect(fi.index).toBeLessThanOrEqual(100);
  });
});

describe('betygssystem', () => {
  const base = (over: Partial<PlayerMatchStats>): PlayerMatchStats => ({ player: { id: 'p1', name: 'Spelare' }, teamId: 'h', minutes: 90, ...over });

  it('belönar mål och visar faktorerna bakom betyget', () => {
    const r = ratePlayer(base({ goals: 2, shots: 4, shotsOnTarget: 3, assists: 0, keyPasses: 1, dribbles: 2, duels: 10, duelsWon: 6 }), { position: 'FW' });
    expect(r.rating).toBeGreaterThan(8);
    expect(r.factors[0]!.key).toBe('goals');
    expect(r.factors.every((f) => f.detail.length > 0)).toBe(true);
  });

  it('mittback bedöms på defensiva bidrag, inte avslut', () => {
    const cb = ratePlayer(base({ tackles: 5, interceptions: 4, duels: 12, duelsWon: 9, passes: 60, passAccuracy: 92, goals: 0, assists: 0 }), { position: 'DF', goalsConceded: 0 });
    expect(cb.rating).toBeGreaterThan(7.5);
    expect(cb.factors.map((f) => f.key)).toContain('cleanSheet');
  });

  it('ger inget betyg vid för kort speltid och redovisar saknad data', () => {
    expect(ratePlayer(base({ minutes: MIN_MINUTES_FOR_RATING - 1 })).rating).toBeNull();
    const thin = ratePlayer(base({}), { position: 'MF' });
    expect(thin.rating).toBeNull();
    expect(thin.qualityLabel).toBe('otillräcklig');
  });

  it('rött kort och självmål drar ned', () => {
    const r = ratePlayer(base({ passes: 30, passAccuracy: 80, tackles: 1, interceptions: 1, duels: 4, duelsWon: 2, goals: 0, assists: 0, keyPasses: 0, dribbles: 0, shotsOnTarget: 0 }), {
      position: 'MF', events: [{ id: 'e', minute: 50, type: 'red', teamId: 'h', player: { id: 'p1', name: 'Spelare' } }],
    });
    expect(r.rating).toBeLessThan(5.5);
  });

  it('lagbetyg, matchens spelare och matchbetyg från en riktig API-Football-respons', () => {
    const raw = file('af-fixture-detail.json').response[0];
    const md: MatchDetail = {
      fixture: fx('m', 'H', 'A', raw.goals.home, raw.goals.away, raw.fixture.date, { home: { id: `af:${raw.teams.home.id}`, name: 'H' }, away: { id: `af:${raw.teams.away.id}`, name: 'A' } }),
      players: raw.players?.flatMap((t: { team: { id: number }; players: Array<{ player: { id: number; name: string }; statistics: Array<{ games: { minutes: number | null } ; goals: { total: number | null } }> }> }) =>
        t.players.map((p) => ({ player: { id: `af:${p.player.id}`, name: p.player.name }, teamId: `af:${t.team.id}`, minutes: p.statistics[0]?.games.minutes ?? undefined, goals: p.statistics[0]?.goals.total ?? undefined }))),
      missing: [],
    };
    const r = rateMatch(md);
    expect(r.match?.rating).toBeGreaterThan(0);
    expect(r.method).toMatch(/Endast statistik/);
  });
});

describe('TV-guide', () => {
  const svt: TvChannel = { id: 'svt1', name: 'SVT1', kind: 'tv', access: 'free' };
  const fixtures = [fx('f1', 'Malmö FF', 'IFK Göteborg', null, null, '2026-08-01T18:00:00.000Z'), fx('f2', 'Arsenal FC', 'Chelsea FC', null, null, '2026-08-01T16:30:00.000Z')];
  const feed = (official: boolean): EpgFeed => ({
    name: 'Testtablå', official, fetchedAt: '2026-08-01T06:00:00Z', channels: [svt],
    programmes: [
      { channelId: 'svt1', start: '2026-08-01T17:00:00.000Z', stop: '2026-08-01T17:45:00.000Z', title: 'Studio Allsvenskan', categories: ['Sport'], commentators: [], presenters: ['Programledare A'], guests: ['Expert B'] },
      { channelId: 'svt1', start: '2026-08-01T17:45:00.000Z', stop: '2026-08-01T20:00:00.000Z', title: 'Fotboll: Allsvenskan: Malmö FF - IFK Göteborg', categories: ['Sport', 'Fotboll'], commentators: ['Kommentator C'], presenters: [], guests: [], url: 'https://example.org/match' },
      { channelId: 'svt1', start: '2026-08-01T20:00:00.000Z', title: 'Rapport', categories: ['Nyheter'], commentators: [], presenters: [], guests: [] },
    ],
  });

  it('kopplar tablåprogram till rätt match, med studio och kommentator från tablån', () => {
    const b = matchEpgToFixtures(fixtures, feed(true));
    expect(b).toHaveLength(1);
    expect(b[0]!.fixtureId).toBe('f1');
    expect(b[0]!.studioStart).toBe('2026-08-01T17:00:00.000Z');
    expect(b[0]!.commentators).toEqual(['Kommentator C']);
    expect(b[0]!.experts).toEqual(['Expert B']);
    expect(b[0]!.status).toBe('confirmed');
  });

  it('inofficiell tablå ger obekräftad status, och matcher utan uppgift visas som okända', () => {
    const b = matchEpgToFixtures(fixtures, feed(false));
    expect(b[0]!.status).toBe('unconfirmed');
    const g = tvGuide(fixtures, b);
    expect(g.find((e) => e.fixture.id === 'f2')!.status).toBe('unknown');
    expect(g.find((e) => e.fixture.id === 'f2')!.broadcasts).toEqual([]);
  });

  it('redaktionella uppgifter kräver källänk', () => {
    expect(validateEditorial({ home: 'A', away: 'B', kickoff: '2026-08-01T16:30:00Z', channel: svt, sourceName: 'X', verifiedAt: '2026-07-30' })).toContain('Källänk (https) krävs');
    const ok = editorialToBroadcasts(fixtures, [{ home: 'Arsenal', away: 'Chelsea', kickoff: '2026-08-01T16:30:00Z', channel: svt, sourceUrl: 'https://example.org/rights', sourceName: 'Rättighetshavare', verifiedAt: '2026-07-30' }]);
    expect(ok[0]!.fixtureId).toBe('f2');
  });

  it('"Var kan jag se matchen?" hittar match på lagnamn och "A - B"', () => {
    const b = matchEpgToFixtures(fixtures, feed(true));
    expect(whereToWatch('malmö', fixtures, b)[0]!.broadcasts[0]!.channel.name).toBe('SVT1');
    expect(whereToWatch('Arsenal - Chelsea', fixtures, b)[0]!.status).toBe('unknown');
    expect(splitMatchTitle('Fotboll: Premier League: Arsenal - Chelsea')).toEqual({ home: 'Arsenal', away: 'Chelsea' });
  });
});

describe('nyhetscentral', () => {
  const n = (id: string, title: string, source: string, hours: number, tags: string[] = [], extra: Partial<NewsItem> = {}): NewsItem => ({
    id, title, url: `https://ex.org/${id}`, source, publishedAt: new Date(Date.UTC(2026, 7, 1, hours)).toISOString(), categories: ['transfers'], tags, ...extra,
  });

  it('skiljer bekräftat, uppgift och rykte', () => {
    expect(classifyNews({ title: 'Klubben presenterar nyförvärvet' }, 'official').status).toBe('confirmed');
    expect(classifyNews({ title: 'Uppges vara nära Malmö FF' }).status).toBe('rumour');
    expect(classifyNews({ title: 'Officiellt: anfallaren skriver på' }).status).toBe('confirmed');
    expect(classifyNews({ title: 'Malmö FF vann derbyt' }).status).toBe('report');
  });

  it('grupperar artiklar om samma händelse och visar flera källor', () => {
    const items = [
      n('1', 'Malmö FF värvar anfallare från Norge', 'Källa A', 8, ['mff'], { status: 'report' }),
      n('2', 'Klart: Malmö FF värvar norsk anfallare', 'Källa B', 10, ['mff'], { status: 'confirmed' }),
      n('3', 'AIK byter tränare', 'Källa A', 9, ['aik'], { status: 'report' }),
    ];
    const c = clusterNews(items);
    expect(c).toHaveLength(2);
    const mff = c.find((x) => x.tags.includes('mff'))!;
    expect(mff.sources.sort()).toEqual(['Källa A', 'Källa B']);
    expect(mff.status).toBe('confirmed');
    expect(mff.headline).toMatch(/^Klart/);
    expect(filterNews(items, { statuses: ['confirmed'] })).toHaveLength(1);
    expect(newsAlerts(c, ['mff'])).toHaveLength(1);
  });
});

describe('skador, övergångar och födelsedagar', () => {
  const rec = (over: Partial<AvailabilityRecord>): AvailabilityRecord => ({
    id: 'r1', player: { id: 'p1', name: 'Spelare' }, team: { id: 't1', name: 'Lag' }, status: 'injured', since: '2026-08-01T00:00:00Z', updatedAt: '2026-08-01T00:00:00Z', source: { name: 'API-Football', kind: 'provider' }, ...over,
  });

  it('mappar leverantörens frånvarotyper', () => {
    expect(mapAvailability('Missing Fixture', 'Knee Injury')).toBe('injured');
    expect(mapAvailability('Questionable', 'Hamstring')).toBe('doubtful');
    expect(mapAvailability('Missing Fixture', 'Suspended')).toBe('suspended');
  });

  it('spelare i publicerad startelva blir "tillbaka i matchtruppen"', () => {
    const out = applyLineups([rec({})], [{ fixtureId: 'm2', kickoff: '2026-08-10T15:00:00Z', lineup: { teamId: 't1', startXI: [{ player: { id: 'p1', name: 'Spelare' } }], substitutes: [] } }]);
    expect(out[0]!.status).toBe('back-squad');
    expect(out[0]!.source.kind).toBe('derived');
    expect(diffAvailability([rec({})], out)[0]!.kind).toBe('returned');
  });

  it('skador ur nyheter förblir "rapporterade" och skickas inte som notis', () => {
    const news: NewsItem[] = [{ id: 'n', title: 'Uppgifter: stjärnan skadad', url: 'https://ex.org', source: 'Media', publishedAt: '2026-08-01T00:00:00Z', categories: ['injuries'], tags: ['p9'], status: 'rumour' }];
    const r = reportedInjuriesFromNews(news, [{ id: 'p9', name: 'Stjärnan' }]);
    expect(r[0]!.status).toBe('reported');
    expect(availabilityAlerts([{ kind: 'new', record: r[0]! }])).toEqual([]);
    expect(injuryRadar([...r, rec({ player: { id: 'p9', name: 'Stjärnan' } })])[0]!.records[0]!.source.kind).toBe('provider');
  });

  it('Transfer Radar håller isär bekräftat och rykten', () => {
    const t: Transfer = { id: 'x', player: { id: 'p', name: 'P' }, to: { id: 't1', name: 'Lag' }, date: '2026-07-20', status: 'confirmed', source: { name: 'API-Football', kind: 'provider', fetchedAt: '' } };
    const news: NewsItem[] = [
      { id: 'a', title: 'Rykte', url: 'u', source: 's', publishedAt: '2026-07-25T00:00:00Z', categories: ['transfers'], tags: ['t1'], status: 'rumour' },
      { id: 'b', title: 'Officiellt', url: 'u2', source: 's', publishedAt: '2026-07-25T00:00:00Z', categories: ['transfers'], tags: ['t1'], status: 'confirmed' },
    ];
    const r = transferRadar([t, t], news, { teamIds: ['t1'], now: Date.parse('2026-08-01') });
    expect(r.confirmed).toHaveLength(1);
    expect(r.rumours.map((x) => x.id)).toEqual(['a']);
    expect(r.official.map((x) => x.id)).toEqual(['b']);
  });

  it('födelsedagar inklusive 29 februari', () => {
    const players: Player[] = [
      { id: 'a', name: 'A', birthDate: '2000-03-01' },
      { id: 'b', name: 'B', birthDate: '1996-02-29' },
      { id: 'c', name: 'C' },
    ];
    const list = upcomingBirthdays(players, new Date('2027-02-27T10:00:00Z'), 3);
    expect(list.map((x) => [x.player.id, x.date, x.turns])).toEqual([['b', '2027-02-28', 31], ['a', '2027-03-01', 27]]);
  });
});

describe('Build Your XI', () => {
  const p = (id: string, position: 'GK' | 'DF' | 'MF' | 'FW', team = 'Lag Å') => ({ id, name: `Spelare ${id} Ö`, position, team: { id: team, name: team } });

  it('fyller, byter formation och behåller spelarna', () => {
    let xi = emptyXI('x', 'Min elva');
    for (const s of FORMATIONS['4-3-3']!) xi = assign(xi, s.id, p(s.id, s.role === 'GK' ? 'GK' : s.y < 40 ? 'DF' : s.y < 70 ? 'MF' : 'FW'));
    expect(analyzeXI(xi).complete).toBe(true);
    expect(analyzeXI(xi).positionalFit).toBe(100);
    const xi2 = changeFormation(xi, '3-5-2');
    expect(Object.keys(xi2.players)).toHaveLength(11);
    expect(xi2.bench ?? []).toHaveLength(0);
    expect(analyzeXI(xi2).outOfPosition.length).toBeGreaterThan(0);
  });

  it('delningslänk tål svenska tecken', () => {
    let xi = emptyXI('x', 'Drömelvan åäö');
    xi = assign(xi, 'gk', p('1', 'GK'));
    const back = decodeXI(encodeXI(xi));
    expect(back.name).toBe('Drömelvan åäö');
    expect(back.players.gk!.name).toBe('Spelare 1 Ö');
  });

  it('veckans elva byggs bara när det finns betyg för alla positioner', () => {
    const roles: Array<['GK' | 'DF' | 'MF' | 'FW', number]> = [['GK', 1], ['DF', 4], ['MF', 3], ['FW', 3]];
    const cands = roles.flatMap(([pos, n]) => Array.from({ length: n }, (_, i) => ({
      player: p(`${pos}${i}`, pos), matches: 1,
      rating: { playerId: `${pos}${i}`, name: '', teamId: '', rating: 7 + i / 10, factors: [], dataQuality: 1, qualityLabel: 'god' as const, missing: [] },
    })));
    const xi = bestXIFromRatings(cands, '4-3-3', { name: 'Veckans elva', kind: 'week', source: 'test' })!;
    expect(Object.keys(xi.players)).toHaveLength(11);
    expect(bestXIFromRatings(cands.slice(1), '4-3-3', { name: 'x', kind: 'week', source: 't' })).toBeNull();
    expect(compareXI(xi, emptyXI('e', 'Tom')).rows[0]!.better).toBe(null);
  });
});

describe('datalager, finder, graf och flöde', () => {
  it('kopplar samma match mellan källor och flaggar motstridiga resultat', () => {
    expect(sameTeam('Manchester City FC', 'Man City')).toBe(false);
    expect(sameTeam('Brighton & Hove Albion FC', 'Brighton')).toBe(true);
    const a = fx('af:1', 'Brighton & Hove Albion FC', 'Arsenal FC', 2, 1, '2026-08-01T14:00:00Z');
    const b = { ...fx('of:1', 'Brighton', 'Arsenal', 2, 2, '2026-08-01T14:00:00Z') };
    const c = fx('of:2', 'Hull City', 'Leeds', 1, 0, '2026-08-01T14:00:00Z');
    const merged = reconcileFixtures([{ provider: 'api-football', fixtures: [a] }, { provider: 'openfootball', fixtures: [b, c] }]);
    expect(merged).toHaveLength(2);
    expect(merged[0]!.conflicts?.[0]!.field).toBe('score');
    expect(merged[1]!.provider).toBe('openfootball');
  });

  it('matchens betydelse förklaras och finder filtrerar på TV', () => {
    const f = fx('f', 'A', 'B', null, null, '2026-08-01T18:00:00Z', { round: 'Final' });
    const imp = matchImportance(f, undefined, { followedTeamIds: ['t:A'] });
    expect(imp.reasons).toEqual(['Ett av dina lag spelar', 'Final']);
    const res = findMatches([f, fx('g', 'C', 'D', null, null, '2026-08-01T19:00:00Z')], { onTv: true }, {
      broadcasts: [{ id: 'b', fixtureId: 'f', match: { home: 'A', away: 'B' }, channel: { id: 'c', name: 'Kanal', kind: 'tv', access: 'unknown' }, status: 'confirmed', source: { name: 's', kind: 'epg', fetchedAt: '' } }],
    });
    expect(res.map((r) => r.fixture.id)).toEqual(['f']);
    expect(tvAlerts(res[0]!.broadcasts, [f])).toHaveLength(1);
  });

  it('kunskapsgrafen hittar kopplingar och tar aldrig med rykten', () => {
    const g = new KnowledgeGraph();
    g.addSquad('t1', 'Lag 1', [{ id: 'p1', name: 'Spelare 1' }], 'trupp');
    g.addCareer('p1', 'Spelare 1', [{ team: { id: 't0', name: 'Gammal klubb' } }], 'karriär');
    g.addTransfers([{ id: 'r', player: { id: 'p1', name: 'Spelare 1' }, to: { id: 't9', name: 'Ryktesklubb' }, status: 'rumour', source: { name: 'm', kind: 'media', fetchedAt: '' } }]);
    expect(g.path('t1', 't0')!.map((x) => x.node.id)).toEqual(['t1', 'p1', 't0']);
    expect(g.nodes.has('t9')).toBe(false);
    expect(g.neighbours('p1').relations.map((r) => r.kind).sort()).toEqual(['played-for', 'plays-for']);
  });

  it('daily briefing innehåller bara verkliga poster för följda lag', () => {
    const now = Date.parse('2026-08-01T08:00:00Z');
    const input = { fixtures: [fx('r', 'A', 'B', 2, 0, '2026-07-31T18:00:00Z'), fx('u', 'A', 'C', null, null, '2026-08-01T17:00:00Z'), fx('x', 'Y', 'Z', 1, 1, '2026-07-31T18:00:00Z')] };
    const follow = { teamIds: ['t:A'], playerIds: [], competitionIds: [] };
    const b = dailyBriefing(input, follow, now);
    expect(b.sections.map((s) => s.key)).toEqual(['results', 'today']);
    expect(buildTimeline(input, follow, now).some((i) => i.id === 'r:x')).toBe(false);
    expect(dailyBriefing({}, follow, now).empty).toBe(true);
    expect(nextMatchAlerts(input.fixtures, now)).toHaveLength(1);
  });

  it('klassar tävlingsnamn efter kön och ålder', () => {
    expect(classifyCompetitionName('UEFA Champions League Women')).toMatchObject({ women: true, youth: false });
    expect(classifyCompetitionName('Euro U21')).toMatchObject({ youth: true, ageGroup: 'U21' });
    expect(classifyCompetitionName('Premier League')).toMatchObject({ women: false, youth: false });
  });
});

describe('turneringstabeller (riktig VM 2026-data)', () => {
  it('räknar en tabell per grupp och utesluter utslagsmatcher', async () => {
    const p = new OpenFootballProvider({ fetch: fetchFiles({ 'worldcup.json/master/2026': 'of-worldcup-2026.json' }), now: () => Date.parse('2026-12-04') });
    const st = await p.standings('world-cup', '2026');
    const groups = new Set(st.rows.map((r) => r.group));
    expect(groups.size).toBeGreaterThanOrEqual(8);
    for (const r of st.rows) {
      expect(r.group).toMatch(/^Grupp /);
      expect(r.played).toBeLessThanOrEqual(3);
    }
  });
});
