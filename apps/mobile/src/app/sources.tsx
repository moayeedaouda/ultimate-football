import { Text, View } from 'react-native';
import { Badge } from '@/components/feature';
import { Card, Divider, Loading, Screen, SectionHeader } from '@/components/ui';
import { useSources } from '@/lib/api';
import { font, space, useTheme } from '@/lib/theme';

/** Öppen redovisning av vilka datakällor som är anslutna och vad de täcker. */
export default function Sources() {
  const { c } = useTheme();
  const q = useSources();
  if (q.isPending) return <Loading />;
  const d = q.data;
  if (!d) return null;
  const on = (v?: boolean) => <Badge label={v ? 'Ansluten' : 'Ej ansluten'} color={v ? c.win : c.textFaint} />;
  return (
    <Screen>
      {d.demo && <Card style={{ padding: space(4), backgroundColor: '#7C3AED22' }}><Text style={{ color: c.text }}>TESTDATA är aktiverat på servern. Testlag, testmatcher, testkanal och testnyheter är tydligt märkta och har egna id:n – de blandas aldrig ihop med riktiga data.</Text></Card>}
      <SectionHeader title="Matchdata" icon="football" />
      <Card>{d.football.map((s, i) => (
        <View key={s.id}>{i > 0 && <Divider />}
          <View style={{ padding: space(4), gap: 4 }}>
            <View style={{ flexDirection: 'row', gap: space(2), alignItems: 'center' }}><Text style={[font.h3, { color: c.text }]}>{s.label}</Text><Badge label={s.live ? 'Live' : 'Ej live'} color={s.live ? c.live : c.textFaint} /></View>
            <Text style={[font.small, { color: c.textDim, fontWeight: '400' }]}>{s.capabilities.join(', ')}</Text>
            <Text style={[font.tiny, { color: c.textFaint, fontWeight: '500' }]}>{s.attribution}</Text>
          </View>
        </View>
      ))}</Card>
      <SectionHeader title="TV-tablåer" icon="tv" />
      <Card style={{ padding: space(4), gap: space(2) }}>
        {on(d.tv)}
        {(d.tvSources ?? []).map((s) => <Text key={s.name} style={{ color: c.textDim }}>{s.name} ({s.kind}{s.official ? ', officiell' : ''}){s.channels.length ? `: ${s.channels.join(', ')}` : ''}</Text>)}
        {!d.tv && <Text style={[font.small, { color: c.textDim, fontWeight: '400' }]}>Utan verifierad tablå visas inga kanaler, tider eller kommentatorer.</Text>}
      </Card>
      <SectionHeader title="Nyheter" icon="newspaper" />
      <Card style={{ padding: space(4), gap: space(2) }}>
        {on(d.news)}
        {(d.newsSources ?? []).map((s) => <Text key={s.name} style={{ color: c.textDim }}>{s.name} ({s.kind}{s.language ? `, ${s.language}` : ''}{s.images ? ', bilder tillåtna' : ''})</Text>)}
        <Text style={[font.small, { color: c.textDim, fontWeight: '400' }]}>Endast licensierade flöden. Appen visar rubrik, kort utdrag och länk till originalet – aldrig hela artiklar.</Text>
      </Card>
      <SectionHeader title="Övrigt" icon="apps" />
      <Card style={{ padding: space(4), gap: space(2) }}>
        <View style={{ flexDirection: 'row', gap: space(2), alignItems: 'center' }}><Text style={{ color: c.text, width: 120 }}>AI-analytiker</Text>{on(d.ai)}</View>
        <View style={{ flexDirection: 'row', gap: space(2), alignItems: 'center' }}><Text style={{ color: c.text, width: 120 }}>Video</Text>{on(d.video)}</View>
      </Card>
    </Screen>
  );
}
