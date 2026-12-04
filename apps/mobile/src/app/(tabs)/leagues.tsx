import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { Card, Divider, Loading, Pill, Screen, SectionHeader } from '@/components/ui';
import { useCompetitions } from '@/lib/api';
import { usePrefs } from '@/lib/store';
import { font, space, useTheme } from '@/lib/theme';

type Group = 'all' | 'sweden' | 'europe' | 'international' | 'women' | 'youth';

export default function Leagues() {
  const { c } = useTheme();
  const comps = useCompetitions();
  const followed = usePrefs((s) => s.competitions);
  const toggle = usePrefs((s) => s.toggleFollow);
  const [group, setGroup] = useState<Group>('all');
  const list = useMemo(() => {
    const l = (comps.data ?? []).slice().sort((a, b) => b.popularity - a.popularity);
    switch (group) {
      case 'sweden': return l.filter((x) => x.country?.name === 'Sverige');
      case 'europe': return l.filter((x) => x.type !== 'international' && x.country?.name !== 'Sverige' && !x.women && !x.youth);
      case 'international': return l.filter((x) => x.type === 'international');
      case 'women': return l.filter((x) => x.women);
      case 'youth': return l.filter((x) => x.youth);
      default: return l;
    }
  }, [comps.data, group]);
  const row = (x: (typeof list)[number]) => {
    const isF = followed.some((f) => f.id === x.id);
    return (
      <Pressable key={x.id} onPress={() => router.push({ pathname: '/league/[id]', params: { id: x.id } })} style={{ flexDirection: 'row', alignItems: 'center', padding: space(4), gap: space(3) }}>
        <View style={{ flex: 1 }}>
          <Text style={[font.body, { color: c.text, fontWeight: '600' }]}>{x.name}</Text>
          <Text style={[font.tiny, { color: c.textFaint, fontWeight: '500' }]}>{x.country?.name} · {x.season}{x.covered ? '' : ' · kräver licensierad källa'}</Text>
        </View>
        <Pressable onPress={() => toggle('competitions', { id: x.id, name: x.name })} hitSlop={10} accessibilityLabel={isF ? `Sluta följa ${x.name}` : `Följ ${x.name}`}>
          <Ionicons name={isF ? 'star' : 'star-outline'} size={20} color={isF ? c.accent : c.textFaint} />
        </Pressable>
      </Pressable>
    );
  };
  return (
    <Screen>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space(2) }}>
        {([['all', 'Alla'], ['sweden', 'Sverige'], ['europe', 'Europa'], ['international', 'Landslag'], ['women', 'Dam'], ['youth', 'U21/ungdom']] as Array<[Group, string]>).map(([id, l]) => (
          <Pill key={id} label={l} active={group === id} onPress={() => setGroup(id)} />
        ))}
      </View>
      {followed.length > 0 && group === 'all' && (
        <>
          <SectionHeader title="Följda" icon="star" />
          <Card>{(comps.data ?? []).filter((x) => followed.some((f) => f.id === x.id)).map((x, i) => <View key={x.id}>{i > 0 && <Divider />}{row(x)}</View>)}</Card>
        </>
      )}
      <SectionHeader title="Tävlingar" icon="trophy" />
      {comps.isPending ? <Loading /> : <Card>{list.map((x, i) => <View key={x.id}>{i > 0 && <Divider />}{row(x)}</View>)}</Card>}
      <Text style={[font.tiny, { color: c.textFaint, fontWeight: '500' }]}>Fler ligor världen över blir tillgängliga när en licensierad datakälla (t.ex. API-Football) är ansluten.</Text>
    </Screen>
  );
}
