import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';
import { Radar } from '@/components/charts';
import { Avatar, Card, Loading, Screen, SectionHeader, UnavailableNote } from '@/components/ui';
import { dataOf, unavailable, useCompare, useSearch } from '@/lib/api';
import { METRIC_LABEL } from '@/lib/format';
import { font, radius, space, useTheme } from '@/lib/theme';

function PlayerPicker({ label, value, onPick, color }: { label: string; value?: { id: string; name: string }; onPick: (p?: { id: string; name: string }) => void; color: string }) {
  const { c } = useTheme();
  const [text, setText] = useState('');
  const s = useSearch(text);
  const results = (s.data?.results ?? []).filter((r) => r.kind === 'player').slice(0, 6);
  return (
    <View style={{ flex: 1, gap: space(2) }}>
      <Text style={[font.tiny, { color }]}>{label}</Text>
      {value ? (
        <Pressable onPress={() => onPick(undefined)} style={{ padding: space(3), borderRadius: radius.md, borderWidth: 2, borderColor: color, backgroundColor: c.card }}>
          <Text style={{ color: c.text, fontWeight: '700' }}>{value.name}</Text>
          <Text style={[font.tiny, { color: c.textFaint }]}>Tryck för att byta</Text>
        </Pressable>
      ) : (
        <>
          <TextInput value={text} onChangeText={setText} placeholder="Sök spelare" placeholderTextColor={c.textFaint} style={{ color: c.text, backgroundColor: c.cardAlt, borderRadius: radius.md, padding: space(3) }} />
          {results.map((r) => (
            <Pressable key={r.id} onPress={() => { onPick({ id: r.id, name: r.title }); setText(''); }} style={{ flexDirection: 'row', gap: space(2), alignItems: 'center', padding: space(2) }}>
              <Avatar uri={r.image} name={r.title} size={24} />
              <Text style={{ color: c.text, flex: 1 }} numberOfLines={1}>{r.title}</Text>
            </Pressable>
          ))}
        </>
      )}
    </View>
  );
}

export default function Compare() {
  const params = useLocalSearchParams<{ a?: string; b?: string }>();
  const { c } = useTheme();
  const [a, setA] = useState<{ id: string; name: string } | undefined>(params.a ? { id: params.a, name: 'Spelare A' } : undefined);
  const [b, setB] = useState<{ id: string; name: string } | undefined>(params.b ? { id: params.b, name: 'Spelare B' } : undefined);
  const q = useCompare(a?.id, b?.id);
  const d = dataOf(q.data);
  const rows = d?.comparison.rows.filter((r) => r.a !== null && r.b !== null) ?? [];
  return (
    <Screen>
      <View style={{ flexDirection: 'row', gap: space(3) }}>
        <PlayerPicker label="SPELARE A" value={d ? { id: a!.id, name: d.a.player.name } : a} onPick={setA} color={c.home} />
        <PlayerPicker label="SPELARE B" value={d ? { id: b!.id, name: d.b.player.name } : b} onPick={setB} color={c.away} />
      </View>
      {!a || !b ? <Text style={{ color: c.textDim }}>Välj två spelare. Jämförelsen görs per 90 minuter och tar hänsyn till position, speltid och tävling.</Text> : q.isPending ? <Loading /> : unavailable(q.data) ? <UnavailableNote info={q.data} /> : d && (
        <>
          {d.comparison.warnings.map((w) => <UnavailableNote key={w} compact info={w} />)}
          {rows.length >= 3 && (
            <Card style={{ alignItems: 'center', padding: space(3) }}>
              <Radar axes={rows.map((r) => METRIC_LABEL[r.key] ?? r.key)} a={rows.map((r) => r.aShare)} b={rows.map((r) => r.bShare)} colors={[c.home, c.away]} />
            </Card>
          )}
          <Card style={{ padding: space(4), gap: space(3) }}>
            <SectionHeader title="Per 90 minuter" />
            {d.comparison.rows.map((r) => (
              <View key={r.key} style={{ flexDirection: 'row', alignItems: 'center' }}>
                <Text style={[font.h3, { width: 60, color: r.leader === 'a' ? c.home : c.textDim }]}>{r.a?.toFixed(2) ?? '–'}</Text>
                <Text style={[font.small, { flex: 1, textAlign: 'center', color: c.textDim }]}>{METRIC_LABEL[r.key] ?? r.key}</Text>
                <Text style={[font.h3, { width: 60, textAlign: 'right', color: r.leader === 'b' ? c.away : c.textDim }]}>{r.b?.toFixed(2) ?? '–'}</Text>
              </View>
            ))}
            <SectionHeader title="Totalt" />
            {([['Minuter', 'minutes'], ['Matcher', 'appearances'], ['Mål', 'goals'], ['Assist', 'assists'], ['Betyg', 'rating']] as const).map(([l, k]) => (
              <View key={k} style={{ flexDirection: 'row' }}>
                <Text style={{ width: 60, color: c.text, fontWeight: '700' }}>{d.a[k] ?? '–'}</Text>
                <Text style={{ flex: 1, textAlign: 'center', color: c.textDim }}>{l}</Text>
                <Text style={{ width: 60, textAlign: 'right', color: c.text, fontWeight: '700' }}>{d.b[k] ?? '–'}</Text>
              </View>
            ))}
          </Card>
        </>
      )}
    </Screen>
  );
}
