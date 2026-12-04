import { Ionicons } from '@expo/vector-icons';
import type { CatalogEntry } from '@ufa/core';
import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { Badge, Field } from '@/components/feature';
import { Card, Divider, ErrorState, Loading, Pill, Screen, SectionHeader } from '@/components/ui';
import { useCatalog } from '@/lib/api';
import { usePrefs } from '@/lib/store';
import { font, space, useTheme } from '@/lib/theme';

type Gender = '' | '0' | '1';
type Age = '' | '0' | '1';
const TYPES: Array<[string, string]> = [['', 'Alla typer'], ['league', 'Ligor'], ['cup', 'Cuper'], ['international', 'Mästerskap/landslag']];
const LEVELS: Array<[string, string]> = [['', 'Alla nivåer'], ['1', 'Nivå 1'], ['2', 'Nivå 2'], ['3', 'Nivå 3'], ['4', 'Nivå 4']];
const COVERAGE: Array<[string, string]> = [['', 'All täckning'], ['full', 'Full'], ['partial', 'Delvis'], ['basic', 'Grundläggande'], ['unknown', 'Okänd']];

function CoverageBadge({ level }: { level: CatalogEntry['coverage']['level'] }) {
  const { c } = useTheme();
  const map = { full: ['Full täckning', c.win], partial: ['Delvis täckning', c.away], basic: ['Grundläggande', c.warning], unknown: ['Täckning okänd', c.textFaint] } as const;
  const [label, color] = map[level];
  return <Badge label={label} color={color} />;
}

export default function Leagues() {
  const { c } = useTheme();
  const followed = usePrefs((s) => s.competitions);
  const toggle = usePrefs((s) => s.toggleFollow);
  const [text, setText] = useState('');
  const [country, setCountry] = useState('');
  const [women, setWomen] = useState<Gender>('');
  const [youth, setYouth] = useState<Age>('');
  const [type, setType] = useState('');
  const [tier, setTier] = useState('');
  const [coverage, setCoverage] = useState('');
  const params = useMemo(() => ({ q: text.trim() || undefined, country: country || undefined, women: women || undefined, youth: youth || undefined, type: type || undefined, tier: tier || undefined, coverage: coverage || undefined }), [text, country, women, youth, type, tier, coverage]);
  const cat = useCatalog(params);
  const all = useCatalog({});
  const countries = all.data?.countries ?? [];

  const row = (x: CatalogEntry) => {
    const isF = followed.some((f) => f.id === x.id);
    const meta = [x.country?.name, x.tier ? `nivå ${x.tier}` : undefined, x.women ? 'dam' : undefined, x.youth ? x.ageGroup ?? 'ungdom' : undefined, x.currentSeason].filter(Boolean).join(' · ');
    return (
      <Pressable key={x.id} onPress={() => router.push({ pathname: '/league/[id]', params: { id: x.id } })} style={{ flexDirection: 'row', alignItems: 'center', padding: space(4), gap: space(3) }}>
        <View style={{ flex: 1, gap: 4 }}>
          <Text style={[font.body, { color: c.text, fontWeight: '600' }]}>{x.name}</Text>
          <Text style={[font.tiny, { color: c.textFaint, fontWeight: '500' }]}>{meta}</Text>
          <View style={{ flexDirection: 'row', gap: space(2), alignItems: 'center' }}>
            <CoverageBadge level={x.coverage.level} />
            {x.coverage.provider && <Text style={[font.tiny, { color: c.textFaint, fontWeight: '500' }]}>via {x.coverage.provider}</Text>}
          </View>
        </View>
        <Pressable onPress={() => toggle('competitions', { id: x.id, name: x.name, subtitle: x.country?.name })} hitSlop={10} accessibilityLabel={isF ? `Sluta följa ${x.name}` : `Följ ${x.name}`}>
          <Ionicons name={isF ? 'star' : 'star-outline'} size={20} color={isF ? c.accent : c.textFaint} />
        </Pressable>
      </Pressable>
    );
  };

  const chips = <T extends string>(opts: Array<[T, string]>, value: T, set: (v: T) => void) => (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space(2) }}>
      {opts.map(([id, l]) => <Pill key={id || 'all'} label={l} active={value === id} onPress={() => set(id)} />)}
    </ScrollView>
  );

  return (
    <Screen onRefresh={() => void cat.refetch()} refreshing={cat.isRefetching}>
      <Field value={text} onChange={setText} placeholder="Sök liga, cup eller land" />
      {chips<Gender>([['', 'Herr & dam'], ['0', 'Herr'], ['1', 'Dam']], women, setWomen)}
      {chips<Age>([['', 'Alla åldrar'], ['0', 'Senior'], ['1', 'Ungdom/U21']], youth, setYouth)}
      {chips(TYPES, type, setType)}
      {chips(LEVELS, tier, setTier)}
      {chips(COVERAGE, coverage, setCoverage)}
      {countries.length > 0 && chips<string>([['', 'Alla länder'], ...countries.map((x) => [x, x] as [string, string])], country, setCountry)}

      {followed.length > 0 && !text && !country && (
        <>
          <SectionHeader title="Följda tävlingar" icon="star" />
          <Card>{followed.map((f, i) => (
            <View key={f.id}>{i > 0 && <Divider />}
              <Pressable onPress={() => router.push({ pathname: '/league/[id]', params: { id: f.id } })} style={{ padding: space(4) }}>
                <Text style={[font.body, { color: c.text, fontWeight: '600' }]}>{f.name}</Text>
              </Pressable>
            </View>
          ))}</Card>
        </>
      )}

      <SectionHeader title={cat.data ? `Tävlingar (${cat.data.total})` : 'Tävlingar'} icon="trophy" />
      {cat.isPending ? <Loading /> : cat.isError ? <ErrorState error={cat.error} onRetry={() => void cat.refetch()} /> : (
        cat.data!.items.length === 0 ? <Text style={{ color: c.textDim }}>Inga tävlingar matchar filtren.</Text> :
        <Card>{cat.data!.items.map((x, i) => <View key={x.id}>{i > 0 && <Divider />}{row(x)}</View>)}</Card>
      )}
      <Text style={[font.tiny, { color: c.textFaint, fontWeight: '500', lineHeight: 16 }]}>
        Täckning anges per tävling utifrån vad den anslutna källan faktiskt levererar (full = live, händelser, uppställningar och statistik; grundläggande = matcher och tabell). Tävlingar med okänd täckning saknar ansluten källa – appen visar då inga påhittade data.
      </Text>
    </Screen>
  );
}
