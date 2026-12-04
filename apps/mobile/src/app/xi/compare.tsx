import { compareXI } from '@ufa/core';
import { useLocalSearchParams } from 'expo-router';
import { Text, useWindowDimensions, View } from 'react-native';
import { Card, Divider, Screen, UnavailableNote } from '@/components/ui';
import { XIPitch } from '@/components/xi';
import { usePrefs } from '@/lib/store';
import { font, space, useTheme } from '@/lib/theme';

export default function CompareXI() {
  const { a, b } = useLocalSearchParams<{ a: string; b: string }>();
  const { c } = useTheme();
  const { width } = useWindowDimensions();
  const lineups = usePrefs((s) => s.lineups);
  const A = lineups.find((x) => x.id === a), B = lineups.find((x) => x.id === b);
  if (!A || !B) return <Screen><UnavailableNote info="Välj två sparade elvor att jämföra." /></Screen>;
  const cmp = compareXI(A, B);
  const w = Math.min((width - space(12)) / 2, 260);
  const fmt = (v: number | null) => (v === null ? '–' : String(v));
  return (
    <Screen>
      <View style={{ flexDirection: 'row', gap: space(4), justifyContent: 'center' }}>
        {[A, B].map((x, i) => (
          <View key={x.id} style={{ alignItems: 'center', gap: space(2) }}>
            <Text style={[font.h3, { color: i === 0 ? c.home : c.away }]} numberOfLines={1}>{x.name}</Text>
            <XIPitch xi={x} width={w} readOnly />
            <Text style={[font.small, { color: c.textDim }]}>{x.formation}</Text>
          </View>
        ))}
      </View>
      <Card>
        {cmp.rows.map((r, i) => (
          <View key={r.label}>{i > 0 && <Divider />}
            <View style={{ flexDirection: 'row', alignItems: 'center', padding: space(3) }}>
              <Text style={[font.h3, { width: 60, color: r.better === 'a' ? c.home : c.text }]}>{fmt(r.a)}</Text>
              <Text style={[font.small, { flex: 1, textAlign: 'center', color: c.textDim }]}>{r.label}</Text>
              <Text style={[font.h3, { width: 60, textAlign: 'right', color: r.better === 'b' ? c.away : c.text }]}>{fmt(r.b)}</Text>
            </View>
          </View>
        ))}
      </Card>
      <Text style={[font.tiny, { color: c.textFaint, fontWeight: '500' }]}>{cmp.note}</Text>
    </Screen>
  );
}
