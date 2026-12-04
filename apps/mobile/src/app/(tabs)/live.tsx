import type { Fixture } from '@ufa/core';
import { useMemo } from 'react';
import { Text, View } from 'react-native';
import { FixtureList } from '@/components/match';
import { ErrorState, Loading, Screen, SectionHeader, SourceTag, UnavailableNote } from '@/components/ui';
import { dataOf, unavailable, useFixtures, useLive } from '@/lib/api';
import { isLive, isoDate } from '@/lib/format';
import { usePrefs } from '@/lib/store';
import { font, space, useTheme } from '@/lib/theme';

/** Live: alla pågående matcher, mina lag först, grupperat per tävling. Uppdateras automatiskt. */
export default function Live() {
  const { c } = useTheme();
  const live = useLive();
  const today = useFixtures(isoDate(new Date()), true);
  const teams = usePrefs((s) => s.teams);
  const comps = usePrefs((s) => s.competitions);
  const list = useMemo(() => {
    const fromLive = dataOf(live.data);
    return fromLive ?? (dataOf(today.data) ?? []).filter((f) => isLive(f.status));
  }, [live.data, today.data]);
  const followed = new Set([...teams.map((x) => x.id), ...comps.map((x) => x.id)]);
  const mine = list.filter((f) => followed.has(f.home.id) || followed.has(f.away.id) || followed.has(f.competition.id));
  const groups = useMemo(() => {
    const m = new Map<string, { name: string; items: Fixture[] }>();
    for (const f of list) {
      const g = m.get(f.competition.id) ?? { name: f.competition.name, items: [] };
      g.items.push(f);
      m.set(f.competition.id, g);
    }
    return [...m.entries()];
  }, [list]);
  const upcomingToday = (dataOf(today.data) ?? []).filter((f) => f.status === 'scheduled' && Date.parse(f.kickoff) > Date.now()).slice(0, 8);

  if (live.isPending && today.isPending) return <Loading label="Hämtar livematcher…" />;
  return (
    <Screen onRefresh={() => { void live.refetch(); void today.refetch(); }} refreshing={live.isRefetching}>
      {live.isError && <ErrorState error={live.error} onRetry={() => void live.refetch()} />}
      {unavailable(live.data) && <UnavailableNote info={live.data} compact />}
      {mine.length > 0 && <><SectionHeader title="Mina lag och ligor" icon="star" /><FixtureList fixtures={mine} /></>}
      {list.length === 0 ? (
        <Text style={{ color: c.textDim }}>Inga matcher pågår just nu i de tävlingar som källan täcker.</Text>
      ) : groups.map(([id, g]) => (
        <View key={id} style={{ gap: space(2) }}>
          <SectionHeader title={g.name} icon="radio" />
          <FixtureList fixtures={g.items} />
        </View>
      ))}
      {upcomingToday.length > 0 && <><SectionHeader title="Senare idag" icon="time" /><FixtureList fixtures={upcomingToday} /></>}
      <SourceTag source={live.data && !unavailable(live.data) ? live.data.source : today.data && !unavailable(today.data) ? today.data.source : undefined} />
      <Text style={[font.tiny, { color: c.textFaint, fontWeight: '500' }]}>Livedata uppdateras var 15:e sekund när källan stödjer live. Med öppen data (ej live) visas status först när källan uppdaterats.</Text>
    </Screen>
  );
}
