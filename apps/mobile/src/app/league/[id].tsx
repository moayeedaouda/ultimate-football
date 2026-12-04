import { competitionById } from '@ufa/core';
import { useLocalSearchParams } from 'expo-router';
import { Stack } from 'expo-router/stack';
import { useMemo, useState } from 'react';
import { Text, useWindowDimensions, View } from 'react-native';
import { LeaderList, StandingsTable } from '@/components/charts';
import { FixtureList } from '@/components/match';
import { Card, ErrorState, FollowButton, Loading, Pill, Screen, SourceTag, Tabs, UnavailableNote } from '@/components/ui';
import { XIPitch } from '@/components/xi';
import { dataOf, unavailable, useAssists, useCatalog, useCompetitionSummary, useCompFixtures, useModel, useScorers, useStandings, useTeamOfPeriod } from '@/lib/api';
import { isFinished } from '@/lib/format';
import { useT } from '@/lib/i18n';
import { usePrefs } from '@/lib/store';
import { font, space, useTheme } from '@/lib/theme';

type Tab = 'table' | 'fixtures' | 'results' | 'scorers' | 'assists' | 'stats' | 'xi';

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
  const [tableView, setTableView] = useState<'table' | 'form'>('table');
  const standings = useStandings(id);
  const fixtures = useCompFixtures(id);
  const scorers = useScorers(id);
  const assists = useAssists(id);
  const model = useModel(id);
  const summary = useCompetitionSummary(id);
  const xi = useTeamOfPeriod(id, period, tab === 'xi');
  const following = usePrefs((s) => s.competitions.some((x) => x.id === id));
  const toggle = usePrefs((s) => s.toggleFollow);
  const followedTeams = usePrefs((s) => s.teams).map((x) => x.id);

  const fx = dataOf(fixtures.data) ?? [];
  const title = def?.name ?? entry?.name ?? fx[0]?.competition.name ?? 'Tävling';
  const now = Date.now();
  const upcoming = useMemo(() => fx.filter((f) => f.status === 'scheduled' && Date.parse(f.kickoff) >= now).slice(0, 20), [fx, now]);
  const results = useMemo(() => fx.filter((f) => isFinished(f.status)).slice(-20).reverse(), [fx]);
  const unknownCount = fx.filter((f) => f.status === 'unknown').length;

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
        <Tabs<Tab> tabs={[{ id: 'table', label: t('standings') }, { id: 'fixtures', label: t('upcoming') }, { id: 'results', label: t('results') }, { id: 'scorers', label: t('scorers') }, { id: 'assists', label: t('assists') }, { id: 'stats', label: 'Statistik' }, { id: 'xi', label: 'Bästa elvan' }]} value={tab} onChange={setTab} />

        {tab === 'table' && (standings.isPending ? <Loading /> : standings.isError ? <ErrorState error={standings.error} onRetry={() => void standings.refetch()} /> : unavailable(standings.data) ? <UnavailableNote info={standings.data} /> : (
          <>
            <View style={{ flexDirection: 'row', gap: space(2) }}>
              <Pill label="Tabell" active={tableView === 'table'} onPress={() => setTableView('table')} />
              <Pill label="Form" active={tableView === 'form'} onPress={() => setTableView('form')} />
            </View>
            <Card><StandingsTable rows={dataOf(standings.data)!.rows} highlight={followedTeams} view={tableView} /></Card>
            {def && def.zones.some((z) => z.zone === 'europe' || z.zone === 'europe-qualifier') && <Text style={[font.tiny, { color: c.textFaint, fontWeight: '500' }]}>Europeiska platser är preliminära – de kan påverkas av cupvinnare och UEFA:s fördelning.</Text>}
            {unknownCount > 0 && <UnavailableNote compact info={`${unknownCount} spelade matcher saknar ännu resultat i källan och räknas inte i tabellen.`} />}
            <SourceTag source={dataOf(standings.data) ? standings.data?.source : undefined} />
          </>
        ))}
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
