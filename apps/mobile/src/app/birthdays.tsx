import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { TestDataBadge, isDemo } from '@/components/feature';
import { Card, Divider, Loading, Pill, Screen, SectionHeader, UnavailableNote } from '@/components/ui';
import { unavailable, useBirthdays } from '@/lib/api';
import { dayLabel, POSITION_LABEL } from '@/lib/format';
import { usePrefs } from '@/lib/store';
import { font, space, useTheme } from '@/lib/theme';

/** Birthday Calendar: spelare som fyller år, ur datakällans födelsedatum. */
export default function Birthdays() {
  const { c } = useTheme();
  const teams = usePrefs((s) => s.teams);
  const lang = usePrefs((s) => s.language);
  const [mine, setMine] = useState(teams.length > 0);
  const [days, setDays] = useState(7);
  const q = useBirthdays({ teams: mine ? teams.map((x) => x.id).slice(0, 30) : undefined, days });
  const list = q.data && !unavailable(q.data) ? q.data.data : [];
  const byDate = list.reduce<Record<string, typeof list>>((acc, b) => { (acc[b.date] ??= []).push(b); return acc; }, {});
  return (
    <Screen onRefresh={() => void q.refetch()} refreshing={q.isRefetching}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space(2) }}>
        {teams.length > 0 && <Pill label="Mina lag" icon="star" active={mine} onPress={() => setMine(true)} />}
        <Pill label="Toppligor" active={!mine} onPress={() => setMine(false)} />
        {[1, 7, 30].map((d) => <Pill key={d} label={d === 1 ? 'Idag' : `${d} dagar`} active={days === d} onPress={() => setDays(d)} />)}
      </View>
      {q.isPending ? <Loading /> : unavailable(q.data) ? <UnavailableNote info={q.data} /> : list.length === 0 ? <Text style={{ color: c.textDim }}>Inga födelsedagar i perioden.</Text> : (
        Object.entries(byDate).map(([date, items]) => (
          <View key={date} style={{ gap: space(2) }}>
            <SectionHeader title={dayLabel(date, lang)} icon="gift" />
            <Card>{items.map((b, i) => (
              <View key={b.player.id}>{i > 0 && <Divider />}
                <Pressable onPress={() => router.push({ pathname: '/player/[id]', params: { id: b.player.id } })} style={{ flexDirection: 'row', alignItems: 'center', padding: space(4), gap: space(3) }}>
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text style={[font.body, { color: c.text, fontWeight: '600' }]}>{b.player.name}</Text>
                    <Text style={[font.small, { color: c.textDim }]}>Fyller {b.turns} · född {b.birthDate}{b.team ? ` · ${b.team.name}` : ''}{b.player.position ? ` · ${POSITION_LABEL[b.player.position]}` : ''}</Text>
                  </View>
                  <TestDataBadge show={isDemo(b.player.id)} />
                </Pressable>
              </View>
            ))}</Card>
          </View>
        ))
      )}
      {q.data && !unavailable(q.data) && <Text style={[font.tiny, { color: c.textFaint, fontWeight: '500' }]}>Källa: {q.data.source.providers.join(', ')} · {q.data.source.teams} lag genomsökta. Spelare utan födelsedatum i källan visas inte.</Text>}
    </Screen>
  );
}
