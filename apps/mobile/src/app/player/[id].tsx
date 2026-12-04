import { per90 } from '@ufa/core';
import { router, useLocalSearchParams } from 'expo-router';
import { Stack } from 'expo-router/stack';
import { Text, View } from 'react-native';
import { StatTile } from '@/components/charts';
import { Avatar, Card, Divider, FollowButton, KeyValue, Loading, Pill, Screen, SectionHeader, SourceTag, UnavailableNote } from '@/components/ui';
import { dataOf, unavailable, usePlayer } from '@/lib/api';
import { age, POSITION_LABEL } from '@/lib/format';
import { useT } from '@/lib/i18n';
import { usePrefs } from '@/lib/store';
import { font, space, useTheme } from '@/lib/theme';

export default function PlayerScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { c } = useTheme();
  const t = useT();
  const q = usePlayer(id);
  const following = usePrefs((s) => s.players.some((x) => x.id === id));
  const toggle = usePrefs((s) => s.toggleFollow);
  if (q.isPending) return <Loading label={t('loading')} />;
  if (unavailable(q.data)) return <Screen><UnavailableNote info={q.data} /></Screen>;
  const d = dataOf(q.data);
  if (!d) return null;
  const p = d.player;
  const seasons = [...d.seasons].sort((a, b) => (b.minutes ?? 0) - (a.minutes ?? 0));
  const main = seasons[0];
  const total = (k: 'goals' | 'assists' | 'minutes' | 'appearances') => seasons.reduce((s, x) => s + (x[k] ?? 0), 0);

  return (
    <>
      <Stack.Screen options={{ title: p.name }} />
      <Screen onRefresh={() => void q.refetch()} refreshing={q.isRefetching}>
        <View style={{ flexDirection: 'row', gap: space(4), alignItems: 'center' }}>
          <Avatar uri={p.photo} name={p.name} size={84} />
          <View style={{ flex: 1, gap: 3 }}>
            <Text style={[font.h1, { color: c.text }]}>{p.name}</Text>
            <Text style={{ color: c.textDim }}>{[p.position && POSITION_LABEL[p.position], p.team?.name].filter(Boolean).join(' · ')}</Text>
          </View>
        </View>
        <View style={{ flexDirection: 'row', gap: space(2) }}>
          <FollowButton following={following} onPress={() => toggle('players', { id, name: p.name, image: p.photo, subtitle: p.team?.name })} />
          <Pill label={t('compare')} icon="git-compare" onPress={() => router.push({ pathname: '/compare', params: { a: id } })} />
        </View>
        <Card>
          <KeyValue label="Ålder" value={age(p.birthDate)} />
          <KeyValue label="Född" value={p.birthDate} />
          <KeyValue label="Nationalitet" value={p.nationality} />
          <KeyValue label="Tröjnummer" value={p.shirtNumber} />
          <KeyValue label="Längd" value={p.heightCm ? `${p.heightCm} cm` : undefined} />
          <KeyValue label="Vikt" value={p.weightKg ? `${p.weightKg} kg` : undefined} />
          <KeyValue label="Fot" value={p.foot === 'left' ? 'Vänster' : p.foot === 'right' ? 'Höger' : p.foot === 'both' ? 'Båda' : undefined} />
          <KeyValue label="Kontrakt till" value={p.contractUntil} />
        </Card>
        {p.injury && <UnavailableNote info={`Skada (källa ${p.injury.source}): ${p.injury.type}${p.injury.reason ? ` – ${p.injury.reason}` : ''}`} />}
        {main && (
          <>
            <SectionHeader title="Säsongen (alla tävlingar)" icon="stats-chart" />
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space(2) }}>
              <StatTile label="Matcher" value={total('appearances')} />
              <StatTile label="Mål" value={total('goals')} />
              <StatTile label="Assist" value={total('assists')} />
              <StatTile label="Minuter" value={total('minutes')} />
              {main.rating !== undefined && <StatTile label="Snittbetyg" value={main.rating.toFixed(2)} sub={main.competitionId} />}
            </View>
            <SectionHeader title="Per 90 minuter" />
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space(2) }}>
              {(['goals', 'assists', 'shots', 'keyPasses', 'tackles', 'interceptions', 'duelsWon', 'xg', 'xa'] as const).map((k) => {
                const v = per90(main, k);
                return v === null ? null : <StatTile key={k} label={{ goals: 'Mål', assists: 'Assist', shots: 'Skott', keyPasses: 'Nyckelpass', tackles: 'Tacklingar', interceptions: 'Brytningar', duelsWon: 'Vunna dueller', xg: 'xG', xa: 'xA' }[k]} value={v.toFixed(2)} />;
              })}
            </View>
            {per90(main, 'goals') === null && <UnavailableNote compact info="Per-90-värden visas först efter 450 spelade minuter för att undvika missvisande siffror." />}
            {main.xg === undefined && <UnavailableNote compact info="xG/xA och heatmaps levereras inte av den anslutna källan för den här spelaren." />}
            <SectionHeader title="Per tävling" />
            <Card>
              {seasons.map((s, i) => (
                <View key={`${s.competitionId}-${s.team?.id}`}>
                  {i > 0 && <Divider />}
                  <View style={{ padding: space(4), gap: 3 }}>
                    <Text style={{ color: c.text, fontWeight: '700' }}>{s.competitionId} · {s.team?.name}</Text>
                    <Text style={{ color: c.textDim }}>{s.appearances ?? 0} matcher · {s.goals ?? 0} mål · {s.assists ?? 0} assist · {s.minutes ?? 0} min{s.passAccuracy !== undefined ? ` · ${s.passAccuracy}% pass` : ''}</Text>
                  </View>
                </View>
              ))}
            </Card>
          </>
        )}
        <Text style={[font.tiny, { color: c.textFaint, fontWeight: '500' }]}>Karriärstatistik över flera säsonger hämtas per säsong från källan. Skador visas bara från leverantörens verifierade data.</Text>
        <SourceTag source={q.data && !unavailable(q.data) ? q.data.source : undefined} />
      </Screen>
    </>
  );
}
