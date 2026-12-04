import type { MatchRatings, PlayerRating } from '@ufa/core';
import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { Badge } from '@/components/feature';
import { Card, Divider } from '@/components/ui';
import { font, radius, space, useTheme } from '@/lib/theme';

export function RatingChip({ value }: { value: number | null }) {
  const { c } = useTheme();
  if (value === null) return <Text style={[font.small, { color: c.textFaint, width: 40, textAlign: 'center' }]}>–</Text>;
  const bg = value >= 7.5 ? c.win : value >= 6.5 ? c.warning : value >= 5.5 ? c.draw : c.loss;
  return (
    <View style={{ paddingHorizontal: space(2), paddingVertical: 3, borderRadius: radius.sm, backgroundColor: bg, minWidth: 40, alignItems: 'center' }}>
      <Text style={{ color: '#06110C', fontWeight: '800', fontSize: 13 }}>{value.toFixed(1)}</Text>
    </View>
  );
}

function PlayerRow({ p }: { p: PlayerRating }) {
  const { c } = useTheme();
  const [open, setOpen] = useState(false);
  return (
    <View>
      <Pressable onPress={() => setOpen(!open)} accessibilityRole="button" accessibilityState={{ expanded: open }} style={{ flexDirection: 'row', alignItems: 'center', gap: space(3), paddingHorizontal: space(4), paddingVertical: space(2.5) }}>
        <View style={{ flex: 1 }}>
          <Text style={[font.body, { color: c.text }]}>{p.name}</Text>
          <Text style={[font.tiny, { color: c.textFaint, fontWeight: '500' }]}>{p.position ?? '?'} · {p.minutes ?? 0}' · data: {p.qualityLabel}{p.providerRating !== undefined ? ` · källans betyg ${p.providerRating.toFixed(1)}` : ''}</Text>
        </View>
        <RatingChip value={p.rating} />
      </Pressable>
      {open && (
        <View style={{ paddingHorizontal: space(4), paddingBottom: space(3), gap: 4 }}>
          {p.note && <Text style={[font.small, { color: c.textDim }]}>{p.note}</Text>}
          {p.factors.map((f) => (
            <View key={f.key} style={{ flexDirection: 'row', gap: space(2) }}>
              <Text style={[font.small, { color: f.impact > 0 ? c.win : f.impact < 0 ? c.loss : c.textDim, width: 48, textAlign: 'right', fontVariant: ['tabular-nums'] }]}>{f.impact > 0 ? '+' : ''}{f.impact.toFixed(2)}</Text>
              <Text style={[font.small, { color: c.textDim, flex: 1, fontWeight: '400' }]}>{f.label}: {f.detail}</Text>
            </View>
          ))}
          {p.missing.length > 0 && <Text style={[font.tiny, { color: c.textFaint, fontWeight: '500' }]}>Saknas i källan: {p.missing.join(', ')}</Text>}
          <Pressable onPress={() => router.push({ pathname: '/player/[id]', params: { id: p.playerId } })}><Text style={[font.small, { color: c.accent }]}>Spelarprofil →</Text></Pressable>
        </View>
      )}
    </View>
  );
}

/** Appens egna transparenta betyg: varje faktor visas, liksom datakvalitet och vad som saknas. */
export function RatingsView({ r, names }: { r: MatchRatings; names: { home: { id: string; name: string }; away: { id: string; name: string } } }) {
  const { c } = useTheme();
  return (
    <>
      <Card style={{ padding: space(4), gap: space(2) }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
          <Text style={[font.h3, { color: c.text }]}>Matchbetyg</Text>
          <RatingChip value={r.match?.rating ?? null} />
        </View>
        {r.match?.factors.map((f) => <Text key={f.key} style={[font.small, { color: c.textDim, fontWeight: '400' }]}>{f.impact > 0 ? '+' : ''}{f.impact.toFixed(1)} {f.label}: {f.detail}</Text>)}
        {r.match && <Badge label={`Datakvalitet: ${r.match.dataQuality}`} color={r.match.dataQuality === 'god' ? c.win : c.warning} />}
        {r.manOfTheMatch && <Text style={{ color: c.text, marginTop: space(1) }}>Bäst enligt appens betyg: <Text style={{ fontWeight: '700' }}>{r.manOfTheMatch.name}</Text> ({r.manOfTheMatch.rating.toFixed(1)})</Text>}
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: space(1) }}>
          {(['home', 'away'] as const).map((s) => (
            <View key={s} style={{ alignItems: s === 'home' ? 'flex-start' : 'flex-end', gap: 2 }}>
              <Text style={[font.small, { color: s === 'home' ? c.home : c.away }]}>{names[s].name}</Text>
              <Text style={[font.h2, { color: c.text }]}>{r.teams[s].rating?.toFixed(2) ?? '–'}</Text>
              <Text style={[font.tiny, { color: c.textFaint }]}>{r.teams[s].ratedPlayers} spelare med betyg</Text>
            </View>
          ))}
        </View>
      </Card>
      {(['home', 'away'] as const).map((s) => {
        const list = r.players.filter((p) => p.teamId === names[s].id).sort((a, b) => (b.rating ?? -1) - (a.rating ?? -1));
        if (!list.length) return null;
        return (
          <Card key={s}>
            <Text style={[font.h3, { color: c.text, padding: space(4), paddingBottom: space(2) }]}>{names[s].name}</Text>
            {list.map((p, i) => <View key={p.playerId}>{i > 0 && <Divider />}<PlayerRow p={p} /></View>)}
          </Card>
        );
      })}
      <Text style={[font.tiny, { color: c.textFaint, fontWeight: '500', lineHeight: 16 }]}>
        {r.method} (version {r.version}). Tryck på en spelare för att se exakt vilka faktorer som gav betyget. Betyg visas med en decimal – skillnader under ±0,3 är inom felmarginalen.
      </Text>
    </>
  );
}
