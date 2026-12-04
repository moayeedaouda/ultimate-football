import { competitionById } from '@ufa/core';
import { useLocalSearchParams } from 'expo-router';
import { Stack } from 'expo-router/stack';
import { useMemo, useState } from 'react';
import { Text, useWindowDimensions, View } from 'react-native';
import { LeaderList, StandingsTable } from '@/components/charts';
import { FixtureList } from '@/components/match';
import { Card, ErrorState, FollowButton, Loading, Pill, Screen, SourceTag, Tabs, UnavailableNote } from '@/components/ui';
import { XIPitch } from '@/components/xi';
import { BracketView, CalendarButton, PositionChart, SimulationTable } from '@/components/insights';
import { dataOf, unavailable, useAssists, useCatalog, useCompetitionSummary, useCompFixtures, useModel, useScorers, useStandings, useTeamOfPeriod, useTableView, usePositionHistory, useSimulation, useBracket } from '@/lib/api';
import { isFinished, isLive } from '@/lib/format';
import { useT } from '@/lib/i18n';
import { usePrefs } from '@/lib/store';
import { font, space, useTheme } from '@/lib/theme';

type Tab = 'table' | 'bracket' | 'sim' | 'history' | 'fixtures' | 'results' | 'scorers' | 'assists' | 'stats' | 'xi';
type TableView = 'table' | 'form' | 'home' | 'away' | 'last5' | 'live';

