import { router, useLocalSearchParams } from 'expo-router';
import { Stack } from 'expo-router/stack';
import { Pressable, Text, View } from 'react-native';
import { TestDataBadge, isDemo } from '@/components/feature';
import { Avatar, Card, Crest, Divider, Loading, Screen, SectionHeader, UnavailableNote } from '@/components/ui';
import { useGraph } from '@/lib/api';
import { font, space, useTheme } from '@/lib/theme';

/** Football Knowledge Graph: hur en spelare, ett lag eller en tävling hänger ihop med andra – med källa per koppling. */
export default function Graph() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { c } = useTheme();
  const q = useGraph(id);
  const open = (nid: string, kind: string) => {
    if (kind === 'player') router.push({ pathname: '/player/[id]', params: { id: nid } });
    else if (kind === 'team') router.push({ pathname: '/team/[id]', params: { id: nid } });
    else if (kind === 'competition') router.push({ pathname: '/league/[id]', params: { id: nid } });
    else if (kind === 'match') router.push({ pathname: '/match/[id]', params: { id: nid } });
    else if (kind === 'news') router.push({ pathname: '/news/[id]', params: { id: nid.replace(/^news:/, '') } });
  };
  return (
    <>
      <Stack.Screen options={{ title: q.data?.node ? `Kopplingar: ${q.data.node.label}` : 'Kopplingar' }} />
      <Screen>
        {q.isPending ? <Loading /> : !q.data?.relations.length ? <UnavailableNote info="Inga kopplingar hittades i anslutna data för den här entiteten." /> : q.data.relations.map((r) => (
          <View key={r.kind} style={{ gap: space(2) }}>
            <SectionHeader title={`${r.label} (${r.items.length})`} />
            <Card>{r.items.map(({ node, edge }, i) => (
              <View key={`${node.id}-${i}`}>{i > 0 && <Divider />}
                <Pressable onPress={() => open(node.id, node.kind)} style={{ flexDirection: 'row', alignItems: 'center', gap: space(3), padding: space(3) }}>
                  {node.kind === 'player' ? <Avatar uri={node.image} name={node.label} size={28} /> : <Crest uri={node.image} name={node.label} size={24} />}
                  <View style={{ flex: 1 }}>
                    <Text style={{ color: c.text, fontWeight: '600' }}>{node.label}</Text>
                    <Text style={[font.tiny, { color: c.textFaint, fontWeight: '500' }]}>{[edge.label, edge.date?.slice(0, 10), `källa: ${edge.source}`].filter(Boolean).join(' · ')}</Text>
                  </View>
                  <TestDataBadge show={isDemo(node.id)} />
                </Pressable>
              </View>
            ))}</Card>
          </View>
        ))}
        {q.data && <Text style={[font.tiny, { color: c.textFaint, fontWeight: '500' }]}>Grafen byggs av tabeller, matcher, trupper, bekräftade övergångar, karriärdata och nyheter från anslutna källor ({q.data.size.nodes} noder, {q.data.size.edges} kopplingar hittills).</Text>}
      </Screen>
    </>
  );
}
