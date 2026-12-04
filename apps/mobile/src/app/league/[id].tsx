import { competitionById } from '@ufa/core';
import { useLocalSearchParams } from 'expo-router';
import { Stack } from 'expo-router/stack';
import { useMemo, useState } from 'react';
import { Text, View } from 'react-native';
import { LeaderList, StandingsTable } from '@/components/charts';
import { FixtureList } from '@/components/match';
import { Card, ErrorState, FollowButton, Loading, Pill, Screen, SourceTag, Tabs, UnavailableNote } from '@/components/ui';
import { dataOf, unavailable, useAssists, useCompFixtures, useModel, useScorers, useStandings } from '@/lib/api';
import { isFinished } from '@/lib/format';
import { useT } from '@/lib/i18n';
import { usePrefs } from '@/lib/store';
import { font, space, useTheme } from '@/lib/theme';

type Tab = 'table' | 'fixtures' | 'results' | 'scorers' | 'assists';

export default function League() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const def = competitionById(id);
  const { c } = useTheme();
  const t = useT();
  const [tab, setTab] = useState<Tab>('table');
  const [tableView, setTableView] = useState<'table' | 'form'>('table');
  const standings = useStandings(id);
  const fixtures = useCompFixtures(id);
  const scorers = useScorers(id);
  const assists = useAssists(id);
  const model = useModel(id);
  const following = usePrefs((s) => s.competitions.some((x) => x.id === id));
  const toggle = usePrefs((s) => s.toggleFollow);
  const followedTeams = usePrefs((s) => s.teams).map((x) => x.id);

  const fx = dataOf(fixtures.data) ?? [];
  const now = Date.now();
  const upcoming = useMemo(() => fx.filter((f) => f.status === 'scheduled' && Date.parse(f.kickoff) >= now).slice(0, 20), [fx, now]);
  const results = useMemo(() => fx.filter((f) => isFinished(f.status)).slice(-20).reverse(), [fx]);
  const unknownCount = fx.filter((f) => f.status === 'unknown').length;

  return (
    <>
      <Stack.Screen options={{ title: def?.name ?? 'Tävling' }} />
      <Screen onRefresh={() => void standings.refetch()} refreshing={standings.isRefetching}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <View>
            <Text style={[font.h1, { color: c.text }]}>{def?.name}</Text>
            <Text style={[font.small, { color: c.textDim }]}>{def?.country?.name}</Text>
          </View>
          <FollowButton following={following} onPress={() => toggle('competitions', { id, name: def?.name ?? id })} />
        </View>
        <Tabs<Tab> tabs={[{ id: 'table', label: t('standings') }, { id: 'fixtures', label: t('upcoming') }, { id: 'results', label: t('results') }, { id: 'scorers', label: t('scorers') }, { id: 'assists', label: t('assists') }]} value={tab} onChange={setTab} />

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
        {model.data && (
          <Text style={[font.tiny, { color: c.textFaint, fontWeight: '500' }]}>
            Prognosmodell för {def?.name}: {model.data.validated ? 'validerad' : 'ej validerad – inga sannolikheter visas'} ({model.data.matches} testmatcher).
          </Text>
        )}
      </Screen>
    </>
  );
}
