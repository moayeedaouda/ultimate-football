import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { LeaderList } from '@/components/charts';
import { Field, MenuRow, TestDataBadge, isDemo } from '@/components/feature';
import { Avatar, Card, Divider, Loading, Pill, Screen, SectionHeader, UnavailableNote } from '@/components/ui';
import { dataOf, unavailable, useScorers, useSearch } from '@/lib/api';
import { useDebounced } from '@/lib/hooks';
import { usePrefs } from '@/lib/store';
import { font, space, useTheme } from '@/lib/theme';

/** Spelare: sök, följda spelare, ledare i följda ligor och genvägar till spelarverktygen. */
export default function Players() {
  const { c } = useTheme();
  const [text, setText] = useState('');
  const q = useDebounced(text);
  const s = useSearch(q);
  const followed = usePrefs((st) => st.players);
  const comps = usePrefs((st) => st.competitions);
  const [comp, setComp] = useState(comps[0]?.id ?? 'premier-league');
  const scorers = useScorers(comp);
  const results = (s.data?.results ?? []).filter((r) => r.kind === 'player');
  const open = (id: string) => router.push({ pathname: '/player/[id]', params: { id } });

  return (
    <Screen>
      <Field value={text} onChange={setText} placeholder="Sök spelare" />
      {q.length >= 2 && (s.isFetching && !s.data ? <Loading /> : results.length === 0 ? <Text style={{ color: c.textDim }}>Inga spelare hittades i anslutna data.</Text> : (
        <Card>{results.map((r, i) => (
          <View key={r.id}>{i > 0 && <Divider />}
            <Pressable onPress={() => open(r.id)} style={{ flexDirection: 'row', alignItems: 'center', gap: space(3), padding: space(3) }}>
              <Avatar uri={r.image} name={r.title} size={34} />
              <View style={{ flex: 1 }}><Text style={{ color: c.text, fontWeight: '600' }}>{r.title}</Text>{r.subtitle && <Text style={[font.tiny, { color: c.textFaint }]}>{r.subtitle}</Text>}</View>
              <TestDataBadge show={isDemo(r.id)} />
            </Pressable>
          </View>
        ))}</Card>
      ))}

      <SectionHeader title="Spelare du följer" icon="star" />
      {followed.length === 0 ? <Text style={{ color: c.textDim }}>Följ spelare från deras profil för notiser om mål, betyg, skador och övergångar.</Text> : (
        <Card>{followed.map((p, i) => (
          <View key={p.id}>{i > 0 && <Divider />}
            <Pressable onPress={() => open(p.id)} style={{ flexDirection: 'row', alignItems: 'center', gap: space(3), padding: space(3) }}>
              <Avatar uri={p.image} name={p.name} size={34} />
              <View style={{ flex: 1 }}><Text style={{ color: c.text, fontWeight: '600' }}>{p.name}</Text>{p.subtitle && <Text style={[font.tiny, { color: c.textFaint }]}>{p.subtitle}</Text>}</View>
            </Pressable>
          </View>
        ))}</Card>
      )}

      <Card>
        <MenuRow icon="git-compare" title="Jämför spelare" sub="Säsongsstatistik per 90 minuter, sida vid sida" onPress={() => router.push('/compare')} />
        <Divider />
        <MenuRow icon="gift" title="Födelsedagskalender" sub="Vem fyller år idag och de kommande dagarna" onPress={() => router.push('/birthdays')} />
        <Divider />
        <MenuRow icon="medkit" title="Skaderadar" sub="Skador och avstängningar i dina lag" onPress={() => router.push('/injuries')} />
        <Divider />
        <MenuRow icon="swap-horizontal" title="Transferradar" sub="Bekräftat, officiellt, uppgifter och rykten – åtskilda" onPress={() => router.push('/transfers')} />
      </Card>

      <SectionHeader title="Skytteliga" icon="football" />
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space(2) }}>
        {(comps.length ? comps : [{ id: 'premier-league', name: 'Premier League' }, { id: 'allsvenskan', name: 'Allsvenskan' }]).slice(0, 6).map((x) => <Pill key={x.id} label={x.name} active={comp === x.id} onPress={() => setComp(x.id)} />)}
      </View>
      {scorers.isPending ? <Loading /> : unavailable(scorers.data) ? <UnavailableNote info={scorers.data} compact /> : (
        <Card><LeaderList metric="mål" items={(dataOf(scorers.data) ?? []).slice(0, 10).map((x) => ({ id: x.player.id, name: x.player.name, team: x.team?.name, teamLogo: x.team?.logo, photo: x.player.photo, value: x.goals ?? 0, sub: x.appearances ? `${x.appearances} matcher` : undefined }))} /></Card>
      )}
    </Screen>
  );
}
