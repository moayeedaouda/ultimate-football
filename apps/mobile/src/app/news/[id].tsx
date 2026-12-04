import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams } from 'expo-router';
import { Stack } from 'expo-router/stack';
import * as WebBrowser from 'expo-web-browser';
import { Image } from 'expo-image';
import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { NewsStatusBadge, SourceLine, TestDataBadge } from '@/components/feature';
import { Card, Divider, ErrorState, Loading, Screen, SectionHeader, UnavailableNote } from '@/components/ui';
import { api, type ClusterSummary, useCluster, useSources } from '@/lib/api';
import { relativeTime } from '@/lib/format';
import { usePrefs } from '@/lib/store';
import { font, radius, space, useTheme } from '@/lib/theme';

/** En händelse i nyhetscentralen: alla artiklar om den, status, perspektiv och AI-sammanfattning med källor. */
export default function NewsCluster() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { c } = useTheme();
  const lang = usePrefs((s) => s.language);
  const q = useCluster(id);
  const sources = useSources();
  const [sum, setSum] = useState<{ loading: boolean; data?: ClusterSummary; error?: string }>({ loading: false });
  if (q.isPending) return <Loading />;
  if (q.isError) return <Screen><ErrorState error={q.error} onRetry={() => void q.refetch()} /></Screen>;
  const cl = q.data;
  const summarize = async () => {
    setSum({ loading: true });
    try { setSum({ loading: false, data: await api.clusterSummary(cl.id) }); } catch (e) { setSum({ loading: false, error: (e as Error).message }); }
  };
  const demo = cl.items.some((i) => i.title.includes('[TESTDATA]'));
  return (
    <>
      <Stack.Screen options={{ title: 'Nyhet' }} />
      <Screen>
        {cl.image && <Image source={{ uri: cl.image }} style={{ width: '100%', aspectRatio: 16 / 9, borderRadius: radius.lg }} contentFit="cover" />}
        <View style={{ flexDirection: 'row', gap: space(2), alignItems: 'center', flexWrap: 'wrap' }}>
          <NewsStatusBadge status={cl.status} />
          <TestDataBadge show={demo} />
          <Text style={[font.tiny, { color: c.textFaint }]}>Först sedd {relativeTime(cl.firstSeen, lang)} · uppdaterad {relativeTime(cl.updatedAt, lang)}</Text>
        </View>
        <Text style={[font.h1, { color: c.text, fontSize: 24 }]}>{cl.headline}</Text>

        <Card style={{ padding: space(4), gap: space(2) }}>
          <SectionHeader title="AI-sammanfattning" icon="sparkles" />
          {!sources.data?.ai ? <Text style={{ color: c.textDim }}>Kräver att servern har en Anthropic API-nyckel.</Text> : sum.data ? (
            <>
              {sum.data.sentences.map((s) => (
                <Text key={s.text} style={{ color: c.text, lineHeight: 21 }}>{s.text} <Text style={{ color: c.accent }}>{s.sources.map((n) => `[${n}]`).join('')}</Text></Text>
              ))}
              {sum.data.perspectives.length > 0 && <Text style={[font.tiny, { color: c.textFaint, marginTop: space(2) }]}>PERSPEKTIV</Text>}
              {sum.data.perspectives.map((p) => <Text key={p.source} style={{ color: c.textDim }}>{p.source}: {p.angle}</Text>)}
              {sum.data.removed > 0 && <Text style={[font.tiny, { color: c.textFaint }]}>{sum.data.removed} mening(ar) togs bort eftersom de saknade giltig källa.</Text>}
              <Text style={[font.tiny, { color: c.textFaint }]}>Sammanfattningen bygger bara på rubriker och utdrag nedan. Siffrorna [n] hänvisar till artiklarna.</Text>
            </>
          ) : (
            <Pressable onPress={() => void summarize()} disabled={sum.loading} style={{ flexDirection: 'row', alignItems: 'center', gap: space(2) }}>
              {sum.loading ? <Loading /> : <><Ionicons name="sparkles-outline" size={16} color={c.accent} /><Text style={{ color: c.accent, fontWeight: '600' }}>Sammanfatta {cl.items.length} artiklar</Text></>}
            </Pressable>
          )}
          {sum.error && <UnavailableNote compact info={sum.error} />}
        </Card>

        <SectionHeader title={`Artiklar (${cl.items.length}) från ${cl.sources.length} källa(or)`} icon="newspaper" />
        <Card>
          {cl.items.map((n, i) => (
            <View key={n.id}>{i > 0 && <Divider />}
              <Pressable onPress={() => void WebBrowser.openBrowserAsync(n.url)} accessibilityRole="link" style={{ padding: space(4), gap: 6 }}>
                <View style={{ flexDirection: 'row', gap: space(2), alignItems: 'center' }}>
                  <Text style={[font.small, { color: c.accent }]}>[{i + 1}]</Text>
                  <NewsStatusBadge status={n.status} />
                </View>
                <Text style={[font.body, { color: c.text, fontWeight: '600' }]}>{n.title}</Text>
                {n.summary && <Text style={[font.small, { color: c.textDim, fontWeight: '400', lineHeight: 19 }]}>{n.summary}</Text>}
                {n.statusReason && <Text style={[font.tiny, { color: c.textFaint, fontWeight: '500' }]}>Bedömning: {n.statusReason}</Text>}
                <SourceLine name={n.source} kind={n.sourceKind} at={n.updatedAt ?? n.publishedAt} lang={lang} />
                <Text style={[font.small, { color: c.accent }]}>Läs hos {n.source} ↗</Text>
              </Pressable>
            </View>
          ))}
        </Card>
        <Text style={[font.tiny, { color: c.textFaint, fontWeight: '500' }]}>Appen visar bara rubrik, kort utdrag och länk – hela artikeln läses hos källan. Statusen (bekräftat/uppgift/rykte) är en automatisk bedömning utifrån källtyp och formulering.</Text>
      </Screen>
    </>
  );
}