export default function League() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const def = competitionById(id);
  const cat = useCatalog({});
  const entry = cat.data?.items.find((x) => x.id === id);
  const { width } = useWindowDimensions();
  const [period, setPeriod] = useState<'week' | 'month' | 'season'>('week');
  const { c } = useTheme();
  const t = useT();
  const [tab, setTab] = useState<Tab>('table');
  const [tableView, setTableView] = useState<TableView>('table');
  const standings = useStandings(id);
  const fixtures = useCompFixtures(id);
  const scorers = useScorers(id);
  const assists = useAssists(id);
  const model = useModel(id);
  const summary = useCompetitionSummary(id);
  const xi = useTeamOfPeriod(id, period, tab === 'xi');
  const isLeague = !def || def.type === 'league';
  const computedView = tableView === 'home' || tableView === 'away' || tableView === 'live' ? tableView : tableView === 'last5' ? 'form' : null;
  const view = useTableView(id, tab === 'table' ? computedView : null);
  const history = usePositionHistory(id, tab === 'history');
  const sim = useSimulation(id, tab === 'sim');
  const bracket = useBracket(id, !isLeague);
  const hasBracket = !!dataOf(bracket.data);
  const following = usePrefs((s) => s.competitions.some((x) => x.id === id));
  const toggle = usePrefs((s) => s.toggleFollow);
  const followedTeams = usePrefs((s) => s.teams).map((x) => x.id);

  const fx = dataOf(fixtures.data) ?? [];
  const title = def?.name ?? entry?.name ?? fx[0]?.competition.name ?? 'Tävling';
  const now = Date.now();
  const upcoming = useMemo(() => fx.filter((f) => f.status === 'scheduled' && Date.parse(f.kickoff) >= now).slice(0, 20), [fx, now]);
  const results = useMemo(() => fx.filter((f) => isFinished(f.status)).slice(-20).reverse(), [fx]);
  const unknownCount = fx.filter((f) => f.status === 'unknown').length;
  const liveCount = fx.filter((f) => isLive(f.status)).length;
  const tabs: Array<{ id: Tab; label: string }> = [
    { id: 'table', label: t('standings') },
    ...(hasBracket ? [{ id: 'bracket' as Tab, label: 'Slutspel' }] : []),
    ...(isLeague ? [{ id: 'sim' as Tab, label: 'Säsongsprognos' }, { id: 'history' as Tab, label: 'Tabellkurva' }] : []),
    { id: 'fixtures', label: t('upcoming') }, { id: 'results', label: t('results') }, { id: 'scorers', label: t('scorers') }, { id: 'assists', label: t('assists') },
    { id: 'stats', label: 'Statistik' }, { id: 'xi', label: 'Bästa elvan' },
  ];
  const tableRows = computedView ? dataOf(view.data)?.rows : dataOf(standings.data)?.rows;

  return (
    <>
      <Stack.Screen options={{ title }} />
      <Screen onRefresh={() => void standings.refetch()} refreshing={standings.isRefetching}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <View>
            <Text style={[font.h1, { color: c.text }]}>{title}</Text>
            <Text style={[font.small, { color: c.textDim }]}>{def?.country?.name ?? entry?.country?.name}</Text>
          </View>
          <FollowButton following={following} onPress={() => toggle('competitions', { id, name: title })} />
        </View>
        <View style={{ flexDirection: 'row' }}><CalendarButton path={`/competitions/${encodeURIComponent(id)}/calendar.ics`} label="Prenumerera på matcherna" /></View>
        <Tabs<Tab> tabs={tabs} value={tab} onChange={setTab} />

        {tab === 'table' && (standings.isPending ? <Loading /> : standings.isError ? <ErrorState error={standings.error} onRetry={() => void standings.refetch()} /> : unavailable(standings.data) ? <UnavailableNote info={standings.data} /> : (
          <>
            <View style={{ flexDirection: 'row', gap: space(2), flexWrap: 'wrap' }}>
              <Pill label="Tabell" active={tableView === 'table'} onPress={() => setTableView('table')} />
              <Pill label="Form" active={tableView === 'form'} onPress={() => setTableView('form')} />
              {isLeague && <Pill label="Hemma" active={tableView === 'home'} onPress={() => setTableView('home')} />}
              {isLeague && <Pill label="Borta" active={tableView === 'away'} onPress={() => setTableView('away')} />}
              {isLeague && <Pill label="Senaste 5" active={tableView === 'last5'} onPress={() => setTableView('last5')} />}
              {isLeague && liveCount > 0 && <Pill label={`Live (${liveCount})`} icon="radio" active={tableView === 'live'} onPress={() => setTableView('live')} />}
            </View>
            {computedView && view.isPending ? <Loading /> : computedView && unavailable(view.data) ? <UnavailableNote info={view.data} /> : tableRows && (
              <Card><StandingsTable rows={tableRows} highlight={followedTeams} view={tableView === 'form' ? 'form' : 'table'} /></Card>
            )}
            {computedView && dataOf(view.data) && <Text style={[font.tiny, { color: c.textFaint, fontWeight: '500' }]}>{dataOf(view.data)!.note}</Text>}
            {def && def.zones.some((z) => z.zone === 'europe' || z.zone === 'europe-qualifier') && <Text style={[font.tiny, { color: c.textFaint, fontWeight: '500' }]}>Europeiska platser är preliminära – de kan påverkas av cupvinnare och UEFA:s fördelning.</Text>}
            {unknownCount > 0 && <UnavailableNote compact info={`${unknownCount} spelade matcher saknar ännu resultat i källan och räknas inte i tabellen.`} />}
            <SourceTag source={dataOf(standings.data) ? standings.data?.source : undefined} />
          </>
        ))}
        {tab === 'bracket' && (bracket.isPending ? <Loading /> : unavailable(bracket.data) ? <UnavailableNote info={bracket.data} /> : dataOf(bracket.data) && (
          <>
            <BracketView bracket={dataOf(bracket.data)!} />
            <SourceTag source={bracket.data && !unavailable(bracket.data) ? bracket.data.source : undefined} />
          </>
        ))}
        {tab === 'sim' && (sim.isPending ? <Loading label="Simulerar resten av säsongen…" /> : unavailable(sim.data) ? <UnavailableNote info={sim.data} /> : dataOf(sim.data) && (
          <>
            <Card style={{ padding: space(3) }}><SimulationTable sim={dataOf(sim.data)!} highlight={followedTeams} /></Card>
            {dataOf(sim.data)!.notes.map((n) => <Text key={n} style={[font.tiny, { color: c.textFaint, fontWeight: '500' }]}>{n}</Text>)}
            <Text style={[font.tiny, { color: c.textFaint, fontWeight: '500' }]}>xP slut = förväntade poäng när säsongen är slut. Sannolikheter, inte löften: 20 % betyder att det händer ungefär var femte gång.</Text>
            <SourceTag source={sim.data && !unavailable(sim.data) ? sim.data.source : undefined} />
          </>
        ))}
        {tab === 'history' && (history.isPending ? <Loading /> : unavailable(history.data) ? <UnavailableNote info={history.data} /> : dataOf(history.data) && (() => {
          const h = dataOf(history.data)!;
          const inLeague = followedTeams.filter((x) => h.teams.some((t) => t.team.id === x));
          const top = [...h.teams].sort((a, b) => (a.ranks.at(-1) ?? 99) - (b.ranks.at(-1) ?? 99)).map((t) => t.team.id);
          const initial = [...new Set([...inLeague, ...top])].slice(0, inLeague.length ? Math.max(2, inLeague.length) : 3);
          return (
            <>
              <Card style={{ padding: space(3) }}><PositionChart key={id} history={h} initial={initial} /></Card>
              <Text style={[font.tiny, { color: c.textFaint, fontWeight: '500' }]}>{h.method}</Text>
              <SourceTag source={history.data && !unavailable(history.data) ? history.data.source : undefined} />
            </>
          );
        })())}
        {tab === 'fixtures' && (unavailable(fixtures.data) ? <UnavailableNote info={fixtures.data} /> : <FixtureList fixtures={upcoming} emptyText="Inga kommande matcher." />)}
        {tab === 'results' && (unavailable(fixtures.data) ? <UnavailableNote info={fixtures.data} /> : <FixtureList fixtures={results} emptyText="Inga resultat ännu." />)}
        {tab === 'scorers' && (unavailable(scorers.data) ? <UnavailableNote info={scorers.data} /> : (
          <Card><LeaderList metric="mål" items={(dataOf(scorers.data) ?? []).map((s) => ({ id: s.player.id, name: s.player.name, team: s.team?.name, teamLogo: s.team?.logo, value: s.goals ?? 0, sub: s.appearances ? `${s.appearances} matcher` : undefined }))} /></Card>
        ))}
        {tab === 'assists' && (unavailable(assists.data) ? <UnavailableNote info={assists.data} /> : (
          <Card><LeaderList metric="assist" items={(dataOf(assists.data) ?? []).map((s) => ({ id: s.player.id, name: s.player.name, team: s.team?.name, teamLogo: s.team?.logo, value: s.assists ?? 0 }))} /></Card>
        ))}
        {tab === 'stats' && (summary.isPending ? <Loading /> : unavailable(summary.data) ? <UnavailableNote info={summary.data} /> : dataOf(summary.data) && (() => {
          const sm = dataOf(summary.data)!;
          const p = (v: number | null) => (v === null ? '–' : `${v}%`);
          return (
            <Card style={{ padding: space(4), gap: space(2) }}>
              <Text style={{ color: c.text }}>{sm.matches} spelade matcher · {sm.goals} mål · {sm.goalsPerMatch ?? '–'} mål/match</Text>
              <Text style={{ color: c.textDim }}>Hemmaseger {p(sm.homeWinPct)} · oavgjort {p(sm.drawPct)} · bortaseger {p(sm.awayWinPct)}</Text>
              <Text style={{ color: c.textDim }}>Båda lagen gör mål {p(sm.bttsPct)} · över 2,5 mål {p(sm.over25Pct)} · hållen nolla {p(sm.cleanSheetPct)}</Text>
              <Text style={{ color: c.textDim }}>{sm.halves.matchesWithHalftime ? `Mål 1:a halvlek ${sm.halves.firstHalfGoals}, 2:a halvlek ${sm.halves.secondHalfGoals} (${sm.halves.matchesWithHalftime} matcher med halvtidsresultat)` : 'Halvtidsresultat saknas i källan.'}</Text>
              {sm.biggestWin && <Text style={{ color: c.textDim }}>Största seger: {sm.biggestWin.home.name} {sm.biggestWin.score.home}–{sm.biggestWin.score.away} {sm.biggestWin.away.name}</Text>}
              {sm.highestScoring && <Text style={{ color: c.textDim }}>Flest mål: {sm.highestScoring.home.name} {sm.highestScoring.score.home}–{sm.highestScoring.score.away} {sm.highestScoring.away.name}</Text>}
              <SourceTag source={summary.data && !unavailable(summary.data) ? summary.data.source : undefined} />
            </Card>
          );
        })())}
        {tab === 'xi' && (
          <>
            <View style={{ flexDirection: 'row', gap: space(2) }}>
              {([['week', 'Veckans'], ['month', 'Månadens'], ['season', 'Säsongens']] as const).map(([k, l]) => <Pill key={k} label={l} active={period === k} onPress={() => setPeriod(k)} />)}
            </View>
            {xi.isPending ? <Loading label="Räknar fram elvan…" /> : unavailable(xi.data) ? <UnavailableNote info={xi.data} /> : dataOf(xi.data) && (
              <Card style={{ padding: space(3), gap: space(2), alignItems: 'center' }}>
                <XIPitch xi={dataOf(xi.data)!.xi} width={Math.min(width - space(14), 420)} readOnly />
                <Text style={[font.tiny, { color: c.textFaint, fontWeight: '500', alignSelf: 'flex-start' }]}>{dataOf(xi.data)!.xi.generated?.method} · {dataOf(xi.data)!.matches} matcher, {dataOf(xi.data)!.candidates} spelare med betyg · {dataOf(xi.data)!.from}–{dataOf(xi.data)!.to}</Text>
              </Card>
            )}
          </>
        )}
        {model.data && (
          <Text style={[font.tiny, { color: c.textFaint, fontWeight: '500' }]}>
            Prognosmodell för {def?.name}: {model.data.validated ? 'validerad' : 'ej validerad – inga sannolikheter visas'} ({model.data.matches} testmatcher).
          </Text>
        )}
      </Screen>
    </>
  );
}
