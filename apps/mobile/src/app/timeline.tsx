import type { TimelineItem } from '@ufa/core';
import { useState } from 'react';
import { Text, View } from 'react-native';
import { TimelineRow } from '@/components/feature';
import { Card, Divider, Loading, Pill, Screen, UnavailableNote } from '@/components/ui';
import { useFeed } from '@/lib/api';
import { usePrefs } from '@/lib/store';
import { font, space, useTheme } from '@/lib/theme';

const KINDS: Array<[TimelineItem['kind'] | 'all', string]> = [['all', 'Allt'], ['result', 'Resultat'], ['upcoming', 'Kommande'], ['news', 'Nyheter'], ['injury', 'Skador'], ['transfer', 'Övergångar'], ['tv', 'TV'], ['birthday', 'Födelsedagar']];

/** Football Timeline: allt om det du följer i tidsordning – med källa på varje post. */
export default function Timeline() {
  const { c } = useTheme();
  const teams = usePrefs((s) => s.teams);
  const nat = usePrefs((s) => s.nationalTeams);
  const players = usePrefs((s) => s.players);
  const comps = usePrefs((s) => s.competitions);
  const feed = useFeed({ teams: [...teams, ...nat].map((x) => x.id), players: players.map((x) => x.id), competitions: comps.map((x) => x.id) });
  const [kind, setKind] = useState<(typeof KINDS)[number][0]>('all');
  const items = (feed.data?.timeline ?? []).filter((x) => kind === 'all' || x.kind === kind);
  return (
    <Screen onRefresh={() => void feed.refetch()} refreshing={feed.isRefetching}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space(2) }}>{KINDS.map(([k, l]) => <Pill key={k} label={l} active={kind === k} onPress={() => setKind(k)} />)}</View>
      {feed.isPending ? <Loading /> : feed.isError ? <UnavailableNote info={feed.error.message} /> : items.length === 0 ? (
        <Text style={{ color: c.textDim }}>{teams.length + comps.length + players.length === 0 ? 'Följ lag, spelare eller ligor för att fylla tidslinjen.' : 'Inget att visa för valt filter.'}</Text>
      ) : <Card>{items.map((it, i) => <View key={it.id}>{i > 0 && <Divider />}<TimelineRow it={it} /></View>)}</Card>}
      <Text style={[font.tiny, { color: c.textFaint, fontWeight: '500' }]}>Tidslinjen visar matcher från igår till en vecka framåt, nyhetskluster, frånvaro, övergångar, TV och födelsedagar – bara från anslutna källor.</Text>
    </Screen>
  );
}
